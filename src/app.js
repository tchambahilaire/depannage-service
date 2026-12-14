const path = require('path');
const express = require('express');
const cors = require('cors');

const env = require('./config/env');
const { pool } = require('./config/database');
const apiRoutes = require('./routes');
const { securityHeaders, createRateLimiter } = require('./middleware/security');
const { notFound, errorHandler } = require('./middleware/error');
const { attachSignaling } = require('./realtime/signaling');

function createApp({ db = pool } = {}) {
    const app = express();

    app.disable('x-powered-by');
    app.set('trust proxy', 1);

    app.use(securityHeaders);
    app.use(cors(env.corsOrigin === '*' ? {} : { origin: env.corsOrigin.split(',').map((item) => item.trim()) }));
    app.use(express.json({ limit: '1mb' }));
    app.use(express.urlencoded({ extended: false, limit: '1mb' }));

    // Limite les tentatives d'authentification (anti brute force).
    app.use('/api/auth', createRateLimiter({ windowMs: 15 * 60 * 1000, max: 60, name: 'auth', message: 'Trop de tentatives de connexion, réessayez plus tard.' }));
    // Limite globale API (anti abus / surcharge).
    app.use('/api', createRateLimiter({ windowMs: 15 * 60 * 1000, max: 600, name: 'api', message: 'Trop de requêtes, réessayez plus tard.' }));

    app.use('/api', apiRoutes(db));
    app.use('/api', notFound);

    const publicDir = path.join(__dirname, '..', 'public');
    app.use(express.static(publicDir, { maxAge: env.isProduction ? '1h' : 0 }));

    app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api')) return next();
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
        console.log('✅ Base de données connectée');
    } catch (error) {
        console.warn('⚠️  Base de données indisponible au démarrage :', error.message);
        console.warn('   Lancez `npm run db:init` après avoir démarré PostgreSQL.');
    }

    const server = app.listen(env.port, () => {
        console.log(`🚀 Serveur sur http://localhost:${env.port} (${env.nodeEnv})`);
    });

    attachSignaling(server, { db: pool });

    const shutdown = (signal) => {
        console.log(`\n${signal} reçu, arrêt du serveur...`);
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
