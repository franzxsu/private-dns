// Keeps a complete copy of the app on the device, so it opens at once and also with no internet.
// A new version is downloaded whole and checked before it replaces the old one.
const PRE = 'send-', HOME = '/send/';

const print = async (data) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].slice(0, 8).map((x) => x.toString(16).padStart(2, '0')).join('');
/** Fetches one file and makes sure it is the one that belongs to this version. While a deploy is spreading, it might not be. */
async function get([path, want]) {
  const r = await fetch(path, { cache: 'reload' }), ok = path === HOME ? r.headers.get('content-type')?.includes('text/html') : await print(await r.clone().arrayBuffer()) === want;
  if (!r.ok || !ok) throw new Error(`${path} is from another version`);
  return [path, r];
}

let working = null;
const update = () => (working ??= (async () => {
  const r = await fetch('/send/files.json', { cache: 'no-store' });
  if (!r.ok) return;
  const { version, files } = await r.json(), name = PRE + version, had = (await caches.keys()).filter((k) => k.startsWith(PRE));
  if (had.includes(name) && await (await caches.open(name)).match(HOME)) return;
  const all = await Promise.all(Object.entries(files).map(get)), c = await caches.open(name);
  // the page itself goes in last, so a copy without it is known to be unfinished
  for (const [path, res] of all) if (path !== HOME) await c.put(path, res);
  await c.put(HOME, all.find(([path]) => path === HOME)[1]);
  for (const k of had) if (k !== name) await caches.delete(k);
  if (had.length) for (const w of await self.clients.matchAll()) w.postMessage('updated');
})().finally(() => { working = null; }));

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(update().catch(() => {})); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => { if (e.data === 'check') e.waitUntil(update().catch(() => {})); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(HOME) || /^\/send\/((api|f|in|lib)\/|files\.json|sw\.js)/.test(u.pathname)) return;
  e.respondWith((async () => (await caches.match(e.request.mode === 'navigate' ? HOME : u.pathname)) ?? fetch(e.request))());
});
