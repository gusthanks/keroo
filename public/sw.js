/**
 * Service Worker — Keroo (PWA Offline First)
 * Pages are network-first (cache fallback offline); assets use stale-while-revalidate.
 * URLs are relative to this file, so the same build works at a site root or a sub-path.
 */

const CACHE_NAME = 'keroo-cache-9c1f43cefea0';
const PRECACHE_URLS = [
  "./",
  "index.html",
  "manifest.json?v=9c1f43cefea0",
  "mascot/idle.webp?v=9c1f43cefea0",
  "mascot/idle.png?v=9c1f43cefea0",
  "mascot/rest.png?v=9c1f43cefea0",
  "icons/portrait-128.png?v=9c1f43cefea0",
  "icons/keroo.ico?v=9c1f43cefea0",
  "icons/icon-192.png?v=9c1f43cefea0",
  "icons/icon-512.png?v=9c1f43cefea0",
  "icons/maskable-512.png?v=9c1f43cefea0"
];

// The production build fills this in with the hashed JS and CSS files of that build
// (see `kerooServiceWorkerPrecache` in vite.config.ts) and adds a build suffix to
// CACHE_NAME. It stays empty in the source file and on the dev server.
const BUILD_ASSETS = [];

// Install: precache the shell and the built app, so Keroo opens offline right after the
// first visit (before this, the JS and CSS were only cached on a later visit).
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll([...PRECACHE_URLS, ...BUILD_ASSETS]);
    }).then(() => self.skipWaiting())
  );
});

// Activate: remove old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((name) => {
          if (name.startsWith('keroo-cache-') && name !== CACHE_NAME) {
            return caches.delete(name);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch: Stale-While-Revalidate
self.addEventListener('fetch', (event) => {
  // Only handle GET requests and http/https schemes
  if (event.request.method !== 'GET') return;
  if (!event.request.url.startsWith('http')) return;

  // Never intercept dev-server modules (Vite HMR / source files).
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/@vite') || url.pathname.startsWith('/src/') || url.pathname.startsWith('/@')) {
    return;
  }

  // The sync endpoint must always hit the network: a cached answer would be a stale copy.
  if (url.pathname.startsWith('/api/')) return;

  // Pages: network first, so a rebuilt app shows up the next time it opens. The cached
  // copy keeps Keroo working when the local server is not running.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        fetch(event.request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
              cache.put(event.request, networkResponse.clone());
            }
            return networkResponse;
          })
          .catch(async () => (await cache.match(event.request)) || (await cache.match('./')) || Response.error())
      )
    );
    return;
  }

  // Everything else: stale-while-revalidate (built assets have content hashes in their names).
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cachedResponse = await cache.match(event.request);

      const fetchPromise = fetch(event.request)
        .then((networkResponse) => {
          // Only cache same-origin ("basic") successful responses
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
            cache.put(event.request, networkResponse.clone());
          }
          return networkResponse;
        })
        .catch(() => {
          // Network failed: return cachedResponse if present
          return cachedResponse;
        });

      return cachedResponse || fetchPromise;
    })
  );
});
