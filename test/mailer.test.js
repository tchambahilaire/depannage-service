process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');

// Sans SMTP configuré, les envois doivent échouer proprement (best-effort)
// et ne jamais lever d'exception.
delete process.env.SMTP_HOST;
delete process.env.SMTP_USER;
delete process.env.SMTP_PASS;

const {
    sendInterventionNotificationEmail,
    sendMechanicValidationEmail,
} = require('../src/utils/mailer');

test('sendInterventionNotificationEmail sans SMTP renvoie smtp_not_configured', async () => {
    const result = await sendInterventionNotificationEmail('chauffeur@example.com', 'Awa', {
        event: 'created',
        panneType: 'batterie',
        address: 'Dakar',
        estimatedPrice: 5000,
        createdAt: new Date().toISOString(),
    });
    assert.deepEqual(result, { sent: false, reason: 'smtp_not_configured' });
});

test('sendMechanicValidationEmail sans SMTP renvoie smtp_not_configured', async () => {
    const validated = await sendMechanicValidationEmail('mecano@example.com', 'Moussa', true);
    assert.deepEqual(validated, { sent: false, reason: 'smtp_not_configured' });

    const revoked = await sendMechanicValidationEmail('mecano@example.com', 'Moussa', false);
    assert.deepEqual(revoked, { sent: false, reason: 'smtp_not_configured' });
});
