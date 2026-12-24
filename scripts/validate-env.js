#!/usr/bin/env node
// Validation des variables d'environnement essentielles
require('dotenv').config();

const env = {
    // Serveur
    nodeEnv: process.env.NODE_ENV,
    port: process.env.PORT,

    // PostgreSQL
    dbHost: process.env.DB_HOST,
    dbPort: process.env.DB_PORT,
    dbName: process.env.DB_NAME,
    dbUser: process.env.DB_USER,

    // JWT
    jwtSecret: process.env.JWT_SECRET?.length ? '****' : 'NON_DEFINI',

    // CORS
    corsOrigin: process.env.CORS_ORIGIN,

    // Email
    loginMailEnabled: process.env.LOGIN_MAIL_ENABLED,
    smtpHost: process.env.SMTP_HOST,
    smtpPort: process.env.SMTP_PORT,
    smtpUser: process.env.SMTP_USER?.length ? '****' : 'NON_DEFINI',
    smtpPass: process.env.SMTP_PASS?.length ? '****' : 'NON_DEFINI',

    // Google Maps
    googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY?.length ? '****' : 'NON_DEFINI',

    // Redis
    redisUrl: process.env.REDIS_URL,
};

let missing = [];
let warnings = [];

function check(condition, name, msg) {
    if (!condition) {
        missing.push(name);
    } else {
        warnings.push(`${name}: OK`);
    }
}

// Required in all environments
check(env.jwtSecret, 'JWT_SECRET', 'Clé JWT requise');
check(env.dbHost, 'DB_HOST', 'Hôte PostgreSQL requis');
check(env.dbName, 'DB_NAME', 'NomBase PostgreSQL requis');
check(env.dbUser, 'DB_USER', 'Utilisateur PostgreSQL requis');

// Development only checks
if (env.nodeEnv !== 'production') {
    check(env.smtpHost, 'SMTP_HOST', 'SMTP hôte (envois emails)');
    check(env.googleMapsApiKey, 'GOOGLE_MAPS_API_KEY', 'Clé Google Maps');
}

// Production checks
if (env.nodeEnv === 'production') {
    check(env.smtpHost, 'SMTP_HOST', 'SMTP hôte requis en production');
    check(env.smtpUser, 'SMTP_USER', 'Utilisateur SMTP requis en production');
    check(env.smtpPass, 'SMTP_PASS', 'Mot de passe SMTP requis en production');
    check(env.dbHost && env.dbHost !== 'localhost', 'DB_HOST', 'DB_HOST must be external host in production');
}

// Results
console.log('=== Validation des variables d\'environnement ===');
console.log(`Environnement : ${env.nodeEnv}`);
console.log(`Port : ${env.port}`);

if (missing.length > 0) {
    console.log('\n⚠️  Variables manquantes :');
    missing.forEach(m => console.log(`   - ${m}`));
}

if (warnings.length > 0) {
    console.log('\n✅ Variables présentes :');
    warnings.forEach(w => console.log(`   - ${w}`));
}

if (missing.length > 0 && env.nodeEnv === 'production') {
    console.log('\n❌ Arrêt : Variables manquantes en production.');
    process.exit(1);
} else if (missing.length > 0) {
    console.log('\n⚠️  Démarrage malgré des variables manquantes (mode développement).');
} else {
    console.log('\n✅ Toutes les variables essentielles sont définies.');
}