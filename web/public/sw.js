// Guarda el esqueleto de la app (HTML, JS, CSS, fuentes e iconos) para que se abra al instante,
// también desde la pantalla de inicio del iPhone. La API y el audio no pasan por aquí: son
// privados y suenan en streaming.
const CACHE = 'ripcloud-shell';
const SCOPE = new URL(self.registration.scope).pathname;
const API = `${SCOPE}api/`;
/** Con buena conexión manda la red; si tarda más que esto, se abre la copia guardada. */
const NETWORK_WAIT_MS = 1500;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(SCOPE)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

async function remember(request, response) {
  if (response.ok) await (await caches.open(CACHE)).put(request, response.clone());
  return response;
}

/** La página: red primero (siempre la última versión), con la copia guardada si la red no llega a tiempo. */
async function page(request) {
  const fresh = fetch(request).then((res) => remember(SCOPE, res));
  const late = new Promise((resolve) => setTimeout(resolve, NETWORK_WAIT_MS));
  const first = await Promise.race([fresh.catch(() => null), late]);
  if (first) return first;
  return (await caches.match(SCOPE)) ?? fresh;
}

/** Archivos con huella en el nombre: no cambian nunca, así que la copia guardada vale siempre. */
async function asset(request) {
  return (await caches.match(request)) ?? remember(request, await fetch(request));
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(SCOPE) || url.pathname.startsWith(API) || url.pathname.startsWith(`${SCOPE}s/`)) return;
  if (request.mode === 'navigate') event.respondWith(page(request));
  else if (url.pathname.startsWith(`${SCOPE}assets/`) || url.pathname.startsWith(`${SCOPE}icons/`)) event.respondWith(asset(request));
});
