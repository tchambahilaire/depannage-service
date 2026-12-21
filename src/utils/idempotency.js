const { newId } = require('./serializers');

async function withIdempotency(db, { userId, key, route, handler }) {
    if (!key) return handler();
    const existing = await db.query(
        `SELECT response_status, response_body FROM idempotency_keys
          WHERE user_id = $1 AND key = $2 AND route = $3 LIMIT 1`,
        [userId, key, route]
    );
    if (existing.rows[0]) {
        return {
            status: existing.rows[0].response_status,
            body: existing.rows[0].response_body,
            replayed: true,
        };
    }
    const result = await handler();
    try {
        await db.query(
            `INSERT INTO idempotency_keys (id, user_id, key, route, response_status, response_body)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (user_id, key, route) DO NOTHING`,
            [newId(), userId, String(key).slice(0, 200), route, result.status, JSON.stringify(result.body)]
        );
    } catch (_) { /* best effort */ }
    return result;
}

function getIdempotencyKey(req) {
    const key = req.headers['idempotency-key'] || req.headers['x-idempotency-key'];
    if (typeof key !== 'string' || !key.trim()) return null;
    return key.trim().slice(0, 200);
}

module.exports = { withIdempotency, getIdempotencyKey };
