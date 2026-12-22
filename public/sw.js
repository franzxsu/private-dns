// Keeps a complete copy of the app on the device, so it opens at once and also with no internet.
// New versions are downloaded whole before they replace the old one.
const PRE = 'pdns-';

let working = null;
const update = () => (working ??= (async () => {
  const r = await fetch('/files.json', { cache: 'no-store' });
  if (!r.ok) return;
  const { version, files } = await r.json(), name = PRE + version, had = (await caches.keys()).filter((k) => k.startsWith(PRE));
  if (had.includes(name) && await (await caches.open(name)).match('/')) return;
  const c = await caches.open(name);
  try { await c.addAll(files.filter((f) => f !== '/').map((f) => new Request(f, { cache: 'reload' }))); await c.add(new Request('/', { cache: 'reload' })); } catch (e) { await caches.delete(name); throw e; }
  for (const k of had) if (k !== name) await caches.delete(k);
  if (had.length) for (const w of await self.clients.matchAll()) w.postMessage('updated');
})().finally(() => { working = null; }));

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(update()); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => { if (e.data === 'check') e.waitUntil(update().catch(() => {})); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || /^\/((api|d|p)\/|files\.json|sw\.js)/.test(u.pathname)) return;
  e.respondWith((async () => (await caches.match(e.request.mode === 'navigate' ? '/' : u.pathname)) ?? fetch(e.request))());
});
