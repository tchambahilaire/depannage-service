const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { authenticate, authorize } = require('../middleware/auth');

/**
 * GET /api/admin/stats
 * Tableau de bord administrateur - statistiques globales
 * Nécessite le rôle 'admin'
 * @param {import('express').Request} req - Requête Express
 * @param {import('express').Response} res - Réponse Express
 * @param {import('pg').Pool} db - Pool de base de données
 */
exports.stats = asyncHandler(async (req, res, db) => {
    if (req.user.role !== 'admin') {
        throw new HttpError(403, 'Accès administrateur requis.');
    }

    // Agrégats indépendants : un CROSS JOIN users x interventions avec filtre
    // sur interventions retournait 0 ligne (donc tout à 0) sans intervention.
    const result = await db.query(`
        SELECT
            (SELECT COUNT(*)::int FROM users) AS total_users,
            (SELECT COUNT(*)::int FROM users WHERE role = 'driver') AS drivers,
            (SELECT COUNT(*)::int FROM users WHERE role = 'mechanic') AS mechanics,
            (SELECT COUNT(*)::int FROM users WHERE role = 'admin') AS admins,
            (SELECT COUNT(*)::int FROM users WHERE verified = FALSE) AS unverified_users,
            (SELECT COUNT(*)::int FROM users WHERE is_available = TRUE AND role = 'mechanic') AS mechanics_available,
            (SELECT COUNT(*)::int FROM users WHERE role = 'mechanic' AND verified = TRUE) AS verified_mechanics_total,
            (SELECT COUNT(*)::int FROM users WHERE role = 'mechanic' AND verified = TRUE AND is_available = TRUE) AS verified_mechanics_available,

            (SELECT COUNT(*)::int FROM interventions) AS total_interventions,
            (SELECT COUNT(*)::int FROM interventions WHERE status = 'pending') AS pending,
            (SELECT COUNT(*)::int FROM interventions WHERE status = 'accepted') AS accepted,
            (SELECT COUNT(*)::int FROM interventions WHERE status = 'en_route') AS en_route,
            (SELECT COUNT(*)::int FROM interventions WHERE status = 'completed') AS completed,
            (SELECT COUNT(*)::int FROM interventions WHERE status = 'cancelled') AS cancelled,
            (SELECT COUNT(*)::int FROM interventions WHERE status = 'completed') AS completed_paid,
            (SELECT COUNT(*)::int FROM interventions WHERE status = 'completed') AS completed_unpaid,
            (SELECT COUNT(*)::int FROM interventions WHERE driver_id IN (SELECT id FROM users WHERE role = 'driver')) AS total_driver_interventions,
            (SELECT COUNT(*)::int FROM interventions WHERE mechanic_id IS NOT NULL) AS interventions_with_mechanic,

            (SELECT COALESCE(SUM(COALESCE(final_price, estimated_price)), 0) FROM interventions) AS total_revenue,
            (SELECT COALESCE(AVG(COALESCE(final_price, estimated_price)), 0) FROM interventions) AS avg_intervention_price
    `);

    const row = result.rows[0] || {};

    res.json({
        success: true,
        stats: {
            users: {
                total: Number(row.total_users || 0),
                drivers: Number(row.drivers || 0),
                mechanics: Number(row.mechanics || 0),
                admins: Number(row.admins || 0),
                unverified: Number(row.unverified_users || 0),
            },
            mechanics: {
                available: Number(row.mechanics_available || 0),
                verified_total: Number(row.verified_mechanics_total || 0),
                verified_available: Number(row.verified_mechanics_available || 0),
            },
            interventions: {
                total: Number(row.total_interventions || 0),
                pending: Number(row.pending || 0),
                accepted: Number(row.accepted || 0),
                enRoute: Number(row.en_route || 0),
                completed: Number(row.completed || 0),
                cancelled: Number(row.cancelled || 0),
                completed_paid: Number(row.completed_paid || 0),
                completed_unpaid: Number(row.completed_unpaid || 0),
                with_mechanic: Number(row.interventions_with_mechanic || 0),
            },
            revenue: {
                total: Number(row.total_revenue || 0),
                average: Number(row.avg_intervention_price || 0).toFixed(0),
            },
        },
    });
});

/**
 * GET /api/admin/users
 * Liste tous les utilisateurs avec filtres optionnels
 * @param {import('express').Request} req - Requête Express
 * @param {import('express').Response} res - Réponse Express
 * @param {import('pg').Pool} db - Pool de base de données
 * @param {import('query').QueryResult} req.query - Paramètres de requête
 */
