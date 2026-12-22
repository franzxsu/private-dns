// Small helpers every screen uses: safe HTML, times and numbers, the sheet, the toast.

// ── HTML. Anything put in with ${} is escaped, so a strange server name can never turn into markup. ──
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(esc).join('') : v == null || v === false || v === true ? '' : String(v).replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`));
export const html = (parts, ...v) => new Safe(parts.reduce((a, p, i) => a + p + (i < v.length ? esc(v[i]) : ''), ''));
export const put = (el, content) => { el.innerHTML = esc(content); return el; };
export const $ = (q, root = document) => root.querySelector(q);

const svg = (d) => new Safe(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`);
export const icon = {
  home: svg('<path d="M5 11V7M12 11V3.5M19 11V8M5 15v3M12 15v2M19 15v5.5"/>'),
  log: svg('<path d="M4 6h3M4 12h3M4 18h3M11 6h9M11 12h9M11 18h6"/>'),
  apps: svg('<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.6 1.8M9.5 2.5h5"/>'),
  settings: svg('<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  next: svg('<path d="M9 5l7 7-7 7"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
};

// ── words ──
const cycle = new Intl.DateTimeFormat([], { hour: 'numeric' }).resolvedOptions().hourCycle ?? 'h12';
const fmt = (o) => new Intl.DateTimeFormat('en-US', { hourCycle: cycle, ...o });
const T = fmt({ hour: 'numeric', minute: '2-digit' }), H = fmt({ hour: 'numeric' }), D = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }), MD = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
export const clock = (t) => T.format(t);
export const hour = (t) => H.format(t);
export const shortDate = (t) => MD.format(t);
export const num = (n) => n.toLocaleString('en-US');
export const count = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const list = (a, most = 3) => { const m = a.length > most ? [...a.slice(0, most - 1), `${a.length - most + 1} more`] : a; return m.length < 2 ? m.join('') : `${m.slice(0, -1).join(', ')} and ${m.at(-1)}`; };
export function ago(ms) {
  const s = Math.max(0, ms) / 1000;
  return s < 4 ? 'now' : s < 60 ? `${Math.floor(s)} sec` : s < 3600 ? `${Math.floor(s / 60)} min` : s < 86400 ? count(Math.floor(s / 3600), 'hour') : count(Math.floor(s / 86400), 'day');
}
export function lasts(ms) {
  const m = Math.max(1, Math.ceil(ms / 60000)), h = Math.floor(m / 60);
  return h ? `${count(h, 'hour')}${m % 60 ? ` ${m % 60} min` : ''}` : count(m, 'minute');
}
const dayKey = (t) => new Date(t).toDateString();
export const day = (t) => (dayKey(t) === dayKey(Date.now()) ? 'Today' : dayKey(t) === dayKey(Date.now() - 864e5) ? 'Yesterday' : D.format(t));
/** "9:41 PM", or "9:41 PM tomorrow" when it isn't today. */
export const when = (t) => `${clock(t)}${dayKey(t) === dayKey(Date.now()) ? '' : dayKey(t) === dayKey(Date.now() + 864e5) ? ' tomorrow' : ` on ${shortDate(t)}`}`;

export const iPhone = /iPhone|iPod/.test(navigator.userAgent), iPad = /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const iOS = iPhone || iPad;
export const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
/** What to call the thing this app is running on. */
export const here = iPhone ? 'this iPhone' : iPad ? 'this iPad' : 'this browser';

// ── taps. Any element with data-do="name" runs the action of that name. ──
const acts = new Map();
export const act = (name, fn) => acts.set(name, fn);
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-do]');
  if (el && !el.disabled && el.getAttribute('aria-busy') !== 'true') acts.get(el.dataset.do)?.(el, e);
});
// ── a steady screen. New lookups arrive all the time, and nothing may move between a touch and its tap. ──
let down = false, patience = 0; const queue = new Map();
const lift = () => { clearTimeout(patience); patience = setTimeout(() => { down = false; const q = [...queue.values()]; queue.clear(); for (const f of q) f(); }, 90); };
document.addEventListener('pointerdown', () => { down = true; clearTimeout(patience); patience = setTimeout(lift, 4000); }, true);
for (const n of ['pointerup', 'pointercancel']) document.addEventListener(n, lift, true);
export const touching = () => down;
/** Runs fn now, or as soon as no finger is on the screen. Only the newest fn per name is kept. */
export const steady = (name, fn) => { if (down) queue.set(name, fn); else fn(); };

/** Greys a button out while something happens, and shows a message if it goes wrong. */
export async function busy(el, work) {
  el?.setAttribute('aria-busy', 'true');
  try { return await work(); } catch (e) { toast(e.message); return null; } finally { el?.removeAttribute('aria-busy'); }
}

// ── toast ──
const tray = $('#toast');
let trayTimer = 0, trayUndo = null;
export function toast(text, undo, label = 'Undo') {
  // a <dialog> sits above everything else on the page, so the message has to move into it to be seen
  const host = $('dialog[open]:not(.shut)') ?? document.body;
  if (tray.parentNode !== host) host.append(tray);
  trayUndo = undo ?? null;
  put(tray, html`<span>${text}</span>${undo ? html`<button data-do="undo">${label}</button>` : ''}`);
  requestAnimationFrame(() => tray.classList.add('on'));
  clearTimeout(trayTimer); trayTimer = setTimeout(() => tray.classList.remove('on'), undo ? 7000 : 4500);
}
act('undo', () => { tray.classList.remove('on'); trayUndo?.(); trayUndo = null; });

// ── sheet ──
let open = null;
export const sheetOpen = () => !!open;
export function sheet(content, { onClose, label } = {}) {
  if (open) { open.onClose?.(); open.onClose = onClose; put(open.inner, content); open.el.scrollTop = 0; open.el.setAttribute('aria-label', label ?? ''); return open.el; }
  const el = document.createElement('dialog');
  el.className = 'sheet'; el.setAttribute('aria-label', label ?? '');
  // the content gets redrawn while a message may be showing, so the message sits next to it, not in it
  const inner = put(document.createElement('div'), content);
  el.append(inner); document.body.append(el);
  open = { el, inner, onClose };
  el.addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); });
  el.addEventListener('click', (e) => { if (e.target === el) closeSheet(); });
  el.showModal();
  return el;
}
export function closeSheet() {
  if (!open) return;
  const { el, onClose } = open; open = null;
  if (tray.parentNode === el) document.body.append(tray);
  el.classList.add('shut');
  const gone = () => { if (el.isConnected) { el.close(); el.remove(); } };
  el.addEventListener('animationend', gone); setTimeout(gone, 260);
  onClose?.();
  dispatchEvent(new Event('sheetclosed'));
}
act('close', closeSheet);
export const head = (title) => html`<div class="hd"><h2>${title}</h2><button class="x" data-do="close" aria-label="Close">${icon.close}</button></div>`;

/** Asks before doing something that can't be undone. Resolves to true or false. */
export const sure = (title, text, yes) => new Promise((ok) => {
  let said = false;
  const el = sheet(html`<div class="sh">${head(title)}<p>${text}</p><div class="acts"><button class="btn red" data-yes>${yes}</button><button class="btn" data-do="close">Cancel</button></div></div>`, { label: title, onClose: () => ok(said) });
  $('[data-yes]', el).addEventListener('click', () => { said = true; closeSheet(); });
});

export async function copy(text, done = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(done); } catch { toast('Copying was refused. Press and hold the text to copy it.'); }
}
act('copy', (el) => copy(el.dataset.text, el.dataset.done));
