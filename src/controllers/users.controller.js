const bcrypt = require('bcryptjs');
const env = require('../config/env');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const {
    validateProfileUpdate, validateLocation, isUuid,
    validateChangePassword, validateDeleteAccount,
} = require('../utils/validate');
const { mapUser, mapMechanic } = require('../utils/serializers');
const { sendMechanicValidationEmail } = require('../utils/mailer');

exports.me = (db) => asyncHandler(async (req, res) => {
    const result = await db.query(
        `SELECT id, phone, email, name, role, workshop_name, base_price, neighborhood, cni_number, verified, rating, is_available, latitude, longitude, last_location_at, last_seen_at, total_jobs, total_money, created_at, updated_at FROM users WHERE id = $1`,
        [req.user.id]
    );

    if (result.rows.length === 0) throw new HttpError(404, 'Utilisateur introuvable.');
    res.json({ success: true, user: mapUser(result.rows[0]) });
});

exports.listMechanics = (db) => asyncHandler(async (req, res) => {
    const onlyAvailable = req.query.available !== 'false';
    const result = await db.query(
        `SELECT u.id,
                u.name,
                u.phone,
                u.workshop_name,
                u.base_price,
                u.neighborhood,
                u.is_available,
                u.verified,
                u.latitude,
                u.longitude,
                u.last_location_at,
                u.last_seen_at,
                COALESCE(
                    (SELECT ROUND(AVG(r.rating)::numeric, 1) FROM reviews r WHERE r.mechanic_id = u.id),
                    u.rating
                ) AS rating,
                (SELECT COUNT(*) FROM reviews r WHERE r.mechanic_id = u.id) AS review_count
           FROM users u
          WHERE u.role = 'mechanic'
            AND u.verified = TRUE
            AND ($1::boolean = FALSE OR u.is_available = TRUE)
          ORDER BY rating DESC, u.name ASC`,
        [onlyAvailable]
    );

    res.json({ success: true, mechanics: result.rows.map(mapMechanic) });
});

exports.getContact = (db) => asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(400, 'Identifiant invalide.');
    const result = await db.query(
        `SELECT id, name, phone, role, workshop_name, neighborhood, is_available, verified, last_seen_at
           FROM users WHERE id = $1`,
        [req.params.id]
    );
    const row = result.rows[0];
    if (!row) throw new HttpError(404, 'Utilisateur introuvable.');
    // Informations de contact limitées (nécessaires pour appel/message dans l'app).
    res.json({
        success: true,
        contact: {
            id: row.id,
            name: row.name,
            phone: row.phone || null,
            role: row.role,
            workshop: row.workshop_name || '',
            neighborhood: row.neighborhood || '',
            isAvailable: row.is_available !== false,
            verified: row.verified === true,
            lastSeenAt: row.last_seen_at || null,
        },
    });
});

exports.getUserById = (db) => asyncHandler(async (req, res) => {
    // Autorisation : admin ou propriétaire du profil
    const targetUser = await db.query('SELECT id, phone, email, name, role, workshop_name, base_price, neighborhood, cni_number, verified, rating, is_available, latitude, longitude, last_location_at, last_seen_at, total_jobs, total_money, created_at, updated_at FROM users WHERE id = $1', [req.params.id]);

    if (!targetUser.rows[0]) throw new HttpError(404, 'Utilisateur introuvable.');

    // Vérification des permissions
    if (req.user.role !== 'admin' && req.user.id !== targetUser.rows[0].id) {
        throw new HttpError(403, 'Accès refusé. Vous ne pouvez consulter que votre propre profil ou un profil admin.');
    }

    res.json({ success: true, user: mapUser(targetUser.rows[0]) });
});

