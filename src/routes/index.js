const express = require('express');
const env = require('../config/env');
const asyncHandler = require('../utils/async-handler');
const { authenticate } = require('../middleware/auth');
const authRoutes = require('./auth.routes');
const usersRoutes = require('./users.routes');
const interventionsRoutes = require('./interventions.routes');
const reviewsRoutes = require('./reviews.routes');
const messagesRoutes = require('./messages.routes');
const callsRoutes = require('./calls.routes');
const usersController = require('../controllers/users.controller');

module.exports = (db) => {
    const router = express.Router();

    router.get('/health', asyncHandler(async (req, res) => {
        try {
            await db.query('SELECT 1');
            res.json({ status: 'ok', database: 'up', uptime: Math.round(process.uptime()) });
        } catch (error) {
            res.status(503).json({ status: 'degraded', database: 'down' });
        }
    }));

    router.get('/stats', authenticate, usersController.stats(db));
    router.get('/mechanics', usersController.listMechanics(db));

    // Config publique (ICE/TURN pour WebRTC) — la clé privée VAPID n'est jamais exposée.
    router.get('/config', (req, res) => {
        const iceServers = [
            { urls: env.stunUrl },
        ];
        if (env.turnUrl) {
            iceServers.push({
                urls: env.turnUrl,
                username: env.turnUsername || undefined,
                credential: env.turnCredential || undefined,
            });
        }
        res.json({
            success: true,
            config: {
                iceServers,
                vapidPublicKey: env.vapidPublicKey || null,
                googleMapsApiKey: env.googleMapsApiKey || null,
            },
        });
    });

    // Push subscription (basique)
    router.post('/push/subscribe', authenticate, asyncHandler(async (req, res) => {
        const sub = req.body || {};
        const endpoint = sub.endpoint;
        const p256dh = sub.keys && sub.keys.p256dh;
        const auth = sub.keys && sub.keys.auth;
        if (!endpoint || !p256dh || !auth) {
            return res.status(400).json({ success: false, message: 'Subscription invalide.' });
        }
        await db.query(
            `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
            [req.user.id, endpoint, p256dh, auth]
        );
        res.json({ success: true });
    }));

    router.use('/auth', authRoutes(db));
    router.use('/users', usersRoutes(db));
    router.use('/interventions', interventionsRoutes(db));
    router.use('/reviews', reviewsRoutes(db));
    router.use('/messages', messagesRoutes(db));
    router.use('/calls', callsRoutes(db));

    return router;
};
