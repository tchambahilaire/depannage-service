process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { signToken } = require('../src/utils/token');

const caller = { id: '11111111-1111-4111-8111-111111111111', role: 'driver', phone: '770000001' };
const callee = { id: '22222222-2222-4222-8222-222222222222', role: 'mechanic', phone: '770000002' };

const callRow = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    caller_id: caller.id,
    caller_name: 'Chauffeur Test',
    callee_id: callee.id,
    callee_name: 'Mécanicien Test',
    status: 'ringing',
    started_at: new Date().toISOString(),
    answered_at: null,
    ended_at: null,
    duration_seconds: 0,
    created_at: new Date().toISOString(),
};

function tokenFor(user) {
    return signToken({ id: user.id, role: user.role, phone: user.phone });
}

function makeDb() {
    const db = {
        lastPushParams: null,
        async query(sql, params = []) {
            if (/^\s*SELECT 1/.test(sql)) return { rows: [{ ok: 1 }] };

            // authenticate(db)
            if (/SELECT id, role, phone,.*token_version FROM users/.test(sql)) {
                const row = [caller, callee].find((u) => u.id === params[0]);
                return row
                    ? { rows: [{ id: row.id, role: row.role, phone: row.phone, email: row.email || null, email_verified: row.email_verified !== false, token_version: 0 }] }
                    : { rows: [] };
            }

            // POST /api/calls : existence du destinataire
            if (/SELECT id FROM users WHERE id = \$1/.test(sql)) {
                return params[0] === callee.id ? { rows: [{ id: callee.id }] } : { rows: [] };
            }

            // GET /api/calls
            if (/FROM calls c/.test(sql)) return { rows: [callRow] };

            // POST /api/calls
            if (/INSERT INTO calls/.test(sql)) {
                return {
                    rows: [{
                        ...callRow,
                        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                        caller_id: params[0],
                        caller_name: null,
                        callee_id: params[1],
                        callee_name: null,
                        status: params[2],
                    }],
                };
            }

            // PATCH /api/calls/:id (id et utilisateur = 2 derniers paramètres)
            if (/UPDATE calls/.test(sql)) {
                const id = params[params.length - 2];
                if (id !== callRow.id) return { rows: [] };
                const allowed = ['answered', 'missed', 'rejected', 'ended', 'unavailable'];
                return {
                    rows: [{
                        ...callRow,
                        status: allowed.includes(params[0]) ? params[0] : callRow.status,
                        duration_seconds: typeof params[1] === 'number' ? params[1] : callRow.duration_seconds,
                    }],
                };
            }

            // POST /api/push/subscribe
            if (/INSERT INTO push_subscriptions/.test(sql)) {
                db.lastPushParams = params;
                return { rows: [] };
            }

            return { rows: [] };
        },
    };
    return db;
}

async function withServer(run) {
    const db = makeDb();
    const app = createApp({ db });
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    try {
        return await run(base, db);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

const authHeaders = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${tokenFor(caller)}` });

test('GET /api/config expose la config ICE publique (sans token)', async () => {
    await withServer(async (base) => {
        const response = await fetch(`${base}/api/config`);
        const body = await response.json();
        assert.equal(response.status, 200);
        assert.equal(body.success, true);
        assert.ok(Array.isArray(body.config.iceServers));
        assert.ok(body.config.iceServers[0].urls.startsWith('stun:'));
        assert.ok('vapidPublicKey' in body.config);
        assert.ok(!('vapidPrivateKey' in body.config));
    });
});

test('GET /api/calls refuse un utilisateur non connecté', async () => {
    await withServer(async (base) => {
        const response = await fetch(`${base}/api/calls`);
        assert.equal(response.status, 401);
    });
});

test('GET /api/calls liste les appels de l’utilisateur connecté', async () => {
    await withServer(async (base) => {
        const response = await fetch(`${base}/api/calls`, { headers: authHeaders() });
        const body = await response.json();
        assert.equal(response.status, 200);
        assert.equal(body.calls.length, 1);
        assert.equal(body.calls[0].calleeId, callee.id);
        assert.equal(body.calls[0].callerName, 'Chauffeur Test');
    });
});

test('POST /api/calls rejette un destinataire invalide', async () => {
    await withServer(async (base) => {
        const response = await fetch(`${base}/api/calls`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({ calleeId: 'pas-un-uuid' }),
        });
        assert.equal(response.status, 400);
    });
});

test('POST /api/calls crée un appel manqué par défaut', async () => {
    await withServer(async (base) => {
        const response = await fetch(`${base}/api/calls`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({ calleeId: callee.id }),
        });
        const body = await response.json();
        assert.equal(response.status, 201);
        assert.equal(body.call.callerId, caller.id);
        assert.equal(body.call.calleeId, callee.id);
        assert.equal(body.call.status, 'missed');
    });
});

test('PATCH /api/calls/:id rejette un statut invalide', async () => {
    await withServer(async (base) => {
        const response = await fetch(`${base}/api/calls/${callRow.id}`, {
            method: 'PATCH',
            headers: authHeaders(),
            body: JSON.stringify({ status: 'bidon' }),
        });
        assert.equal(response.status, 400);
    });
});

test('PATCH /api/calls/:id met à jour statut et durée', async () => {
    await withServer(async (base) => {
        const response = await fetch(`${base}/api/calls/${callRow.id}`, {
            method: 'PATCH',
            headers: authHeaders(),
            body: JSON.stringify({ status: 'answered', durationSeconds: 42 }),
        });
        const body = await response.json();
        assert.equal(response.status, 200);
        assert.equal(body.call.status, 'answered');
        assert.equal(body.call.durationSeconds, 42);
    });
});

test('PATCH /api/calls/:id renvoie 404 pour un appel inconnu', async () => {
    await withServer(async (base) => {
        const response = await fetch(`${base}/api/calls/99999999-9999-4999-8999-999999999999`, {
            method: 'PATCH',
            headers: authHeaders(),
            body: JSON.stringify({ status: 'ended' }),
        });
        assert.equal(response.status, 404);
    });
});

test('POST /api/push/subscribe refuse un utilisateur non connecté', async () => {
    await withServer(async (base) => {
        const response = await fetch(`${base}/api/push/subscribe`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: 'https://push.example/x', keys: { p256dh: 'k', auth: 'a' } }),
        });
        assert.equal(response.status, 401);
    });
});

test('POST /api/push/subscribe rejette une souscription incomplète', async () => {
    await withServer(async (base) => {
        const response = await fetch(`${base}/api/push/subscribe`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({ endpoint: 'https://push.example/x' }),
        });
        assert.equal(response.status, 400);
    });
});

test('POST /api/push/subscribe enregistre la souscription', async () => {
    await withServer(async (base, db) => {
        const response = await fetch(`${base}/api/push/subscribe`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({ endpoint: 'https://push.example/x', keys: { p256dh: 'B' + 'a'.repeat(86), auth: 'a'.repeat(22) } }),
        });
        const body = await response.json();
        assert.equal(response.status, 200);
        assert.equal(body.success, true);
        assert.deepEqual(db.lastPushParams, [caller.id, 'https://push.example/x', 'B' + 'a'.repeat(86), 'a'.repeat(22)]);
    });
});
