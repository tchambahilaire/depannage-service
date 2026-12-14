const crypto = require('crypto');
const path = require('path');
const express = require('express');
const cors = require('cors');

const env = require('./config/env');
const { pool } = require('./config/database');
const apiRoutes = require('./routes');
const { securityHeaders, createRateLimiter } = require('./middleware/security');
const { notFound, errorHandler } = require('./middleware/error');
const { attachSignaling } = require('./realtime/signaling');
const { log } = require('./utils/logger');
const { isMailConfigured } = require('./utils/mailer');

function createApp({ db = pool } = {}) {
    const app = express();

    app.disable('x-powered-by');
    app.set('trust proxy', 1);

    // Identifiant de corrélation pour les logs/erreurs.
    app.use((req, res, next) => {
        req.id = crypto.randomUUID();
        res.setHeader('X-Request-Id', req.id);
        next();
    });

    app.use(securityHeaders);
    // En production sans CORS_ORIGIN explicite : pas de CORS (same-origin uniquement).
    const corsOptions = env.isProduction && !process.env.CORS_ORIGIN
        ? { origin: false }
        : (env.corsOrigin === '*' ? {} : { origin: env.corsOrigin.split(',').map((item) => item.trim()) });
    app.use(cors(corsOptions));
    app.use(express.json({ limit: '1mb' }));
    app.use(express.urlencoded({ extended: false, limit: '1mb' }));

    // Limite les tentatives d'authentification (anti brute force).
    app.use('/api/auth', createRateLimiter({ windowMs: 15 * 60 * 1000, max: 60, name: 'auth', byIdentifier: true, message: 'Trop de tentatives de connexion, réessayez plus tard.' }));
    // Limite globale API (anti abus / surcharge).
    app.use('/api', createRateLimiter({ windowMs: 15 * 60 * 1000, max: 600, name: 'api', message: 'Trop de requêtes, réessayez plus tard.' }));

    app.use('/api', apiRoutes(db));
    app.use('/api', notFound);

    const publicDir = path.join(__dirname, '..', 'public');
    app.use(express.static(publicDir, {
        maxAge: env.isProduction ? '1d' : 0,
        setHeaders: (res, filePath) => {
            // Jamais de cache long sur le document et le service worker.
            if (filePath.endsWith('index.html') || filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) {
                res.setHeader('Cache-Control', 'no-cache');
            }
        },
    }));

    app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api')) return next();
        res.setHeader('Cache-Control', 'no-cache');
        return res.sendFile(path.join(publicDir, 'index.html'));
    });

    app.use(notFound);
    app.use(errorHandler);

    return app;
}

const app = createApp();

async function start() {
    try {
        await pool.query('SELECT 1');
        log('info', 'base de données connectée');
    } catch (error) {
        if (env.isProduction) {
            log('error', 'base de données indisponible au démarrage (production) : arrêt', { error: error.message });
            process.exit(1);
        }
        log('warn', 'base de données indisponible au démarrage (dev toléré)', { error: error.message });
        console.warn('   Lancez `npm run db:init` après avoir démarré PostgreSQL.');
    }

    if (env.isProduction && process.env.LOGIN_MAIL_ENABLED !== 'false' && !isMailConfigured()) {
        log('warn', 'SMTP non configuré en production : emails (reset/vérification) non envoyés');
    }

    const server = app.listen(env.port, () => {
        log('info', 'serveur démarré', { port: env.port, env: env.nodeEnv });
    });

    const wss = attachSignaling(server, { db: pool });

    const shutdown = (signal) => {
        log('info', 'arrêt du serveur', { signal });
        for (const client of wss.clients) client.terminate();
        wss.close();
        server.close(() => pool.end().finally(() => process.exit(0)));
        setTimeout(() => process.exit(1), 10_000).unref();
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

    return server;
}

if (require.main === module) {
    start();
}

module.exports = app;
module.exports.createApp = createApp;
module.exports.start = start;
