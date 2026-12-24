const crypto = require('crypto');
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
const notificationsRoutes = require('./notifications.routes');

const aiRoutes = require('./ai.routes');
const usersController = require('../controllers/users.controller');
const adminController = require('../controllers/admin.controller');

function withTimeout(promise, ms) {
    return Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error('délai dépassé')), ms)),
    ]);
}

// Identifiants TURN éphémères (style REST coturn) quand TURN_SECRET est
// défini : valables 1 h au lieu de credentials statiques partagés.
function ephemeralTurnCredentials() {
    const expiry = Math.floor(Date.now() / 1000) + 3600;
    const username = `${expiry}:anonymous`;
    const credential = crypto.createHmac('sha1', env.turnSecret).update(username).digest('base64');
    return { username, credential };
}

module.exports = (db) => {
    const router = express.Router();

    // Liveness : le processus seul (aucune dépendance externe).
    router.get('/health/live', (req, res) => {
        res.json({ status: 'ok', uptime: Math.round(process.uptime()) });
    });

    // Readiness (compat historique /api/health) : base joignable, bornée à 2 s.
    router.get('/health', asyncHandler(async (req, res) => {
        try {
            await withTimeout(db.query('SELECT 1'), 2000);
            res.json({ status: 'ok', database: 'up', uptime: Math.round(process.uptime()) });
        } catch (error) {
            res.status(503).json({ status: 'degraded', database: 'down' });
        }
    }));

    router.get('/stats', authenticate(db), usersController.stats(db));
    router.get('/mechanics', authenticate(db), usersController.listMechanics(db));

    // Config publique (ICE/TURN pour WebRTC) — la clé privée VAPID n'est jamais exposée.
    router.get('/config', (req, res) => {
        const iceServers = [
            { urls: env.stunUrl },
        ];
        if (env.turnUrl && env.turnSecret) {
            iceServers.push({ urls: env.turnUrl, ...ephemeralTurnCredentials() });
        } else if (env.turnUrl) {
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
                supportPhone: env.supportPhone || null,
                supportWhatsapp: env.supportWhatsapp || null,
                supportEmail: env.supportEmail || null,
            },
        });
    });

    // Push subscription (validation stricte + désinscription)
    router.post('/push/subscribe', authenticate(db), asyncHandler(async (req, res) => {
        const sub = req.body || {};
        const endpoint = sub.endpoint;
        const p256dh = sub.keys && sub.keys.p256dh;
        const auth = sub.keys && sub.keys.auth;
        const valid = typeof endpoint === 'string'
            && endpoint.startsWith('https://')
            && endpoint.length <= 1000
            && typeof p256dh === 'string' && p256dh.length >= 40 && p256dh.length <= 255
            && typeof auth === 'string' && auth.length >= 10 && auth.length <= 255;
        if (!valid) {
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

    router.delete('/push/subscribe', authenticate(db), asyncHandler(async (req, res) => {
        const endpoint = req.body && req.body.endpoint;
        if (typeof endpoint !== 'string' || !endpoint) {
            return res.status(400).json({ success: false, message: 'Endpoint requis.' });
        }
        await db.query(
            'DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2',
            [req.user.id, endpoint]
        );
        res.json({ success: true });
    }));

    // Métriques simples (Prometheus text) - protégé par METRICS_TOKEN
    router.get('/metrics', asyncHandler(async (req, res) => {
        const token = process.env.METRICS_TOKEN || '';
        if (env.isProduction && !token) {
            return res.status(404).type('text/plain').send('not found');
        }
        if (token) {
            const provided = req.headers['x-metrics-token'] || req.query.token || '';
            if (String(provided) !== token) return res.status(401).type('text/plain').send('unauthorized');
        }
        let users=0, interventions=0;
        try { users = Number((await db.query('SELECT COUNT(*)::int AS c FROM users')).rows[0].c); } catch (_) {}
        try { interventions = Number((await db.query('SELECT COUNT(*)::int AS c FROM interventions')).rows[0].c); } catch (_) {}
        const lines = [
            '# HELP depannage_users_total Total users',
            '# TYPE depannage_users_total gauge',
            `depannage_users_total ${users}`,
            '# HELP depannage_interventions_total Total interventions',
            '# TYPE depannage_interventions_total gauge',
            `depannage_interventions_total ${interventions}`,
            '# HELP depannage_uptime_seconds Process uptime',
            '# TYPE depannage_uptime_seconds gauge',
            `depannage_uptime_seconds ${Math.round(process.uptime())}`,
        ];
        res.type('text/plain; version=0.0.4').send(lines.join('\n') + '\n');
    }));

    // Audit log (admin)
    router.get('/audit', authenticate(db), asyncHandler(async (req, res) => {
        if (req.user.role !== 'admin') return res.status(403).json({ success: false, message: 'Admin requis.' });
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 500);
        const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
        const r = await db.query(
            `SELECT a.id, a.actor_id AS "actorId", u.name AS "actorName", a.action, a.entity_type AS "entityType",
                    a.entity_id AS "entityId", a.metadata, a.created_at AS "createdAt"
               FROM audit_logs a
               LEFT JOIN users u ON u.id = a.actor_id
              ORDER BY a.created_at DESC
              LIMIT $1 OFFSET $2`,
            [limit, offset]
        );
        res.json({ success: true, logs: r.rows, pagination: { limit, offset, count: r.rows.length } });
    }));

    router.use('/auth', authRoutes(db));
    router.use('/users', usersRoutes(db));
    router.use('/interventions', interventionsRoutes(db));
    router.use('/reviews', reviewsRoutes(db));
    router.use('/messages', messagesRoutes(db));
    router.use('/calls', callsRoutes(db));
    router.use('/notifications', notificationsRoutes(db));
    router.use('/ai', aiRoutes(db));

    // Routes administrateur - protégées par authentification + rôle admin
    // Le pool db est passé en deuxième paramètre au contrôleur
    router.get('/admin/stats', authenticate(db), asyncHandler(async (req, res) => await adminController.stats(db, req, res)));
    router.get('/admin/users', authenticate(db), asyncHandler(async (req, res) => await adminController.listUsers(db, req, res)));
    router.get('/admin/users/:id', authenticate(db), asyncHandler(async (req, res) => await adminController.getUser(db, req, res)));
    router.patch('/admin/users/:id', authenticate(db), asyncHandler(async (req, res) => await adminController.updateUser(db, req, res)));
    router.get('/admin/interventions', authenticate(db), asyncHandler(async (req, res) => await adminController.listInterventions(db, req, res)));
    router.get('/admin/interventions/:id', authenticate(db), asyncHandler(async (req, res) => await adminController.getIntervention(db, req, res)));
    router.patch('/admin/interventions/:id/status', authenticate(db), asyncHandler(async (req, res) => await adminController.updateInterventionStatus(db, req, res)));
    router.post('/admin/interventions/:id/assign', authenticate(db), asyncHandler(async (req, res) => await adminController.assignMechanic(db, req, res)));
    router.delete('/admin/users/:id', authenticate(db), asyncHandler(async (req, res) => await adminController.deleteUser(db, req, res)));
    router.get('/admin/health', authenticate(db), asyncHandler(async (req, res) => await adminController.healthCheck(db, req, res)));

    return router;
};
