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
    // Un wildcard explicite est aussi bloqué en production (risque d'ouverture involontaire).
    const corsOrigin = (process.env.CORS_ORIGIN || '').trim();
    const corsOptions = env.isProduction && (!corsOrigin || corsOrigin === '*')
        ? { origin: false }
        : (corsOrigin === '*' || !corsOrigin ? {} : { origin: corsOrigin.split(',').map((item) => item.trim()).filter(Boolean) });
    if (env.isProduction && corsOrigin === '*') {
        console.warn('[security] CORS_ORIGIN="*" ignoré en production (same-origin uniquement). Définissez une liste d\'origines explicite.');
    }
    app.use(cors(corsOptions));

    // Corps JSON : limite stricte par défaut ; les routes qui acceptent des photos
    // (inscription/profil) relèvent la limite localement (montées avant la limite globale).
    const json8mb = express.json({ limit: '8mb', verify: (req, _res, buf) => { req.rawBody = Buffer.from(buf); } });
    app.use('/api/auth/register', json8mb);
    app.use('/api/users', json8mb);
    app.use(express.json({
        limit: '256kb',
        verify: (req, _res, buf) => { req.rawBody = Buffer.from(buf); },
    }));
    app.use(express.urlencoded({ extended: false, limit: '256kb' }));

    // Réponses d'auth jamais mises en cache.
    app.use('/api/auth', (req, res, next) => {
        res.setHeader('Cache-Control', 'no-store');
        next();
    });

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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForDatabase({ retries, delayMs }) {
    let lastError;
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            await pool.query('SELECT 1');
            return;
        } catch (error) {
            lastError = error;
            if (attempt < retries) {
                const msg = error && error.message ? error.message : String(error);
                console.warn(`[db] Connexion impossible (tentative ${attempt}/${retries}) : ${msg}`);
                await sleep(delayMs);
            }
        }
    }
    throw lastError;
}

async function start() {
    const retries = env.isProduction ? 2 : 15;
    const delayMs = env.isProduction ? 2000 : 2000;
    try {
        await waitForDatabase({ retries, delayMs });
        console.log('[db] Connexion PostgreSQL OK.');
    } catch (error) {
        const msg = error && error.message ? error.message : String(error);
        if (env.isProduction) {
            console.error('Base de données indisponible au démarrage (production) : arrêt -', msg);
            process.exit(1);
        }
        console.warn('Base de données indisponible au démarrage :', msg);
        console.warn('Lancez "npm run dev" (démarre la DB automatiquement) ou démarrez PostgreSQL manuellement (npm run db:up / npm run db:start) puis relancez.');
        console.warn('Le serveur démarre quand même (mode dev) : les requêtes API échoueront tant que la base n\'est pas disponible.');
    }

    if (env.isProduction && process.env.LOGIN_MAIL_ENABLED !== 'false' && !isMailConfigured()) {
        console.warn('SMTP non configuré en production : emails (reset/vérification) non envoyés');
    }

    const server = app.listen(env.port, () => {
        console.log(`[server] démarré sur http://localhost:${env.port}`);
    });

    const wss = attachSignaling(server, { db: pool });

    const shutdown = (signal) => {
        console.log(`\n${signal} reçu, arrêt du serveur...`);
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
