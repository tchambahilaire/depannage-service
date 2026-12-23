const HttpError = require('../utils/http-error');
const { mapMechanic } = require('../utils/serializers');
const { sendInterventionNotificationEmail } = require('../utils/mailer');
const { notifyUser } = require('../utils/notify');
const { haversineKm, estimateEtaMinutes, estimatePrice } = require('../utils/geo');
const { sendPushToUser } = require('../utils/push');

const WITH_NAMES = `
    SELECT i.*, d.name AS driver_name, d.phone AS driver_phone, d.email AS driver_email,
           m.name AS mechanic_name, m.phone AS mechanic_phone, m.email AS mechanic_email
      FROM interventions i
      JOIN users d ON d.id = i.driver_id
      LEFT JOIN users m ON m.id = i.mechanic_id
`;

const TRANSITIONS = {
    pending: ['cancelled', 'accepted'],
    accepted: ['en_route', 'completed', 'cancelled'],
    en_route: ['completed', 'cancelled'],
    completed: [],
    cancelled: [],
};

const TIMESTAMP_COLUMNS = {
    accepted: 'accepted_at',
    en_route: 'en_route_at',
    completed: 'completed_at',
    cancelled: 'cancelled_at',
};

async function notifyIntervention(toEmail, userName, details) {
    if (!toEmail) return;
    try {
        await sendInterventionNotificationEmail(toEmail, userName, details);
    } catch (error) {
        console.error('[interventions] Erreur envoi mail intervention:', error.message);
    }
}

function interventionMailDetails(row, event, recipientRole) {
    return {
        event,
        recipientRole,
        panneType: row.panne_type,
        address: row.address,
        estimatedPrice: row.estimated_price,
        createdAt: row.created_at,
        mechanicName: row.mechanic_name || null,
    };
}

async function findIntervention(db, id) {
    const result = await db.query(`${WITH_NAMES} WHERE i.id = $1 LIMIT 1`, [id]);
    return result.rows[0] || null;
}

function assertCanView(user, row) {
    if (user.role === 'admin') return;
    if (user.role === 'driver' && row.driver_id === user.id) return;
    if (user.role === 'mechanic' && (row.mechanic_id === user.id || row.status === 'pending')) return;
    throw new HttpError(403, 'Accès à cette intervention refusé.');
}

function assertIsParticipant(user, row) {
    if (user.role === 'admin') return;
    if ((user.role === 'driver' && row.driver_id === user.id)
        || (user.role === 'mechanic' && row.mechanic_id === user.id)) return;
    throw new HttpError(403, 'Accès à cette intervention refusé.');
}

async function withTransaction(db, handler) {
    const client = typeof db.connect === 'function' ? await db.connect() : null;
    const runner = client || db;
    try {
        if (client) await runner.query('BEGIN');
        const result = await handler(runner);
        if (client) await runner.query('COMMIT');
        return result;
    } catch (error) {
        if (client) await runner.query('ROLLBACK');
        throw error;
    } finally {
        if (client) client.release();
    }
}

function pushSafe(db, userId, payload) {
    if (!userId) return;
    sendPushToUser(db, userId, payload).catch(() => {});
}

function computeEstimate(rowOrInput, mechanic) {
    const lat1 = rowOrInput.latitude;
    const lon1 = rowOrInput.longitude;
    const lat2 = mechanic && (mechanic.latitude ?? mechanic.lat);
    const lon2 = mechanic && (mechanic.longitude ?? mechanic.lon);
    const distanceKm = haversineKm(lat1, lon1, lat2, lon2);
    const etaMinutes = estimateEtaMinutes(distanceKm);
    const suggestedPrice = estimatePrice({
        basePrice: (mechanic && (mechanic.base_price ?? mechanic.basePrice)) || rowOrInput.basePrice || 5000,
        distanceKm: distanceKm || 0,
        panneType: rowOrInput.panneType || rowOrInput.panne_type,
    });
    return { distanceKm, etaMinutes, suggestedPrice };
}

