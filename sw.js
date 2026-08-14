const CACHE = 'tempo-v1';
const ASSETS = ['./', './index.html', './styles.css', './theme.css', './theme.js',
  './engine.js', './speech.js', './app.js', './manifest.webmanifest', './assets/icon.svg',
  './assets/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then(async (c) => {
      await c.addAll(ASSETS);
      await c.add('./assets/Bangers.woff2').catch(() => {});
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
