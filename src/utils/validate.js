const HttpError = require('./http-error');

const ROLES = ['driver', 'mechanic', 'admin'];
const STATUSES = ['pending', 'accepted', 'en_route', 'completed', 'cancelled'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(message) {
    throw new HttpError(400, message);
}

function isUuid(value) {
    return typeof value === 'string' && UUID_RE.test(value);
}

function requireUuid(value, field) {
    if (!isUuid(value)) fail(`${field} invalide.`);
    return value;
}

function optionalUuid(value, field) {
    if (value === undefined || value === null || value === '') return null;
    return requireUuid(value, field);
}

function requireString(value, field, { min = 1, max = 255 } = {}) {
    if (typeof value !== 'string') fail(`${field} est requis.`);
    const trimmed = value.trim();
    if (trimmed.length < min) fail(`${field} doit contenir au moins ${min} caractère(s).`);
    if (trimmed.length > max) fail(`${field} ne doit pas dépasser ${max} caractères.`);
    return trimmed;
}

function optionalString(value, field, max = 255) {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string') fail(`${field} est invalide.`);
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (trimmed.length > max) fail(`${field} ne doit pas dépasser ${max} caractères.`);
    return trimmed;
}

function normalizePhone(value) {
    if (typeof value !== 'string') fail('Numéro de téléphone invalide.');

    const digits = value.replace(/\D/g, '');

    // Supprime l'indicatif Cameroun (+237) lorsqu'il est présent.
    let normalized = digits;
    if (digits.startsWith('237') && digits.length > 9) {
        normalized = digits.slice(3);
    }

    if (normalized.length < 8 || normalized.length > 15) {
        fail('Numéro de téléphone invalide (8 à 15 chiffres).');
    }

    return normalized;
}

function normalizeEmail(value) {
    if (typeof value !== 'string') fail("L'adresse e-mail est invalide.");
    const email = value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
        fail("L'adresse e-mail est invalide.");
    }
    return email;
}

function optionalEmail(value) {
    if (value === undefined || value === null || value === '') return null;
    return normalizeEmail(value);
}

function normalizePhoto(value, field, { required = false } = {}) {
    if (value === undefined || value === null || value === '') {
        if (required) fail(`${field} est requise.`);
        return null;
    }
    if (typeof value !== 'string') fail(`${field} est invalide.`);
    const photo = value.trim();
    const isDataUrl = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+$/.test(photo);
    const isHttpUrl = /^https?:\/\/[^\s]+$/i.test(photo) && photo.length <= 2000;
    const isLocalUpload = /^\/uploads\/[a-zA-Z0-9._-]+$/.test(photo);
    if (!isDataUrl && !isHttpUrl && !isLocalUpload) fail(`${field} doit être une image (JPEG, PNG, WEBP ou GIF).`);
    if (photo.length > 5 * 1024 * 1024) fail(`${field} ne doit pas dépasser 5 Mo.`);
    return photo;
}

function optionalNumber(value, field, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
    if (value === undefined || value === null || value === '') return null;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
        fail(`${field} invalide.`);
    }
    return parsed;
}

function validatePassword(value, field = 'Le mot de passe') {
    const password = requireString(value, field, { min: 8, max: 72 });
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        fail(`${field} doit contenir au moins 8 caractères, dont une lettre et un chiffre.`);
    }
    return password;
}

