const CACHE_NAME = 'depannage-v4';

const PRECACHE = [
  './',
  './index.html',
  './offline.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/core.js',
  './js/dashboard.js',
  './js/chat.js',
  './js/calls.js',
  './images/logo.svg',
  './images/icon-192.png',
  './images/icon-512.png',
  './images/background.webp'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .catch(() => { /* précache best-effort : assets individuels mis en cache au fetch */ })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache : jamais les réponses API authentifiées ; navigations en
// network-first (repli page hors-ligne), assets same-origin en
// stale-while-revalidate (cache immédiat + refresh en arrière-plan).
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.pathname.includes('/api/')) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });

    if (req.mode === 'navigate') {
      try {
        const fresh = await fetch(req);
        cache.put(req, fresh.clone());
        return fresh;
      } catch (_) {
        return cached
          || cache.match('./offline.html')
          || cache.match('./index.html');
      }
    }

    // Scripts et styles : réseau en priorité pour éviter de servir un ancien
    // bundle qui bloque le rendu de l'application.
    if (url.pathname.endsWith('.js') || url.pathname.endsWith('.css')) {
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) cache.put(req, fresh.clone());
        return fresh;
      } catch (_) {
        return cached;
      }
    }

    if (cached) {
      fetch(req).then((fresh) => {
        if (fresh && fresh.ok) cache.put(req, fresh.clone());
      }).catch(() => {});
      return cached;
    }

    try {
      const fresh = await fetch(req);
      if (fresh && fresh.ok && url.origin === self.location.origin) {
        cache.put(req, fresh.clone());
      }
      return fresh;
    } catch (_) {
      return cached;
    }
  })());
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) {}
  const title = data.title || 'Dépannage Service';
  const body = data.body || 'Nouvelle notification';
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: './images/icon-192.png',
      badge: './images/icon-192.png',
      data: { url: data.url || './' }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data && event.notification.data.url) || './';
  const target = new URL(rawUrl, self.registration.scope).href;
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const c of wins) {
        if ('focus' in c) {
          if ('navigate' in c) c.navigate(target).catch(() => {});
          c.postMessage({ type: 'notification-click', url: target });
          return c.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(target);
      return null;
    })
  );
});
