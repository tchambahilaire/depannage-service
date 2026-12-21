const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { validateMessage, isUuid } = require('../utils/validate');
const { newId, mapMessage } = require('../utils/serializers');
const { notifyUser } = require('../utils/notify');

const WITH_NAMES = `
    SELECT m.*, s.name AS sender_name, r.name AS receiver_name
      FROM messages m
      JOIN users s ON s.id = m.sender_id
      JOIN users r ON r.id = m.receiver_id
`;

exports.list = (db) => asyncHandler(async (req, res) => {
    const peer = req.query.with;
    if (!isUuid(peer)) throw new HttpError(400, 'Destinataire invalide.');

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 200, 1), 500);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

    const result = await db.query(
        `${WITH_NAMES}
          WHERE (m.sender_id = $1 AND m.receiver_id = $2)
             OR (m.sender_id = $2 AND m.receiver_id = $1)
          ORDER BY m.created_at DESC, m.id DESC
          LIMIT $3 OFFSET $4`,
        [req.user.id, peer, limit, offset]
    );

    await db.query(
        `UPDATE messages
            SET read_at = NOW()
          WHERE receiver_id = $1 AND sender_id = $2 AND read_at IS NULL`,
        [req.user.id, peer]
    );

    // Les 200 derniers messages, replacés en ordre chronologique.
    res.json({
        success: true,
        messages: result.rows.map(mapMessage).reverse(),
        pagination: { limit, offset, count: result.rows.length },
    });
});

exports.send = (db) => asyncHandler(async (req, res) => {
    const data = validateMessage(req.body);
    if (data.to === req.user.id) throw new HttpError(400, 'Impossible de vous envoyer un message.');

    const recipient = await db.query('SELECT id FROM users WHERE id = $1', [data.to]);
    if (!recipient.rows[0]) throw new HttpError(404, 'Destinataire introuvable.');

    const inserted = await db.query(
        `INSERT INTO messages (id, sender_id, receiver_id, body)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [newId(), req.user.id, data.to, data.body]
    );

    const result = await db.query(`${WITH_NAMES} WHERE m.id = $1 LIMIT 1`, [inserted.rows[0].id]);

    await notifyUser(db, data.to, {
        type: 'message',
        title: 'Nouveau message',
        body: data.body,
    });

    res.status(201).json({ success: true, message: mapMessage(result.rows[0]) });
});