function validateRegister(body = {}) {
    const phone = normalizePhone(body.phone);
    if (!body.email || (typeof body.email === 'string' && !body.email.trim())) {
        fail("L'adresse e-mail est requise.");
    }
    const email = normalizeEmail(body.email);
    const name = requireString(body.name, 'Le nom', { min: 2, max: 120 });
    const password = validatePassword(body.password, 'Le mot de passe');
    const role = body.role || 'driver';
    if (!['driver', 'mechanic'].includes(role)) fail('Le rôle doit être driver ou mechanic.');

    // Identité obligatoire pour les chauffeurs et mécaniciens.
    const cniNumber = requireString(body.cniNumber, 'Le numéro CNI', { min: 5, max: 40 });
    const profilePhoto = normalizePhoto(body.profilePhoto, 'La photo de profil (photo claire de vous)', { required: true });
    const cniPhoto = normalizePhoto(body.cniPhoto, 'La photo de la CNI', { required: false });
    if (body.termsAccepted !== true) {
        fail("Vous devez accepter les Conditions d'utilisation et la Politique de confidentialité.");
    }

    return {
        phone,
        email,
        name,
        password,
        role,
        workshopName: optionalString(body.workshopName, "Le nom de l'atelier", 120),
        neighborhood: optionalString(body.neighborhood, 'Le quartier', 120),
        cniNumber,
        profilePhoto,
        cniPhoto,
        termsAccepted: true,
        basePrice: optionalNumber(body.basePrice, 'Le prix de base', { min: 0, max: 10_000_000 }) || 5000,
        specialties: optionalString(body.specialties, 'Les spécialités', 300),
        serviceRadiusKm: optionalNumber(body.serviceRadiusKm, "Le rayon d'intervention (km)", { min: 1, max: 500 }),
        bio: optionalString(body.bio, 'La bio', 1000),
        availabilityNote: optionalString(body.availabilityNote, "La note de disponibilité", 255),
    };
}

function validateLogin(body = {}) {
    const rawIdentifier = body.email ?? body.identifier ?? body.phone;
    if (typeof rawIdentifier !== 'string' || !rawIdentifier.trim()) {
        fail('Email ou numéro de téléphone requis.');
    }
    const trimmed = rawIdentifier.trim();
    const isEmail = trimmed.includes('@');
    return {
        identifier: isEmail ? normalizeEmail(trimmed) : normalizePhone(trimmed),
        identifierType: isEmail ? 'email' : 'phone',
        password: requireString(body.password, 'Le mot de passe', { min: 1, max: 72 }),
    };
}

function validateLocation(body = {}) {
    if (body.latitude === undefined || body.latitude === null || body.latitude === ''
        || body.longitude === undefined || body.longitude === null || body.longitude === '') {
        fail('La latitude et la longitude sont requises.');
    }

    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);

    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
        fail('La latitude est invalide.');
    }
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
        fail('La longitude est invalide.');
    }

    return { latitude, longitude };
}

function validateProfileUpdate(body = {}) {
    const data = {};
    if (body.name !== undefined) data.name = requireString(body.name, 'Le nom', { min: 2, max: 120 });
    if (body.email !== undefined) data.email = optionalEmail(body.email);
    if (body.workshopName !== undefined) data.workshopName = optionalString(body.workshopName, "Le nom de l'atelier", 120);
    if (body.neighborhood !== undefined) data.neighborhood = optionalString(body.neighborhood, 'Le quartier', 120);
    if (body.cniNumber !== undefined) data.cniNumber = requireString(body.cniNumber, 'Le numéro CNI', { min: 5, max: 40 });
    if (body.profilePhoto !== undefined) data.profilePhoto = normalizePhoto(body.profilePhoto, 'La photo de profil');
    if (body.cniPhoto !== undefined) data.cniPhoto = normalizePhoto(body.cniPhoto, 'La photo de la CNI');
    if (body.basePrice !== undefined) {
        data.basePrice = optionalNumber(body.basePrice, 'Le prix de base', { min: 0, max: 10_000_000 });
    }
    if (body.isAvailable !== undefined) {
        if (typeof body.isAvailable !== 'boolean') fail('isAvailable doit être un booléen.');
        data.isAvailable = body.isAvailable;
    }
    if (body.specialties !== undefined) data.specialties = optionalString(body.specialties, 'Les spécialités', 300);
    if (body.serviceRadiusKm !== undefined) data.serviceRadiusKm = optionalNumber(body.serviceRadiusKm, "Le rayon d'intervention (km)", { min: 1, max: 500 });
    if (body.bio !== undefined) data.bio = optionalString(body.bio, 'La bio', 1000);
    if (body.availabilityNote !== undefined) data.availabilityNote = optionalString(body.availabilityNote, "La note de disponibilité", 255);
    if (!Object.keys(data).length) fail('Aucune donnée à mettre à jour.');
    return data;
}

