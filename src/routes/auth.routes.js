const express = require('express');
const authController = require('../controllers/auth.controller');
const { authenticate } = require('../middleware/auth');

module.exports = (db) => {
    const router = express.Router();
    router.post('/register', authController.register(db));
    router.post('/login', authController.login(db));
    router.post('/refresh', authController.refresh(db));
    router.post('/logout', authenticate(db), authController.logout(db));
    router.post('/logout-all', authenticate(db), authController.logoutAll(db));
    router.get('/sessions', authenticate(db), authController.sessions(db));
    router.post('/ws-ticket', authenticate(db), authController.wsTicket(db));
    router.post('/forgot-password', authController.forgotPassword(db));
    router.post('/reset-password', authController.resetPassword(db));
    router.post('/verify-email', authController.verifyEmail(db));
    router.post('/resend-verification', authenticate(db), authController.resendVerification(db));
    router.get('/me', authenticate(db), authController.me(db));
    return router;
};
