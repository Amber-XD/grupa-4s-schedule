const STATIC_CACHE = 'grupa-4s-static-v2';
const API_CACHE = 'grupa-4s-api-v1';

const PRECACHE_URLS = [
  '/',
  '/homework',
  '/styles.css',
  '/i18n.js',
  '/shared.js',
  '/authUI.js',
  '/schedulePage.js',
  '/homeworkPage.js',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icon-192.png',
];

const CACHEABLE_API_PATHS = new Set(['/api/schedule', '/api/homework']);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== STATIC_CACHE && key !== API_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request, cacheName) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(cacheName);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    if (cached) return cached;
    throw new Error('Offline and not cached');
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    if (CACHEABLE_API_PATHS.has(url.pathname)) {
      event.respondWith(networkFirst(request, API_CACHE));
    }
    return;
  }

  event.respondWith(networkFirst(request, STATIC_CACHE));
});
