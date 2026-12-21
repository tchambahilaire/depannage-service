const express = require('express');
const asyncHandler = require('../utils/async-handler');
const { authenticate } = require('../middleware/auth');
const controller = require('../controllers/payments.controller');

module.exports = (db) => {
    const router = express.Router();

    // Webhook fournisseur (secret partagé, pas de JWT utilisateur)
    router.post('/webhook', asyncHandler(controller.webhook(db)));

    router.use(authenticate(db));
    router.post('/interventions/:id/intent', asyncHandler(controller.createIntent(db)));
    router.get('/interventions/:id', asyncHandler(controller.listForIntervention(db)));
    router.post('/:paymentId/confirm', asyncHandler(controller.confirmManual(db)));

    return router;
};