exports.listUsers = (db) => asyncHandler(async (req, res) => {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const offset = (page - 1) * limit;

    const filterRole = req.query.role; // 'driver', 'mechanic', ou undefined
    const allowedRoles = new Set(['driver', 'mechanic', 'admin']);
    if (filterRole && !allowedRoles.has(filterRole)) {
        throw new HttpError(400, 'Rôle invalide.');
    }

    let where = '';
    let params = [];
    let paramCount = 0;

    if (filterRole) {
        paramCount++;
        where = `WHERE role = $${paramCount}`;
        params = [filterRole];
    }

    paramCount++;
    where += ` OFFSET $${paramCount}`;
    params.push(offset);

    paramCount++;
    where += ` LIMIT $${paramCount}`;
    params.push(limit);

    const result = await db.query(
        `SELECT id, phone, email, name, role, workshop_name, base_price, neighborhood, verified, rating, is_available, latitude, longitude, last_location_at, last_seen_at, total_jobs, total_money, created_at, updated_at FROM users ${where}`,
        params
    );

    const countResult = await db.query(
        `SELECT COUNT(*)::int AS total FROM users ${filterRole ? `WHERE role = $1` : ''}`,
        filterRole ? [filterRole] : []
    );

    res.json({
        success: true,
        users: result.rows.map(mapUser),
        pagination: {
            page,
            limit,
            total: countResult.rows[0].total,
            totalPages: Math.ceil(countResult.rows[0].total / limit)
        }
    });
});

exports.updateMe = (db) => asyncHandler(async (req, res) => {
    const data = validateProfileUpdate(req.body);

    const updates = [];
    const values = [];
    let vcount = 0;

    const push = (column, value) => {
        vcount++;
        updates.push(`${column} = $${vcount}`);
        values.push(value);
    };

    if (data.name !== undefined) push('name', data.name);
    if (data.email !== undefined) push('email', data.email);
    if (data.workshopName !== undefined) push('workshop_name', data.workshopName);
    if (data.neighborhood !== undefined) push('neighborhood', data.neighborhood);
    if (data.cniNumber !== undefined) push('cni_number', data.cniNumber);
    if (data.basePrice !== undefined) push('base_price', data.basePrice);
    if (data.isAvailable !== undefined) push('is_available', data.isAvailable);

    // Mise à jour du champ verified n'est PAS autorisé depuis le frontend
    // Il est géré uniquement par l'administration via db:init ou API admin

    vcount++;
    updates.push(`updated_at = NOW()`);
    values.push(req.user.id);

    let result;
    try {
        result = await db.query(
            `UPDATE users SET ${updates.join(', ')} WHERE id = $${vcount} RETURNING *`,
            values
        );
    } catch (error) {
        if (error.code === '23505') {
            const detail = String(error.detail || '');
            if (detail.includes('(email)')) {
                throw new HttpError(409, 'Cette adresse e-mail est déjà utilisée.');
            }
            if (detail.includes('(phone)')) {
                throw new HttpError(409, 'Ce numéro est déjà utilisé.');
            }
            throw new HttpError(409, 'Conflit : une valeur fournie est déjà utilisée.');
        }
        throw error;
    }

    if (!result.rows[0]) throw new HttpError(404, 'Utilisateur introuvable.');
    res.json({ success: true, user: mapUser(result.rows[0]) });
});

