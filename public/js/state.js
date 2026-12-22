// What the app knows right now, and everything that changes it.
import { api, keep, live, resetTime } from './api.js';
import { here as thisDevice, iOS, list as words, when } from './ui.js';
import { appName } from './appnames.js';

const HOUR = 3600e3;
const saved = keep.get('home'), whole = saved?.cfg?.focus && saved.today && Array.isArray(saved.devices) && Array.isArray(saved.top) && Array.isArray(saved.last) && Array.isArray(saved.hours) && saved.lists;
export const S = {
  home: whole ? saved : null, // the last answer from /home, kept on the phone so the app opens with something in it
  events: whole ? (saved.events ?? []).filter(([t]) => t > Date.now() - HOUR) : [], // [time, blocked?] for the last hour
  fresh: false,               // has the server answered since the app was opened?
  problem: null,              // the last failure, or null
  dev: keep.get('dev') ?? undefined, // which device this is: a name, null when it isn't using this DNS, undefined when unknown
  live: false,
};
export const cfg = () => S.home?.cfg;

const subs = new Set();
/** Calls fn(kind, data) on every change. Kinds: home, cfg, q (new lookups), dev, problem, live. */
export const on = (fn) => { subs.add(fn); return () => subs.delete(fn); };
const emit = (kind, data) => { for (const f of [...subs]) f(kind, data); };

const today = () => new Date().toDateString();
let going = null, loadedOn = '';
export const refresh = () => (going ??= api('GET', '/home').then((h) => {
  const at = Date.now();
  S.events = h.strip.map(([s, b]) => [at - s * 1000, b]).reverse();
  S.home = { ...h, at }; S.problem = null; S.fresh = true; loadedOn = today();
  keep.set('home', { ...S.home, strip: [], events: S.events.slice(-1500), top: h.top.slice(0, 80), last: h.last.slice(0, 12) });
  emit('home');
  // schedules follow the clock on this phone, so a trip abroad doesn't shift them
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (tz && tz !== h.cfg.tz) change('PATCH', '/cfg', { tz }).then(refresh).catch(() => {}); // "today" starts at another moment now, so count again
}).catch((e) => { S.problem = e; emit('problem'); }).finally(() => { going = null; }));

/** Sends a change to the server and keeps the settings it answers with. Throws a readable error. */
export async function change(method, path, body) {
  const r = await api(method, path, body);
  if (r.cfg) { S.home.cfg = r.cfg; emit('cfg'); }
  if (r.devices) { S.home.devices = r.devices; emit('home'); }
  return r;
}

// ── new lookups as they happen ──
function take(list) {
  if (!S.home) return;
  if (loadedOn && loadedOn !== today()) { refresh(); return; } // midnight: today's numbers start over
  const h = S.home, hid = Math.floor(Date.now() / HOUR);
  let hr = h.hours.at(-1);
  if (hr?.h !== hid) { hr = { h: hid, n: 0, stopped: 0 }; h.hours.push(hr); if (h.hours.length > 25) h.hours.shift(); }
  for (const e of list) {
    const s = e.stop ? 1 : 0;
    h.today.n++; h.today.stopped += s; hr.n++; hr.stopped += s; h.used += e.n;
    S.events.push([e.t, s]);
    const t = h.top.find((x) => x.name === e.name && x.stopped === s);
    if (t) { t.n++; t.why = e.why; } else h.top.push({ name: e.name, stopped: s, why: e.why, n: 1 });
    const d = h.devices.find((x) => x.slug === e.dev);
    if (d) { d.n++; d.stopped += s; d.seen = Math.max(d.seen, e.t); }
  }
  const old = Date.now() - HOUR; while (S.events.length && S.events[0][0] < old) S.events.shift();
  h.last = [...[...list].sort((a, b) => b.t - a.t), ...h.last].slice(0, 60);
  emit('q', list);
}
export const connect = () => live((m) => {
  if (m.t === 'q') take(m.list);
  else if (m.t === 'cfg' && S.home) { S.home.cfg = m.cfg; emit('cfg'); }
}, (up) => { S.live = up; emit('live'); });

// ── is this device really using it? ──
// The app looks up a name nobody has ever used. If that lookup reaches our own server, the answer is yes.
let probing = null, probedAt = 0;
export const probe = ({ force = false } = {}) => {
  if (probing) return probing;
  if (!force && Date.now() - probedAt < 20000) return Promise.resolve(S.dev);
  const ask = async () => {
    const id = [...crypto.getRandomValues(new Uint8Array(14))].map((x) => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join('');
    const hit = fetch(`https://${id}.check.${location.hostname}/`, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(4000) }).catch(() => {});
    await Promise.race([hit, new Promise((r) => setTimeout(r, 2500))]);
    return api('GET', `/here?id=${id}`);
  };
  probing = (async () => {
    let r = await ask();
    if (!r.dev) { await new Promise((ok) => setTimeout(ok, 1200)); r = await ask(); } // once more before saying "off"
    probedAt = Date.now(); S.dev = r.dev; keep.set('dev', r.dev);
    if (S.home) S.home.devices = r.devices;
    emit('dev');
    return r.dev;
  })().catch(() => S.dev).finally(() => { probing = null; });
  return probing;
};

// ── the state in one word, for the panel on top ──
export const paused = () => (S.home?.cfg.pausedUntil ?? 0) > Date.now();
export const focused = () => (S.home?.cfg.focus.until ?? 0) > Date.now();
export function state() {
  const e = S.problem;
  if (e && (e.status === 429 || e.status === 503)) return { k: 'bad', word: 'Limit reached', text: `Today’s free lookups are used up. They reset at ${resetTime()}. Until then, an iPhone on iOS 26 or newer uses normal DNS by itself, so ads are back but the internet works.` };
  if (e) return { k: 'bad', word: 'No connection', text: S.home ? `Can’t reach your server. This is what it looked like at ${when(S.home.at)}.` : 'Can’t reach your server.' };
  if (!S.home) return { k: 'on', word: 'Private DNS', text: '' };
  if (paused()) return { k: 'paused', word: 'Paused', text: `Nothing is blocked. It’s back on at ${when(cfg().pausedUntil)}.` };
  // on a computer that is only used to look at the phone's log, "off" would be the wrong headline
  if (S.dev === null && (iOS || !S.home.devices.some((d) => d.seen > Date.now() - 24 * HOUR))) return { k: 'off', word: 'Off', text: `${thisDevice[0].toUpperCase()}${thisDevice.slice(1)} isn’t using Private DNS${S.home.devices.some((d) => d.seen) ? ' right now' : ' yet'}, so nothing is blocked.` };
  return { k: 'on', word: 'On', text: '' };
}
/** Which apps are blocked right now, by the timer. */
export const focusLine = () => (focused() ? `${words(cfg().focus.apps.map(appName))} blocked until ${when(cfg().focus.until)}.` : '');
