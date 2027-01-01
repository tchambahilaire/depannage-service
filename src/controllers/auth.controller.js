const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { validateRegister, validateLogin, validateForgotPassword, validateResetPassword } = require('../utils/validate');
const { signToken, newRefreshToken, hashRefreshToken } = require('../utils/token');
const { newId, mapUser } = require('../utils/serializers');
const { sendLoginConfirmationEmail, sendWelcomeEmail, sendPasswordResetEmail, sendVerificationEmail } = require('../utils/mailer');
const { issueTicket } = require('../realtime/wsTickets');
const { log } = require('../utils/logger');
const { audit } = require('../utils/audit');
const { saveDataUrlPhoto } = require('../utils/uploads');

// Hash factice pour égaliser le temps de réponse quand l'utilisateur n'existe pas.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('dummy-password-not-used', 10);

const LOGIN_MAX_ATTEMPTS = 10;
const LOGIN_LOCK_MINUTES = 15;

// Émet un refresh token opaque (30 jours), seul son hash est stocké.
async function issueRefreshToken(db, userId) {
    const { raw, hash, expiresAt } = newRefreshToken();
    await db.query(
        'INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)',
        [newId(), userId, hash, expiresAt]
    );
    return raw;
}

async function revokeAllRefreshTokens(db, userId) {
    await db.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
        [userId]
    );
}

exports.register = (db) => asyncHandler(async (req, res) => {
    const data = validateRegister(req.body);
    const passwordHash = await bcrypt.hash(data.password, env.bcryptRounds);
    const id = newId();
    data.profilePhoto = saveDataUrlPhoto(data.profilePhoto, 'profile');
    data.cniPhoto = saveDataUrlPhoto(data.cniPhoto, 'cni');

    let result;
    try {
        result = await db.query(
            `INSERT INTO users
                (id, phone, email, password, name, role, workshop_name, base_price, neighborhood, cni_number, profile_photo, cni_photo, terms_accepted_at, privacy_accepted_at, specialties, service_radius_km, bio, availability_note)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW(), NOW(), $13, $14, $15, $16)
             RETURNING *`,
            [
                id,
                data.phone,
                data.email || null,
                passwordHash,
                data.name,
                data.role,
                data.workshopName,
                data.basePrice,
                data.neighborhood,
                data.cniNumber,
                data.profilePhoto,
                data.cniPhoto,
                data.specialties,
                data.serviceRadiusKm,
                data.bio,
                data.availabilityNote,
            ]
        );
    } catch (error) {
        if (error.code === '23505') {
            const detail = String(error.detail || '');
            if (detail.includes('(email)')) {
                throw new HttpError(409, 'Cette adresse e-mail est déjà utilisée.');
            }
            throw new HttpError(409, 'Ce numéro est déjà inscrit.');
        }
        throw error;
    }

    const user = result.rows[0];
    let mailConfirmationSent = false;
    if (user.email) {
        try {
            const vToken = crypto.randomBytes(32).toString('hex');
            const vHash = crypto.createHash('sha256').update(vToken).digest('hex');
            const vExp = new Date(Date.now() + 24 * 60 * 60 * 1000);
            await db.query(
                `UPDATE users SET email_verification_token_hash=$1, email_verification_expires_at=$2, email_verified=FALSE WHERE id=$3`,
                [vHash, vExp, user.id]
            );
            // Confirmation d'inscription : on attend le résultat SMTP pour le
            // signaler au client, sans faire échouer la création du compte.
            const sent = await sendVerificationEmail(user.email, user.name, vToken);
            mailConfirmationSent = sent && sent.sent === true;
            if (!mailConfirmationSent) {
                const reason = sent && sent.reason;
                // En dev sans SMTP, le lien est affiché dans la console : ce n'est pas une erreur.
                log(reason === 'logged_to_console' ? 'info' : 'error', 'confirmation email non envoyée', { reason });
            }
        } catch (e) {
            log('error', 'envoi mail vérification échoué', { error: e.message });
        }
        sendWelcomeEmail(user.email, user.name)
            .catch((e) => log('error', 'envoi mail bienvenue échoué', { error: e.message }));
    }
    const refreshToken = await issueRefreshToken(db, user.id);
    res.status(201).json({
        success: true,
        token: signToken(user),
        refreshToken,
        user: mapUser(user),
        mailConfirmationSent,
    });
});

