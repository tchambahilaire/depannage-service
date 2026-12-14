const express = require('express');
const interventionsController = require('../controllers/interventions.controller');
const { authenticate, requireRole } = require('../middleware/auth');

module.exports = (db) => {
    const router = express.Router();

    router.use(authenticate(db));

    router.post('/', interventionsController.create(db));
    router.get('/', interventionsController.list(db));
    router.get('/:id', interventionsController.getOne(db));
    router.post('/:id/accept', requireRole('mechanic'), interventionsController.accept(db));
    router.patch('/:id/status', interventionsController.updateStatus(db));
    router.post('/:id/media', interventionsController.uploadMedia(db));
    router.get('/:id/media', interventionsController.listMedia(db));

    return router;
};
