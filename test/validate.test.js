process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    validateRegister,
    validateLogin,
    validateLocation,
    validateReview,
    validateIntervention,
    validateChangePassword,
    validateDeleteAccount,
} = require('../src/utils/validate');

test('validateRegister normalise le téléphone et applique les valeurs par défaut', () => {
    const data = validateRegister({
        phone: '77 123 45 67',
        email: 'awa@example.com',
        name: 'Awa Ndiaye',
        password: 'Motdepasse1',
        role: 'mechanic',
        cniNumber: '1234567890123',
        profilePhoto: 'data:image/png;base64,iVBORw0KGgo=',
        cniPhoto: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        termsAccepted: true,
    });

    assert.equal(data.phone, '771234567');
    assert.equal(data.email, 'awa@example.com');
    assert.equal(data.basePrice, 5000);
    assert.equal(data.role, 'mechanic');
    assert.equal(data.cniNumber, '1234567890123');
});

test('validateRegister exige CNI et photos pour chauffeur/mécanicien', () => {
    assert.throws(
        () => validateRegister({ phone: '771234567', email: 'awa@example.com', name: 'Awa', password: 'Motdepasse1' }),
        /CNI/
    );
    assert.throws(
        () => validateRegister({
            phone: '771234567', email: 'awa@example.com', name: 'Awa', password: 'Motdepasse1',
            cniNumber: '1234567890123', cniPhoto: 'data:image/png;base64,iVBORw0KGgo=',
        }),
        /photo de profil/i
    );
});

test('validateRegister refuse un mot de passe trop court', () => {
    assert.throws(
        () => validateRegister({ phone: '771234567', email: 'awa@example.com', name: 'Awa', password: '1234' }),
        /au moins 8/
    );
});

test('validateRegister refuse un téléphone invalide', () => {
    assert.throws(
        () => validateRegister({ phone: 'abc', name: 'Awa', password: 'Motdepasse1' }),
        /téléphone invalide/i
    );
});

test('validateLogin nettoie le numéro', () => {
    const data = validateLogin({ phone: '+237 6 99 12 34 56', password: 'x' });
    assert.equal(data.identifier, '699123456');
    assert.equal(data.identifierType, 'phone');
});

test('validateIntervention valide les coordonnées', () => {
    assert.throws(
        () => validateIntervention({ panneType: 'batterie', latitude: 120, longitude: 0 }),
        /latitude invalide/i
    );

    const data = validateIntervention({ panneType: 'batterie', latitude: 14.7, longitude: -17.4 });
    assert.equal(data.panneType, 'batterie');
    assert.equal(data.latitude, 14.7);
});

test('validateReview impose une note entre 1 et 5', () => {
    const uuid = '3e15e336-43c4-47ab-ab8c-3be9042cd48c';
    assert.throws(() => validateReview({ mechanicId: uuid, rating: 8 }), /note/i);
    const data = validateReview({ mechanicId: uuid, rating: 4, comment: 'Très bien' });
    assert.equal(data.rating, 4);
});

test('validateLocation exige des coordonnées valides', () => {
    assert.throws(() => validateLocation({}), /latitude et la longitude/i);
    assert.throws(() => validateLocation({ latitude: 14.7, longitude: 200 }), /longitude/i);
    assert.throws(() => validateLocation({ latitude: 'nord', longitude: -17.4 }), /latitude/i);

    const data = validateLocation({ latitude: '14.6928', longitude: '-17.4467' });
    assert.equal(data.latitude, 14.6928);
    assert.equal(data.longitude, -17.4467);
});

test('validateChangePassword exige un nouveau mot de passe d\'au moins 8 caractères', () => {
    assert.throws(
        () => validateChangePassword({ currentPassword: 'Ancienmot1', newPassword: 'court' }),
        /au moins 8/
    );
    const data = validateChangePassword({ currentPassword: 'Ancienmot1', newPassword: 'Nouveaumot2' });
    assert.equal(data.newPassword, 'Nouveaumot2');
});

test('validateDeleteAccount exige le mot de passe', () => {
    assert.throws(() => validateDeleteAccount({}), /requis/);
    const data = validateDeleteAccount({ password: 'monmotdepasse' });
    assert.equal(data.password, 'monmotdepasse');
});
