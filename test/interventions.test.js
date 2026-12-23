process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { signToken } = require('../src/utils/token');

const mechanicA = { id: '11111111-1111-4111-8111-111111111111', role: 'mechanic', phone: '770000001' };
const mechanicB = { id: '22222222-2222-4222-8222-222222222222', role: 'mechanic', phone: '770000002' };
const driver = { id: '33333333-3333-4333-8333-333333333333', role: 'driver', phone: '770000003' };

function tokenFor(user) {
    return signToken({ id: user.id, role: user.role, phone: user.phone });
}

function makeDb({ intervention }) {
    const handler = async (sql, params = []) => {
        if (/^\s*SELECT 1/.test(sql)) return { rows: [{ ok: 1 }] };

        // authenticate(db) : rôle + token_version lus en base
        if (/SELECT id, role, phone,.*token_version FROM users/.test(sql)) {
            const row = [mechanicA, mechanicB, driver].find((u) => u.id === params[0]);
            return row
                ? { rows: [{ id: row.id, role: row.role, phone: row.phone, email: row.email || null, email_verified: row.email_verified !== false, token_version: 0 }] }
                : { rows: [] };
        }

        // findIntervention (WITH_NAMES ... WHERE i.id = $1)
        if (/FROM interventions i\s+JOIN users d/.test(sql) && /WHERE i.id = \$1\s+LIMIT 1/i.test(sql)) {
            return { rows: params[0] === intervention.id ? [intervention] : [] };
        }

        // update intervention status
        if (/UPDATE interventions\s+SET status = \$1/i.test(sql)) {
            intervention.status = params[0];
            return { rows: [{ id: intervention.id }] };
        }

        // increment mechanic stats on completion
        if (/UPDATE users\s+SET total_jobs = total_jobs \+ 1/i.test(sql)) {
            return { rows: [{ id: params[1] }] };
        }

        return { rows: [] };
    };

    return {
        query: handler,
        async connect() {
            return {
                async query(sql, params = []) {
                    if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(String(sql).trim())) return { rows: [] };
                    return handler(sql, params);
                },
                release() {},
            };
        },
    };
}

async function withServer(db, run) {
    const app = createApp({ db });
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

test("un mécanicien non assigné ne peut pas annuler une intervention pending d'un autre", async () => {
    const intervention = {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        driver_id: driver.id,
        driver_name: 'Driver',
        mechanic_id: null,
        mechanic_name: null,
        status: 'pending',
        panne_type: 'pneu',
        description: '',
        latitude: null,
        longitude: null,
        address: '',
        estimated_price: 5000,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
    };

    const db = makeDb({ intervention });
    await withServer(db, async (base) => {
        const response = await fetch(`${base}/api/interventions/${intervention.id}/status`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${tokenFor(mechanicB)}`,
            },
            body: JSON.stringify({ status: 'cancelled' }),
        });
        const body = await response.json();
        assert.equal(response.status, 403);
        assert.equal(body.success, false);
        assert.equal(intervention.status, 'pending');
    });
});

test('le chauffeur peut annuler sa propre intervention pending', async () => {
    const intervention = {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        driver_id: driver.id,
        driver_name: 'Driver',
        mechanic_id: null,
        mechanic_name: null,
        status: 'pending',
        panne_type: 'pneu',
        description: '',
        latitude: null,
        longitude: null,
        address: '',
        estimated_price: 5000,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
    };

    const db = makeDb({ intervention });
    await withServer(db, async (base) => {
        const response = await fetch(`${base}/api/interventions/${intervention.id}/status`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${tokenFor(driver)}`,
            },
            body: JSON.stringify({ status: 'cancelled' }),
        });
        const body = await response.json();
        assert.equal(response.status, 200);
        assert.equal(body.success, true);
        assert.equal(body.intervention.status, 'cancelled');
    });
});

test("un mécanicien assigné peut passer son intervention en en_route", async () => {
    const intervention = {
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        driver_id: driver.id,
        driver_name: 'Driver',
        mechanic_id: mechanicA.id,
        mechanic_name: 'Mech A',
        status: 'accepted',
        panne_type: 'pneu',
        description: '',
        latitude: null,
        longitude: null,
        address: '',
        estimated_price: 5000,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
    };

    const db = makeDb({ intervention });
    await withServer(db, async (base) => {
        const response = await fetch(`${base}/api/interventions/${intervention.id}/status`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${tokenFor(mechanicA)}`,
            },
            body: JSON.stringify({ status: 'en_route' }),
        });
        const body = await response.json();
        assert.equal(response.status, 200);
        assert.equal(body.success, true);
        assert.equal(body.intervention.status, 'en_route');
    });
});