exports.listUsers = asyncHandler(async (req, res, db) => {
    if (req.user.role !== 'admin') {
        throw new HttpError(403, 'Accès administrateur requis.');
    }

    const role = req.query.role || null;
    const verified = req.query.verified !== undefined ? req.query.verified === 'true' : null;
    const isAvailable = req.query.is_available !== undefined ? req.query.is_available === 'true' : null;
    const search = req.query.search || null;

    let whereClause = '';
    const params = [];
    let paramCount = 0;

    if (role) {
        paramCount++;
        whereClause += ` AND u.role = $${paramCount}`;
        params.push(role);
    }
    if (verified !== null) {
        paramCount++;
        whereClause += ` AND u.verified = $${paramCount}`;
        params.push(verified);
    }
    if (isAvailable !== null) {
        paramCount++;
        whereClause += ` AND u.is_available = $${paramCount}`;
        params.push(isAvailable);
    }
    if (search) {
        paramCount++;
        whereClause += ` AND (u.name ILIKE $${paramCount} OR u.phone ILIKE $${paramCount} OR u.email ILIKE $${paramCount})`;
        params.push(`%${search}%`);
    }

    paramCount++;
    const countResult = await db.query(
        `SELECT COUNT(*)::int AS c FROM users u ${
            whereClause.replace('AND', 'WHERE')
        }`,
        params
    );
    const total = Number(countResult.rows[0].c);

    paramCount++;
    const result = await db.query(
        `SELECT u.id, u.phone, u.email, u.name, u.role, u.verified, u.is_available,
                u.latitude, u.longitude, u.last_seen_at, u.total_jobs, u.total_money,
                u.created_at, u.updated_at
         FROM users u ${
             whereClause.replace('AND', 'WHERE')
         }
         ORDER BY u.created_at DESC
         LIMIT 50 OFFSET 0`,
        params
    );

    res.json({
        success: true,
        users: result.rows.map((u) => ({
            id: u.id,
            phone: u.phone,
            email: u.email,
            name: u.name,
            role: u.role,
            verified: u.verified,
            isAvailable: u.is_available,
            location: u.latitude && u.longitude ? { lat: Number(u.latitude), lng: Number(u.longitude) } : null,
            lastSeen: u.last_seen_at,
            totalJobs: Number(u.total_jobs || 0),
            totalMoney: Number(u.total_money || 0),
            createdAt: u.created_at,
        })),
        pagination: { total, limit: 50, offset: 0 },
    });
});

/**
 * GET /api/admin/users/:id
 * Récupérer les détails d'un utilisateur spécifique
 * @param {import('express').Request} req - Requête Express
 * @param {import('express').Response} res - Réponse Express
 * @param {import('pg').Pool} db - Pool de base de données
 * @param {import('params').params} req.params - Paramètres de route
 */
exports.getUser = asyncHandler(async (req, res, db) => {
    if (req.user.role !== 'admin') {
        throw new HttpError(403, 'Accès administrateur requis.');
    }

    const id = req.params.id;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id))) {
        throw new HttpError(400, 'Identifiant utilisateur invalide.');
    }

    const result = await db.query(
        `SELECT u.id, u.phone, u.email, u.name, u.role, u.verified, u.is_available,
                u.latitude, u.longitude, u.last_seen_at, u.total_jobs, u.total_money,
                u.created_at, u.updated_at,
                (SELECT COUNT(*)::int FROM interventions WHERE mechanic_id = u.id) AS interventions_assigned,
                (SELECT COUNT(*)::int FROM interventions WHERE driver_id = u.id) AS interventions_driven
         FROM users u WHERE u.id = $1`,
        [id]
    );

    const user = result.rows[0];
    if (!user) {
        throw new HttpError(404, 'Utilisateur introuvable.');
    }

    res.json({
        success: true,
        user: {
            id: user.id,
            phone: user.phone,
            email: user.email,
            name: user.name,
            role: user.role,
            verified: user.verified,
            isAvailable: user.is_available,
            location: user.latitude && user.longitude ? { lat: Number(user.latitude), lng: Number(user.longitude) } : null,
            lastSeen: user.last_seen_at,
            totalJobs: Number(user.total_jobs || 0),
            totalMoney: Number(user.total_money || 0),
            interventionsAssigned: Number(user.interventions_assigned || 0),
            interventionsDriven: Number(user.interventions_driven || 0),
            createdAt: user.created_at,
            updatedAt: user.updated_at,
        },
    });
});