exports.updateAvailability = (db) => asyncHandler(async (req, res) => {
    if (typeof req.body.isAvailable !== 'boolean') {
        throw new HttpError(400, 'isAvailable doit être un booléen.');
    }

    const result = await db.query(
        `UPDATE users SET is_available = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
        [req.body.isAvailable, req.user.id]
    );

    if (!result.rows[0]) throw new HttpError(404, 'Mécanicien introuvable.');
    res.json({ success: true, user: mapUser(result.rows[0]) });
});

exports.updateLocation = (db) => asyncHandler(async (req, res) => {
    const { latitude, longitude } = validateLocation(req.body);

    const result = await db.query(
        `UPDATE users
            SET latitude = $1,
                longitude = $2,
                last_location_at = NOW(),
                updated_at = NOW()
          WHERE id = $3
          RETURNING *`,
        [latitude, longitude, req.user.id]
    );

    if (!result.rows[0]) throw new HttpError(404, 'Utilisateur introuvable.');
    res.json({ success: true, user: mapUser(result.rows[0]) });
});

exports.setVerification = (db) => asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(400, 'Identifiant de mécanicien invalide.');
    if (typeof req.body.verified !== 'boolean') {
        throw new HttpError(400, 'verified doit être un booléen.');
    }

    const beforeResult = await db.query(
        `SELECT id, email, name, verified FROM users WHERE id = $1 AND role = 'mechanic' LIMIT 1`,
        [req.params.id]
    );
    const before = beforeResult.rows[0];
    if (!before) throw new HttpError(404, 'Mécanicien introuvable.');

    const result = await db.query(
        `UPDATE users
            SET verified = $1, updated_at = NOW()
          WHERE id = $2 AND role = 'mechanic'
          RETURNING *`,
        [req.body.verified, req.params.id]
    );

    if (!result.rows[0]) throw new HttpError(404, 'Mécanicien introuvable.');

    // Email au mécanicien uniquement si le statut a réellement changé (best-effort).
    if (before.verified !== req.body.verified && before.email) {
        try {
            await sendMechanicValidationEmail(before.email, before.name, req.body.verified);
        } catch (error) {
            console.error('[users.setVerification] Erreur envoi mail validation:', error.message);
        }
    }

    res.json({ success: true, user: mapUser(result.rows[0]) });
});

exports.changePassword = (db) => asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = validateChangePassword(req.body);

    const result = await db.query('SELECT id, password FROM users WHERE id = $1 LIMIT 1', [req.user.id]);
    const user = result.rows[0];
    if (!user) throw new HttpError(404, 'Utilisateur introuvable.');

    const valid = await bcrypt.compare(currentPassword, user.password);
    if (!valid) throw new HttpError(401, 'Mot de passe actuel incorrect.');

    if (currentPassword === newPassword) {
        throw new HttpError(400, 'Le nouveau mot de passe doit être différent de l\'actuel.');
    }

    const passwordHash = await bcrypt.hash(newPassword, env.bcryptRounds);
    await db.query(
        `UPDATE users
            SET password = $1,
                reset_token_hash = NULL,
                reset_token_expires_at = NULL,
                updated_at = NOW()
          WHERE id = $2`,
        [passwordHash, user.id]
    );

    res.json({ success: true, message: 'Mot de passe modifié. Utilisez-le lors de votre prochaine connexion.' });
});

exports.deleteMe = (db) => asyncHandler(async (req, res) => {
    // Protection : un administrateur ne peut pas supprimer son propre compte
    // depuis l'interface (évite un verrouillage accidentel de l'administration).
    if (req.user.role === 'admin') {
        throw new HttpError(403, 'Un compte administrateur ne peut pas être supprimé depuis l\'interface.');
    }

    const { password } = validateDeleteAccount(req.body);

    const result = await db.query('SELECT id, password FROM users WHERE id = $1 LIMIT 1', [req.user.id]);
    const user = result.rows[0];
    if (!user) throw new HttpError(404, 'Utilisateur introuvable.');

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) throw new HttpError(401, 'Mot de passe incorrect.');

    await db.query('DELETE FROM users WHERE id = $1', [user.id]);

    res.json({ success: true, message: 'Compte supprimé définitivement.' });
});

exports.stats = (db) => asyncHandler(async (req, res) => {
    const result = await db.query(`
        SELECT
            (SELECT COUNT(*)::int FROM users WHERE role = 'driver') AS drivers,
            (SELECT COUNT(*)::int FROM users WHERE role = 'mechanic') AS mechanics,
            (SELECT COUNT(*)::int FROM users) AS users,
            (SELECT COUNT(*)::int FROM interventions) AS interventions,
            (SELECT COUNT(*)::int FROM interventions WHERE status = 'completed') AS completed,
            (SELECT COALESCE(SUM(estimated_price), 0)::int FROM interventions WHERE status = 'completed') AS revenue
    `);

    const row = result.rows[0] || {};
    const stats = {
        drivers: Number(row.drivers || 0),
        mechanics: Number(row.mechanics || 0),
        users: Number(row.users || 0),
        interventions: Number(row.interventions || 0),
        completed: Number(row.completed || 0),
    };

    // Le revenu global est une donnée sensible : réservé à l'admin.
    if (req.user && req.user.role === 'admin') {
        stats.revenue = Number(row.revenue || 0);
    }

    res.json({ success: true, stats });
});
