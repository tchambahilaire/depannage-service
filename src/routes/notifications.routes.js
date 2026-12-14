const express = require('express');
const notificationsController = require('../controllers/notifications.controller');
const { authenticate } = require('../middleware/auth');

module.exports = (db) => {
    const router = express.Router();

    router.use(authenticate(db));

    router.get('/', notificationsController.list(db));
    router.post('/read', notificationsController.markRead(db));
    router.post('/:id/read', notificationsController.markOneRead(db));

    return router;
};
