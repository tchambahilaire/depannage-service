const express = require('express');
const asyncHandler = require('../utils/async-handler');
const { authenticate } = require('../middleware/auth');
const controller = require('../controllers/ai.controller');

module.exports = (db) => {
    const router = express.Router();
    router.use(authenticate(db));
    router.post('/diagnose', asyncHandler(controller.diagnose(db)));
    return router;
};
