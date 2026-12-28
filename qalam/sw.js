// Сначала сеть, копия только на случай, когда сети нет: устаревшую страницу никто не увидит.
const BOX = 'qalam-polet-3';
const FILES = ['./', 'index.html', 'style.css', 'js/main.js', 'js/i18n.js', 'js/scene.js', 'js/sky.js', 'js/plane.js', 'vendor/three.module.min.js', 'vendor/three.core.min.js',
  'fonts/manrope-latin.woff2', 'fonts/manrope-latin-ext.woff2', 'fonts/manrope-cyrillic.woff2', 'fonts/manrope-cyrillic-ext.woff2', 'settings-ru.webp', 'settings-uz.webp', 'clouds/a-s.webp', 'clouds/b-s.webp', 'clouds/a.webp', 'clouds/b.webp'];
self.addEventListener('install', e => e.waitUntil(caches.open(BOX).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('qalam-polet-') && n !== BOX).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin || e.request.headers.has('range')) return;      // видео идёт мимо копии
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
});
