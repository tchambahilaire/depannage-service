// Chargement gardé : le push est optionnel (clés VAPID non obligatoires).
// Un module absent ne doit jamais empêcher le serveur de démarrer.
let webpush = null;
try {
  webpush = require('web-push');
} catch (_) {
  webpush = null;
}

let configured = false;

function configurePush() {
  if (!webpush) return false;
  if (configured) return true;
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:support@depannage.cm';
  if (!publicKey || !privateKey) return false;
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    configured = true;
    return true;
  } catch (e) {
    console.warn('[push] configuration invalide:', e.message);
    return false;
  }
}

async function sendPushToUser(db, userId, payload) {
  if (!configurePush() || !db) return { sent: 0 };
  let subs = [];
  try {
    const r = await db.query('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1', [userId]);
    subs = r.rows || [];
  } catch (_) {
    return { sent: 0 };
  }

  let sent = 0;
  for (const sub of subs) {
    const subscription = {
      endpoint: sub.endpoint,
      keys: { p256dh: sub.p256dh, auth: sub.auth },
    };
    try {
      await webpush.sendNotification(subscription, JSON.stringify(payload));
      sent += 1;
    } catch (err) {
      // subscription expirée/invalide
      if (err && (err.statusCode === 404 || err.statusCode === 410)) {
        try { await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [sub.endpoint]); } catch (_) {}
      }
    }
  }
  return { sent };
}

module.exports = { sendPushToUser, configurePush };
