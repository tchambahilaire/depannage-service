const crypto = require('crypto');
const env = require('../config/env');
const { getRedis } = require('../config/redis');

// Tickets WebSocket à usage unique (60 s).
const TTL_MS = 60_000;
const TTL_SEC = 60;
const tickets = new Map(); // memory fallback: sha256(ticket) -> { userId, expiresAt }

function hashTicket(raw) {
    return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

function cleanup() {
    const now = Date.now();
    for (const [hash, entry] of tickets) {
        if (entry.expiresAt < now) tickets.delete(hash);
    }
}

async function issueTicket(userId) {
    const raw = crypto.randomBytes(32).toString('hex');
    const hash = hashTicket(raw);
    const redis = await getRedis();
    if (redis) {
        try {
            await redis.set(`ws:ticket:${hash}`, String(userId), { EX: TTL_SEC });
            return raw;
        } catch (_) { /* fallback memory */ }
    }
    cleanup();
    tickets.set(hash, { userId, expiresAt: Date.now() + TTL_MS });
    return raw;
}

async function consumeTicket(raw) {
    if (!raw) return null;
    const hash = hashTicket(raw);
    const redis = await getRedis();
    if (redis) {
        try {
            const key = `ws:ticket:${hash}`;
            const userId = await redis.get(key);
            if (userId) await redis.del(key);
            return userId || null;
        } catch (_) { /* fallback memory */ }
    }
    const entry = tickets.get(hash);
    tickets.delete(hash);
    if (!entry || entry.expiresAt < Date.now()) return null;
    return entry.userId;
}

module.exports = { issueTicket, consumeTicket };