exports.login = (db) => asyncHandler(async (req, res) => {
    const data = validateLogin(req.body);
    const field = data.identifierType === 'email' ? 'email' : 'phone';
    const result = await db.query(`SELECT * FROM users WHERE ${field} = $1 LIMIT 1`, [data.identifier]);
    const user = result.rows[0];

    // Verrouillage temporaire par compte (anti brute-force ciblé).
    if (user && user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
        await audit(db, {
            action: 'auth.login_locked',
            entityType: 'user',
            entityId: user.id,
            metadata: { field, ip: req.ip || null },
        });
        throw new HttpError(423, 'Compte temporairement verrouillé suite à trop de tentatives. Réessayez plus tard.');
    }

    // Comparaison factice si l'utilisateur est absent pour limiter l'énumération par timing.
    const passwordHash = user ? user.password : DUMMY_PASSWORD_HASH;
    const valid = await bcrypt.compare(data.password, passwordHash);
    if (!user || !valid) {
        if (user) {
            const attempts = Number(user.failed_login_attempts || 0) + 1;
            const lock = attempts >= LOGIN_MAX_ATTEMPTS;
            await db.query(
                `UPDATE users
                    SET failed_login_attempts = $1,
                        locked_until = CASE WHEN $2::boolean THEN NOW() + ($3 || ' minutes')::interval ELSE locked_until END,
                        updated_at = NOW()
                  WHERE id = $4`,
                [lock ? 0 : attempts, lock, String(LOGIN_LOCK_MINUTES), user.id]
            );
        }
        await audit(db, {
            action: 'auth.login_failed',
            entityType: 'user',
            entityId: user ? user.id : null,
            metadata: { field, ip: req.ip || null },
        });
        throw new HttpError(401, 'Identifiants incorrects.');
    }

    // Réinitialise le compteur d'échecs après succès.
    if (user.failed_login_attempts || user.locked_until) {
        await db.query(
            `UPDATE users SET failed_login_attempts = 0, locked_until = NULL, updated_at = NOW() WHERE id = $1`,
            [user.id]
        );
    }

    // Confirmation de connexion en arrière-plan (best-effort, non bloquant).
    if (user.email) {
        sendLoginConfirmationEmail(user.email, user.name, {
            ip: req.ip || req.headers?.['x-forwarded-for'] || null,
            userAgent: req.headers?.['user-agent'] || null,
        }).catch((e) => log('error', 'envoi mail confirmation échoué', { error: e.message }));
    }

    const refreshToken = await issueRefreshToken(db, user.id);
    await audit(db, {
        actorId: user.id,
        action: 'auth.login_success',
        entityType: 'user',
        entityId: user.id,
        metadata: { ip: req.ip || null },
    });
    res.json({ success: true, token: signToken(user), refreshToken, user: mapUser(user) });
});

// Renouvelle la session : rotation du refresh token (l'ancien est révoqué).
exports.refresh = (db) => asyncHandler(async (req, res) => {
    const raw = req.body && req.body.refreshToken;
    if (typeof raw !== 'string' || raw.length < 20) {
        throw new HttpError(401, 'Refresh token invalide.');
    }

    const hash = hashRefreshToken(raw);
    const result = await db.query(
        `SELECT u.* FROM refresh_tokens rt
          JOIN users u ON u.id = rt.user_id
         WHERE rt.token_hash = $1 AND rt.revoked_at IS NULL AND rt.expires_at > NOW()
         LIMIT 1`,
        [hash]
    );
    const user = result.rows[0];
    if (!user) throw new HttpError(401, 'Refresh token invalide ou expiré.');

    await db.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1', [hash]);
    const refreshToken = await issueRefreshToken(db, user.id);
    res.json({ success: true, token: signToken(user), refreshToken, user: mapUser(user) });
});

// Déconnexion : révoque le refresh token présenté (appareil courant).
exports.logout = (db) => asyncHandler(async (req, res) => {
    const raw = req.body && req.body.refreshToken;
    if (typeof raw === 'string' && raw.length >= 20) {
        await db.query(
            'UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND user_id = $2',
            [hashRefreshToken(raw), req.user.id]
        );
    }
    res.json({ success: true });
});

exports.sessions = (db) => asyncHandler(async (req, res) => {
    const result = await db.query(
        `SELECT id, created_at, expires_at, revoked_at
           FROM refresh_tokens
          WHERE user_id = $1
          ORDER BY created_at DESC
          LIMIT 50`,
        [req.user.id]
    );
    const now = Date.now();
    res.json({
        success: true,
        sessions: result.rows.map((r) => ({
            id: r.id,
            createdAt: r.created_at,
            expiresAt: r.expires_at,
            revokedAt: r.revoked_at,
            active: !r.revoked_at && new Date(r.expires_at).getTime() > now,
        })),
    });
});

// Déconnexion globale : révoque tous les refresh tokens et invalide les JWT existants.
exports.logoutAll = (db) => asyncHandler(async (req, res) => {
    await revokeAllRefreshTokens(db, req.user.id);
    await db.query(
        `UPDATE users SET token_version = COALESCE(token_version, 0) + 1, updated_at = NOW() WHERE id = $1`,
        [req.user.id]
    );
    await audit(db, { actorId: req.user.id, action: 'auth.logout_all', entityType: 'user', entityId: req.user.id, metadata: { ip: req.ip || null } });
    res.json({ success: true, message: 'Toutes les sessions ont été révoquées.' });
});