async function rankMechanicsForIntervention(db, intervention, { limit = 10 } = {}) {
    const result = await db.query(
        `SELECT u.id, u.name, u.phone, u.workshop_name, u.base_price, u.neighborhood,
                u.rating, u.total_jobs, u.is_available, u.verified, u.latitude, u.longitude,
                u.last_location_at, u.last_seen_at,
                COALESCE(r.review_count, 0)::int AS review_count,
                COALESCE(active.jobs, 0)::int AS active_jobs
           FROM users u
           LEFT JOIN (
               SELECT mechanic_id, COUNT(*)::int AS review_count
                 FROM reviews GROUP BY mechanic_id
           ) r ON r.mechanic_id = u.id
           LEFT JOIN (
               SELECT mechanic_id, COUNT(*)::int AS jobs
                 FROM interventions
                WHERE status IN ('accepted', 'en_route')
                GROUP BY mechanic_id
           ) active ON active.mechanic_id = u.id
          WHERE u.role = 'mechanic' AND u.verified = TRUE AND u.is_available = TRUE`
    );

    const rows = result.rows.map((row) => {
        const distanceKm = haversineKm(intervention.latitude, intervention.longitude, row.latitude, row.longitude);
        const etaMinutes = estimateEtaMinutes(distanceKm);
        const suggestedPrice = estimatePrice({
            basePrice: row.base_price,
            distanceKm: distanceKm || 0,
            panneType: intervention.panne_type || intervention.panneType,
        });
        const distanceScore = distanceKm === null ? 0 : Math.max(0, 1 - Math.min(distanceKm, 30) / 30);
        const ratingScore = Math.min(5, Number(row.rating || 5)) / 5;
        const loadPenalty = Math.min(Number(row.active_jobs || 0), 5) * 0.05;
        const score = Number((distanceScore * 0.55 + ratingScore * 0.35 + 0.1 - loadPenalty).toFixed(4));
        return {
            ...mapMechanic(row),
            distanceKm: distanceKm === null ? null : Number(distanceKm.toFixed(2)),
            etaMinutes,
            suggestedPrice,
            activeJobs: Number(row.active_jobs || 0),
            score,
        };
    });

    rows.sort((a, b) => {
        const da = a.distanceKm === null ? Infinity : a.distanceKm;
        const dbDistance = b.distanceKm === null ? Infinity : b.distanceKm;
        if (da !== dbDistance) return da - dbDistance;
        if (b.score !== a.score) return b.score - a.score;
        return Number(b.rating || 0) - Number(a.rating || 0);
    });

    return rows.slice(0, limit);
}

async function notifyNearbyMechanics(db, intervention, candidates) {
    const top = (candidates || []).slice(0, 5);
    await Promise.allSettled(top.map(async (m) => {
        await notifyUser(db, m.id, {
            type: 'intervention',
            title: 'Nouvelle demande proche',
            body: `${intervention.panne_type} — ${intervention.address || 'adresse à préciser'}${m.distanceKm !== null ? ` (~${m.distanceKm} km)` : ''}`,
            interventionId: intervention.id,
        });
        await sendPushToUser(db, m.id, {
            title: 'Nouvelle demande proche',
            body: `${intervention.panne_type}${m.distanceKm !== null ? ` à ~${m.distanceKm} km` : ''}`,
            url: '/',
        });
    }));
}

function buildTimeline(row) {
    const events = [];
    const add = (at, type, label, extra = undefined) => {
        if (at) events.push({ at, type, label, ...(extra ? { meta: extra } : {}) });
    };
    add(row.created_at, 'created', 'Demande créée');
    add(row.quoted_at, 'quoted', 'Devis proposé');
    add(row.accepted_at, 'accepted', 'Intervention acceptée');
    add(row.en_route_at, 'en_route', 'Mécanicien en route');
    add(row.completed_at, 'completed', 'Intervention terminée');
    add(row.cancelled_at, 'cancelled', 'Intervention annulée', row.cancel_reason ? { reason: row.cancel_reason } : undefined);
    return events.sort((a, b) => new Date(a.at) - new Date(b.at));
}

module.exports = {
    WITH_NAMES,
    TRANSITIONS,
    TIMESTAMP_COLUMNS,
    notifyIntervention,
    interventionMailDetails,
    findIntervention,
    assertCanView,
    assertIsParticipant,
    withTransaction,
    pushSafe,
    computeEstimate,
    rankMechanicsForIntervention,
    notifyNearbyMechanics,
    buildTimeline,
};
