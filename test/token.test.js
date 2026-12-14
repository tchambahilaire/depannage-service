process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key';

const test = require('node:test');
const assert = require('node:assert/strict');

const { signToken, verifyToken } = require('../src/utils/token');

test('signToken / verifyToken conservent le payload', () => {
    const user = { id: '3e15e336-43c4-47ab-ab8c-3be9042cd48c', role: 'driver', phone: '771234567' };
    const token = signToken(user);
    const payload = verifyToken(token);

    assert.equal(payload.sub, user.id);
    assert.equal(payload.role, 'driver');
    assert.equal(payload.phone, '771234567');
});

test('verifyToken refuse un token falsifié', () => {
    const token = signToken({ id: 'x', role: 'driver', phone: '771234567' });
    assert.throws(() => verifyToken(token + 'x'));
});
