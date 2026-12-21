const crypto = require('crypto');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const env = require('../config/env');
const { validatePaymentIntent } = require('../utils/validate');
const { newId, mapPayment } = require('../utils/serializers');
const { notifyUser } = require('../utils/notify');
const { audit } = require('../utils/audit');
const { withIdempotency, getIdempotencyKey } = require('../utils/idempotency');
const { sendPushToUser } = require('../utils/push');
const { findIntervention } = require('./interventions.controller');

const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'cancelled', 'refunded'];

function resolveStatus(payload) {
    const raw = String(payload.status || payload.state || (payload.data && payload.data.status)
        || payload.event || payload.type || '').toLowerCase();
    if (/succeed|success|paid|completed|complete/.test(raw)) return 'paid';
    if (/refund/.test(raw)) return 'refunded';
    if (/fail|declin|reject/.test(raw)) return 'failed';
    if (/cancel/.test(raw)) return 'cancelled';
    if (/pending|processing|initiated/.test(raw)) return 'pending';
    return null;
}

function verifySignature(req) {
    if (!env.paymentWebhookSecret) {
        throw new HttpError(503, 'Webhook de paiement non configuré.');
    }
    const header = req.headers['x-payment-signature'] || req.headers['x-webhook-signature'] || '';
    const received = String(header).replace(/^sha256=/i, '').trim();
    const raw = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
    const expected = crypto.createHmac('sha256', env.paymentWebhookSecret).update(raw).digest('hex');
    if (received.length !== expected.length
        || !crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected))) {
        throw new HttpError(401, 'Signature de webhook invalide.');
    }
}

exports.create = (db) => asyncHandler(async (req, res) => {
    if (req.user.role !== 'driver' && req.user.role !== 'admin') {
        throw new HttpError(403, 'Seul le chauffeur concerné peut initier un paiement.');
    }
    const current = await findIntervention(db, req.params.id);
    if (!current) throw new HttpError(404, 'Intervention introuvable.');
    if (req.user.role === 'driver' && current.driver_id !== req.user.id) {
        throw new HttpError(403, 'Accès à cette intervention refusé.');
    }
    if (current.payment_status === 'paid') {
        throw new HttpError(409, 'Cette intervention est déjà payée.');
    }

    const data = validatePaymentIntent(req.body);
    const amount = data.amount ?? current.quoted_price ?? current.final_price ?? current.estimated_price;
    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
        throw new HttpError(400, 'Montant du paiement invalide.');
    }

    const route = `POST /api/interventions/${req.params.id}/payments`;
    const result = await withIdempotency(db, {
        userId: req.user.id,
        key: getIdempotencyKey(req),
        route,
        handler: async () => {
            const client = typeof db.connect === 'function' ? await db.connect() : null;
            const runner = client || db;
            let payment;
            try {
                if (client) await runner.query('BEGIN');
                await runner.query(
                    `UPDATE interventions SET payment_status = 'pending', updated_at = NOW()
                      WHERE id = $1 AND payment_status <> 'paid'`,
                    [current.id]
                );
                const inserted = await runner.query(
                    `INSERT INTO payments
                        (id, intervention_id, user_id, provider, amount, currency, status, reference, idempotency_key, checkout_url, raw_payload)
                     VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9, $10)
                     RETURNING *`,
                    [
                        newId(),
                        current.id,
                        req.user.id,
                        data.provider || env.paymentProvider || 'manual',
                        Math.round(Number(amount)),
                        'XAF',
                        `PAY-${Date.now()}-${newId().slice(0, 8).toUpperCase()}`,
                        getIdempotencyKey(req),
                        typeof data.checkoutUrl === 'string' ? data.checkoutUrl.slice(0, 1000) : null,
                        JSON.stringify({ phone: data.phone }),
                    ]
                );
                payment = inserted.rows[0];
                if (client) await runner.query('COMMIT');
            } catch (error) {
                if (client) await runner.query('ROLLBACK');
                throw error;
            } finally {
                if (client) client.release();
            }

            if (current.mechanic_id) {
                await notifyUser(db, current.mechanic_id, {
                    type: 'payment',
                    title: 'Paiement en cours',
                    body: `${payment.amount} XAF — ${current.panne_type}`,
                    interventionId: current.id,
                });
                sendPushToUser(db, current.mechanic_id, {
                    title: 'Paiement en cours',
                    body: `${payment.amount} XAF — ${current.panne_type}`,
                    url: '/',
                }).catch(() => {});
            }
            await audit(db, {
                actorId: req.user.id,
                action: 'payment.create',
                entityType: 'payment',
                entityId: payment.id,
                metadata: { interventionId: current.id, amount: payment.amount, provider: payment.provider },
            });
            const instructions = payment.checkout_url
                ? 'Ouvrez la page de paiement puis confirmez avec votre fournisseur.'
                : 'Effectuez le paiement avec le fournisseur choisi, puis conservez la référence.';
            return { status: 201, body: { success: true, payment: mapPayment(payment), instructions } };
        },
    });

    res.status(result.status).json(result.body);
});

exports.list = (db) => asyncHandler(async (req, res) => {
    const current = await findIntervention(db, req.params.id);
    if (!current) throw new HttpError(404, 'Intervention introuvable.');
    if (req.user.role !== 'admin'
        && current.driver_id !== req.user.id
        && current.mechanic_id !== req.user.id) {
        throw new HttpError(403, 'Accès à cette intervention refusé.');
    }

    const result = await db.query(
        `SELECT id, intervention_id, user_id, provider, amount, currency, status, reference,
                checkout_url, created_at, updated_at, paid_at
           FROM payments WHERE intervention_id = $1 ORDER BY created_at DESC`,
        [current.id]
    );
    res.json({ success: true, payments: result.rows.map(mapPayment) });
});

