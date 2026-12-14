const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { validateRegister, validateLogin, validateForgotPassword, validateResetPassword } = require('../utils/validate');
const { signToken } = require('../utils/token');
const { newId, mapUser } = require('../utils/serializers');
const { sendLoginConfirmationEmail, sendWelcomeEmail, sendPasswordResetEmail, sendVerificationEmail } = require('../utils/mailer');

exports.register = (db) => asyncHandler(async (req, res) => {
    const data = validateRegister(req.body);
    const passwordHash = await bcrypt.hash(data.password, env.bcryptRounds);
    const id = newId();

    let result;
    try {
        result = await db.query(
            `INSERT INTO users
                (id, phone, email, password, name, role, workshop_name, base_price, neighborhood, cni_number)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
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
    if (user.email) {
        // Email verification token
        try {
            const vToken = crypto.randomBytes(32).toString('hex');
            const vHash = crypto.createHash('sha256').update(vToken).digest('hex');
            const vExp = new Date(Date.now() + 24 * 60 * 60 * 1000);
            await db.query(
                `UPDATE users SET email_verification_token_hash=$1, email_verification_expires_at=$2, email_verified=FALSE WHERE id=$3`,
                [vHash, vExp, user.id]
            );
            await sendVerificationEmail(user.email, user.name, vToken);
        } catch (e) {
            console.error('[auth.register] Erreur envoi mail vérification:', e.message);
        }
        try {
            await sendWelcomeEmail(user.email, user.name);
        } catch (e) {
            console.error('[auth.register] Erreur envoi mail bienvenue:', e.message);
        }
    }
    res.status(201).json({ success: true, token: signToken(user), user: mapUser(user) });
});

exports.login = (db) => asyncHandler(async (req, res) => {
    const data = validateLogin(req.body);
    const field = data.identifierType === 'email' ? 'email' : 'phone';
    const result = await db.query(`SELECT * FROM users WHERE ${field} = $1 LIMIT 1`, [data.identifier]);
    const user = result.rows[0];

    if (!user) {
        throw new HttpError(401, 'Identifiants incorrects.');
    }

    const valid = await bcrypt.compare(data.password, user.password);
    if (!valid) {
        throw new HttpError(401, 'Identifiants incorrects.');
    }

    // Envoi email de confirmation de connexion (best-effort)
    if (user.email) {
        try {
            await sendLoginConfirmationEmail(user.email, user.name, {
                ip: req.ip || req.headers?.['x-forwarded-for'] || null,
                userAgent: req.headers?.['user-agent'] || null,
            });
        } catch (e) {
            console.error('[auth.login] Erreur envoi mail confirmation:', e.message);
        }
    }

    res.json({ success: true, token: signToken(user), user: mapUser(user) });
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

    try {
        await sendPasswordResetEmail(user.email, user.name, token);
    } catch (e) {
        console.error('[auth.forgotPassword] Erreur envoi mail reset:', e.message);
    }

    const payload = { ...generic };
    // En développement, renvoyer le token facilite les tests sans SMTP.
    if (!env.isProduction) payload.resetToken = token;
    return res.json(payload);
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
                updated_at = NOW()
          WHERE id = $2`,
        [passwordHash, user.id]
    );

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
    await sendVerificationEmail(user.email, user.name, vToken);
    const payload = { success: true, message: 'Email de vérification envoyé.' };
    if (!env.isProduction) payload.verificationToken = vToken;
    res.json(payload);
});
