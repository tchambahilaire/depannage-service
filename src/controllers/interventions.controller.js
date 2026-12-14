const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { validateIntervention, validateStatusUpdate } = require('../utils/validate');
const { newId, mapIntervention } = require('../utils/serializers');
const { sendInterventionNotificationEmail } = require('../utils/mailer');
const { notifyUser } = require('../utils/notify');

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

    notifyIntervention(
        row.driver_email,
        row.driver_name,
        interventionMailDetails(row, 'created', 'driver')
    );
    if (row.mechanic_id) {
        await notifyUser(db, row.mechanic_id, {
            type: 'intervention',
            title: 'Nouvelle intervention',
            body: `${row.panne_type} — ${row.address || 'adresse à préciser'}`,
            interventionId: row.id,
        });
    }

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

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 200, 1), 500);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    params.push(limit, offset);

    const result = await db.query(
        `${WITH_NAMES} ${where} ORDER BY i.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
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

    notifyIntervention(
        row.driver_email,
        row.driver_name,
        interventionMailDetails(row, 'accepted', 'driver')
    );
    await notifyUser(db, row.driver_id, {
        type: 'intervention',
        title: 'Intervention acceptée',
        body: `${row.mechanic_name || 'Un mécanicien'} a accepté votre demande.`,
        interventionId: row.id,
    });

    res.json({ success: true, intervention: mapIntervention(row) });
});

exports.updateStatus = (db) => asyncHandler(async (req, res) => {
    const { status, finalPrice } = validateStatusUpdate(req.body);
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

        // Transition atomique : le statut courant est revérifié dans le
        // UPDATE — deux clôtures concurrentes ne peuvent pas toutes deux
        // passer (anti double-comptage du revenu mécanicien).
        const updated = await runner.query(
            `UPDATE interventions
                SET status = $1, final_price = COALESCE($3, final_price), updated_at = NOW()
              WHERE id = $2 AND status = $4
              RETURNING id`,
            [status, current.id, finalPrice, current.status]
        );
        if (!updated.rows[0]) {
            throw new HttpError(409, 'Statut déjà modifié par une autre requête.');
        }

        if (status === 'completed' && current.mechanic_id) {
            const amount = Number(finalPrice ?? current.final_price ?? current.estimated_price ?? 0);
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
    // (accepted / en_route / completed / cancelled) — email en arrière-plan.
    if (['accepted', 'en_route', 'completed', 'cancelled'].includes(status)) {
        notifyIntervention(
            row.driver_email,
            row.driver_name,
            interventionMailDetails(row, status, 'driver')
        );
        await notifyUser(db, row.driver_id, {
            type: 'intervention',
            title: `Intervention ${status}`,
            body: `${row.panne_type} — ${row.address || ''}`,
            interventionId: row.id,
        });
    }

    // Si le chauffeur annule une intervention déjà assignée, prévenir le mécanicien.
    if (status === 'cancelled' && req.user.role === 'driver' && row.mechanic_id) {
        notifyIntervention(
            row.mechanic_email,
            row.mechanic_name,
            interventionMailDetails(row, 'cancelled', 'mechanic')
        );
        await notifyUser(db, row.mechanic_id, {
            type: 'intervention',
            title: 'Intervention annulée',
            body: `${row.panne_type} — ${row.address || ''}`,
            interventionId: row.id,
        });
    }

    res.json({ success: true, intervention: mapIntervention(row) });
});

// Photos avant/après (panne, réparation) : dataUrl JPEG compressée côté
// client, stockée telle quelle (max ~500 Ko) — stockage objet à brancher
// en production (URLs signées) sur cette même table.
exports.uploadMedia = (db) => asyncHandler(async (req, res) => {
    const row = await findIntervention(db, req.params.id);
    if (!row) throw new HttpError(404, 'Intervention introuvable.');
    assertCanView(req.user, row);

    const isParticipant = req.user.role === 'admin'
        || row.driver_id === req.user.id
        || row.mechanic_id === req.user.id;
    if (!isParticipant) throw new HttpError(403, 'Accès à cette intervention refusé.');

    const kind = req.body && ['before', 'after', 'other'].includes(req.body.kind) ? req.body.kind : 'other';
    const dataUrl = req.body && req.body.dataUrl;
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/') || dataUrl.length > 700_000) {
        throw new HttpError(400, 'Photo invalide ou trop volumineuse (max ~500 Ko).');
    }

    const inserted = await db.query(
        `INSERT INTO intervention_media (id, intervention_id, uploaded_by, kind, data_url)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, intervention_id, uploaded_by, kind, data_url, created_at`,
        [newId(), row.id, req.user.id, kind, dataUrl]
    );

    res.status(201).json({ success: true, media: inserted.rows[0] });
});

exports.listMedia = (db) => asyncHandler(async (req, res) => {
    const row = await findIntervention(db, req.params.id);
    if (!row) throw new HttpError(404, 'Intervention introuvable.');
    assertCanView(req.user, row);

    const result = await db.query(
        `SELECT id, intervention_id AS "interventionId", uploaded_by AS "uploadedBy",
                kind, data_url AS "dataUrl", created_at AS "createdAt"
           FROM intervention_media
          WHERE intervention_id = $1
          ORDER BY created_at ASC`,
        [row.id]
    );

    res.json({ success: true, media: result.rows });
});
