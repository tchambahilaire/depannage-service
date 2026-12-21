const express = require('express');
const interventionsController = require('../controllers/interventions.controller');
const paymentsController = require('../controllers/payments.controller');
const { authenticate, requireRole } = require('../middleware/auth');

module.exports = (db) => {
    const router = express.Router();

    router.use(authenticate(db));

    router.post('/', interventionsController.create(db));
    router.get('/', interventionsController.list(db));
    router.get('/:id', interventionsController.getOne(db));
    router.get('/:id/timeline', interventionsController.timeline(db));
    router.get('/:id/candidates', interventionsController.candidates(db));
    router.post('/:id/accept', requireRole('mechanic'), interventionsController.accept(db));
    router.patch('/:id/status', interventionsController.updateStatus(db));
    router.post('/:id/quote', interventionsController.proposeQuote(db));
    router.post('/:id/quote/decision', interventionsController.decideQuote(db));
    // Alias utilisé par le front (`/quote/respond`).
    router.post('/:id/quote/respond', interventionsController.decideQuote(db));
    router.post('/:id/payments', paymentsController.create(db));
    router.get('/:id/payments', paymentsController.list(db));
    router.post('/:id/media', interventionsController.uploadMedia(db));
    router.get('/:id/media', interventionsController.listMedia(db));

    return router;
};
