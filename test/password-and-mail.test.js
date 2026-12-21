process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key';

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

// Capture des mails sans SMTP réel : on remplace les fonctions du module
// avant de charger le contrôleur (qui les importe par destructuration).
const mailer = require('../src/utils/mailer');
const sent = [];
mailer.sendVerificationEmail = async (to, _name, token) => { sent.push({ type: 'verification', to, token }); return { sent: true }; };
mailer.sendWelcomeEmail = async (to, _name) => { sent.push({ type: 'welcome', to }); return { sent: true }; };

const authController = require('../src/controllers/auth.controller');
const usersController = require('../src/controllers/users.controller');

function fakeRes() {
    return {
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
    };
}

// Les handlers sont enveloppés par asyncHandler (Promise.resolve(...).catch(next))
// qui ne retourne pas directement la promesse : on attend soit la réponse, soit next().
function runHandler(handler, req, res) {
    return new Promise((resolve, reject) => {
        const originalJson = res.json.bind(res);
        res.json = (body) => { originalJson(body); resolve(); return res; };
        handler(req, res, reject);
    });
}

const VALID_USER = {
    id: '3e15e336-43c4-47ab-ab8c-3be9042cd48c',
    phone: '771234567',
    email: 'awa@example.com',
    name: 'Awa Ndiaye',
    role: 'driver',
    email_verified: false,
};

function registerDb(user) {
    const queries = [];
    return {
        queries,
        async query(sql, params) {
            queries.push({ sql, params });
            if (/INSERT INTO users/i.test(sql)) return { rows: [user] };
            return { rows: [] };
        },
    };
}

test('inscription : envoie un e-mail de vérification avec un token (jamais dans la réponse HTTP)', async () => {
    sent.length = 0;
    const db = registerDb(VALID_USER);
    const req = {
        body: {
            phone: '771234567',
            email: 'awa@example.com',
            name: 'Awa Ndiaye',
            password: 'motdepasse',
            role: 'driver',
            cniNumber: '1234567890123',
            profilePhoto: 'data:image/png;base64,iVBORw0KGgo=',
            cniPhoto: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        },
    };
    const res = fakeRes();

    await runHandler(authController.register(db), req, res);

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.success, true);
    assert.equal(res.body.token.includes('.'), true);
    assert.ok(!JSON.stringify(res.body).includes('verificationToken'));

    const verify = sent.find((mail) => mail.type === 'verification');
    const welcome = sent.find((mail) => mail.type === 'welcome');
    assert.ok(verify, 'e-mail de vérification envoyé');
    assert.equal(verify.to, VALID_USER.email);
    assert.equal(typeof verify.token, 'string');
    assert.ok(verify.token.length >= 20);
    assert.ok(welcome, 'e-mail de bienvenue envoyé');
    assert.equal(welcome.to, VALID_USER.email);

    // Le token est stocké haché en base, pas en clair.
    const update = db.queries.find((q) => /email_verification_token_hash/i.test(q.sql));
    assert.ok(update, 'mise à jour du token de vérification en base');
    assert.notEqual(update.params[0], verify.token);
});

test('changement de mot de passe : vérifie l’ancien, met à jour le hash et révoque les sessions', async () => {
    const oldHash = await bcrypt.hash('ancienmotdepasse', 4);
    const queries = [];
    const db = {
        async query(sql, params) {
            queries.push({ sql, params });
            if (/SELECT id, password FROM users/i.test(sql)) return { rows: [{ id: VALID_USER.id, password: oldHash }] };
            return { rows: [] };
        },
    };
    const req = {
        user: { id: VALID_USER.id },
        body: { currentPassword: 'ancienmotdepasse', newPassword: 'nouveaumotdepasse' },
    };
    const res = fakeRes();

    await runHandler(usersController.changePassword(db), req, res);

    assert.equal(res.body.success, true);
    assert.match(res.body.message, /modifié/i);

    const update = queries.find((q) => /UPDATE users/i.test(q.sql));
    assert.ok(update, 'mot de passe mis à jour');
    assert.equal(await bcrypt.compare('nouveaumotdepasse', update.params[0]), true);
    assert.ok(queries.some((q) => /UPDATE refresh_tokens SET revoked_at/i.test(q.sql)), 'sessions révoquées');
});

test('changement de mot de passe : refuse un mot de passe actuel incorrect', async () => {
    const oldHash = await bcrypt.hash('ancienmotdepasse', 4);
    const db = {
        async query(sql) {
            if (/SELECT id, password FROM users/i.test(sql)) return { rows: [{ id: VALID_USER.id, password: oldHash }] };
            return { rows: [] };
        },
    };
    const req = {
        user: { id: VALID_USER.id },
        body: { currentPassword: 'mauvaismotdepasse', newPassword: 'nouveaumotdepasse' },
    };

    await assert.rejects(
        () => runHandler(usersController.changePassword(db), req, fakeRes()),
        (error) => error.status === 401 && /actuel incorrect/i.test(error.message)
    );
});