/**
 * PATCH /api/admin/users/:id
 * Mettre à jour un utilisateur (verrouiller/débloquer, modifier le rôle, etc.)
 * @param {import('express').Request} req - Requête Express
 * @param {import('express').Response} res - Réponse Express
 * @param {import('pg').Pool} db - Pool de base de données
 * @param {import('body').body} req.body - Corps de la requête
 * @param {import('params').params} req.params - Paramètres de route
 */
exports.updateUser = asyncHandler(async (req, res, db) => {
    if (req.user.role !== 'admin') {
        throw new HttpError(403, 'Accès administrateur requis.');
    }

    const id = req.params.id;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id))) {
        throw new HttpError(400, 'Identifiant utilisateur invalide.');
    }

    const { role, verified, isAvailable } = req.body;
    const updates = [];
    const params = [];
    let paramCount = 0;

    if (role) {
        paramCount++;
        if (!['driver', 'mechanic', 'admin'].includes(role)) {
            throw new HttpError(400, 'Rôle invalide. Doit être driver, mechanic ou admin.');
        }
        updates.push(`role = $${paramCount}`);
        params.push(role);
    }
    if (verified !== undefined) {
        paramCount++;
        updates.push(`verified = $${paramCount}`);
        params.push(verified);
    }
    if (isAvailable !== undefined) {
        paramCount++;
        if (typeof isAvailable !== 'boolean') {
            throw new HttpError(400, 'isAvailable doit être un booléen.');
        }
        updates.push(`is_available = $${paramCount}`);
        params.push(isAvailable);
    }

    if (updates.length === 0) {
        throw new HttpError(400, 'Aucune mise à jour fournie.');
    }

    paramCount++;
    updates.push(`updated_at = NOW()`);
    params.push(id);

    const result = await db.query(
        `UPDATE users SET ${updates.join(', ')} WHERE id = $${params.length} RETURNING id, phone, email, name, role, verified, is_available, updated_at`,
        params
    );

    res.json({
        success: true,
        user: {
            id: result.rows[0].id,
            phone: result.rows[0].phone,
            email: result.rows[0].email,
            name: result.rows[0].name,
            role: result.rows[0].role,
            verified: result.rows[0].verified,
            isAvailable: result.rows[0].is_available,
            updatedAt: result.rows[0].updated_at,
        },
        message: 'Utilisateur mis à jour avec succès.',
    });
});

/**
 * GET /api/admin/interventions
 * Liste toutes les interventions avec filtres optionnels
 * @param {import('express').Request} req - Requête Express
 * @param {import('express').Response} res - Réponse Express
 * @param {import('pg').Pool} db - Pool de base de données
 * @param {import('query').QueryResult} req.query - Paramètres de requête
 */
