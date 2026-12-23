process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key';

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { createApp } = require('../src/app');

const userRow = {
    id: '3e15e336-43c4-47ab-ab8c-3be9042cd48c',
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
    total_jobs: 0,
    total_money: 0,
    token_version: 0,
    created_at: new Date().toISOString(),
};

const fakeDb = {
    async query(sql, params = []) {
        if (/^\s*SELECT 1/.test(sql)) return { rows: [{ ok: 1 }] };
        if (/SELECT id, role, phone,.*token_version FROM users/.test(sql)) {
            return params[0] === userRow.id
                ? { rows: [{ id: userRow.id, role: userRow.role, phone: userRow.phone, email: userRow.email || null, email_verified: userRow.email_verified !== false, token_version: 0 }] }
                : { rows: [] };
        }
        if (/FROM users WHERE phone = \$1/.test(sql)) {
            return { rows: params[0] === userRow.phone ? [userRow] : [] };
        }
        return { rows: [] };
    },
};

async function withServer(run) {
    const app = createApp({ db: fakeDb });
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    try {
        return await run(base);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

test('GET /api/health répond ok', async () => {
    await withServer(async (base) => {
        const response = await fetch(base + '/api/health');
        const body = await response.json();
        assert.equal(response.status, 200);
        assert.equal(body.status, 'ok');
    });
});

test('POST /api/auth/register valide les entrées avant la base', async () => {
    await withServer(async (base) => {
        const response = await fetch(base + '/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone: '1', name: 'A', password: 'x' }),
        });
        const body = await response.json();
        assert.equal(response.status, 400);
        assert.equal(body.success, false);
    });
});

test('POST /api/auth/login renvoie un token pour de bons identifiants', async () => {
    await withServer(async (base) => {
        const response = await fetch(base + '/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone: '771234567', password: '1234' }),
        });
        const body = await response.json();
        assert.equal(response.status, 200);
        assert.ok(body.token);
        assert.equal(body.user.role, 'driver');
    });
});

test('POST /api/auth/login refuse un mauvais mot de passe', async () => {
    await withServer(async (base) => {
        const response = await fetch(base + '/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone: '771234567', password: 'mauvais' }),
        });
        assert.equal(response.status, 401);
    });
});

test('une route API inconnue renvoie un 404 JSON', async () => {
    await withServer(async (base) => {
        const response = await fetch(base + '/api/inconnue');
        const body = await response.json();
        assert.equal(response.status, 404);
        assert.equal(body.success, false);
    });
});
