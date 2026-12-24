const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { audit } = require('../utils/audit');

exports.create = (db) => asyncHandler(async (req, res) => {
    if (req.user.role !== 'driver' && req.user.role !== 'admin') {
        throw new HttpError(403, 'Seul un chauffeur ou un administrateur peut initier un paiement.');
    }

    const { amount } = req.body;
    if (typeof amount !== 'number' || amount <= 0) {
        throw new HttpError(400, 'Le montant doit être un nombre positif.');
    }

    const phone = req.body.phone || req.user.phone || null;

    const inserted = await db.query(
        `INSERT INTO payments (id, intervention_id, user_id, provider, amount, currency, status, reference, idempotency_key, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, NOW(), NOW())
         RETURNING id, intervention_id AS "interventionId", user_id AS "userId", provider, amount, currency, status, reference, idempotency_key AS "idempotencyKey", checkout_url, raw_payload`,
        [
            require('crypto').v4(),
            req.params.id,
            req.user.id,
            'manual',
            amount,
            'XAF',
            phone ? `Téléphone: ${phone}` : null,
            req.get('Idempotency-Key') || null,
        ]
    );

    if (!inserted.rows[0]) {
        throw new HttpError(409, 'Paiement déjà créé pour cette ressource.');
    }

    await audit(db, {
        actorId: req.user.id,
        action: 'payment.create',
        entityType: 'payment',
        entityId: inserted.rows[0].id,
        metadata: { amount, interventionId: inserted.rows[0].interventionId }
    });

    res.status(201).json({ success: true, payment: { ...inserted.rows[0], url: null } });
});

exports.list = (db) => asyncHandler(async (req, res) => {
    const interventionId = req.params.id;

    const result = await db.query(
        `SELECT id, intervention_id AS "interventionId", user_id AS "userId", provider, amount, currency, status, reference, idempotency_key AS "idempotencyKey", checkout_url, raw_payload, created_at AS "createdAt", updated_at AS "updatedAt", paid_at AS "paidAt"
       FROM payments
      WHERE intervention_id = $1
      ORDER BY created_at DESC`,
        [interventionId]
    );

    res.json({ success: true, payments: result.rows });
});