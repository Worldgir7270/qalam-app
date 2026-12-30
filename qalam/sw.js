// Прежняя страница Qalam работала через service worker и хранила свою копию. Этот файл её убирает.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('qalam-polet-')) await caches.delete(k);
  await self.clients.claim();
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) { try { await fetch(c.url.split('#')[0], { cache: 'reload' }); await c.navigate(c.url); } catch {} }   // мимо копии в браузере
})()));
