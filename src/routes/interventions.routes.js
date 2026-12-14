const express = require('express');
const interventionsController = require('../controllers/interventions.controller');
const { authenticate, requireRole } = require('../middleware/auth');

module.exports = (db) => {
    const router = express.Router();

    router.use(authenticate);

    router.post('/', interventionsController.create(db));
    router.get('/', interventionsController.list(db));
    router.get('/:id', interventionsController.getOne(db));
    router.post('/:id/accept', requireRole('mechanic'), interventionsController.accept(db));
    router.patch('/:id/status', interventionsController.updateStatus(db));

    return router;
};
