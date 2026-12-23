const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const {
    validateProfileUpdate, validateLocation, isUuid,
    validateChangePassword, validateDeleteAccount,
} = require('../utils/validate');
const { mapUser, mapMechanic } = require('../utils/serializers');
const { audit } = require('../utils/audit');
const { sendMechanicValidationEmail, sendVerificationEmail } = require('../utils/mailer');
const { saveDataUrlPhoto } = require('../utils/uploads');

exports.me = (db) => asyncHandler(async (req, res) => {
    const result = await db.query(
        `SELECT id, phone, email, name, role, workshop_name, base_price, neighborhood, cni_number, profile_photo, cni_photo, verified, rating, is_available, latitude, longitude, last_location_at, last_seen_at, total_jobs, total_money, specialties, service_radius_km, bio, availability_note, created_at, updated_at FROM users WHERE id = $1`,
        [req.user.id]
    );

    if (result.rows.length === 0) throw new HttpError(404, 'Utilisateur introuvable.');
    res.json({ success: true, user: mapUser(result.rows[0]) });
});

exports.listMechanics = (db) => asyncHandler(async (req, res) => {
    // Route authentifiée (voir routes). Les coordonnées exactes et le
    // téléphone ne sont PAS exposés ici (scraping) : on renvoie une
    // distance/ETA approximatives si le chauffeur fournit sa position,
    // et le contact précis passe par /users/:id/contact pour un
    // mécanicien assigné uniquement.
    const onlyAvailable = req.query.available !== 'false';
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

    const rawLat = Number(req.query.lat);
    const rawLng = Number(req.query.lng);
    const hasCoords = req.query.lat !== undefined && req.query.lng !== undefined
        && Number.isFinite(rawLat) && Number.isFinite(rawLng)
        && Math.abs(rawLat) <= 90 && Math.abs(rawLng) <= 180;

    const params = [onlyAvailable];
    let distanceExpr = 'NULL::float8 AS distance_km';
    if (hasCoords) {
        params.push(rawLat, rawLng);
        distanceExpr = `(6371 * acos(LEAST(1, GREATEST(-1,
            cos(radians($2)) * cos(radians(u.latitude)) * cos(radians(u.longitude) - radians($3))
            + sin(radians($2)) * sin(radians(u.latitude)))))) AS distance_km`;
    }
    params.push(limit, offset);
    const limitParam = hasCoords ? 4 : 2;
    const offsetParam = hasCoords ? 5 : 3;

    const result = await db.query(
        `SELECT u.id,
                u.name,
                u.workshop_name,
                u.base_price,
                u.neighborhood,
                u.is_available,
                u.verified,
                u.total_jobs,
                u.latitude,
                u.longitude,
                u.last_location_at,
                u.last_seen_at,
                u.specialties,
                u.service_radius_km,
                u.bio,
                u.availability_note,
                COALESCE(
                    (SELECT ROUND(AVG(r.rating)::numeric, 1) FROM reviews r WHERE r.mechanic_id = u.id),
                    u.rating
                ) AS rating,
                (SELECT COUNT(*) FROM reviews r WHERE r.mechanic_id = u.id) AS review_count,
                ${distanceExpr}
           FROM users u
          WHERE u.role = 'mechanic'
            AND u.verified = TRUE
            AND ($1::boolean = FALSE OR u.is_available = TRUE)
          ORDER BY ${hasCoords ? 'distance_km ASC NULLS LAST, rating DESC, u.name ASC' : 'rating DESC, u.name ASC'}
          LIMIT $${limitParam} OFFSET $${offsetParam}`,
        params
    );

    const specialty = typeof req.query.specialty === 'string' ? req.query.specialty.trim().toLowerCase() : '';
    const maxDistanceKm = Number(req.query.maxDistanceKm);

    let mechanics = result.rows.map((row) => {
        const mechanic = mapMechanic(row);
        delete mechanic.phone;
        delete mechanic.latitude;
        delete mechanic.longitude;
        if (row.distance_km !== null && row.distance_km !== undefined) {
            const distanceKm = Math.round(Number(row.distance_km) * 10) / 10;
            mechanic.distanceKm = distanceKm;
            mechanic.etaMinutes = Math.round((distanceKm / 35) * 60);
        }
        return mechanic;
    });

    if (specialty) {
        mechanics = mechanics.filter((m) => (m.specialties || '').toLowerCase().includes(specialty));
    }
    if (Number.isFinite(maxDistanceKm) && maxDistanceKm > 0) {
        mechanics = mechanics.filter((m) => m.distanceKm === undefined || m.distanceKm <= maxDistanceKm);
    }
    // Respecte le rayon d'intervention déclaré par le mécanicien (quand la distance est connue).
    mechanics = mechanics.filter((m) => {
        if (!Number.isFinite(m.serviceRadiusKm) || m.serviceRadiusKm <= 0) return true;
        if (m.distanceKm === undefined) return true;
        return m.distanceKm <= m.serviceRadiusKm;
    });

    res.json({
        success: true,
        mechanics,
        pagination: { limit, offset, count: mechanics.length },
    });
});

