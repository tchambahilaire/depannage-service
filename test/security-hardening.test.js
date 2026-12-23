process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key';

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { createApp } = require('../src/app');
const { signToken, hashRefreshToken } = require('../src/utils/token');
const { authenticate } = require('../src/middleware/auth');

const USER_ID = '3e15e336-43c4-47ab-ab8c-3be9042cd48c';
const MECH_ID = '9b30e8d8-3a47-4d60-a1e5-7271bb3a9e02';
const RAW_REFRESH = 'r'.repeat(96);

const user = {
    id: USER_ID,
    phone: '771234567',
    password: bcrypt.hashSync('1234', 4),
    name: 'Awa Ndiaye',
    role: 'driver',
    workshop_name: null,
    base_price: 0,
    neighborhood: 'Dakar',
    cni_number: null,
    verified: true,
    rating: 5,
    is_available: true,
    token_version: 0,
    created_at: new Date().toISOString(),
};

const mechanicRow = {
    id: MECH_ID,
    name: 'Garage Test',
    phone: '069999999',
    workshop_name: 'Garage Test',
    base_price: 5000,
    neighborhood: 'Centre-ville',
    is_available: true,
    verified: true,
    latitude: 3.86,
    longitude: 11.51,
    last_location_at: null,
    last_seen_at: null,
    rating: 4.5,
    review_count: 3,
    distance_km: 12.34,
};

function makeDb() {
    return {
        async query(sql, params = []) {
            if (/SELECT id, role, phone,.*token_version FROM users/.test(sql)) {
                return params[0] === user.id
                    ? { rows: [{ id: user.id, role: user.role, phone: user.phone, email: user.email || null, email_verified: user.email_verified !== false, token_version: 0 }] }
                    : { rows: [] };
            }
            if (/FROM refresh_tokens rt/.test(sql)) {
                return params[0] === hashRefreshToken(RAW_REFRESH) ? { rows: [user] } : { rows: [] };
            }
            if (/FROM users u/.test(sql)) return { rows: [mechanicRow] };
            if (/SELECT id, email, name FROM users/.test(sql)) {
                return { rows: [{ id: user.id, email: 'awa@test.sn', name: 'Awa' }] };
            }
            if (/SELECT id FROM users WHERE id = \$1 AND role = 'mechanic'/.test(sql)) {
                return params[0] === MECH_ID ? { rows: [{ id: MECH_ID }] } : { rows: [] };
            }
            if (/^\s*SELECT 1/.test(sql)) return { rows: [{ ok: 1 }] };
            return { rows: [] };
        },
    };
}

async function withServer(run, db = makeDb()) {
    const app = createApp({ db });
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        return await run(base);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

function runMiddleware(mw, token) {
    return new Promise((resolve) => {
        const req = { headers: { authorization: 'Bearer ' + token } };
        mw(req, {}, (err) => resolve({ err: err || null, req }));
    });
}

test('signToken embarque la version de révocation (tv)', () => {
    const { verifyToken } = require('../src/utils/token');
    const payload = verifyToken(signToken({ ...user, token_version: 3 }));
    assert.equal(payload.tv, 3);
});

test('authenticate rejette un token dont la version ne correspond plus à la base', async () => {
    const token = signToken({ ...user, token_version: 0 });
    const db = {
        async query() {
            return { rows: [{ id: user.id, role: 'driver', phone: user.phone, token_version: 5 }] };
        },
    };
    const { err } = await runMiddleware(authenticate(db), token);
    assert.equal(err.status, 401);
    assert.match(err.message, /révoquée/i);
});

test('authenticate prend le rôle en base, pas celui du payload', async () => {
    const token = signToken({ ...user, role: 'driver', token_version: 0 });
    const db = {
        async query() {
            return { rows: [{ id: user.id, role: 'mechanic', phone: user.phone, token_version: 0 }] };
        },
    };
    const { err, req } = await runMiddleware(authenticate(db), token);
    assert.equal(err, null);
    assert.equal(req.user.role, 'mechanic');
});

test('forgot-password ne renvoie jamais le token dans la réponse', async () => {
    await withServer(async (base) => {
        const response = await fetch(base + '/api/auth/forgot-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'awa@test.sn' }),
        });
        const body = await response.json();
        assert.equal(response.status, 200);
        assert.equal(body.resetToken, undefined);
    });
});

test('refresh fait tourner le refresh token et réémet un access token', async () => {
    await withServer(async (base) => {
        const response = await fetch(base + '/api/auth/refresh', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken: RAW_REFRESH }),
        });
        const body = await response.json();
        assert.equal(response.status, 200);
        assert.ok(body.token);
        assert.ok(body.refreshToken);
        assert.notEqual(body.refreshToken, RAW_REFRESH);
    });
});

test('GET /mechanics masque téléphone et GPS précis, expose distance/ETA', async () => {
    await withServer(async (base) => {
        const response = await fetch(base + '/api/mechanics?lat=3.87&lng=11.52', {
            headers: { Authorization: 'Bearer ' + signToken(user) },
        });
        const body = await response.json();
        assert.equal(response.status, 200);
        assert.equal(body.mechanics.length, 1);
        assert.equal(body.mechanics[0].phone, undefined);
        assert.equal(body.mechanics[0].latitude, undefined);
        assert.equal(body.mechanics[0].longitude, undefined);
        assert.equal(body.mechanics[0].distanceKm, 12.3);
        assert.equal(body.mechanics[0].etaMinutes, 21);
    });
});

test('GET /mechanics refuse un utilisateur non connecté', async () => {
    await withServer(async (base) => {
        const response = await fetch(base + '/api/mechanics');
        assert.equal(response.status, 401);
    });
});

test('créer un avis sans intervention terminée est refusé (400)', async () => {
    await withServer(async (base) => {
        const response = await fetch(base + '/api/reviews', {
            method: 'POST',
            headers: {
                Authorization: 'Bearer ' + signToken(user),
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ mechanicId: MECH_ID, rating: 5, comment: 'Super' }),
        });
        assert.equal(response.status, 400);
    });
});

test('GET /api/health/live répond sans base de données', async () => {
    const downDb = {
        async query() {
            throw new Error('db down');
        },
    };
    await withServer(async (base) => {
        const response = await fetch(base + '/api/health/live');
        const body = await response.json();
        assert.equal(response.status, 200);
        assert.equal(body.status, 'ok');
    }, downDb);
});
