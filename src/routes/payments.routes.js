const express = require('express');
const asyncHandler = require('../utils/async-handler');
const { authenticate, requireRole } = require('../middleware/auth');
const paymentsController = require('../controllers/payments.controller');

module.exports = (db) => {
    const router = express.Router();

    // Créer un paiement (chauffeur ou admin)
    router.post('/:id/payments', authenticate(db), paymentsController.create(db));

    // Lister les paiements d'une intervention
    router.get('/:id/payments', authenticate(db), paymentsController.list(db));

    // Webhook de paiement (public, signature HMAC requise)
    router.post('/webhook', asyncHandler(async (req, res) => {
        const secret = process.env.PAYMENT_WEBHOOK_SECRET;
        if (!secret) {
            return res.status(503).type('text/plain').send('Webhook non configuré');
        }

        const signature = req.headers['x-payment-signature'];
        if (!signature || !signature.startsWith('sha256=')) {
            return res.status(401).type('text/plain').send('Signature manquante');
        }

        const hash = signature.split('=')[1];
        const body = JSON.stringify(req.body);

        const crypto = require('crypto');
        const expected = crypto.createHash('sha256').update(body).digest('hex').toLowerCase();
        const actual = hash.toLowerCase();

        if (expected !== actual) {
            return res.status(401).type('text/plain').send('Signature invalide');
        }

        const { reference, event } = req.body;
        if (!reference || !event) {
            return res.status(400).type('text/plain').send('Données manquantes');
        }

        try {
            const result = await db.query(
                `UPDATE payments SET status = 'paid', paid_at = NOW() WHERE reference = $1`,
                [reference]
            );

            // Mettre à jour le statut de l'intervention associée
            await db.query(
                `UPDATE interventions SET payment_status = 'paid' WHERE id = (SELECT intervention_id FROM payments WHERE reference = $1)`,
                [reference]
            );

            res.json({ success: true, received: true });
        } catch (error) {
            console.error('[payments.webhook] Erreur:', error.message);
            res.status(500).type('text/plain').send('Erreur interne');
        }
    }));

    // Confirmer un paiement manuellement (admin)
    router.post('/:id/confirm', authenticate(db), requireRole('admin'), asyncHandler(async (req, res) => {
        const { id } = req.params;

        const result = await db.query(
            `UPDATE payments SET status = 'paid', paid_at = NOW() WHERE id = $1`,
            [id]
        );

        if (result.rowCount === 0) {
            throw new HttpError(404, 'Paiement introuvable.');
        }

        // Mettre à jour le statut de l'intervention associée
        await db.query(
            `UPDATE interventions SET payment_status = 'paid' WHERE id = (SELECT intervention_id FROM payments WHERE id = $1)`,
            [id]
        );

        const row = await db.query(
            `SELECT id, intervention_id AS "interventionId", user_id AS "userId", provider, amount, currency, status, reference, idempotency_key AS "idempotencyKey", checkout_url, raw_payload, created_at AS "createdAt", updated_at AS "updatedAt", paid_at AS "paidAt"
           FROM payments WHERE id = $1`,
            [id]
        );

        await audit(db, {
            actorId: req.user.id,
            action: 'payment.confirm',
            entityType: 'payment',
            entityId: id,
            metadata: { previouslyPaid: false }
        });

        res.json({ success: true, payment: { ...row.rows[0], url: null } });
    }));

    return router;
};