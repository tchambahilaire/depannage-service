const express = require('express');
const authController = require('../controllers/auth.controller');
const { authenticate } = require('../middleware/auth');

module.exports = (db) => {
    const router = express.Router();
    router.post('/register', authController.register(db));
    router.post('/login', authController.login(db));
    router.post('/forgot-password', authController.forgotPassword(db));
    router.post('/reset-password', authController.resetPassword(db));
    router.post('/verify-email', authController.verifyEmail(db));
    router.post('/resend-verification', authenticate, authController.resendVerification(db));
    router.get('/me', authenticate, authController.me(db));
    return router;
};
