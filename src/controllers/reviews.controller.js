const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { validateReview, isUuid } = require('../utils/validate');
const { newId, mapReview } = require('../utils/serializers');
const { notifyUser } = require('../utils/notify');

const WITH_NAMES = `
    SELECT r.*, a.name AS author_name, m.name AS mechanic_name
      FROM reviews r
      JOIN users a ON a.id = r.author_id
      JOIN users m ON m.id = r.mechanic_id
`;

exports.list = (db) => asyncHandler(async (req, res) => {
    const mechanicId = req.query.mechanicId;
    if (mechanicId && !isUuid(mechanicId)) {
        throw new HttpError(400, 'Mécanicien invalide.');
    }

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 200);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const params = [];
    let where = '';
    if (mechanicId) {
        params.push(mechanicId);
        where = 'WHERE r.mechanic_id = $1';
    }
    params.push(limit, offset);
    const result = await db.query(
        `${WITH_NAMES}
          ${where}
          ORDER BY r.created_at DESC
          LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params
    );

    res.json({ success: true, reviews: result.rows.map(mapReview) });
});

exports.create = (db) => asyncHandler(async (req, res) => {
    if (req.user.role !== 'driver' && req.user.role !== 'admin') {
        throw new HttpError(403, 'Seul un chauffeur peut publier un avis.');
    }

    const data = validateReview(req.body);

    const mechanic = await db.query("SELECT id FROM users WHERE id = $1 AND role = 'mechanic'", [data.mechanicId]);
    if (!mechanic.rows[0]) throw new HttpError(404, 'Mécanicien introuvable.');

    // Avis uniquement après une intervention terminée du chauffeur avec ce
    // mécanicien : sans cela, les notes publiques sont falsifiables à l'infini.
    if (!data.interventionId) {
        throw new HttpError(400, 'Une intervention terminée est requise pour laisser un avis.');
    }
    const intervention = await db.query(
        `SELECT id FROM interventions
          WHERE id = $1 AND driver_id = $2 AND mechanic_id = $3 AND status = 'completed'`,
        [data.interventionId, req.user.id, data.mechanicId]
    );
    if (!intervention.rows[0]) {
        throw new HttpError(400, "L'intervention doit être terminée et vous appartenir.");
    }

    let inserted;
    try {
        inserted = await db.query(
            `INSERT INTO reviews (id, intervention_id, author_id, mechanic_id, rating, comment)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id`,
            [newId(), data.interventionId, req.user.id, data.mechanicId, data.rating, data.comment]
        );
    } catch (error) {
        if (error.code === '23505') throw new HttpError(409, 'Vous avez déjà évalué cette intervention.');
        throw error;
    }

    await db.query(
        `UPDATE users
            SET rating = COALESCE(
                    (SELECT ROUND(AVG(rating)::numeric, 1) FROM reviews WHERE mechanic_id = $1),
                    5.0
                ),
                updated_at = NOW()
          WHERE id = $1`,
        [data.mechanicId]
    );

    const result = await db.query(`${WITH_NAMES} WHERE r.id = $1 LIMIT 1`, [inserted.rows[0].id]);

    await notifyUser(db, data.mechanicId, {
        type: 'review',
        title: 'Nouvel avis',
        body: `${data.rating}/5 — ${data.comment || 'Sans commentaire'}`,
        interventionId: data.interventionId,
    });

    res.status(201).json({ success: true, review: mapReview(result.rows[0]) });
});
