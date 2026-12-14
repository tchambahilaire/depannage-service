const express = require('express');
const messagesController = require('../controllers/messages.controller');
const { authenticate } = require('../middleware/auth');

module.exports = (db) => {
    const router = express.Router();

    router.use(authenticate(db));

    router.get('/', messagesController.list(db));
    router.post('/', messagesController.send(db));

    return router;
};
