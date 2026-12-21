// Push web (VAPID) optionnel.
// web-push v4 est ESM : on le charge en import() dynamique pour éviter
// le warning "CommonJS module ... loading ES Module ... require()" sous Node 20+.
let webpushPromise;
let configuredFor = null;

function getWebpush() {
  if (!webpushPromise) {
    webpushPromise = import('web-push')
      .then((mod) => mod.default || mod)
      .catch(() => null);
  }
  return webpushPromise;
}

async function configurePush() {
  const webpush = await getWebpush();
  if (!webpush) return null;
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:support@depannage.cm';
  if (!publicKey || !privateKey) return null;
  const key = `${subject}|${publicKey}|${privateKey}`;
  if (configuredFor !== key) {
    try {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      configuredFor = key;
    } catch (e) {
      console.warn('[push] configuration invalide:', e.message);
      return null;
    }
  }
  return webpush;
}

async function sendPushToUser(db, userId, payload) {
  const webpush = await configurePush();
  if (!webpush || !db) return { sent: 0 };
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