// Webhook générique : signature HMAC-SHA256 du corps brut via
// X-Payment-Signature: sha256=<hex> (secret PAYMENT_WEBHOOK_SECRET).
exports.webhook = (db) => asyncHandler(async (req, res) => {
    verifySignature(req);

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const reference = body.reference || body.paymentReference || (body.data && body.data.reference);
    const status = resolveStatus(body);
    if (typeof reference !== 'string' || !reference || !PAYMENT_STATUSES.includes(status)) {
        throw new HttpError(400, 'Événement de paiement invalide (référence ou statut manquant).');
    }

    const client = typeof db.connect === 'function' ? await db.connect() : null;
    const runner = client || db;
    let payment = null;
    try {
        if (client) await runner.query('BEGIN');
        const updated = await runner.query(
            `UPDATE payments
                SET status = $1, raw_payload = $2, updated_at = NOW(),
                    paid_at = CASE WHEN $1 = 'paid' THEN COALESCE(paid_at, NOW()) ELSE paid_at END
              WHERE reference = $3
              RETURNING id, intervention_id, user_id, amount, status`,
            [status, JSON.stringify(body), reference]
        );
        payment = updated.rows[0] || null;
        if (payment) {
            await runner.query(
                'UPDATE interventions SET payment_status = $1, updated_at = NOW() WHERE id = $2',
                [status, payment.intervention_id]
            );
        }
        if (client) await runner.query('COMMIT');
    } catch (error) {
        if (client) await runner.query('ROLLBACK');
        throw error;
    } finally {
        if (client) client.release();
    }

    // Référence inconnue : on accuse réception (évite les retries infinies).
    if (!payment) {
        return res.json({ received: true, ignored: true });
    }

    const row = await findIntervention(db, payment.intervention_id);
    const label = status === 'paid' ? 'Paiement reçu' : `Paiement ${status}`;
    if (row && row.driver_id) {
        await notifyUser(db, row.driver_id, {
            type: 'payment',
            title: label,
            body: `${payment.amount} XAF — ${row.panne_type || ''}`,
            interventionId: row.intervention_id,
        });
        sendPushToUser(db, row.driver_id, { title: label, body: `${payment.amount} XAF`, url: '/' }).catch(() => {});
    }
    if (row && row.mechanic_id) {
        await notifyUser(db, row.mechanic_id, {
            type: 'payment',
            title: label,
            body: `${payment.amount} XAF — ${row.panne_type || ''}`,
            interventionId: row.intervention_id,
        });
        sendPushToUser(db, row.mechanic_id, { title: label, body: `${payment.amount} XAF`, url: '/' }).catch(() => {});
    }
    await audit(db, {
        actorId: payment.user_id,
        action: `payment.webhook.${status}`,
        entityType: 'payment',
        entityId: payment.id,
        metadata: { reference, interventionId: payment.intervention_id },
    });

    return res.json({ received: true, payment: { id: payment.id, status: payment.status } });
});

// Confirmation manuelle (admin) : utile quand le fournisseur n'envoie pas
// de webhook (paiement en espèces / virement validé à la main).
exports.confirmManual = (db) => asyncHandler(async (req, res) => {
    if (req.user.role !== 'admin') {
        throw new HttpError(403, 'Confirmation manuelle réservée à un administrateur.');
    }
    const id = req.params.paymentId;
    if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) {
        throw new HttpError(400, 'Identifiant de paiement invalide.');
    }

    const client = typeof db.connect === 'function' ? await db.connect() : null;
    const runner = client || db;
    let payment;
    try {
        if (client) await runner.query('BEGIN');
        const updated = await runner.query(
            `UPDATE payments SET status = 'paid', paid_at = COALESCE(paid_at, NOW()), updated_at = NOW()
              WHERE id = $1 AND status IN ('pending', 'failed')
              RETURNING id, intervention_id, user_id, amount`,
            [id]
        );
        payment = updated.rows[0] || null;
        if (payment) {
            await runner.query(
                "UPDATE interventions SET payment_status = 'paid', updated_at = NOW() WHERE id = $1",
                [payment.intervention_id]
            );
        }
        if (client) await runner.query('COMMIT');
    } catch (error) {
        if (client) await runner.query('ROLLBACK');
        throw error;
    } finally {
        if (client) client.release();
    }

    if (!payment) {
        throw new HttpError(409, 'Paiement introuvable ou déjà confirmé.');
    }
    const row = await findIntervention(db, payment.intervention_id);
    if (row) {
        await notifyUser(db, row.driver_id, {
            type: 'payment',
            title: 'Paiement confirmé',
            body: `${payment.amount} XAF — ${row.panne_type}`,
            interventionId: row.intervention_id,
        });
        sendPushToUser(db, row.driver_id, {
            title: 'Paiement confirmé',
            body: `${payment.amount} XAF`,
            url: '/',
        }).catch(() => {});
    }
    await audit(db, {
        actorId: req.user.id,
        action: 'payment.confirm_manual',
        entityType: 'payment',
        entityId: payment.id,
        metadata: { interventionId: payment.intervention_id },
    });

    res.json({ success: true, payment: { id: payment.id, status: 'paid' } });
});

// Alias used by the /api/payments routes (same handlers as /api/interventions/:id/payments).
exports.createIntent = exports.create;
exports.listForIntervention = exports.list;
