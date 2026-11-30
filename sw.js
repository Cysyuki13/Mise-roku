// App-shell cache. Network-first so edits show up, cache only as an offline
// fallback. Cross-origin requests (Cesium, 3D tiles, Photon) are untouched.
const CACHE = 'mise-roku-v2.8.2';
const SHELL = [
  './index.html',
  './css/styles.css?v=2.8.2',
  './js/app.js?v=2.8.2',
  './js/fehd-data.js',
  './js/config.js?v=2.8.2',
  './js/i18n.js?v=2.8.2',
  './js/store.js?v=2.8.2',
  './js/map3d.js?v=2.8.2',
  './manifest.webmanifest',
  './icons/favicon.ico',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // The licence index is a few megabytes and only changes with a new app
  // version; serve it from the shell cache instead of re-downloading it on
  // every reload.
  if (url.pathname.endsWith('/js/fehd-data.js')) {
    event.respondWith(
      caches.match(request).then((hit) => hit || fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      }))
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() =>
        caches.match(request).then((hit) => {
          if (hit) return hit;
          if (request.mode === 'navigate') return caches.match('./index.html');
          return Response.error();
        })
      )
  );
});
