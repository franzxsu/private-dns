// Everything that talks to the server: signing in, sending in parts, and hearing about changes right away.
const mem = {};
export const keep = {
  get(k, other = null) { try { const v = localStorage.getItem(`send.${k}`); return v == null ? mem[k] ?? other : JSON.parse(v); } catch { return mem[k] ?? other; } },
  set(k, v) { mem[k] = v; try { localStorage.setItem(`send.${k}`, JSON.stringify(v)); } catch { /* storage is full or off */ } },
};
// the sign-in is the one Private DNS uses, so signing in once covers both in the same browser
let token = null; try { token = JSON.parse(localStorage.getItem('pdns.token')); } catch { /* storage is off */ }
export const signedIn = () => !!token;
export function setToken(t) { token = t; try { if (t) localStorage.setItem('pdns.token', JSON.stringify(t)); else localStorage.removeItem('pdns.token'); } catch { /* storage is off */ } }

const ua = navigator.userAgent, touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
export const who = /iPhone|iPod/.test(ua) ? 'iPhone' : /iPad/.test(ua) || touchMac ? 'iPad' : /Android/.test(ua) ? 'Android' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'PC' : 'Computer';
export const mobile = ['iPhone', 'iPad', 'Android'].includes(who), iOS = who === 'iPhone' || who === 'iPad';
export const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const dev = keep.get('dev') ?? (() => { const d = [...crypto.getRandomValues(new Uint8Array(9))].map((x) => (x % 36).toString(36)).join(''); keep.set('dev', d); return d; })();

export class ApiError extends Error { constructor(message, status) { super(message); this.status = status; } }
const full = () => { const d = new Date(); d.setUTCHours(24, 0, 0, 0); return `Today’s free limit is used up. It resets at ${d.toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })}.`; };
async function call(method, path, body, ms = 15000) {
  let r;
  try { r = await fetch(path, { method, signal: AbortSignal.timeout(ms), headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) }); } catch { throw new ApiError('Can’t reach your server. Check the internet.', 0); }
  const j = await r.json().catch(() => null);
  if (!j) throw new ApiError(r.status === 429 || r.status === 503 ? full() : 'The server sent something unreadable. Try again.', r.status);
  if (r.status === 401 && token && !path.endsWith('/login')) { setToken(null); dispatchEvent(new Event('signedout')); }
  if (!r.ok) throw new ApiError(j.error ?? 'That didn’t work. Try again.', r.status);
  return j;
}
export const api = (method, path, body) => call(method, `/send/api${path}`, body);
export const home = (method, path, body) => call(method, `/api${path}`, body);
export const address = (i, save) => `/send/f/${i.id}-${i.k}/${encodeURIComponent(i.name)}${save ? '?save' : ''}`;

