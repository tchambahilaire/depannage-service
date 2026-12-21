const { WebSocketServer } = require('ws');
const env = require('../config/env');
const { verifyToken } = require('../utils/token');
const { sendPushToUser } = require('../utils/push');
const { consumeTicket } = require('./wsTickets');
const { isUuid } = require('../utils/validate');

const RING_TIMEOUT_MS = Math.max(1000, env.callRingTimeoutMs || 20000);

function safeSend(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function attachSignaling(server, { db } = {}) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 128 * 1024 });
  const clients = new Map(); // userId -> Set<ws>
  const pendingCalls = new Map(); // toUserId -> [{from, name, ts}]
  const MAX_PENDING_CALLS = 20;
  const lastSeenTouchedAt = new Map(); // userId -> ts (throttle UPDATE last_seen_at)

  function addClient(userId, ws) {
    if (!clients.has(userId)) clients.set(userId, new Set());
    clients.get(userId).add(ws);
  }

  function removeClient(userId, ws) {
    const set = clients.get(userId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) clients.delete(userId);
  }

  function sendToUser(userId, payload) {
    const set = clients.get(userId);
    if (!set) return false;
    let delivered = false;
    for (const ws of set) {
      if (ws.readyState === 1) delivered = true;
      safeSend(ws, payload);
    }
    return delivered;
  }

  function isOnline(userId) {
    const set = clients.get(userId);
    return !!(set && set.size > 0);
  }

  async function touchLastSeen(userId) {
    if (!db || !userId) return;
    const now = Date.now();
    const last = lastSeenTouchedAt.get(userId) || 0;
    if (now - last < 60_000) return;
    lastSeenTouchedAt.set(userId, now);
    try {
      await db.query('UPDATE users SET last_seen_at = NOW(), updated_at = NOW() WHERE id = $1', [userId]);
    } catch (_) { /* best effort */ }
  }

  async function recordCall({ callerId, calleeId, status, durationSeconds = 0 }) {
    if (!db) return null;
    try {
      // answered_at/ended_at calculés côté JS : réutiliser $3 (statut) dans des
      // CASE WHEN rend l'inférence de type PostgreSQL ambiguë (erreur 42P08).
      const now = new Date();
      const ended = ['ended', 'missed', 'rejected', 'unavailable'].includes(status);
      const result = await db.query(
        `INSERT INTO calls (caller_id, callee_id, status, duration_seconds, answered_at, ended_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [callerId, calleeId, status, Math.max(0, parseInt(durationSeconds, 10) || 0),
         status === 'answered' ? now : null, ended ? now : null]
      );
      return result.rows[0] ? result.rows[0].id : null;
    } catch (_) { return null; }
  }

  // Passe l'appel en 'unavailable' uniquement s'il sonne encore (pas s'il a déjà
  // été raccroché/refusé/répondu entre-temps). Retourne le nombre de lignes touchées.
  async function markCallUnavailable(callId) {
    if (!db || !callId) return 0;
    try {
      const result = await db.query(
        `UPDATE calls SET status = 'unavailable', ended_at = COALESCE(ended_at, NOW())
          WHERE id = $1 AND status = 'ringing'`,
        [callId]
      );
      return result.rowCount || 0;
    } catch (_) { return 0; }
  }

  // Retire les appels en attente (destinataire hors ligne) correspondant au filtre.
  function removePending(filter) {
    for (const [pendingTo, list] of pendingCalls) {
      const rest = list.filter((entry) => !filter(entry, pendingTo));
      if (rest.length) pendingCalls.set(pendingTo, rest);
      else pendingCalls.delete(pendingTo);
    }
  }

  async function updateCallStatus(callId, status, durationSeconds) {
    if (!db || !callId) return;
    try {
      const d = Math.max(0, parseInt(durationSeconds, 10) || 0);
      const ended = ['ended', 'missed', 'rejected', 'unavailable'].includes(status);
      // Booléens calculés côté JS (même raison que recordCall : éviter 42P08 sur $2).
      await db.query(
        `UPDATE calls
            SET status = $2,
                answered_at = CASE WHEN $3 THEN COALESCE(answered_at, NOW()) ELSE answered_at END,
                ended_at = CASE WHEN $4 THEN COALESCE(ended_at, NOW()) ELSE ended_at END,
                duration_seconds = CASE WHEN $5 > 0 THEN $5 ELSE duration_seconds END
          WHERE id = $1`,
        [callId, status, status === 'answered', ended, d]
      );
    } catch (_) { /* best effort */ }
  }

  // Heartbeat serveur : termine les connexions zombies (half-open).
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (client.isAlive === false) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      try { client.ping(); } catch (_) { /* socket en cours de fermeture */ }
    }
  }, 30_000);
  if (typeof heartbeat.unref === 'function') heartbeat.unref();
  wss.on('close', () => clearInterval(heartbeat));

  wss.on('connection', async (ws, req) => {
    let userId = null;

    try {
      const url = new URL(req.url, 'http://localhost');
      const ticket = url.searchParams.get('ticket');
      const token = url.searchParams.get('token');

      if (ticket) {
        // Ticket à usage unique émis après authentification complète.
        userId = await consumeTicket(ticket);
        if (!userId) throw new Error('ticket invalide');
      } else if (token) {
        const payload = verifyToken(token);
        userId = payload.sub;
        if (db && typeof db.query === 'function') {
          const result = await db.query('SELECT token_version FROM users WHERE id = $1 LIMIT 1', [userId]);
          const row = result.rows[0];
          if (!row || Number(row.token_version || 0) !== Number(payload.tv ?? 0)) {
            throw new Error('session révoquée');
          }
        }
      } else {
        safeSend(ws, { type: 'error', message: 'Authentification requise.' });
        ws.close();
        return;
      }
    } catch (error) {
      safeSend(ws, { type: 'error', message: 'Token invalide.' });
      ws.close();
      return;
    }

    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    ws.userId = userId;
    addClient(userId, ws);
    touchLastSeen(userId);
    safeSend(ws, { type: 'connected', userId });

    // Livrer les appels en attente (si l'utilisateur était hors ligne)
    const pending = pendingCalls.get(userId) || [];
    const now = Date.now();
    pendingCalls.delete(userId);
    for (const call of pending) {
      if (now - call.ts < 45000) {
        safeSend(ws, { type: 'call:initiate', from: call.from, name: call.name, queued: true });
      }
    }

    ws.on('message', async (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return safeSend(ws, { type: 'error', message: 'Message invalide.' });
      }

      const { type } = msg || {};

      if (type === 'ping') {
        touchLastSeen(userId);
        return safeSend(ws, { type: 'pong' });
      }

      if (type === 'presence') {
        const targetId = msg.to;
        return safeSend(ws, { type: 'presence', userId: targetId, online: isOnline(targetId) });
      }

      // Relais chat temps réel (le message est déjà sauvegardé via API)
      if (type === 'chat:notify') {
        const to = msg.to;
        if (isUuid(to) && to !== userId) {
          const delivered = sendToUser(to, { type: 'chat:new', from: userId, message: msg.message || null });
          if (!delivered) {
            const body = (msg.message && msg.message.body) ? String(msg.message.body).slice(0, 120) : 'Nouveau message';
            sendPushToUser(db, to, { title: 'Nouveau message', body, url: '/' }).catch(() => {});
          }
        }
        return;
      }

      // Indicateur "en train d'écrire"
      if (type === 'chat:typing') {
        const to = msg.to;
        if (isUuid(to) && to !== userId) {
          sendToUser(to, { type: 'chat:typing', from: userId, typing: !!msg.typing });
        }
        return;
      }

      // Suivi GPS temps réel d'une intervention (relayé au destinataire concerné)
      if (type === 'intervention:track') {
        const to = msg.to;
        const lat = Number(msg.latitude);
        const lng = Number(msg.longitude);
        if (isUuid(to) && to !== userId && Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
          sendToUser(to, {
            type: 'intervention:track',
            from: userId,
            interventionId: isUuid(msg.interventionId) ? msg.interventionId : null,
            latitude: lat,
            longitude: lng,
            etaMinutes: Number.isFinite(Number(msg.etaMinutes)) ? Number(msg.etaMinutes) : null,
            ts: Date.now(),
          });
        }
        return;
      }

      const callTypes = ['call:initiate', 'call:offer', 'call:answer', 'call:ice', 'call:reject', 'call:end'];
      if (callTypes.includes(type)) {
        const to = msg.to;
        if (!isUuid(to)) {
          return safeSend(ws, { type: 'error', message: 'Destinataire invalide.' });
        }
        if (to === userId) {
          return safeSend(ws, { type: 'error', message: 'Appel vers soi-même impossible.' });
        }

        if (type === 'call:initiate') {
          if ((pendingCalls.get(to) || []).length >= MAX_PENDING_CALLS && !isOnline(to)) {
            return safeSend(ws, { type: 'error', message: 'Trop d\'appels en attente pour ce destinataire.' });
          }
          ws.currentCall = { to, callId: await recordCall({ callerId: userId, calleeId: to, status: 'ringing' }), started: Date.now() };
          sendPushToUser(db, to, { title: 'Appel entrant', body: `${msg.name || 'Quelqu’un'} vous appelle sur Dépannage Service`, url: '/' }).catch(() => {});
        }
        if (type === 'call:answer') {
          // callee answered
          if (ws.currentCall && ws.currentCall.callId) updateCallStatus(ws.currentCall.callId, 'answered');
        }
        if (type === 'call:reject') {
          const set = clients.get(userId);
          // callee rejects: update caller's call record via DB lookup below
          if (db) {
            db.query(`UPDATE calls SET status='rejected', ended_at=NOW() WHERE callee_id=$1 AND caller_id=$2 AND status IN ('ringing')`, [userId, to]).catch(() => {});
          }
        }
        if (type === 'call:end') {
          // Annuler l'attente éventuelle (destinataire hors ligne) : l'appelant a raccroché,
          // ne pas basculer ensuite en 'unavailable' ni notifier un faux appel manqué.
          removePending((entry, pendingTo) =>
            (ws.currentCall && entry.callId && entry.callId === ws.currentCall.callId)
            || (entry.from === userId && pendingTo === to)
            || (entry.from === to && pendingTo === userId));
          const durationSeconds = Math.max(0, parseInt(msg.durationSeconds, 10) || 0);
          if (ws.currentCall && ws.currentCall.callId) {
            updateCallStatus(ws.currentCall.callId, 'ended', durationSeconds);
          } else if (db) {
            // callee ending: close matching ringing/answered call
            db.query(
              `UPDATE calls SET status='ended', ended_at=NOW(),
                 duration_seconds=CASE WHEN $3::int>0 THEN $3::int ELSE duration_seconds END
               WHERE id = (
                 SELECT id FROM calls
                  WHERE ((caller_id=$1 AND callee_id=$2) OR (caller_id=$2 AND callee_id=$1))
                    AND status IN ('ringing','answered')
                  ORDER BY created_at DESC LIMIT 1
               )`,
              [userId, to, durationSeconds]
            ).catch(() => {});
          }
        }

        const payload = { ...msg, from: userId };
        const delivered = sendToUser(to, payload);
        if (!delivered && type === 'call:initiate') {
          const callId = ws.currentCall ? ws.currentCall.callId : null;
          const entry = { from: userId, name: msg.name || 'Utilisateur', ts: Date.now(), callId };
          const list = pendingCalls.get(to) || [];
          list.push(entry);
          pendingCalls.set(to, list);
          setTimeout(async () => {
            // Toujours en attente ? (ni livré à la reconnexion, ni annulé par un raccrochement)
            const current = pendingCalls.get(to) || [];
            const idx = current.indexOf(entry);
            if (idx === -1) return;
            current.splice(idx, 1);
            if (current.length) pendingCalls.set(to, current); else pendingCalls.delete(to);
            if (isOnline(to)) return;
            // Notifier seulement si l'appel sonne encore en base (sinon déjà terminé).
            const updated = entry.callId ? await markCallUnavailable(entry.callId) : 1;
            if (!updated) return;
            sendPushToUser(db, to, { title: 'Appel manqué', body: `${msg.name || 'Quelqu’un'} a essayé de vous appeler`, url: '/' }).catch(() => {});
            sendToUser(userId, { type: 'call:unavailable', to, message: "L'utilisateur n'est pas en ligne." });
          }, RING_TIMEOUT_MS);
        }
        return;
      }
    });

    ws.on('close', () => { if (userId) { removeClient(userId, ws); touchLastSeen(userId); } });
    ws.on('error', () => { if (userId) { removeClient(userId, ws); } });
  });

  return wss;
}

module.exports = { attachSignaling };