exports.listInterventions = asyncHandler(async (req, res, db) => {
    if (req.user.role !== 'admin') {
        throw new HttpError(403, 'Accès administrateur requis.');
    }

    const status = req.query.status || null;
    const mechanicId = req.query.mechanicId || null;
    const driverId = req.query.driverId || null;
    const search = req.query.search || null;
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 20, 100);
    const offset = (page - 1) * limit;

    let whereClause = '';
    const params = [];
    let paramCount = 0;

    if (status) {
        paramCount++;
        whereClause += ` AND i.status = $${paramCount}`;
        params.push(status);
    }
    if (mechanicId) {
        paramCount++;
        whereClause += ` AND i.mechanic_id = $${paramCount}`;
        params.push(mechanicId);
    }
    if (driverId) {
        paramCount++;
        whereClause += ` AND i.driver_id = $${paramCount}`;
        params.push(driverId);
    }
    if (search) {
        paramCount++;
        whereClause += ` AND (i.panne_type ILIKE $${paramCount} OR i.description ILIKE $${paramCount} OR i.address ILIKE $${paramCount})`;
        params.push(`%${search}%`);
    }

    const countResult = await db.query(
        `SELECT COUNT(*)::int AS c FROM interventions i ${
            whereClause ? 'WHERE ' + whereClause.replace(/^\s*AND\s+/, '') : ''
        }`,
        params
    );
    const total = Number(countResult.rows[0].c);

    const result = await db.query(
        `SELECT i.id, i.panne_type, i.description, i.status, i.quoted_price, i.final_price,
                i.quote_status, i.quoted_at, i.accepted_at, i.en_route_at, i.completed_at, i.cancelled_at,
                i.estimated_price,
                u1.name AS driver_name, u1.phone AS driver_phone,
                u2.name AS mechanic_name, u2.phone AS mechanic_phone,
                i.created_at, i.updated_at
         FROM interventions i
         LEFT JOIN users u1 ON i.driver_id = u1.id
         LEFT JOIN users u2 ON i.mechanic_id = u2.id
         WHERE 1=1 ${whereClause}
         ORDER BY i.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
    );

    res.json({
        success: true,
        interventions: result.rows.map((i) => ({
            id: i.id,
            panneType: i.panne_type,
            description: i.description,
            status: i.status,
            quotedPrice: i.quoted_price,
            finalPrice: i.final_price,
            quoteStatus: i.quote_status,
            estimatedPrice: i.estimated_price,
            quotedAt: i.quoted_at,
            acceptedAt: i.accepted_at,
            enRouteAt: i.en_route_at,
            completedAt: i.completed_at,
            cancelledAt: i.cancelled_at,
            createdAt: i.created_at,
            driver: i.driver_name ? { name: i.driver_name, phone: i.driver_phone } : null,
            mechanic: i.mechanic_name ? { name: i.mechanic_name, phone: i.mechanic_phone } : null,
        })),
        pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
    });
});

/**
 * GET /api/admin/interventions/:id
 * Récupérer les détails d'une intervention spécifique
 * @param {import('express').Request} req - Requête Express
 * @param {import('express').Response} res - Réponse Express
 * @param {import('pg').Pool} db - Pool de base de données
 * @param {import('params').params} req.params - Paramètres de route
 */
exports.getIntervention = asyncHandler(async (req, res, db) => {
    if (req.user.role !== 'admin') {
        throw new HttpError(403, 'Accès administrateur requis.');
    }

    const id = req.params.id;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id))) {
        throw new HttpError(400, 'Identifiant intervention invalide.');
    }

    const result = await db.query(
        `SELECT i.*, 
                u1.name AS driver_name, u1.phone AS driver_phone,
                u2.name AS mechanic_name, u2.phone AS mechanic_phone
         FROM interventions i
         LEFT JOIN users u1 ON i.driver_id = u1.id
         LEFT JOIN users u2 ON i.mechanic_id = u2.id
         WHERE i.id = $1`,
        [id]
    );

    const intervention = result.rows[0];
    if (!intervention) {
        throw new HttpError(404, 'Intervention introuvable.');
    }

    res.json({
        success: true,
        intervention: {
            id: intervention.id,
            panneType: intervention.panne_type,
            description: intervention.description,
            status: intervention.status,
            quotedPrice: intervention.quoted_price,
            finalPrice: intervention.final_price,
            quoteStatus: intervention.quote_status,
            quotedAt: intervention.quoted_at,
            estimatedPrice: intervention.estimated_price,
            acceptedAt: intervention.accepted_at,
            enRouteAt: intervention.en_route_at,
            completedAt: intervention.completed_at,
            cancelledAt: intervention.cancelled_at,
            createdAt: intervention.created_at,
            driver: intervention.driver_name ? { name: intervention.driver_name, phone: intervention.driver_phone } : null,
            mechanic: intervention.mechanic_name ? { name: intervention.mechanic_name, phone: intervention.mechanic_phone } : null,
        },
    });
});

/**
 * PATCH /api/admin/interventions/:id/status
 * Mettre à jour le statut d'une intervention
 * @param {import('express').Request} req - Requête Express
 * @param {import('express').Response} res - Réponse Express
 * @param {import('pg').Pool} db - Pool de base de données
 * @param {import('body').body} req.body - Corps de la requête
 * @param {import('params').params} req.params - Paramètres de route
 */
exports.updateInterventionStatus = asyncHandler(async (req, res, db) => {
    if (req.user.role !== 'admin') {
        throw new HttpError(403, 'Accès administrateur requis.');
    }

    const id = req.params.id;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id))) {
        throw new HttpError(400, 'Identifiant intervention invalide.');
    }

    const { status } = req.body;
    const validStatuses = ['pending', 'accepted', 'en_route', 'completed', 'cancelled'];
    if (!status || !validStatuses.includes(status)) {
        throw new HttpError(400, `Statut invalide. Doit être l'un des suivants : ${validStatuses.join(', ')}.`);
    }

    const result = await db.query(
        `UPDATE interventions SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING id, status, updated_at`,
        [status, id]
    );

    res.json({
        success: true,
        intervention: {
            id: result.rows[0].id,
            status: result.rows[0].status,
            updatedAt: result.rows[0].updated_at,
        },
        message: 'Statut de l\'intervention mis à jour avec succès.',
    });
});

/**
 * POST /api/admin/interventions/:id/assign
 * Assigner un mécanicien à une intervention (admin only)
 * @param {import('express').Request} req - Requête Express
 * @param {import('express').Response} res - Réponse Express
 * @param {import('pg').Pool} db - Pool de base de données
 * @param {import('body').body} req.body - Corps de la requête
 * @param {import('params').params} req.params - Paramètres de route
 */
