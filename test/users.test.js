process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { signToken } = require('../src/utils/token');

const driver = {
    id: '3e15e336-43c4-47ab-ab8c-3be9042cd48c',
    phone: '771234567',
    name: 'Awa Ndiaye',
    role: 'driver',
    workshop_name: null,
    base_price: 0,
    neighborhood: 'Dakar',
    verified: true,
    rating: 5,
    is_available: true,
    latitude: null,
    longitude: null,
    last_location_at: null,
    total_jobs: 0,
    total_money: 0,
    token_version: 0,
    created_at: new Date().toISOString(),
};

const admin = {
    ...driver,
    id: '55555555-5555-4555-8555-555555555555',
    phone: '772222222',
    name: 'Admin Test',
    role: 'admin',
};

const mechanic = {
    ...driver,
    id: '9b30e8d8-3a47-4d60-a1e5-7271bb3a9e02',
    phone: '770000000',
    email: 'mecano@test.sn',
    name: 'Mécanicien Test',
    role: 'mechanic',
    workshop_name: 'Garage Test',
    base_price: 5000,
    verified: false,
};

const fakeDb = {
    async query(sql, params = []) {
        if (/SELECT id, role, phone,.*token_version FROM users/.test(sql)) {
            const row = [driver, mechanic, admin].find((u) => u.id === params[0]);
            return row
                ? { rows: [{ id: row.id, role: row.role, phone: row.phone, email: row.email || null, email_verified: row.email_verified !== false, token_version: Number(row.token_version || 0) }] }
                : { rows: [] };
        }

        if (/UPDATE users\s+SET latitude = \$1/.test(sql)) {
            const row = params[2] === driver.id ? driver : null;
            if (!row) return { rows: [] };
            return {
                rows: [{
                    ...row,
                    latitude: Number(params[0]),
                    longitude: Number(params[1]),
                    last_location_at: new Date().toISOString(),
                }],
            };
        }

        if (/SELECT id, email, name, verified FROM users/.test(sql)) {
            const row = params[0] === mechanic.id ? mechanic : null;
            if (!row) return { rows: [] };
            return { rows: [{ id: row.id, email: row.email || null, name: row.name, verified: row.verified }] };
        }

        if (/UPDATE users\s+SET verified = \$1/.test(sql)) {
            const id = params[2] ?? params[1];
            const row = id === mechanic.id && mechanic.role === 'mechanic' ? mechanic : null;
            if (!row) return { rows: [] };
            return { rows: [{ ...row, verified: params[0] === true, verification_note: params[2] !== undefined ? (params[1] || null) : null }] };
        }

        return { rows: [] };
    },
};

const driverToken = signToken(driver);
const adminToken = signToken(admin);
const mechanicToken = signToken(mechanic);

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

function auth(token) {
    return {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
    };
}

test('PATCH /api/users/me/location enregistre la position du mécanicien', async () => {
    await withServer(async (base) => {
        const response = await fetch(base + '/api/users/me/location', {
            method: 'PATCH',
            headers: auth(driverToken),
            body: JSON.stringify({ latitude: 14.6928, longitude: -17.4467 }),
        });
        const body = await response.json();

        assert.equal(response.status, 200);
        assert.equal(body.success, true);
        assert.equal(body.user.latitude, 14.6928);
        assert.equal(body.user.longitude, -17.4467);
    });
});

test('PATCH /api/users/me/location refuse des coordonnées invalides', async () => {
    await withServer(async (base) => {
        const response = await fetch(base + '/api/users/me/location', {
            method: 'PATCH',
            headers: auth(driverToken),
            body: JSON.stringify({ latitude: 200, longitude: -17.4467 }),
        });
        const body = await response.json();

        assert.equal(response.status, 400);
        assert.equal(body.success, false);
        assert.match(body.message, /latitude/i);
    });
});

test('PATCH /api/users/:id/verification est réservé à l’admin', async () => {
    await withServer(async (base) => {
        const response = await fetch(base + '/api/users/' + mechanic.id + '/verification', {
            method: 'PATCH',
            headers: auth(driverToken),
            body: JSON.stringify({ verified: true }),
        });
        assert.equal(response.status, 403);
    });
});

test('PATCH /api/users/:id/verification valide un mécanicien', async () => {
    await withServer(async (base) => {
        const response = await fetch(base + '/api/users/' + mechanic.id + '/verification', {
            method: 'PATCH',
            headers: auth(adminToken),
            body: JSON.stringify({ verified: true }),
        });
        const body = await response.json();

        assert.equal(response.status, 200);
        assert.equal(body.success, true);
        assert.equal(body.user.verified, true);
        assert.equal(body.user.role, 'mechanic');
    });
});

test('un mécanicien non vérifié ne peut pas accepter une intervention', async () => {
    await withServer(async (base) => {
        const response = await fetch(base + '/api/interventions/' + driver.id + '/accept', {
            method: 'POST',
            headers: auth(mechanicToken),
        });
        const body = await response.json();

        assert.equal(response.status, 403);
        assert.match(body.message, /valid[ée]/i);
    });
});
