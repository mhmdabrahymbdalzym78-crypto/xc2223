// يخزّن ملفات الموقع فقط ليفتح بسرعة. طلبات Supabase (الحسابات والرسائل والصور) لا تُخزَّن أبدًا.
const CACHE = 'nexus-v3';
const SHELL = ['/', '/styles.css', '/luxe.css', '/app.js', '/backend.js', '/call.js', '/call.css', '/fx.js', '/config.js', '/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('/'))));
});

// إشعارات Push حقيقية: تظهر حتى لو الموقع مقفول تمامًا
self.addEventListener('push', e => {
  let data = {};
  try { data = e.data?.json() || {}; } catch {}
  const title = data.title || 'رسالة خاصة جديدة';
  e.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.type === 'call' ? 'call' : data.room_id ? 'dm-' + data.room_id : undefined,
    renotify: data.type === 'call' || !!data.room_id,
    requireInteraction: data.type === 'call',
    vibrate: data.type === 'call' ? [600, 200, 600, 200, 600] : [200],
    data: { room_id: data.room_id || null },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const roomId = e.notification.data?.room_id;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) {
      if ('focus' in c) { if (roomId) c.postMessage({ type: 'open-room', room_id: roomId }); return c.focus(); }
    }
    return clients.openWindow('/');
  }));
});
