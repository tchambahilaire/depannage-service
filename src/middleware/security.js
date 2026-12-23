const env = require('../config/env');
const { log } = require('../utils/logger');

let redisClient = null;
let redisReady = false;
let redisPromise = null;

async function connectRedis() {
    const url = process.env.REDIS_URL;
    if (!url) return null;
    try {
        const { createClient } = require('redis');
        redisClient = createClient({ url });
        redisClient.on('error', (err) => {
            redisReady = false;
            log('warn', 'redis rate-limit error', { error: err.message });
        });
        await redisClient.connect();
        redisReady = true;
        log('info', 'redis connecté pour le rate limiting');
        return redisClient;
    } catch (err) {
        log('warn', 'redis indisponible, fallback mémoire', { error: err.message });
        redisClient = null;
        redisReady = false;
        redisPromise = null;
        return null;
    }
}

// Promesse de connexion partagée (singleton) entre tous les limiteurs.
function getRedis() {
    if (!process.env.REDIS_URL) return Promise.resolve(null);
    if (redisClient && redisReady) return Promise.resolve(redisClient);
    if (!redisPromise) redisPromise = connectRedis();
    return redisPromise;
}

function securityHeaders(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=(self)');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Origin-Agent-Cluster', '?1');
    if (env.isProduction) {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    res.setHeader(
        'Content-Security-Policy',
        [
            "default-src 'self'",
            "script-src 'self' 'unsafe-inline' https:",
            "style-src 'self' 'unsafe-inline' https:",
            "img-src 'self' data: blob: https:",
            "font-src 'self' https: data:",
            "connect-src 'self' ws: wss: https:",
            "media-src 'self' blob: https:",
            "worker-src 'self' blob:",
            "frame-ancestors 'none'",
            "base-uri 'self'",
            "form-action 'self'",
        ].join('; ')
    );
    next();
}

function identifierOf(req) {
    const body = req.body || {};
    const value = body.email || body.identifier || body.phone;
    return typeof value === 'string' ? value.trim().toLowerCase().slice(0, 160) : '';
}

/**
 * Limiteur de requêtes. Utilise Redis si REDIS_URL est défini, sinon mémoire.
 * Avec `byIdentifier`, un second compteur (IP + identifiant de connexion)
 * s'ajoute au compteur par IP : il borne le brute-force par compte même
 * derrière un NAT partagé.
 */
function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 100, message = 'Trop de requêtes, réessayez plus tard.', name = 'rl', byIdentifier = false } = {}) {
    const hits = new Map();
    let lastCleanup = Date.now();
    const redisPromise = getRedis();

    return async (req, res, next) => {
        const ip = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
        const ident = byIdentifier ? identifierOf(req) : '';
        const keys = ident ? [ip, `${ip}|${ident}`] : [ip];
        const now = Date.now();

        try {
            const redis = await redisPromise;
            if (redis && redisReady) {
                const bucket = Math.floor(now / windowMs);
                for (const key of keys) {
                    const redisKey = `rl:${name}:${bucket}:${key}`;
                    const count = await redis.incr(redisKey);
                    if (count === 1) await redis.pExpire(redisKey, windowMs);
                    if (count > max) {
                        const ttl = await redis.pTTL(redisKey);
                        res.setHeader('Retry-After', Math.ceil((ttl > 0 ? ttl : windowMs) / 1000));
                        return res.status(429).json({ success: false, message });
                    }
                }
                return next();
            }
        } catch (_) {
            // fallback mémoire
        }

        if (now - lastCleanup > windowMs) {
            for (const [k, entry] of hits) {
                if (now > entry.resetAt) hits.delete(k);
            }
            lastCleanup = now;
        }

        for (const key of keys) {
            const entry = hits.get(key);
            if (!entry || now > entry.resetAt) {
                hits.set(key, { count: 1, resetAt: now + windowMs });
                continue;
            }
            entry.count += 1;
            if (entry.count > max) {
                res.setHeader('Retry-After', Math.ceil((entry.resetAt - now) / 1000));
                return res.status(429).json({ success: false, message });
            }
        }
        return next();
    };
}

module.exports = { securityHeaders, createRateLimiter };
