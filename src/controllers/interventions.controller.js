const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { validateIntervention, validateStatusUpdate } = require('../utils/validate');
const { newId, mapIntervention } = require('../utils/serializers');
const { sendInterventionNotificationEmail } = require('../utils/mailer');

const WITH_NAMES = `
    SELECT i.*, d.name AS driver_name, d.phone AS driver_phone, d.email AS driver_email,
           m.name AS mechanic_name, m.phone AS mechanic_phone, m.email AS mechanic_email
      FROM interventions i
      JOIN users d ON d.id = i.driver_id
      LEFT JOIN users m ON m.id = i.mechanic_id
`;

// Envoi d'email best-effort : un échec SMTP ne doit jamais bloquer l'API.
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

const TRANSITIONS = {
    pending: ['cancelled', 'accepted'],
    accepted: ['en_route', 'completed', 'cancelled'],
    en_route: ['completed', 'cancelled'],
    completed: [],
    cancelled: [],
};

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

exports.create = (db) => asyncHandler(async (req, res) => {
    if (req.user.role !== 'driver' && req.user.role !== 'admin') {
        throw new HttpError(403, 'Seul un chauffeur peut créer une intervention.');
    }

    const data = validateIntervention(req.body);

    if (data.mechanicId) {
        const mechanic = await db.query(
            "SELECT id, verified, is_available FROM users WHERE id = $1 AND role = 'mechanic'",
            [data.mechanicId]
        );
        if (!mechanic.rows[0]) throw new HttpError(404, 'Mécanicien introuvable.');
        if (mechanic.rows[0].verified !== true) {
            throw new HttpError(409, 'Ce mécanicien n’est pas encore validé.');
        }
        if (mechanic.rows[0].is_available !== true) {
            throw new HttpError(409, 'Ce mécanicien n’est pas disponible pour le moment.');
        }
    }

    const result = await db.query(
        `INSERT INTO interventions
            (id, driver_id, mechanic_id, panne_type, description, latitude, longitude, address, estimated_price)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
            newId(),
            req.user.id,
            data.mechanicId,
            data.panneType,
            data.description,
            data.latitude,
            data.longitude,
            data.address,
            data.estimatedPrice,
        ]
    );

    const row = await findIntervention(db, result.rows[0].id);

    await notifyIntervention(
        row.driver_email,
        row.driver_name,
        interventionMailDetails(row, 'created', 'driver')
    );

    res.status(201).json({ success: true, intervention: mapIntervention(row) });
});

exports.list = (db) => asyncHandler(async (req, res) => {
    let where;
    let params;

    if (req.user.role === 'driver') {
        where = 'WHERE i.driver_id = $1';
        params = [req.user.id];
    } else if (req.user.role === 'mechanic') {
        where = "WHERE i.mechanic_id = $1 OR i.status = 'pending'";
        params = [req.user.id];
    } else {
        where = '';
        params = [];
    }

    const result = await db.query(
        `${WITH_NAMES} ${where} ORDER BY i.created_at DESC LIMIT 200`,
        params
    );
    res.json({ success: true, interventions: result.rows.map(mapIntervention) });
});

exports.getOne = (db) => asyncHandler(async (req, res) => {
    const row = await findIntervention(db, req.params.id);
    if (!row) throw new HttpError(404, 'Intervention introuvable.');
    assertCanView(req.user, row);
    res.json({ success: true, intervention: mapIntervention(row) });
});

exports.accept = (db) => asyncHandler(async (req, res) => {
    if (req.user.role !== 'mechanic') {
        throw new HttpError(403, 'Seul un mécanicien peut accepter une intervention.');
    }

    const mechanic = await db.query('SELECT verified, is_available FROM users WHERE id = $1 LIMIT 1', [req.user.id]);
    if (!mechanic.rows[0] || mechanic.rows[0].verified !== true) {
        throw new HttpError(403, 'Votre compte doit être validé par un administrateur avant de recevoir des interventions.');
    }
    if (mechanic.rows[0].is_available !== true) {
        throw new HttpError(409, 'Vous devez être disponible pour accepter une intervention.');
    }

    const result = await db.query(
        `UPDATE interventions
            SET mechanic_id = $1, status = 'accepted', updated_at = NOW()
          WHERE id = $2
            AND status = 'pending'
            AND (mechanic_id IS NULL OR mechanic_id = $1)
          RETURNING id`,
        [req.user.id, req.params.id]
    );

    if (!result.rows[0]) {
        throw new HttpError(409, 'Intervention indisponible ou déjà prise en charge.');
    }

    const row = await findIntervention(db, req.params.id);

    await notifyIntervention(
        row.driver_email,
        row.driver_name,
        interventionMailDetails(row, 'accepted', 'driver')
    );

    res.json({ success: true, intervention: mapIntervention(row) });
});

exports.updateStatus = (db) => asyncHandler(async (req, res) => {
    const { status } = validateStatusUpdate(req.body);
    const current = await findIntervention(db, req.params.id);

    if (!current) throw new HttpError(404, 'Intervention introuvable.');
    assertCanView(req.user, current);

    if (req.user.role === 'driver') {
        if (current.driver_id !== req.user.id) {
            throw new HttpError(403, 'Accès à cette intervention refusé.');
        }
        if (status !== 'cancelled') {
            throw new HttpError(403, 'Un chauffeur peut uniquement annuler son intervention.');
        }
    }

    if (req.user.role === 'mechanic' && current.mechanic_id !== req.user.id) {
        throw new HttpError(403, 'Seul le mécanicien assigné peut modifier cette intervention.');
    }

    if (!TRANSITIONS[current.status].includes(status)) {
        throw new HttpError(409, `Transition ${current.status} → ${status} interdite.`);
    }

    const client = typeof db.connect === 'function' ? await db.connect() : null;
    const runner = client || db;

    try {
        if (client) await client.query('BEGIN');

        await runner.query(
            'UPDATE interventions SET status = $1, updated_at = NOW() WHERE id = $2',
            [status, current.id]
        );

        if (status === 'completed' && current.mechanic_id) {
            const amount = Number(current.estimated_price || 0);
            await runner.query(
                `UPDATE users
                    SET total_jobs = total_jobs + 1,
                        total_money = total_money + $1,
                        updated_at = NOW()
                  WHERE id = $2`,
                [amount, current.mechanic_id]
            );
        }

        if (client) await client.query('COMMIT');
    } catch (error) {
        if (client) await client.query('ROLLBACK');
        throw error;
    } finally {
        if (client) client.release();
    }

    const row = await findIntervention(db, current.id);

    // Notification du chauffeur pour chaque changement de statut
    // (accepted / en_route / completed / cancelled).
    if (['accepted', 'en_route', 'completed', 'cancelled'].includes(status)) {
        await notifyIntervention(
            row.driver_email,
            row.driver_name,
            interventionMailDetails(row, status, 'driver')
        );
    }

    // Si le chauffeur annule une intervention déjà assignée, prévenir le mécanicien.
    if (status === 'cancelled' && req.user.role === 'driver' && row.mechanic_id) {
        await notifyIntervention(
            row.mechanic_email,
            row.mechanic_name,
            interventionMailDetails(row, 'cancelled', 'mechanic')
        );
    }

    res.json({ success: true, intervention: mapIntervention(row) });
});
