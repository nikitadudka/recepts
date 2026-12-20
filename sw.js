// Security invariant: no recipes, passwords, private photos or authenticated /api/* responses are ever cached.
const CACHE = 'kroshka-shell-v32';
const SHELL_ASSETS = [
  '/offline.html',
  '/manifest.webmanifest',
  '/assets/icon.svg',
  '/assets/icon-192.png',
  '/assets/icon-512.png',
  '/assets/family-cat-cozy.webp',
  '/assets/winter-hero.webp',
  '/winter.css',
  '/editor.css',
  '/kitchen.css',
  '/kitchen.js',
  '/winter-snow.js',
  '/glass-select.js',
  '/assets/golostext-GolosText[wght].ttf',
  '/assets/manrope-Manrope[wght].ttf',
  '/assets/lora-Lora-Italic[wght].ttf',
  '/assets/recipes/hero.webp',
  '/assets/recipes/soup.webp',
  '/assets/recipes/toast.webp',
  '/assets/recipes/bowl.webp',
  '/assets/recipes/oats.webp',
  '/assets/recipes/salad.webp',
  '/assets/recipes/salmon.webp',
  '/assets/recipes/cutlets.webp',
  '/assets/recipes/curd.webp',
];

function isCacheablePublicAsset(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith('/api/') || url.pathname === '/healthz' || url.pathname === '/readyz') return false;
  return /\.(?:css|js|webp|png|svg|ttf|webmanifest)$/i.test(url.pathname);
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => Promise.allSettled(SHELL_ASSETS.map(url => cache.add(url))))
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('kroshka-shell-') && key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/healthz' || url.pathname === '/readyz') return;

  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.match('/offline.html')));
    return;
  }

  if (!isCacheablePublicAsset(url)) return;

  // Stale-while-revalidate for public static assets only (instant launch + fresh updates).
  event.respondWith(
    caches.open(CACHE).then(async cache => {
      const cached = await cache.match(event.request);
      const network = fetch(event.request).then(response => {
        if (response.ok && response.type === 'basic') cache.put(event.request, response.clone());
        return response;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
