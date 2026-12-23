process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { createApp } = require('../src/app');
const { signToken } = require('../src/utils/token');

const driver = { id: 'd0000000-0000-4000-8000-000000000001', role: 'driver', phone: '770000001' };
const mechanic = { id: 'm0000000-0000-4000-8000-000000000002', role: 'mechanic', phone: '770000002' };
const otherDriver = { id: 'd0000000-0000-4000-8000-000000000003', role: 'driver', phone: '770000003' };
const admin = { id: 'a0000000-0000-4000-8000-000000000004', role: 'admin', phone: '770000004' };

function tokenFor(user) {
    return signToken({ id: user.id, role: user.role, phone: user.phone });
}

function headers(user, extra = {}) {
    return {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenFor(user)}`,
        ...extra,
    };
}

function makeIntervention(overrides = {}) {
    return {
        id: 'i0000000-0000-4000-8000-000000000001',
        driver_id: driver.id,
        driver_name: 'Driver',
        driver_phone: driver.phone,
        driver_email: 'driver@example.test',
        mechanic_id: mechanic.id,
        mechanic_name: 'Mechanic',
        mechanic_phone: mechanic.phone,
        mechanic_email: 'mechanic@example.test',
        status: 'accepted',
        panne_type: 'batterie',
        description: 'Ne démarre plus',
        latitude: 3.85,
        longitude: 11.52,
        address: 'Yaoundé',
        estimated_price: 5000,
        final_price: null,
        quoted_price: 5000,
        quote_note: '',
        quote_status: 'proposed',
        quoted_at: new Date().toISOString(),
        quoted_by: mechanic.id,
        payment_status: 'unpaid',
        accepted_at: new Date().toISOString(),
        en_route_at: null,
        completed_at: null,
        cancelled_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...overrides,
    };
}

function makeMechanicRow(id, name, latitude, longitude, basePrice, rating) {
    return {
        id,
        name,
        phone: '770000009',
        workshop_name: `Atelier ${name}`,
        base_price: basePrice,
        neighborhood: 'Centre',
        rating,
        total_jobs: 3,
        is_available: true,
        verified: true,
        latitude,
        longitude,
        last_location_at: null,
        last_seen_at: null,
        review_count: 4,
        active_jobs: 1,
    };
}

function makeDb(state) {
    async function query(sql, params = []) {
        const s = String(sql).replace(/\s+/g, ' ').trim();
        if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(s)) return { rows: [] };

        if (/^SELECT id, role, phone,.*token_version FROM users/.test(s)) {
            const user = state.users[params[0]];
            return { rows: user ? [{ id: user.id, role: user.role, phone: user.phone, email: user.email || null, email_verified: user.email_verified !== false, token_version: 0 }] : [] };
        }
        if (/^SELECT i\.\*, d\.name .* FROM interventions i JOIN users d/.test(s) && /WHERE i\.id = \$1 LIMIT 1/.test(s)) {
            const row = state.interventions.find((item) => item.id === params[0]);
            return { rows: row ? [row] : [] };
        }
        if (/FROM interventions i JOIN users d/.test(s) && /ORDER BY i.created_at DESC/.test(s)) {
            return { rows: state.interventions };
        }
        if (/^SELECT u\.id, u\.name, u\.phone, u\.workshop_name/.test(s)) {
            return { rows: state.mechanics };
        }
        if (/^SELECT id, verified, is_available, base_price/.test(s)
            || /^SELECT verified, is_available FROM users/.test(s)) {
            const user = state.users[params[0]];
            return { rows: user ? [user] : [] };
        }

        if (/^INSERT INTO interventions/.test(s)) {
            const [id, driverId, mechanicId, panneType, description, latitude, longitude, address, estimatedPrice, quotedPrice, quoteStatus] = params;
            const row = makeIntervention({
                id, driver_id: driverId, mechanic_id: mechanicId, panne_type: panneType,
                description, latitude, longitude, address, estimated_price: estimatedPrice,
                quoted_price: quotedPrice, quote_status: quoteStatus, quote_note: '',
                quoted_at: null, quoted_by: null, payment_status: 'unpaid',
                accepted_at: null, en_route_at: null, completed_at: null, cancelled_at: null,
                created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
            });
            state.interventions.push(row);
            return { rows: [row] };
        }
        if (/^UPDATE interventions SET mechanic_id = \$1, status = 'accepted'/.test(s)) {
            const row = state.interventions.find((item) => item.id === params[1]);
            if (!row) return { rows: [] };
            row.mechanic_id = params[0];
            row.status = 'accepted';
            row.accepted_at = row.accepted_at || new Date().toISOString();
            return { rows: [{ id: row.id }] };
        }
        if (/^UPDATE interventions SET status = \$1,/.test(s)) {
            const row = state.interventions.find((item) => item.id === params[1]);
            if (!row || row.status !== params[3]) return { rows: [] };
            row.status = params[0];
            if (params[0] === 'completed' && params[2] != null) row.final_price = params[2];
            const columns = { accepted: 'accepted_at', en_route: 'en_route_at', completed: 'completed_at', cancelled: 'cancelled_at' };
            if (columns[params[0]]) row[columns[params[0]]] = new Date().toISOString();
            return { rows: [{ id: row.id }] };
        }
        if (/^UPDATE interventions SET quoted_price = \$1/.test(s)) {
            const row = state.interventions.find((item) => item.id === params[3]);
            if (!row) return { rows: [] };
            row.quoted_price = params[0];
            row.quote_note = params[1];
            row.quoted_by = params[2];
            row.quote_status = 'proposed';
            row.quoted_at = new Date().toISOString();
            return { rows: [{ id: row.id }] };
        }
        if (/^UPDATE interventions SET quote_status = \$1/.test(s)) {
            const row = state.interventions.find((item) => item.id === params[1]);
            if (!row || row.quote_status !== 'proposed') return { rows: [] };
            row.quote_status = params[0];
            if (params[0] === 'accepted') row.estimated_price = row.quoted_price;
            return { rows: [{ id: row.id }] };
        }
        if (/^UPDATE interventions SET payment_status = 'pending'/.test(s)) {
            const row = state.interventions.find((item) => item.id === params[0]);
            if (row) row.payment_status = 'pending';
            return { rows: [{ id: params[0] }] };
        }
        if (/^UPDATE interventions SET payment_status = \$1/.test(s)) {
            const row = state.interventions.find((item) => item.id === params[1]);
            if (row) row.payment_status = params[0];
            return { rows: [{ id: params[1] }] };
        }
        if (/^UPDATE interventions SET payment_status = 'paid'/.test(s)) {
            const row = state.interventions.find((item) => item.id === params[0]);
            if (row) row.payment_status = 'paid';
            return { rows: [{ id: params[0] }] };
        }
        if (/^UPDATE users SET total_jobs/.test(s)) return { rows: [{ id: params[1] }] };

        if (/^INSERT INTO payments/.test(s)) {
            const [id, interventionId, userId, provider, amount, currency, reference, idempotencyKey] = params;
            const row = {
                id, intervention_id: interventionId, user_id: userId, provider, amount, currency,
                status: 'pending', reference, idempotency_key: idempotencyKey,
                checkout_url: null, created_at: new Date().toISOString(), updated_at: null, paid_at: null,
            };
            state.payments.push(row);
            return { rows: [row] };
        }
        if (/^UPDATE payments SET status = \$1/.test(s)) {
            const row = state.payments.find((item) => item.reference === params[2]);
            if (!row) return { rows: [] };
            row.status = params[0];
            if (params[0] === 'paid') row.paid_at = new Date().toISOString();
            return { rows: [{ id: row.id, intervention_id: row.intervention_id, user_id: row.user_id, amount: row.amount, status: row.status }] };
        }
        if (/^UPDATE payments SET status = 'paid'/.test(s)) {
            const row = state.payments.find((item) => item.id === params[0]);
            if (!row || !['pending', 'failed'].includes(row.status)) return { rows: [] };
            row.status = 'paid';
            return { rows: [{ id: row.id, intervention_id: row.intervention_id, user_id: row.user_id, amount: row.amount, status: 'paid' }] };
        }
        if (/FROM payments WHERE intervention_id = \$1/.test(s)) {
            return { rows: state.payments.filter((item) => item.intervention_id === params[0]) };
        }

        if (/^SELECT response_status, response_body FROM idempotency_keys/.test(s)) {
            const row = state.idempotency.find((item) => item.user_id === params[0] && item.key === params[1] && item.route === params[2]);
            return { rows: row ? [{ response_status: row.status, response_body: JSON.parse(row.body) }] : [] };
        }
        if (/^INSERT INTO idempotency_keys/.test(s)) {
            state.idempotency.push({ user_id: params[1], key: params[2], route: params[3], status: params[4], body: params[5] });
            return { rows: [] };
        }
        if (/^INSERT INTO notifications/.test(s)) {
            state.notifications.push({ user_id: params[1], title: params[3] });
            return { rows: [] };
        }
        if (/^INSERT INTO audit_logs/.test(s)) {
            state.audit.push({ action: params[2], entity_id: params[4] });
            return { rows: [] };
        }
        if (/^INSERT INTO intervention_media/.test(s)) {
            const row = {
                id: params[0], intervention_id: params[1], uploaded_by: params[2], kind: params[3],
                data_url: params[4], storage_url: params[5], mime_type: params[6], size_bytes: params[7],
                created_at: new Date().toISOString(),
            };
            state.media.push(row);
            return { rows: [row] };
        }
        if (/FROM intervention_media WHERE intervention_id = \$1/.test(s)) {
            return {
                rows: state.media
                    .filter((item) => item.intervention_id === params[0])
                    .map((item) => ({
                        id: item.id,
                        interventionId: item.intervention_id,
                        uploadedBy: item.uploaded_by,
                        kind: item.kind,
                        dataUrl: item.data_url,
                        storageUrl: item.storage_url,
                        mimeType: item.mime_type,
                        sizeBytes: item.size_bytes,
                        createdAt: item.created_at,
                    })),
            };
        }
        if (/FROM push_subscriptions/.test(s)) return { rows: [] };

        return { rows: [] };
    }

    return {
        query,
        async connect() {
            return { query, release() {} };
        },
    };
}

function makeState() {
    return {
        users: Object.fromEntries([driver, mechanic, otherDriver, admin].map((u) => [u.id, { ...u, verified: true, is_available: true }])),
        interventions: [makeIntervention()],
        mechanics: [
            makeMechanicRow(mechanic.id, 'Mechanic', 3.9, 11.5, 7000, 4.8),
            makeMechanicRow('m0000000-0000-4000-8000-000000000005', 'Loin', 4.5, 12.1, 5000, 5),
        ],
        payments: [],
        idempotency: [],
        notifications: [],
        audit: [],
        media: [],
    };
}

async function withServer(db, run) {
    const server = createApp({ db }).listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();
    try {
        await run(`http://127.0.0.1:${port}`);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

async function request(base, path, { method = 'GET', user, body, extraHeaders = {} } = {}) {
    const response = await fetch(`${base}${path}`, {
        method,
        headers: headers(user || driver, extraHeaders),
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
}

test('devis : proposition, acceptation et idempotence', async () => {
    const state = makeState();
    await withServer(makeDb(state), async (base) => {
        const id = state.interventions[0].id;
        const key = { 'Idempotency-Key': 'quote-1' };

        const proposed = await request(base, `/api/interventions/${id}/quote`, {
            method: 'POST', user: mechanic, body: { quotedPrice: 15000, note: 'Batterie neuve' }, extraHeaders: key,
        });
        assert.equal(proposed.status, 200);
        assert.equal(proposed.body.intervention.quoteStatus, 'proposed');
        assert.equal(proposed.body.intervention.quotedPrice, 15000);

        const replay = await request(base, `/api/interventions/${id}/quote`, {
            method: 'POST', user: mechanic, body: { quotedPrice: 15000, note: 'Batterie neuve' }, extraHeaders: key,
        });
        assert.deepEqual(replay.body, proposed.body);
        assert.equal(state.audit.filter((a) => a.action === 'intervention.quote.propose').length, 1);

        const forbidden = await request(base, `/api/interventions/${id}/quote/decision`, {
            method: 'POST', user: otherDriver, body: { action: 'accept' },
        });
        assert.equal(forbidden.status, 403);

        const decided = await request(base, `/api/interventions/${id}/quote/decision`, {
            method: 'POST', user: driver, body: { action: 'accept' },
        });
        assert.equal(decided.status, 200);
        assert.equal(decided.body.intervention.quoteStatus, 'accepted');
        assert.equal(decided.body.intervention.estimatedPrice, 15000);

        // Alias front `/quote/respond` : le devis déjà traité doit être refusé.
        const twice = await request(base, `/api/interventions/${id}/quote/respond`, {
            method: 'POST', user: driver, body: { action: 'decline' },
        });
        assert.equal(twice.status, 409);
    });
});

test('dispatch et timeline', async () => {
    const state = makeState();
    state.interventions[0].en_route_at = new Date().toISOString();
    await withServer(makeDb(state), async (base) => {
        const id = state.interventions[0].id;

        const timeline = await request(base, `/api/interventions/${id}/timeline`, { user: driver });
        assert.equal(timeline.status, 200);
        assert.deepEqual(timeline.body.timeline.map((e) => e.type), ['created', 'quoted', 'accepted', 'en_route']);

        const candidates = await request(base, `/api/interventions/${id}/candidates?limit=2`, { user: driver });
        assert.equal(candidates.status, 200);
        assert.equal(candidates.body.candidates.length, 2);
        assert.equal(candidates.body.candidates[0].name, 'Mechanic');
        assert.ok(candidates.body.candidates[0].etaMinutes >= 1);
        assert.ok(candidates.body.candidates[0].score > 0);

        const denied = await request(base, `/api/interventions/${id}/candidates`, { user: mechanic });
        assert.equal(denied.status, 403);
    });
});

test('paiements : intent, webhook signé et confirmation manuelle', async () => {
    const state = makeState();
    await withServer(makeDb(state), async (base) => {
        const id = state.interventions[0].id;
        const key = { 'Idempotency-Key': 'payment-1' };

        const created = await request(base, `/api/interventions/${id}/payments`, {
            method: 'POST', user: driver, body: { amount: 15000, phone: '770000001' }, extraHeaders: key,
        });
        assert.equal(created.status, 201);
        assert.equal(created.body.payment.status, 'pending');
        const paymentId = created.body.payment.id;
        const reference = created.body.payment.reference;

        const replay = await request(base, `/api/interventions/${id}/payments`, {
            method: 'POST', user: driver, body: { amount: 15000 }, extraHeaders: key,
        });
        assert.equal(replay.body.payment.id, paymentId);
        assert.equal(state.payments.length, 1);

        const payload = JSON.stringify({ reference, event: 'payment.succeeded' });
        const signature = crypto.createHmac('sha256', 'test-webhook-secret').update(payload).digest('hex');
        const bad = await fetch(`${base}/api/payments/webhook`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Payment-Signature': 'bad' },
            body: payload,
        });
        assert.equal(bad.status, 401);

        const good = await fetch(`${base}/api/payments/webhook`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Payment-Signature': `sha256=${signature}` },
            body: payload,
        });
        assert.equal(good.status, 200);
        assert.equal((await good.json()).received, true);
        assert.equal(state.interventions[0].payment_status, 'paid');

        const listed = await request(base, `/api/interventions/${id}/payments`, { user: driver });
        assert.equal(listed.body.payments[0].status, 'paid');

        state.payments.push({
            id: 'c0000000-0000-4000-8000-000000000009', intervention_id: id, user_id: driver.id,
            provider: 'manual', amount: 2000, currency: 'XAF', status: 'pending',
            reference: 'PAY-MANUAL', created_at: new Date().toISOString(), paid_at: null,
        });
        const confirmed = await request(base, '/api/payments/c0000000-0000-4000-8000-000000000009/confirm', {
            method: 'POST', user: admin,
        });
        assert.equal(confirmed.status, 200);
        assert.equal(confirmed.body.payment.status, 'paid');
    });
});

test('médias : stockage objet et validation', async () => {
    const state = makeState();
    await withServer(makeDb(state), async (base) => {
        const id = state.interventions[0].id;

        const invalid = await request(base, `/api/interventions/${id}/media`, {
            method: 'POST', user: driver, body: { kind: 'before', dataUrl: 'http://example.test/a.jpg' },
        });
        assert.equal(invalid.status, 400);

        const uploaded = await request(base, `/api/interventions/${id}/media`, {
            method: 'POST',
            user: mechanic,
            body: { kind: 'after', storageUrl: 'https://cdn.example.test/repair.jpg', mimeType: 'image/jpeg', sizeBytes: 1234 },
        });
        assert.equal(uploaded.status, 201);
        assert.equal(uploaded.body.media.storage_url, 'https://cdn.example.test/repair.jpg');

        const listed = await request(base, `/api/interventions/${id}/media`, { user: driver });
        assert.equal(listed.body.media.length, 1);
        assert.equal(listed.body.media[0].storageUrl, 'https://cdn.example.test/repair.jpg');
    });
});

test('bases géo et sérialisation des nouveaux champs', async () => {
    const { haversineKm, estimateEtaMinutes, estimatePrice } = require('../src/utils/geo');
    assert.equal(haversineKm(3.85, 11.52, 3.85, 11.52), 0);
    assert.equal(estimateEtaMinutes(25), 60);
    assert.ok(estimatePrice({ basePrice: 5000, distanceKm: 10, panneType: 'remorquage' }) > 5000);

    const { mapIntervention } = require('../src/utils/serializers');
    const mapped = mapIntervention(makeIntervention());
    assert.equal(mapped.quoteStatus, 'proposed');
    assert.equal(mapped.paymentStatus, 'unpaid');
    assert.equal(typeof mapped.acceptedAt, 'string');
});