exports.assignMechanic = asyncHandler(async (req, res, db) => {
    if (req.user.role !== 'admin') {
        throw new HttpError(403, 'Accès administrateur requis.');
    }

    const id = req.params.id;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id))) {
        throw new HttpError(400, 'Identifiant intervention invalide.');
    }

    const { mechanicId } = req.body;

    if (!mechanicId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(mechanicId))) {
        throw new HttpError(400, 'ID du mécanicien requis et invalide.');
    }

    // Vérifier que le mécanicien existe
    const mechanicCheck = await db.query('SELECT id, role, is_available FROM users WHERE id = $1 AND role = \'mechanic\'', [mechanicId]);
    if (mechanicCheck.rows.length === 0) {
        throw new HttpError(404, 'Mécanicien introuvable ou ne pas avoir le rôle mechanic.');
    }

    const result = await db.query(
        `UPDATE interventions SET mechanic_id = $1, status = 'accepted', updated_at = NOW() WHERE id = $2 RETURNING id, mechanic_id, status, updated_at`,
        [mechanicId, id]
    );

    res.json({
        success: true,
        intervention: {
            id: result.rows[0].id,
            mechanicId: result.rows[0].mechanic_id,
            status: result.rows[0].status,
        },
        message: 'Mécanicien assigné avec succès.',
    });
});

/**
 * DELETE /api/admin/users/:id
 * Supprimer un utilisateur (admin only)
 * ⚠️ Attention : supprime aussi ses interventions et données associées
 * @param {import('express').Request} req - Requête Express
 * @param {import('express').Response} res - Réponse Express
 * @param {import('pg').Pool} db - Pool de base de données
 * @param {import('params').params} req.params - Paramètres de route
 */
exports.deleteUser = asyncHandler(async (req, res, db) => {
    if (req.user.role !== 'admin') {
        throw new HttpError(403, 'Accès administrateur requis.');
    }

    const id = req.params.id;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id))) {
        throw new HttpError(400, 'Identifiant utilisateur invalide.');
    }

    // Ne pas permettre de supprimer soi-même
    if (id === req.user.id) {
        throw new HttpError(400, 'Impossible de supprimer votre propre compte.');
    }

    // Transaction : supprimer d'abord les interventions, puis l'utilisateur
    await db.query('BEGIN');

    try {
        // Supprimer les interventions de l'utilisateur
        await db.query('DELETE FROM interventions WHERE driver_id = $1 OR mechanic_id = $1', [id]);

        // Supprimer les push subscriptions de l'utilisateur
        await db.query('DELETE FROM push_subscriptions WHERE user_id = $1', [id]);

        // Supprimer l'utilisateur
        const result = await db.query('DELETE FROM users WHERE id = $1 RETURNING id, name, phone', [id]);

        await db.query('COMMIT');

        res.json({
            success: true,
            user: {
                id: result.rows[0].id,
                name: result.rows[0].name,
                phone: result.rows[0].phone,
            },
            message: 'Utilisateur et toutes ses données ont été supprimés avec succès.',
        });
    } catch (err) {
        await db.query('ROLLBACK');
        throw err;
    }
});

/**
 * GET /api/admin/health
 * Vérification de santé du système (admin only)
 * @param {import('express').Request} req - Requête Express
 * @param {import('express').Response} res - Réponse Express
 * @param {import('pg').Pool} db - Pool de base de données
 */
exports.healthCheck = asyncHandler(async (req, res, db) => {
    if (req.user.role !== 'admin') {
        throw new HttpError(403, 'Accès administrateur requis.');
    }

    const client = db; // Use the provided db pool directly
    let dbStatus = 'down';
    let dbLatency = 0;

    try {
        const start = Date.now();
        await client.query('SELECT 1');
        const end = Date.now();
        dbLatency = end - start;
        dbStatus = 'up';
    } catch (err) {
        dbStatus = 'error';
    }

    res.json({
        success: true,
        health: {
            database: dbStatus,
            latencyMs: dbLatency,
            uptime: process.uptime().toFixed(0),
            timestamp: new Date().toISOString(),
        },
    });
});

module.exports = {
    stats: exports.stats,
    listUsers: exports.listUsers,
    getUser: exports.getUser,
    updateUser: exports.updateUser,
    listInterventions: exports.listInterventions,
    getIntervention: exports.getIntervention,
    updateInterventionStatus: exports.updateInterventionStatus,
    assignMechanic: exports.assignMechanic,
    deleteUser: exports.deleteUser,
    healthCheck: exports.healthCheck,
};