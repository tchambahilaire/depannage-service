const crypto = require('crypto');

// Tickets WebSocket à usage unique (60 s) : le JWT long-lived ne transite
// plus dans l'URL du WebSocket (logs proxy, historique navigateur…).
const TTL_MS = 60_000;
const tickets = new Map(); // sha256(ticket) -> { userId, expiresAt }

function hashTicket(raw) {
    return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

function cleanup() {
    const now = Date.now();
    for (const [hash, entry] of tickets) {
        if (entry.expiresAt < now) tickets.delete(hash);
    }
}

function issueTicket(userId) {
    cleanup();
    const raw = crypto.randomBytes(32).toString('hex');
    tickets.set(hashTicket(raw), { userId, expiresAt: Date.now() + TTL_MS });
    return raw;
}

function consumeTicket(raw) {
    if (!raw) return null;
    const hash = hashTicket(raw);
    const entry = tickets.get(hash);
    tickets.delete(hash);
    if (!entry || entry.expiresAt < Date.now()) return null;
    return entry.userId;
}

module.exports = { issueTicket, consumeTicket };
