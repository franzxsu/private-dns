import { APPS } from './apps.js';

/** An error whose message is meant for the person using the app. */
export class Oops extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

export const DEFAULTS = {
  v: 1, key: '', tz: 'UTC',
  level: 2,          // 1 relaxed, 2 balanced, 3 strict
  scam: true,
  bypass: true,      // ask browsers and Private Relay not to skip this DNS
  provider: 'google', near: true,
  logs: true,
  hook: '',           // a Cloudflare deploy hook, for fresh blocklists every week
  allow: [], deny: [], temp: [],
  pausedUntil: 0,
  schedule: { on: false, from: '23:00', to: '05:00', days: [0, 1, 2, 3, 4, 5, 6], apps: ['tiktok', 'facebook', 'instagram', 'youtube'] },
  focus: { until: 0, apps: ['tiktok', 'facebook', 'instagram', 'youtube', 'x', 'reddit'] },
};

const IDS = new Set(APPS.map((a) => a.id));
const bool = (v) => { if (typeof v !== 'boolean') throw new Oops('That setting is either on or off.'); return v; };
const hhmm = (v) => { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new Oops('Pick a time like 23:00.'); return v; };
export const appIds = (v) => { if (!Array.isArray(v)) throw new Oops('Pick apps from the list.'); return [...new Set(v)].filter((x) => IDS.has(x)); };

const FIELDS = {
  scam: bool, bypass: bool, near: bool, logs: bool,
  level: (v) => { if (![1, 2, 3].includes(v)) throw new Oops('Pick relaxed, balanced or strict.'); return v; },
  provider: (v) => { if (!['google', 'cloudflare', 'quad9'].includes(v)) throw new Oops('Pick a lookup service from the list.'); return v; },
  hook: (v) => {
    const s = String(v ?? '').trim();
    if (s && !/^https:\/\/api\.cloudflare\.com\/client\/v4\/workers\/builds\/deploy_hooks\/[\w-]{8,80}$/.test(s)) throw new Oops('That isn’t a deploy hook. It starts with https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/');
    return s;
  },
  tz: (v) => { try { new Intl.DateTimeFormat('en', { timeZone: v }); } catch { throw new Oops('Unknown time zone.'); } return String(v); },
  schedule: (v, old) => ({
    on: 'on' in v ? bool(v.on) : old.on, from: 'from' in v ? hhmm(v.from) : old.from, to: 'to' in v ? hhmm(v.to) : old.to,
    days: 'days' in v ? [...new Set(v.days)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort() : old.days,
    apps: 'apps' in v ? appIds(v.apps) : old.apps,
  }),
};

/** Keeps the settings someone may change, checks each one, ignores everything else. */
export function cleanPatch(p, cfg) {
  const out = {};
  for (const [k, check] of Object.entries(FIELDS)) if (p && k in p) out[k] = check(p[k], cfg[k]);
  if (!Object.keys(out).length) throw new Oops('Nothing to change.');
  return out;
}

/** Accepts "shopee.ph", "https://www.shopee.ph/deals" or "*.shopee.ph" and returns the bare name. */
export function cleanDomain(raw) {
  let s = String(raw ?? '').trim().toLowerCase().replace(/^\*\./, '');
  try { s = new URL(/^[a-z]+:\/\//.test(s) ? s : `http://${s}`).hostname; } catch { s = ''; }
  s = s.replace(/\.$/, '').replace(/^www\./, '');
  if (s.length > 253 || !/^([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z][a-z0-9-]{1,62}$/.test(s)) throw new Oops('That doesn’t look like a web address. Try something like example.com.');
  return s;
}