// The password itself stays on this device. What leaves is a key stretched from it (the same way Private DNS does it).
const b64 = (u8) => btoa(String.fromCharCode(...u8)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', ''), unb64 = (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
async function stretch(password, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  return b64(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: 210000 }, k, 256)));
}
export async function signIn(password, hello) {
  const salt = hello.claimed ? hello.salt : b64(crypto.getRandomValues(new Uint8Array(16)));
  const r = await home('POST', hello.claimed ? '/login' : '/claim', { salt, key: await stretch(password, salt), label: `${who}, Send`, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
  setToken(r.token);
}
/** A one-time code in the address signs in a phone that scanned it, and the home-screen app, which has its own storage. */
export async function useCode() {
  const code = new URLSearchParams(location.search).get('in'); if (!code) return;
  if (!token) try { setToken((await home('POST', '/enter', { code, label: `${who}, Send` })).token); } catch { /* used or too old: the password still works */ }
  history.replaceState(null, '', '/send/');
}
export const makeCode = async () => `${location.origin}/send/?in=${(await home('POST', '/code', {})).code}`;

/** Live updates. Reconnects by itself while the page is open. A PC keeps listening in a hidden tab, a phone doesn't. */
export function live(onMessage, onState) {
  let ws = null, tries = 0, timer = 0, beat = 0, last = 0;
  const wanted = () => token && !(mobile && document.hidden);
  const open = () => {
    clearTimeout(timer); if (ws || !wanted()) return;
    ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/send/api/live?dev=${dev}&who=${encodeURIComponent(who)}`, ['pdns', token]);
    ws.onopen = () => { tries = 0; last = Date.now(); onState(true); beat = setInterval(() => { if (Date.now() - last > 70000) return drop(); try { ws.send('ping'); } catch { /* closing */ } }, 25000); };
    ws.onmessage = (m) => { last = Date.now(); if (m.data !== 'pong') onMessage(JSON.parse(m.data)); };
    ws.onclose = drop;
  };
  const drop = () => { if (ws) { ws.onclose = null; try { ws.close(); } catch { /* already closed */ } } ws = null; clearInterval(beat); onState(false); clearTimeout(timer); if (token) timer = setTimeout(open, Math.min(30000, 700 * 2 ** tries++)); };
  document.addEventListener('visibilitychange', () => { if (document.hidden && mobile) { drop(); clearTimeout(timer); } else { tries = 0; if (ws && Date.now() - last > 40000) drop(); open(); } });
  addEventListener('online', () => { tries = 0; open(); }); addEventListener('signedout', () => { clearTimeout(timer); if (ws) { ws.onclose = null; ws.close(); ws = null; } });
  open(); return { again: () => { tries = 0; drop(); open(); } };
}

// ---------- sending files ----------
export const ups = []; // what is being sent from here right now
let busy = 0, changed = () => {}; export const onUpload = (f) => { changed = f; };
const sleep = (ms) => new Promise((ok) => { const t = setTimeout(done, ms); function done() { clearTimeout(t); removeEventListener('online', done); document.removeEventListener('visibilitychange', back); ok(); } const back = () => { if (!document.hidden) setTimeout(done, 300); }; addEventListener('online', done); document.addEventListener('visibilitychange', back); });
/** One part, with its progress. fetch can't report that, the older way can. */
const part = (up, n, blob) => new Promise((ok, no) => {
  const x = new XMLHttpRequest(); up.live.add(x); x.open('PUT', `/send/api/part?id=${up.id}&n=${n}`); x.setRequestHeader('authorization', `Bearer ${token}`); x.setRequestHeader('content-type', 'application/octet-stream');
  let moved = Date.now(); const stall = setInterval(() => { if (Date.now() - moved > 30000) x.abort(); }, 5000), end = () => { clearInterval(stall); up.live.delete(x); };
  x.upload.onprogress = (e) => { moved = Date.now(); up.part.set(n, e.loaded); tally(up); };
  x.onload = () => { end(); let j = null; try { j = JSON.parse(x.responseText); } catch { /* below */ } if (x.status === 200) ok(j); else no(new ApiError(j?.error ?? (x.status === 429 || x.status === 503 ? full() : 'The server didn’t take it.'), x.status)); };
  x.onerror = x.onabort = () => { end(); no(new ApiError('The connection broke.', 0)); }; x.send(blob);
});
function tally(up) { up.sent = Math.min(up.size, [...up.part.values()].reduce((a, b) => a + b, 0)); changed(); }
async function run(up) {
  const f = up.file; up.state = 'sending'; changed();
  if (!up.id) { up.thumb ??= await up.pic; const r = await retry(up, () => api('POST', '/start', { name: up.name, type: f.type, size: f.size, dev, who, thumb: up.thumb })); up.id = r.id; up.each = r.part; }
  const all = Math.ceil(f.size / up.each), todo = [...Array(all).keys()].filter((n) => !up.done.has(n));
  const lane = async () => { for (let n; (n = todo.shift()) !== undefined && up.state === 'sending';) { const b = f.slice(n * up.each, (n + 1) * up.each); await retry(up, () => part(up, n, b)); up.done.add(n); up.part.set(n, b.size); tally(up); } };
  await Promise.all([lane(), lane(), lane()]);
  if (up.state === 'sending') { up.state = 'sent'; up.sent = up.size; changed(); }
}
async function retry(up, work) {
  for (let i = 0; ; i++) {
    if (up.state === 'stopped') throw new ApiError('Stopped.', -1);
    try { const r = await work(); if (up.wait) { up.wait = false; changed(); } return r; } catch (e) {
      // a broken connection is worth waiting for; a clear "no" from the server isn't
      if (up.state === 'stopped' || [400, 401, 404, 413].includes(e.status) || i > 40) throw e;
      up.wait = true; changed(); await sleep(Math.min(15000, 800 * 2 ** Math.min(i, 5)));
    }
  }
}
async function next() {
  if (busy >= 2) return; const up = ups.find((u) => u.state === 'waiting'); if (!up) { if (!busy) awake(false); return; }
  busy++; awake(true);
  try { await run(up); } catch (e) { if (up.state !== 'stopped') { up.state = 'failed'; up.error = e.message; } } finally { busy--; up.live.forEach((x) => x.abort()); changed(); next(); }
  next();
}
export function send(files) { for (const f of files) ups.push({ key: Math.random(), file: f, name: f.name || 'file', size: f.size, id: null, state: 'waiting', sent: 0, part: new Map(), done: new Set(), live: new Set(), pic: picture(f), thumb: null }); changed(); next(); }
export function stop(up) { up.state = 'stopped'; up.live.forEach((x) => x.abort()); if (up.id) api('POST', '/drop', { id: up.id }).catch(() => {}); ups.splice(ups.indexOf(up), 1); changed(); }
export function again(up) { up.state = 'waiting'; up.error = null; if (!up.id) up.pic = Promise.resolve(up.thumb); changed(); next(); }
export const sending = () => ups.some((u) => u.state === 'sending' || u.state === 'waiting');
let lock = null; async function awake(on) { if (on && !lock) { try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch { lock = null; } } else if (!on && lock) { lock.release().catch(() => {}); lock = null; } }
addEventListener('beforeunload', (e) => { if (sending() && !mobile) e.preventDefault(); });

/** A small picture of a photo or video, so the other side sees at once what's coming. */
export async function picture(f, most = 360) {
  const late = new Promise((ok) => setTimeout(ok, 5000, null));
  const make = async () => {
    const url = URL.createObjectURL(f);
    try {
      let el, w, h;
      if (f.type.startsWith('image/')) { el = new Image(); el.src = url; await el.decode(); w = el.naturalWidth; h = el.naturalHeight; }
      else if (f.type.startsWith('video/')) { el = document.createElement('video'); el.muted = true; el.playsInline = true; el.preload = 'auto'; el.src = url; await new Promise((ok, no) => { el.onloadeddata = ok; el.onerror = no; el.load(); }); await new Promise((ok) => { el.onseeked = ok; el.currentTime = Math.min(0.5, (el.duration || 1) / 3); }); w = el.videoWidth; h = el.videoHeight; } else return null;
      const k = Math.min(1, most / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); c.getContext('2d').drawImage(el, 0, 0, c.width, c.height);
      const d = c.toDataURL('image/jpeg', 0.72); return d.length < 88000 ? d : c.toDataURL('image/jpeg', 0.4);
    } catch { return null; } finally { URL.revokeObjectURL(url); }
  };
  return Promise.race([make(), late]);
}
