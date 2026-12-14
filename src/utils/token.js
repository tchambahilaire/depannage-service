const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');

function signToken(user) {
    return jwt.sign(
        {
            sub: user.id,
            role: user.role,
            phone: user.phone,
            // Version de révocation : incrémentée en base à chaque reset /
            // changement de mot de passe. Comparée à users.token_version
            // par `authenticate` — un ancien token devient alors invalide.
            tv: Number(user.token_version || 0),
        },
        env.jwtSecret,
        { expiresIn: env.jwtExpiresIn }
    );
}

function verifyToken(token) {
    return jwt.verify(token, env.jwtSecret);
}

// Refresh tokens opaques : seul le hash SHA-256 est stocké en base.
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function newRefreshToken() {
    const raw = crypto.randomBytes(48).toString('hex');
    return { raw, hash: hashRefreshToken(raw), expiresAt: new Date(Date.now() + REFRESH_TTL_MS) };
}

function hashRefreshToken(raw) {
    return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

module.exports = { signToken, verifyToken, newRefreshToken, hashRefreshToken, REFRESH_TTL_MS };
