let redisClient = null;
let redisReady = false;

async function getRedis() {
    const url = process.env.REDIS_URL;
    if (!url) return null;
    if (redisClient) return redisReady ? redisClient : null;
    try {
        const { createClient } = require('redis');
        redisClient = createClient({ url });
        redisClient.on('error', (err) => {
            redisReady = false;
            console.warn('[redis] rate-limit:', err.message);
        });
        await redisClient.connect();
        redisReady = true;
        console.log('[redis] connecté pour le rate limiting');
        return redisClient;
    } catch (err) {
        console.warn('[redis] indisponible, fallback mémoire:', err.message);
        redisClient = null;
        redisReady = false;
        return null;
    }
}

function securityHeaders(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    next();
}

/**
 * Limiteur de requêtes. Utilise Redis si REDIS_URL est défini, sinon mémoire.
 */
function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 100, message = 'Trop de requêtes, réessayez plus tard.', name = 'rl' } = {}) {
    const hits = new Map();
    let lastCleanup = Date.now();
    const redisPromise = getRedis();

    return async (req, res, next) => {
        const key = req.ip || req.socket.remoteAddress || 'unknown';
        const now = Date.now();

        try {
            const redis = await redisPromise;
            if (redis && redisReady) {
                const bucket = Math.floor(now / windowMs);
                const redisKey = `rl:${name}:${bucket}:${key}`;
                const count = await redis.incr(redisKey);
                if (count === 1) {
                    await redis.pExpire(redisKey, windowMs);
                }
                if (count > max) {
                    const ttl = await redis.pTTL(redisKey);
                    const retryAfter = Math.ceil((ttl > 0 ? ttl : windowMs) / 1000);
                    res.setHeader('Retry-After', retryAfter);
                    return res.status(429).json({ success: false, message });
                }
                return next();
            }
        } catch (_) {
            // fallback mémoire
        }

        // Fallback mémoire
        if (now - lastCleanup > windowMs) {
            for (const [k, entry] of hits) {
                if (now > entry.resetAt) hits.delete(k);
            }
            lastCleanup = now;
        }

        const entry = hits.get(key);
        if (!entry || now > entry.resetAt) {
            hits.set(key, { count: 1, resetAt: now + windowMs });
            return next();
        }

        entry.count += 1;
        if (entry.count > max) {
            res.setHeader('Retry-After', Math.ceil((entry.resetAt - now) / 1000));
            return res.status(429).json({ success: false, message });
        }

        return next();
    };
}

module.exports = { securityHeaders, createRateLimiter };
