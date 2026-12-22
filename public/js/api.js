// Everything that talks to the server.
const mem = {};
export const keep = {
  get(k) { try { return JSON.parse(localStorage.getItem(`pdns.${k}`)); } catch { return mem[k] ?? null; } },
  set(k, v) { mem[k] = v; try { if (v === null) localStorage.removeItem(`pdns.${k}`); else localStorage.setItem(`pdns.${k}`, JSON.stringify(v)); } catch { /* storage is full or off */ } },
};

let token = keep.get('token');
export const signedIn = () => !!token;
export function setToken(t) { token = t; keep.set('token', t); if (!t) keep.set('home', null); }

export class ApiError extends Error { constructor(message, status) { super(message); this.status = status; } }
export const resetTime = () => { const d = new Date(); d.setUTCHours(24, 0, 0, 0); return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };

export async function api(method, path, body) {
  let r;
  try {
    r = await fetch(`/api${path}`, { method, signal: AbortSignal.timeout(12000), headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) });
  } catch { throw new ApiError('Can’t reach your server.', 0); }
  const j = await r.json().catch(() => null);
  if (!j) throw new ApiError(r.status === 429 || r.status === 503 ? `Today’s free limit is used up. It resets at ${resetTime()}.` : 'Your server sent something unreadable. Try again.', r.status);
  if (r.status === 401 && token && path !== '/login') { setToken(null); location.replace('/'); }
  if (!r.ok) throw new ApiError(j.error ?? 'That didn’t work. Try again.', r.status);
  return j;
}

// The password itself stays on this device. What leaves is a key stretched from it.
const b64 = (u8) => btoa(String.fromCharCode(...u8)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const unb64 = (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
export const newSalt = () => b64(crypto.getRandomValues(new Uint8Array(16)));
export async function stretch(password, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  return b64(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: 210000 }, k, 256)));
}

/** The live log. Reconnects by itself while the app is on screen. */
export function live(onMessage, onState) {
  let ws = null, tries = 0, timer = 0, beat = 0, last = 0;
  const open = () => {
    clearTimeout(timer);
    if (document.hidden || ws || !token) return;
    ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/live`, ['pdns', token]);
    ws.onopen = () => { tries = 0; last = Date.now(); onState(true); beat = setInterval(() => { if (Date.now() - last > 45000) return drop(); try { ws.send('ping'); } catch { /* closing */ } }, 20000); };
    ws.onmessage = (m) => { last = Date.now(); if (m.data !== 'pong') try { onMessage(JSON.parse(m.data)); } catch { /* not for us */ } };
    ws.onclose = drop;
  };
  const drop = () => { if (ws) { ws.onclose = null; try { ws.close(); } catch { /* already closed */ } } ws = null; clearInterval(beat); onState(false); clearTimeout(timer); timer = setTimeout(open, Math.min(30000, 1000 * 2 ** tries++)); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { drop(); clearTimeout(timer); } else { tries = 0; open(); } });
  addEventListener('online', () => { tries = 0; open(); });
  open();
}
