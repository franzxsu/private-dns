// Decides what gets blocked. The first match wins:
// never-block list, paused, allowed for a few minutes, app timer, app schedule, your own rules, bypass checks, blocklists.
import { APPS } from './apps.js';
import { BIT } from './lists.js';
import { scheduleOn } from './time.js';

// Blocking these would lock you out of Wi-Fi login pages or of Cloudflare itself.
export const NEVER = new Set(['captive.apple.com', 'connectivitycheck.gstatic.com', 'msftconnecttest.com', 'cloudflare.com', 'workers.dev']);
// Private Relay and Firefox look these names up first, and step aside when they don't exist.
const BYPASS = new Set(['mask.icloud.com', 'mask-h2.icloud.com', 'use-application-dns.net']);
const LEVELS = { 1: BIT.light, 2: BIT.light | BIT.pro, 3: BIT.light | BIT.pro | BIT.plus };
const ADS = LEVELS[3];

const hosts = (ids) => new Map(APPS.filter((a) => ids.includes(a.id)).flatMap((a) => a.hosts.map((h) => [h, a.id])));

/** Names of every app that can be put on a timer. Phones may only remember these for a minute, so a timer bites quickly. */
export const TIMED = hosts(APPS.map((a) => a.id));

/** Turns saved settings into something quick to check against. */
export function prepare(c) {
  return {
    ...c,
    allow: new Set(c.allow.map((r) => r.d)), deny: new Set(c.deny.map((r) => r.d)),
    temp: new Map(c.temp.map((r) => [r.d, r.until])),
    want: LEVELS[c.level] | (c.scam ? BIT.scam : 0),
    scheduleHosts: hosts(c.schedule.apps), focusHosts: hosts(c.focus.apps),
    minute: -1, closed: false,
  };
}

/** The longest entry of a Set or Map that is this name or a parent of it. */
export function covers(set, name) {
  if (!set.size) return '';
  for (let s = name; ;) {
    if (set.has(s)) return s;
    const i = s.indexOf('.');
    if (i < 0) return '';
    s = s.slice(i + 1);
  }
}

const pass = (why = '', rule = '') => ({ stop: false, why, rule });
const stop = (why, rule) => ({ stop: true, why, rule });
const reason = (bits) => (bits & BIT.scam ? 'scam' : 'ads');

export function decide(c, lists, name, now) {
  if (covers(NEVER, name)) return pass();
  if (c.pausedUntil > now) return pass('paused');
  const t = covers(c.temp, name);
  if (t && c.temp.get(t) > now) return pass('temp', t);

  if (c.focus.until > now) { const h = covers(c.focusHosts, name); if (h) return stop('focus', c.focusHosts.get(h)); }
  if (c.schedule.on) {
    const m = Math.floor(now / 60000);
    if (m !== c.minute) { c.minute = m; c.closed = scheduleOn(c.schedule, now, c.tz); }
    if (c.closed) { const h = covers(c.scheduleHosts, name); if (h) return stop('schedule', c.scheduleHosts.get(h)); }
  }

  const yes = covers(c.allow, name), no = covers(c.deny, name);
  if (no && no.length > yes.length) return stop('rule', no);
  if (yes) return pass('rule', yes);
  if (c.bypass && BYPASS.has(name)) return stop('bypass', name);

  const hit = lists.find(name, c.want);
  return hit ? stop(reason(hit.bits), hit.rule) : pass();
}

/** Some trackers hide behind a site's own name and only show themselves in the answer. */
export function unmask(c, lists, verdict, cnames) {
  if (verdict.stop || verdict.why) return null;
  for (const n of cnames) {
    if (covers(c.allow, n)) return null;
    const hit = lists.find(n, c.want & (ADS | BIT.scam));
    if (hit) return { ...stop('cloak', hit.rule), via: n };
  }
  return null;
}
