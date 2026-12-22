// Private DNS: every request starts here.
//   /d/<secret>/<device>              DNS lookups from phones and browsers
//   /p/<secret>/<device>.mobileconfig the iPhone profile
//   /api/*                            the app, answered by the Store
//   /send/api, /send/f, /send/in      Send, the second app: files and text between phone and PC (box.js)
//   everything else                   the app's own files, served for free without waking this code
import { TYPES, blockedReply, failReply, parseQuery, reply, subnetOf, tidy } from './dns.js';
import { DEFAULTS } from './config.js';
import { TIMED, covers, decide, prepare, unmask } from './filter.js';
import { profile } from './profile.js';
import { SERVICES, recall, remember, resolve } from './upstream.js';
import { lists } from './engine.js';
export { Store } from './store.js';
export { Box } from './box.js';

const store = (env) => env.STORE.get(env.STORE.idFromName('home'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (s, status = 200) => new Response(s, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

const STALE = 45e3;           // how old settings may get before we quietly refresh them
const FLOOR = 60, CEIL = 86400; // seconds an answer is kept, at least and at most
const BLOCK_TTL = 120;        // short, so letting someone back in works within two minutes
const PHONE_TTL = 300, APP_TTL = 60; // how long a phone may remember an answer, so new blocks don't take hours

// ── settings, kept in memory between lookups ──
let conf = null, confAt = 0, changed = false;
async function load(env) { conf = prepare(await store(env).config()); confAt = Date.now(); changed = false; return conf; }
async function settings(env, ctx) {
  if (conf && !changed) {
    if (Date.now() - confAt > STALE) { confAt = Date.now(); ctx.waitUntil(load(env).catch(() => {})); }
    return conf;
  }
  // The first lookup on this machine, or right after a change. If the Store can't answer, use the last settings
  // we knew, or the defaults: a working phone matters more than perfect rules.
  const c = await Promise.race([load(env).catch(() => null), sleep(2500)]);
  return c ?? conf ?? { ...prepare(DEFAULTS), unsure: true };
}

// ── the log, sent to the Store in small bundles ──
let batch = new Map(), asked = 0, due = 0, watched = false;
function note(env, ctx, colo, e) {
  asked++;
  // a phone asks for A, AAAA and HTTPS records at once; that counts once, not three times
  const k = `${e.dev} ${e.stop} ${e.name}`, same = batch.get(k);
  if (same) { same.n++; same.ms = Math.max(same.ms, e.ms); } else batch.set(k, e);
  const now = Date.now(), wait = watched ? 600 : 4000;
  if (now > due) { due = now + wait + 3000; ctx.waitUntil(sleep(wait).then(() => deliver(env, colo))); }
}
async function deliver(env, colo) {
  const list = [...batch.values()], n = asked;
  batch = new Map(); asked = 0; due = 0;
  if (!list.length) return;
  try {
    const r = await store(env).record({ list, asked: n, colo });
    watched = r.live;
    if (r.v !== conf?.v) await load(env);
  } catch { /* losing a few log lines is fine, slowing down a lookup is not */ }
}

async function lookup(request, url, env, ctx) {
  const [, , key, tail = ''] = url.pathname.split('/');
  const c = await settings(env, ctx);
  if (!c.unsure && key !== c.key) return text('No such address.', 404);

  let packet = null;
  if (request.method === 'POST') { if (Number(request.headers.get('content-length') ?? 0) <= 4096) packet = new Uint8Array(await request.arrayBuffer()); }
  else {
    const s = url.searchParams.get('dns');
    if (!s) return text('This is your private DNS address, and it works. Paste it into DNS settings, and don’t share it.');
    try { packet = Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (x) => x.charCodeAt(0)); } catch { /* handled below */ }
  }
  const q = packet && parseQuery(packet);
  if (!q) return text('That isn’t a DNS question.', 400);

  const t = Date.now(), dev = /^[a-z0-9-]{1,24}$/.test(tail) ? tail : 'unknown';
  // The app looks up <code>.check.<this host> to find out whether the device it runs on uses this DNS.
  if (q.name.endsWith(`.check.${url.hostname}`)) {
    ctx.waitUntil(store(env).saw(q.name.split('.')[0], dev).catch(() => {}));
    return new Response(blockedReply(q, 1, { nx: true }), { headers: { 'content-type': 'application/dns-message', 'cache-control': 'no-store' } });
  }
  let v = decide(c, lists, q.name, t), body, ttl = BLOCK_TTL, ms = 0;
  if (v.stop) body = blockedReply(q, ttl, { nx: v.why === 'bypass' });
  else {
    const near = c.near && c.provider === 'google' ? subnetOf(request.headers.get('cf-connecting-ip')) : null;
    const k = `${q.name} ${q.type} ${q.cls} ${+q.dnssec}${+q.cd} ${near ? near.bytes.join('.') : ''}`;
    let a = recall(k, t);
    if (!a) {
      try {
        const got = await resolve(q, c.provider, near, env.TEST_SERVICES ? JSON.parse(env.TEST_SERVICES) : SERVICES);
        a = { ...tidy(got.body, got.info, FLOOR, CEIL), at: Date.now(), cnames: got.info.cnames };
        a.until = a.at + a.ttl * 1000;
        if (a.rcode === 0 || a.rcode === 3) remember(k, a);
        ms = Date.now() - t;
      } catch { a = null; ms = Date.now() - t; }
    }
    if (!a) { body = failReply(q); ttl = 0; v = { stop: false, why: 'failed', rule: '' }; }
    else {
      const hidden = a.cnames.length ? unmask(c, lists, v, a.cnames) : null;
      if (hidden) { v = hidden; body = blockedReply(q, ttl); }
      else { const age = Math.floor((Date.now() - a.at) / 1000), cap = covers(TIMED, q.name) ? APP_TTL : PHONE_TTL; body = reply(a, q, age, cap); ttl = Math.min(cap, Math.max(1, a.ttl - age)); }
    }
  }
  if (q.name) note(env, ctx, request.cf?.colo ?? '', { t, name: q.name.slice(0, 253), stop: v.stop, why: v.why, rule: v.via ? `${v.rule} via ${v.via}` : v.rule, dev, n: 1, ms, type: TYPES[q.type] ?? `#${q.type}` });
  return new Response(body, { headers: { 'content-type': 'application/dns-message', 'cache-control': ttl ? `private, max-age=${ttl}` : 'no-store' } });
}

// ── Send: checks who is asking, then hands over to its own storage ──
const known = new Map(); // sign-ins checked in the last minute, so sending a file doesn't ask again for every part
async function send(request, url, env) {
  if (url.pathname.startsWith('/send/api/')) {
    const live = url.pathname === '/send/api/live', [name, sock] = (request.headers.get('sec-websocket-protocol') ?? '').split(',').map((s) => s.trim());
    const token = live ? (name === 'pdns' ? sock : '') : request.headers.get('authorization')?.replace(/^Bearer /, '');
    if (live && request.headers.get('upgrade') !== 'websocket') return Response.json({ error: 'This address is for live updates.' }, { status: 426 });
    if (!token || !((known.get(token) ?? 0) > Date.now())) {
      if (!token || !(await store(env).signed(token))) return Response.json({ error: 'Sign in again.' }, { status: 401, headers: { 'cache-control': 'no-store' } });
      if (known.size > 40) known.clear(); known.set(token, Date.now() + 60e3);
    }
  }
  return env.BOX.get(env.BOX.idFromName('home')).fetch(request);
}

export default {
  async scheduled(event, env) { await store(env).weekly(); },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/d/')) return lookup(request, url, env, ctx);
    if (url.pathname.startsWith('/api/')) {
      const r = await store(env).fetch(request);
      if (request.method !== 'GET') { changed = true; known.clear(); } // use the new settings from the very next lookup
      return r;
    }
    if (/^\/send\/(api|f|in)\//.test(url.pathname)) return send(request, url, env);
    const p = /^\/p\/([a-z0-9]+)\/([a-z0-9-]{1,24})\.mobileconfig$/.exec(url.pathname);
    if (p) {
      const c = await load(env);
      if (p[1] !== c.key) return text('This link is old. Get a new one in the app.', 404);
      return new Response(await profile({ host: url.host, key: c.key, slug: p[2], name: (url.searchParams.get('name') ?? 'this iPhone').slice(0, 40) }), {
        headers: { 'content-type': 'application/x-apple-aspen-config', 'cache-control': 'no-store' },
      });
    }
    return env.ASSETS.fetch(request);
  },
};
