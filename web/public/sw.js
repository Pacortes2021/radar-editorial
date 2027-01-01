const CACHE_NAME = 'radar-editorial-shell-v5';
const STATIC_FILES = [
  '/manifest.webmanifest',
  '/icon.svg',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
];

// Lo mínimo para abrir el diario y leer sin conexión. Las cotizaciones quedan fuera a propósito:
// un precio guardado se confundiría con uno actual.
const OFFLINE_API = [
  /^\/api\/editions$/,
  /^\/api\/editions\/[^/]+$/,
  /^\/api\/profile$/,
  /^\/api\/saved$/,
  /^\/api\/items\/[^/]+\/article$/,
];

function assetPathsIn(html) {
  return [...new Set(html.match(/\/assets\/[^"'\s]+/g) ?? [])];
}

/** Guarda la portada solo cuando ya están guardados los archivos que necesita. */
async function storeShell(response) {
  const html = await response.clone().text();
  const assets = assetPathsIn(html);
  if (assets.length === 0) return;

  const cache = await caches.open(CACHE_NAME);
  for (const asset of assets) {
    if (!(await cache.match(asset))) await cache.add(asset);
  }
  await cache.put('/', response);

  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/assets/') && !assets.includes(pathname)) await cache.delete(request);
  }
}

async function handleNavigation(event) {
  try {
    const response = await fetch(event.request);
    const isApp = response.ok && !response.redirected && (response.headers.get('Content-Type') ?? '').includes('text/html');
    if (isApp) event.waitUntil(storeShell(response.clone()).catch(() => undefined));
    return response;
  } catch {
    return (await caches.match('/')) ?? Response.error();
  }
}

/** El nombre de cada archivo cambia con su contenido, así que una copia guardada siempre sirve. */
async function handleAsset(event) {
  const cached = await caches.match(event.request);
  return cached ?? fetch(event.request);
}

async function networkFirst(event, offlineResponse) {
  const { request } = event;
  try {
    const response = await fetch(request);
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(
        caches
          .open(CACHE_NAME)
          .then((cache) => cache.put(request, copy))
          .catch(() => undefined),
      );
    }
    return response;
  } catch {
    return (await caches.match(request)) ?? offlineResponse();
  }
}

function offlineJson() {
  return new Response(JSON.stringify({ error: 'Sin conexión, y esto aún no está guardado en tu dispositivo.' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await cache.addAll(STATIC_FILES);
      const response = await fetch('/');
      if (response.ok) await storeShell(response);
    })().catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

async function cacheFirst(event) {
  const cached = await caches.match(event.request);
  if (cached) return cached;
  const response = await fetch(event.request);
  if (response.ok) {
    const copy = response.clone();
    event.waitUntil(
      caches
        .open(CACHE_NAME)
        .then((cache) => cache.put(event.request, copy))
        .catch(() => undefined),
    );
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event));
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(handleAsset(event));
  } else if (url.pathname.startsWith('/published/articles/')) {
    event.respondWith(cacheFirst(event));
  } else if (url.pathname.startsWith('/published/')) {
    event.respondWith(networkFirst(event, offlineJson));
  } else if (url.pathname.startsWith('/api/')) {
    if (!url.search && OFFLINE_API.some((path) => path.test(url.pathname))) {
      event.respondWith(networkFirst(event, offlineJson));
    }
  } else if (STATIC_FILES.includes(url.pathname)) {
    event.respondWith(networkFirst(event, () => Response.error()));
  }
});