exports.getContact = (db) => asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(400, 'Identifiant invalide.');
    const result = await db.query(
        `SELECT id, name, phone, role, workshop_name, neighborhood, is_available, verified, last_seen_at, latitude, longitude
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
            latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
            longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
        },
    });
});

exports.getUserById = (db) => asyncHandler(async (req, res) => {
    // Autorisation : admin ou propriétaire du profil
    const targetUser = await db.query('SELECT id, phone, email, name, role, workshop_name, base_price, neighborhood, cni_number, profile_photo, cni_photo, verified, rating, is_available, latitude, longitude, last_location_at, last_seen_at, total_jobs, total_money, specialties, service_radius_km, bio, availability_note, created_at, updated_at FROM users WHERE id = $1', [req.params.id]);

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
        `SELECT id, phone, email, name, role, workshop_name, base_price, neighborhood, verified, rating, is_available, latitude, longitude, last_location_at, last_seen_at, total_jobs, total_money, specialties, service_radius_km, bio, availability_note, created_at, updated_at FROM users ${where}`,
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

    const currentResult = await db.query('SELECT email FROM users WHERE id = $1 LIMIT 1', [req.user.id]);
    const currentEmail = currentResult.rows[0] ? currentResult.rows[0].email : null;
    const emailChanged = data.email !== undefined && !!currentEmail && data.email !== currentEmail;

    const updates = [];
    const values = [];
    let vcount = 0;

    const push = (column, value) => {
        vcount++;
        updates.push(`${column} = $${vcount}`);
        values.push(value);
    };

    if (data.profilePhoto !== undefined) data.profilePhoto = saveDataUrlPhoto(data.profilePhoto, 'profile');
    if (data.cniPhoto !== undefined) data.cniPhoto = saveDataUrlPhoto(data.cniPhoto, 'cni');

    if (data.name !== undefined) push('name', data.name);
    if (data.email !== undefined) push('email', data.email);
    // Nouvelle adresse = à re-vérifier avant tout usage sensible.
    if (emailChanged) push('email_verified', false);
    if (data.workshopName !== undefined) push('workshop_name', data.workshopName);
    if (data.neighborhood !== undefined) push('neighborhood', data.neighborhood);
    if (data.cniNumber !== undefined) push('cni_number', data.cniNumber);
    if (data.profilePhoto !== undefined) push('profile_photo', data.profilePhoto);
    if (data.cniPhoto !== undefined) push('cni_photo', data.cniPhoto);
    if (data.basePrice !== undefined) push('base_price', data.basePrice);
    if (data.isAvailable !== undefined) push('is_available', data.isAvailable);
    if (data.specialties !== undefined) push('specialties', data.specialties);
    if (data.serviceRadiusKm !== undefined) push('service_radius_km', data.serviceRadiusKm);
    if (data.bio !== undefined) push('bio', data.bio);
    if (data.availabilityNote !== undefined) push('availability_note', data.availabilityNote);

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

    if (emailChanged) {
        const vToken = crypto.randomBytes(32).toString('hex');
        const vHash = crypto.createHash('sha256').update(vToken).digest('hex');
        const vExp = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await db.query(
            'UPDATE users SET email_verification_token_hash = $1, email_verification_expires_at = $2 WHERE id = $3',
            [vHash, vExp, req.user.id]
        );
        sendVerificationEmail(data.email, result.rows[0].name, vToken)
            .catch((e) => console.error('[users.updateMe] Erreur envoi mail vérification:', e.message));
    }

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
    const note = typeof req.body.note === 'string' ? req.body.note.trim().slice(0, 500) : null;

    const beforeResult = await db.query(
        `SELECT id, email, name, verified FROM users WHERE id = $1 AND role = 'mechanic' LIMIT 1`,
        [req.params.id]
    );
    const before = beforeResult.rows[0];
    if (!before) throw new HttpError(404, 'Mécanicien introuvable.');

    const result = await db.query(
        `UPDATE users
            SET verified = $1, verification_note = $2, updated_at = NOW()
          WHERE id = $3 AND role = 'mechanic'
          RETURNING *`,
        [req.body.verified, note || null, req.params.id]
    );

    if (!result.rows[0]) throw new HttpError(404, 'Mécanicien introuvable.');

    // Email au mécanicien uniquement si le statut a réellement changé (best-effort, non bloquant).
    if (before.verified !== req.body.verified && before.email) {
        sendMechanicValidationEmail(before.email, before.name, req.body.verified)
            .catch((error) => console.error('[users.setVerification] Erreur envoi mail validation:', error.message));
    }

    await audit(db, {
        actorId: req.user.id,
        action: req.body.verified ? 'mechanic.verify' : 'mechanic.unverify',
        entityType: 'user',
        entityId: req.params.id,
        metadata: { before: before.verified, after: req.body.verified },
    });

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
                token_version = COALESCE(token_version, 0) + 1,
                updated_at = NOW()
          WHERE id = $2`,
        [passwordHash, user.id]
    );
    await db.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
        [user.id]
    );
    await audit(db, { actorId: user.id, action: 'auth.password_change', entityType: 'user', entityId: user.id, metadata: { ip: req.ip || null } });

    res.json({ success: true, message: 'Mot de passe modifié. Reconnectez-vous sur tous vos appareils.' });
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

