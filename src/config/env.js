const path = require('path');
require('dotenv').config({ path: process.env.ENV_FILE || path.join(__dirname, '..', '..', '.env') });

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';
const isTest = nodeEnv === 'test';

const number = (value, fallback) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
};

let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
    if (isProduction) {
        throw new Error('JWT_SECRET est requis en production.');
    }
    jwtSecret = 'dev-only-secret-change-me';
} else if (isProduction && jwtSecret.length < 32) {
    throw new Error('JWT_SECRET doit contenir au moins 32 caractères en production.');
} else if (!isProduction && jwtSecret.length < 16) {
    console.warn('[env] JWT_SECRET faible : utilisez une chaîne aléatoire d\'au moins 32 caractères.');
}

const bcryptRounds = Math.min(14, Math.max(10, number(process.env.BCRYPT_ROUNDS, 12)));

module.exports = {
    nodeEnv,
    isProduction,
    isTest,
    port: number(process.env.PORT, 5000),
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
    corsOrigin: process.env.CORS_ORIGIN || '*',
    bcryptRounds,
    // Clé API Google Maps (JavaScript API + Geocoding) exposée au navigateur
    // via /api/config — à restreindre par référent HTTP dans Google Cloud.
    googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || '',
    // WebRTC (servi au front via GET /api/config)
    stunUrl: process.env.STUN_URL || 'stun:stun.l.google.com:19302',
    turnUrl: process.env.TURN_URL || '',
    turnUsername: process.env.TURN_USERNAME || '',
    turnCredential: process.env.TURN_CREDENTIAL || '',
    // Si défini (secret partagé coturn), des identifiants TURN éphémères
    // signés HMAC sont servis par /api/config au lieu des statiques.
    turnSecret: process.env.TURN_SECRET || '',
    // Web Push (base : envoi seulement si les clés VAPID sont configurées)
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '',
    vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || '',
    vapidSubject: process.env.VAPID_SUBJECT || 'mailto:support@depannage.cm',
    // Attente serveur avant de déclarer un destinataire hors ligne injoignable (ms)
    callRingTimeoutMs: number(process.env.CALL_RING_TIMEOUT_MS, 20000),
    // Support / contact (affiché dans l'application)
    supportPhone: process.env.SUPPORT_PHONE || '',
    supportWhatsapp: process.env.SUPPORT_WHATSAPP || '',
    supportEmail: process.env.SUPPORT_EMAIL || '',
    // Redis (optionnel) : rate-limit / tickets WS / scale multi-instance
    redisUrl: process.env.REDIS_URL || '',
    // IA diagnostic (optionnel) : API compatible OpenAI
    aiApiKey: process.env.AI_API_KEY || '',
    aiModel: process.env.AI_MODEL || 'gpt-4o-mini',
    aiBaseUrl: process.env.AI_BASE_URL || 'https://api.openai.com/v1',
    // Paiements (générique / webhook)
    paymentProvider: process.env.PAYMENT_PROVIDER || 'manual',
    paymentWebhookSecret: process.env.PAYMENT_WEBHOOK_SECRET || '',
    publicBaseUrl: process.env.PUBLIC_BASE_URL || '',
    db: {
        host: process.env.DB_HOST || 'localhost',
        port: number(process.env.DB_PORT, 5432),
        database: process.env.DB_NAME || 'depannage_db',
        user: process.env.DB_USER || 'app_user',
        password: process.env.DB_PASSWORD || 'depannage123',
        connectionString: process.env.DATABASE_URL || null,
        ssl: process.env.DB_SSL === 'true'
            || /sslmode=(require|verify-ca|verify-full)/i.test(process.env.DATABASE_URL || ''),
    },
};