function validateIntervention(body = {}) {
    return {
        panneType: requireString(body.panneType, 'Le type de panne', { min: 2, max: 80 }),
        description: optionalString(body.description, 'La description', 2000),
        latitude: optionalNumber(body.latitude, 'La latitude', { min: -90, max: 90 }),
        longitude: optionalNumber(body.longitude, 'La longitude', { min: -180, max: 180 }),
        address: optionalString(body.address, "L'adresse", 255),
        estimatedPrice: optionalNumber(body.estimatedPrice, 'Le prix estimé', { min: 0, max: 10_000_000 }),
        mechanicId: optionalUuid(body.mechanicId, 'Le mécanicien'),
    };
}

function validateStatusUpdate(body = {}) {
    const status = body.status;
    if (!STATUSES.includes(status)) fail('Statut invalide.');
    const cancelReason = optionalString(body.cancelReason ?? body.reason, "Le motif d'annulation", 500);
    if (status === 'cancelled' && body.cancelReason !== undefined && !cancelReason) {
        fail("Le motif d'annulation est invalide.");
    }
    return {
        status,
        // Prix final confirmé à la clôture (optionnel, positif ou nul).
        finalPrice: optionalNumber(
            body.finalPrice !== undefined ? body.finalPrice : body.priceFinal,
            'Le prix final',
            { min: 0, max: 10_000_000 }
        ),
        cancelReason,
    };
}

function validateReview(body = {}) {
    const rating = Number(body.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        fail('La note doit être un entier entre 1 et 5.');
    }
    return {
        mechanicId: requireUuid(body.mechanicId, 'Le mécanicien'),
        interventionId: optionalUuid(body.interventionId, "L'intervention"),
        rating,
        comment: optionalString(body.comment, "Le commentaire", 1000),
    };
}

function validateMessage(body = {}) {
    return {
        to: requireUuid(body.to, 'Le destinataire'),
        body: requireString(body.body, 'Le message', { min: 1, max: 2000 }),
    };
}

function validateForgotPassword(body = {}) {
    return { email: normalizeEmail(body.email) };
}

function validateResetPassword(body = {}) {
    return {
        token: requireString(body.token, 'Le token', { min: 20, max: 200 }),
        password: validatePassword(body.password, 'Le mot de passe'),
    };
}

function validateChangePassword(body = {}) {
    return {
        currentPassword: requireString(body.currentPassword, 'Le mot de passe actuel', { min: 1, max: 72 }),
        newPassword: validatePassword(body.newPassword, 'Le nouveau mot de passe'),
    };
}

function validateDeleteAccount(body = {}) {
    return {
        password: requireString(body.password, 'Le mot de passe', { min: 1, max: 72 }),
    };
}

function validateQuote(body = {}) {
    const quotedPrice = optionalNumber(body.quotedPrice ?? body.price ?? body.amount, 'Le prix proposé', { min: 0, max: 10_000_000 });
    if (quotedPrice === null || quotedPrice === undefined) fail('Le prix proposé est requis.');
    return {
        quotedPrice,
        note: optionalString(body.note ?? body.quoteNote, 'La note', 500),
    };
}

function validateQuoteDecision(body = {}) {
    const action = String(body.action || '').trim().toLowerCase();
    if (!['accept', 'decline'].includes(action)) fail('Action devis invalide (accept ou decline).');
    return { action };
}

function validatePaymentIntent(body = {}) {
    return {
        provider: optionalString(body.provider, 'Le fournisseur', 40) || 'manual',
        amount: optionalNumber(body.amount, 'Le montant', { min: 0, max: 10_000_000 }),
        phone: optionalString(body.phone, 'Le téléphone', 30),
        checkoutUrl: optionalString(body.checkoutUrl, "L'URL de paiement", 1000),
    };
}

module.exports = {
    ROLES,
    STATUSES,
    isUuid,
    normalizePhone,
    validateRegister,
    validateLogin,
    validateLocation,
    validateProfileUpdate,
    validateIntervention,
    validateStatusUpdate,
    validateReview,
    validateMessage,
    validateForgotPassword,
    validateResetPassword,
    validateChangePassword,
    validateDeleteAccount,
    validateQuote,
    validateQuoteDecision,
    validatePaymentIntent,
};
