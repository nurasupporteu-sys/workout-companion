// Service worker: кэширует файлы приложения, чтобы оно открывалось без интернета.
// При изменении любых файлов приложения увеличьте VERSION — телефон подтянет новую версию.
const VERSION = 'wc-82';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/store.js', 'js/util.js', 'js/theme.js', 'js/foods.js', 'js/exercises.js',
  'js/agent.js', 'js/media.js', 'js/mediastore.js', 'js/reorder.js', 'js/icons.js', 'js/i18n.js', 'js/streak.js', 'js/nutrition.js', 'js/strength.js', 'js/timer.js', 'js/running.js', 'js/coach.js', 'js/more.js', 'js/gemini.js', 'js/voice.js',
  'vendor/zxing.min.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('wc-') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Свои файлы: сначала сеть (чтобы обновления приходили сразу), без сети — из кэша.
// Чужие адреса (Gemini, Open Food Facts) не трогаем.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
