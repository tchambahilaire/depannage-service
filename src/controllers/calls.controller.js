const asyncHandler = require('../utils/async-handler');
const { isUuid } = require('../utils/validate');
const HttpError = require('../utils/http-error');

function mapCall(row) {
  if (!row) return null;
  return {
    id: row.id,
    callerId: row.caller_id,
    callerName: row.caller_name || null,
    calleeId: row.callee_id,
    calleeName: row.callee_name || null,
    status: row.status,
    startedAt: row.started_at,
    answeredAt: row.answered_at || null,
    endedAt: row.ended_at || null,
    durationSeconds: Number(row.duration_seconds || 0),
    createdAt: row.created_at,
  };
}

exports.list = (db) => asyncHandler(async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 30, 1), 100);
  const result = await db.query(
    `SELECT c.*, ca.name AS caller_name, ce.name AS callee_name
       FROM calls c
       JOIN users ca ON ca.id = c.caller_id
       JOIN users ce ON ce.id = c.callee_id
      WHERE c.caller_id = $1 OR c.callee_id = $1
      ORDER BY c.created_at DESC
      LIMIT $2`,
    [req.user.id, limit]
  );
  res.json({ success: true, calls: result.rows.map(mapCall) });
});

exports.create = (db) => asyncHandler(async (req, res) => {
  const { calleeId, status } = req.body || {};
  if (!isUuid(calleeId)) throw new HttpError(400, 'Destinataire invalide.');
  if (calleeId === req.user.id) throw new HttpError(400, 'Appel vers soi-même impossible.');

  const callee = await db.query('SELECT id FROM users WHERE id = $1 LIMIT 1', [calleeId]);
  if (!callee.rows[0]) throw new HttpError(404, 'Destinataire introuvable.');

  // Le client ne peut pas forger un statut final : seul 'ringing' (appel
  // initié) ou, à défaut, 'missed' sont acceptés à la création.
  const finalStatus = status === 'ringing' ? 'ringing' : 'missed';
  const result = await db.query(
    `INSERT INTO calls (caller_id, callee_id, status)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [req.user.id, calleeId, finalStatus]
  );
  res.status(201).json({ success: true, call: mapCall(result.rows[0]) });
});

exports.update = (db) => asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!isUuid(id)) throw new HttpError(400, 'Identifiant invalide.');
  const { status, durationSeconds } = req.body || {};
  const allowed = ['answered', 'missed', 'rejected', 'ended', 'unavailable'];
  if (status && !allowed.includes(status)) throw new HttpError(400, 'Statut invalide.');

  const fields = [];
  const values = [];
  let n = 0;
  if (status) { n++; fields.push(`status = $${n}`); values.push(status); }
  if (status === 'answered') { fields.push(`answered_at = COALESCE(answered_at, NOW())`); }
  if (status === 'ended' || status === 'missed' || status === 'rejected' || status === 'unavailable') { fields.push(`ended_at = COALESCE(ended_at, NOW())`); }
  if (durationSeconds !== undefined) {
    const d = Math.max(0, parseInt(durationSeconds, 10) || 0);
    n++; fields.push(`duration_seconds = $${n}`); values.push(d);
  }
  if (!fields.length) throw new HttpError(400, 'Aucune mise à jour.');

  n++; values.push(id);
  n++; values.push(req.user.id);

  const result = await db.query(
    `UPDATE calls SET ${fields.join(', ')}
      WHERE id = $${n - 1} AND (caller_id = $${n} OR callee_id = $${n})
      RETURNING *`,
    values
  );
  if (!result.rows[0]) throw new HttpError(404, 'Appel introuvable.');
  res.json({ success: true, call: mapCall(result.rows[0]) });
});
