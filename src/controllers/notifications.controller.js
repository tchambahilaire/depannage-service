const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const { isUuid } = require('../utils/validate');

function mapNotification(row) {
    if (!row) return null;
    return {
        id: row.id,
        type: row.type,
        title: row.title,
        body: row.body || '',
        interventionId: row.intervention_id || null,
        isRead: row.is_read === true,
        createdAt: row.created_at || null,
    };
}

exports.list = (db) => asyncHandler(async (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const unreadOnly = req.query.unread === 'true';

    const result = await db.query(
        `SELECT * FROM notifications
          WHERE user_id = $1 ${unreadOnly ? 'AND is_read = FALSE' : ''}
          ORDER BY created_at DESC
          LIMIT $2 OFFSET $3`,
        [req.user.id, limit, offset]
    );

    const countResult = await db.query(
        'SELECT COUNT(*)::int AS unread FROM notifications WHERE user_id = $1 AND is_read = FALSE',
        [req.user.id]
    );

    res.json({
        success: true,
        notifications: result.rows.map(mapNotification),
        unreadCount: Number((countResult.rows[0] || {}).unread || 0),
    });
});

exports.markRead = (db) => asyncHandler(async (req, res) => {
    const ids = req.body && Array.isArray(req.body.ids) ? req.body.ids.filter(isUuid) : null;

    if (ids && ids.length) {
        await db.query(
            'UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND id = ANY($2::uuid[])',
            [req.user.id, ids]
        );
    } else {
        await db.query(
            'UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE',
            [req.user.id]
        );
    }

    res.json({ success: true });
});

exports.markOneRead = (db) => asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(400, 'Identifiant invalide.');
    await db.query(
        'UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND id = $2',
        [req.user.id, req.params.id]
    );
    res.json({ success: true });
});
