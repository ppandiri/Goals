const CACHE = 'weekly-shell-v9';
const SHELL = [
  '/', '/styles.css', '/app.js', '/tracker.js', '/planner.js', '/calendar.js', '/coach-rules.js', '/app-guide.js', '/notifications.js', '/notification-rules.js', '/manifest.json',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache =>
    cache.addAll(SHELL.map(path => new Request(path, { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('weekly-shell-') && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  const path = event.request.mode === 'navigate' && url.pathname === '/' ? '/' : url.pathname;
  if (!SHELL.includes(path)) return;
  // Use one coherent shell until the next worker installs and activates.
  event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(path)) || fetch(event.request)));
});

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data?.json() || {}; } catch { /* Always show a visible notification. */ }
  const item = typeof data.item === 'string' && /^[\w-]{1,64}$/.test(data.item) ? data.item : '';
  event.waitUntil(self.registration.showNotification(data.title || 'Weekly', {
    body: data.body || 'Open Weekly to check your list.',
    icon: '/icons/icon-192.png', tag: data.tag, data: { item }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const id = event.notification.data?.item;
  const url = new URL('/',self.location.origin);
  if (id) url.searchParams.set('notification',id);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const existing = windows.find(client => new URL(client.url).origin === url.origin);
    if (existing) {
      const opened = await existing.navigate(url.href);
      if (opened) return opened.focus();
    }
    return self.clients.openWindow(url.href);
  })());
});