exports.exportMe = (db) => asyncHandler(async (req, res) => {
    const userResult = await db.query(
        `SELECT id, phone, email, name, role, workshop_name, base_price, neighborhood, cni_number, profile_photo, cni_photo, verified, rating, is_available, latitude, longitude, last_location_at, last_seen_at, total_jobs, total_money, email_verified, terms_accepted_at, privacy_accepted_at, specialties, service_radius_km, bio, availability_note, created_at, updated_at
         FROM users WHERE id = $1`, [req.user.id]
    );
    const user = userResult.rows[0];
    if (!user) throw new HttpError(404, 'Utilisateur introuvable.');
    const [interventions, reviews, messages] = await Promise.all([
        db.query('SELECT * FROM interventions WHERE driver_id = $1 OR mechanic_id = $1 ORDER BY created_at DESC LIMIT 500', [req.user.id]),
        db.query('SELECT * FROM reviews WHERE author_id = $1 OR mechanic_id = $1 ORDER BY created_at DESC LIMIT 500', [req.user.id]),
        db.query('SELECT id, sender_id, receiver_id, body, created_at, read_at FROM messages WHERE sender_id = $1 OR receiver_id = $1 ORDER BY created_at DESC LIMIT 1000', [req.user.id]),
    ]);
    await audit(db, { actorId: req.user.id, action: 'user.export', entityType: 'user', entityId: req.user.id, metadata: { ip: req.ip || null } });
    res.json({
        success: true,
        exportedAt: new Date().toISOString(),
        user: mapUser(user),
        interventions: interventions.rows,
        reviews: reviews.rows,
        messages: messages.rows,
    });
});

exports.stats = (db) => asyncHandler(async (req, res) => {
    const result = await db.query(`
        SELECT
            (SELECT COUNT(*)::int FROM users WHERE role = 'driver') AS drivers,
            (SELECT COUNT(*)::int FROM users WHERE role = 'mechanic') AS mechanics,
            (SELECT COUNT(*)::int FROM users WHERE role = 'mechanic' AND verified = FALSE) AS mechanics_pending,
            (SELECT COUNT(*)::int FROM users WHERE role = 'mechanic' AND is_available = TRUE AND verified = TRUE) AS mechanics_available,
            (SELECT COUNT(*)::int FROM users) AS users,
            (SELECT COUNT(*)::int FROM interventions) AS interventions,
            (SELECT COUNT(*)::int FROM interventions WHERE status = 'pending') AS pending,
            (SELECT COUNT(*)::int FROM interventions WHERE status = 'accepted') AS accepted,
            (SELECT COUNT(*)::int FROM interventions WHERE status = 'en_route') AS en_route,
            (SELECT COUNT(*)::int FROM interventions WHERE status = 'completed') AS completed,
            (SELECT COUNT(*)::int FROM interventions WHERE status = 'cancelled') AS cancelled,
            (SELECT COUNT(*)::int FROM payments WHERE status = 'paid') AS payments_paid,
            (SELECT COALESCE(SUM(COALESCE(final_price, estimated_price)), 0)::int FROM interventions WHERE status = 'completed') AS revenue
    `);

    const row = result.rows[0] || {};
    const stats = {
        drivers: Number(row.drivers || 0),
        mechanics: Number(row.mechanics || 0),
        users: Number(row.users || 0),
        interventions: Number(row.interventions || 0),
        completed: Number(row.completed || 0),
    };

    // Les détails opérationnels/financiers sont réservés à l'admin.
    if (req.user && req.user.role === 'admin') {
        stats.mechanicsPending = Number(row.mechanics_pending || 0);
        stats.mechanicsAvailable = Number(row.mechanics_available || 0);
        stats.pending = Number(row.pending || 0);
        stats.accepted = Number(row.accepted || 0);
        stats.enRoute = Number(row.en_route || 0);
        stats.cancelled = Number(row.cancelled || 0);
        stats.paymentsPaid = Number(row.payments_paid || 0);
        stats.revenue = Number(row.revenue || 0);
    }

    res.json({ success: true, stats });
});