// Ticket WebSocket à usage unique (60 s), consommé par la signaling.
exports.wsTicket = (db) => asyncHandler(async (req, res) => {
    const ticket = await issueTicket(req.user.id);
    res.json({ success: true, ticket, expiresIn: 60 });
});

exports.me = (db) => asyncHandler(async (req, res) => {
    const result = await db.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [req.user.id]);
    const user = result.rows[0];
    if (!user) throw new HttpError(404, 'Utilisateur introuvable.');
    res.json({ success: true, user: mapUser(user) });
});

exports.forgotPassword = (db) => asyncHandler(async (req, res) => {
    const { email } = validateForgotPassword(req.body);
    const result = await db.query('SELECT id, email, name FROM users WHERE email = $1 LIMIT 1', [email]);
    const user = result.rows[0];

    // Réponse générique pour éviter l'énumération des comptes.
    const generic = { success: true, message: 'Si un compte correspond à cet email, un lien de réinitialisation a été envoyé.' };

    if (!user) return res.json(generic);

    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    await db.query(
        `UPDATE users
            SET reset_token_hash = $1,
                reset_token_expires_at = $2,
                updated_at = NOW()
          WHERE id = $3`,
        [tokenHash, expiresAt, user.id]
    );

    // Le token ne transite QUE par email — jamais dans la réponse HTTP,
    // quel que soit l'environnement (staging inclus).
    sendPasswordResetEmail(user.email, user.name, token)
        .catch((e) => log('error', 'envoi mail reset échoué', { error: e.message }));

    return res.json(generic);
});

exports.resetPassword = (db) => asyncHandler(async (req, res) => {
    const { token, password } = validateResetPassword(req.body);
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const result = await db.query(
        `SELECT id FROM users
          WHERE reset_token_hash = $1
            AND reset_token_expires_at > NOW()
          LIMIT 1`,
        [tokenHash]
    );

    const user = result.rows[0];
    if (!user) {
        throw new HttpError(400, 'Token de réinitialisation invalide ou expiré.');
    }

    const passwordHash = await bcrypt.hash(password, env.bcryptRounds);
    await db.query(
        `UPDATE users
            SET password = $1,
                reset_token_hash = NULL,
                reset_token_expires_at = NULL,
                token_version = COALESCE(token_version, 0) + 1,
                updated_at = NOW()
          WHERE id = $2`,
        [passwordHash, user.id]
    );
    await revokeAllRefreshTokens(db, user.id);
    await audit(db, { actorId: user.id, action: 'auth.password_reset', entityType: 'user', entityId: user.id, metadata: { ip: req.ip || null } });

    res.json({ success: true, message: 'Mot de passe réinitialisé. Vous pouvez vous connecter.' });
});

exports.verifyEmail = (db) => asyncHandler(async (req, res) => {
    const token = (req.body && req.body.token) || (req.query && req.query.token);
    if (typeof token !== 'string' || token.length < 20) {
        throw new HttpError(400, 'Token invalide.');
    }
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const result = await db.query(
        `SELECT id FROM users WHERE email_verification_token_hash = $1 AND email_verification_expires_at > NOW() LIMIT 1`,
        [tokenHash]
    );
    const user = result.rows[0];
    if (!user) throw new HttpError(400, 'Token de vérification invalide ou expiré.');
    await db.query(
        `UPDATE users SET email_verified = TRUE, email_verification_token_hash = NULL, email_verification_expires_at = NULL, updated_at = NOW() WHERE id = $1`,
        [user.id]
    );
    res.json({ success: true, message: 'Email vérifié avec succès.' });
});

exports.resendVerification = (db) => asyncHandler(async (req, res) => {
    const result = await db.query('SELECT id, email, name, email_verified FROM users WHERE id = $1 LIMIT 1', [req.user.id]);
    const user = result.rows[0];
    if (!user) throw new HttpError(404, 'Utilisateur introuvable.');
    if (!user.email) throw new HttpError(400, 'Aucune adresse e-mail sur ce compte.');
    if (user.email_verified === true) return res.json({ success: true, message: 'Email déjà vérifié.' });

    const vToken = crypto.randomBytes(32).toString('hex');
    const vHash = crypto.createHash('sha256').update(vToken).digest('hex');
    const vExp = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await db.query(
        `UPDATE users SET email_verification_token_hash=$1, email_verification_expires_at=$2, updated_at=NOW() WHERE id=$3`,
        [vHash, vExp, user.id]
    );
    sendVerificationEmail(user.email, user.name, vToken)
        .catch((e) => log('error', 'envoi mail vérification échoué', { error: e.message }));
    res.json({ success: true, message: 'Email de vérification envoyé.' });
});
