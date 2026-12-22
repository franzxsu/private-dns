// The one place that remembers things: settings, devices, counts, the log and who is signed in.
// It is a single Durable Object with its own small SQLite database.
//
// The free plan allows 100,000 database writes a day, so lookups are never written one by one.
// They wait in memory for up to a minute and are saved together. Not longer, because Cloudflare may
// drop an idle object from memory after about 70 seconds.
import { DurableObject } from 'cloudflare:workers';
import { DEFAULTS, Oops, appIds, cleanDomain, cleanPatch } from './config.js';
import { NEVER, covers, decide, prepare } from './filter.js';
import { local } from './time.js';
import { lists } from './engine.js';
import listInfo from './generated/lists.json';

const MIN = 60e3, HOUR = 3600e3, DAY = 24 * HOUR;
const KEEP_LOG = 7 * DAY, KEEP_DAYS = 35, SAVE_AFTER = 60e3;

const b64 = (u8) => btoa(String.fromCharCode(...u8)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const random = (n) => b64(crypto.getRandomValues(new Uint8Array(n)));
const hash = async (s) => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const secretKey = () => { const abc = 'abcdefghjkmnpqrstuvwxyz23456789'; return [...crypto.getRandomValues(new Uint8Array(24))].map((x) => abc[x % abc.length]).join(''); };
const utcDay = (t) => new Date(t).toISOString().slice(0, 10);

export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS sess (h TEXT PRIMARY KEY, label TEXT, made INTEGER, seen INTEGER) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS dev (slug TEXT PRIMARY KEY, name TEXT, kind TEXT, made INTEGER, seen INTEGER DEFAULT 0, n INTEGER DEFAULT 0, stopped INTEGER DEFAULT 0, colo TEXT DEFAULT '') WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS hour (h INTEGER PRIMARY KEY, n INTEGER, stopped INTEGER) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS dom (day TEXT, name TEXT, stopped INTEGER, why TEXT, n INTEGER, last INTEGER, PRIMARY KEY (day, name, stopped)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS log (id INTEGER PRIMARY KEY, t INTEGER, rows TEXT);
    `);
    this.cfg = { ...DEFAULTS, ...this.get('cfg') };
    if (!this.cfg.key) { this.cfg.key = secretKey(); this.save(); }
    // Forgot the password? Add a variable called RESET in Cloudflare. It clears sign-ins and nothing else.
    if (env.RESET && env.RESET !== this.get('reset')) { this.del('auth'); this.sql.exec('DELETE FROM sess'); this.set('reset', env.RESET); }
    this.waiting = []; this.asked = 0; this.colo = ''; this.timer = null; this.probes = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // ── small helpers ──
  rows(q, ...a) { return this.sql.exec(q, ...a).toArray(); }
  get(k) { const r = this.rows('SELECT v FROM kv WHERE k = ?', k)[0]; return r ? JSON.parse(r.v) : null; }
  set(k, v) { this.sql.exec('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v)); }
  del(k) { this.sql.exec('DELETE FROM kv WHERE k = ?', k); }
  save() { this.set('cfg', this.cfg); }
  change(patch) {
    const now = Date.now();
    this.cfg = { ...this.cfg, ...patch, v: this.cfg.v + 1 };
    this.cfg.temp = this.cfg.temp.filter((r) => r.until > now);
    this.save();
    this.tell({ t: 'cfg', cfg: this.view() });
    return { cfg: this.view() };
  }
  /** Settings as the app sees them. */
  view() { return this.cfg; }
  tell(msg) { const s = JSON.stringify(msg); for (const ws of this.ctx.getWebSockets()) try { ws.send(s); } catch { /* it just closed */ } }

  // ── called by the lookup side ──
  config() { return this.cfg; }

  record({ list, asked, colo }) {
    this.asked += asked;
    if (colo) this.colo = colo;
    const fresh = list.map((e) => (this.cfg.logs ? e : { ...e, name: '', rule: '' }));
    this.waiting.push(...fresh);
    const watching = this.ctx.getWebSockets().length > 0;
    if (watching && this.cfg.logs) this.tell({ t: 'q', list: fresh });
    if (this.waiting.length >= 400) this.flush();
    else this.timer ??= setTimeout(() => this.flush(), SAVE_AFTER);
    return { v: this.cfg.v, live: watching };
  }

  flush() {
    clearTimeout(this.timer); this.timer = null;
    const list = this.waiting, asked = this.asked, now = Date.now();
    if (!list.length && !asked) return;
    this.waiting = []; this.asked = 0;
    const hours = new Map(), names = new Map(), devs = new Map();
    for (const e of list) {
      const s = e.stop ? 1 : 0;
      const h = Math.floor(e.t / HOUR), a = hours.get(h) ?? [0, 0]; a[0]++; a[1] += s; hours.set(h, a);
      const d = devs.get(e.dev) ?? [0, 0, 0]; d[0]++; d[1] += s; d[2] = Math.max(d[2], e.t); devs.set(e.dev, d);
      if (e.name) {
        const day = local(e.t, this.cfg.tz).date, k = `${day} ${s} ${e.name}`;
        const n = names.get(k) ?? { day, s, name: e.name, n: 0 }; n.n++; n.why = e.why; n.last = e.t; names.set(k, n);
      }
    }
    this.ctx.storage.transactionSync(() => {
      for (const [h, [n, s]] of hours) this.sql.exec('INSERT INTO hour (h, n, stopped) VALUES (?, ?, ?) ON CONFLICT (h) DO UPDATE SET n = n + excluded.n, stopped = stopped + excluded.stopped', h, n, s);
      for (const x of names.values()) this.sql.exec('INSERT INTO dom (day, name, stopped, why, n, last) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (day, name, stopped) DO UPDATE SET n = n + excluded.n, why = excluded.why, last = excluded.last', x.day, x.name, x.s, x.why, x.n, x.last);
      for (const [slug, [n, s, t]] of devs) this.sql.exec(`INSERT INTO dev (slug, name, kind, made, seen, n, stopped, colo) VALUES (?, ?, 'other', ?, ?, ?, ?, ?) ON CONFLICT (slug) DO UPDATE SET seen = excluded.seen, n = n + excluded.n, stopped = stopped + excluded.stopped, colo = excluded.colo`, slug, slug, now, t, n, s, this.colo);
      const written = list.filter((e) => e.name).map((e) => [e.t, e.name, e.stop ? 1 : 0, e.why, e.rule, e.dev, e.n, e.ms, e.type]);
      if (written.length) this.sql.exec('INSERT INTO log (t, rows) VALUES (?, ?)', written.at(-1)[0], JSON.stringify(written));
      this.count(asked, now);
    });
    this.tidy(now);
  }

  /** Cloudflare's free plan counts requests per UTC day, so we do too. */
  count(n, now) {
    const day = utcDay(now), u = this.get('used');
    this.set('used', u?.day === day ? { day, n: u.n + n } : { day, n });
  }
  tidy(now) {
    if (now - (this.swept ?? 0) < 6 * HOUR) return;
    this.swept = now;
    this.sql.exec('DELETE FROM log WHERE t < ?', now - KEEP_LOG);
    this.sql.exec('DELETE FROM hour WHERE h < ?', Math.floor((now - KEEP_DAYS * DAY) / HOUR));
    this.sql.exec('DELETE FROM dom WHERE day < ?', local(now - KEEP_DAYS * DAY, this.cfg.tz).date);
  }

  // ── the app talks to this ──
  async fetch(request) {
    const url = new URL(request.url), path = `${request.method} ${url.pathname.slice(4)}`;
    this.asked++; this.timer ??= setTimeout(() => this.flush(), SAVE_AFTER);
    try {
      if (path === 'GET /live') return await this.live(request);
      const body = request.method === 'GET' ? {} : await request.json().catch(() => { throw new Oops('That request made no sense.'); });
      if (path === 'GET /hello') { const a = this.get('auth'); return json({ claimed: !!a, salt: a?.salt ?? null }); }
      if (path === 'POST /claim') return json(await this.claim(body));
      if (path === 'POST /login') return json(await this.login(body));
      if (path === 'POST /enter') return json(await this.enter(body));
      const me = await this.who(request.headers.get('authorization')?.replace(/^Bearer /, ''));
      const f = ROUTES[path];
      if (!f) throw new Oops('No such page.', 404);
      return json(await f.call(this, body, url.searchParams, me, url));
    } catch (e) {
      if (e instanceof Oops) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Something broke on the server. Try again.' }, 500);
    }
  }

  async who(token) {
    const h = token ? await hash(token) : '', now = Date.now();
    const s = h && this.rows('SELECT h, seen FROM sess WHERE h = ?', h)[0];
    if (!s) throw new Oops('Sign in again.', 401);
    if (now - s.seen > DAY) this.sql.exec('UPDATE sess SET seen = ? WHERE h = ?', now, h);
    return h;
  }
  /** Asked by Send, which uses the same sign-in. */
  async signed(token) { try { await this.who(token); return true; } catch { return false; } }
  async session(label) {
    const token = random(32), now = Date.now();
    this.sql.exec('INSERT INTO sess (h, label, made, seen) VALUES (?, ?, ?, ?)', await hash(token), String(label ?? '').slice(0, 40), now, now);
    return { token };
  }
  // The password never leaves the phone. The app sends a key stretched from it, and only a hash of that is kept.
  checkKey(b) {
    if (!/^[\w-]{43}$/.test(b.key ?? '') || !/^[\w-]{20,30}$/.test(b.salt ?? '')) throw new Oops('That password didn’t come through. Try again.');
  }
  async claim(b) {
    if (this.get('auth')) throw new Oops('A password is already set. Sign in instead.', 409);
    this.checkKey(b);
    const h = await hash(b.key);
    if (this.get('auth')) throw new Oops('A password is already set. Sign in instead.', 409);
    this.set('auth', { salt: b.salt, hash: h });
    if (b.tz) this.change(cleanPatch({ tz: b.tz }, this.cfg));
    return this.session(b.label);
  }
  async login(b) {
    const now = Date.now(), a = this.get('auth'), lock = this.get('lock') ?? { n: 0, until: 0 };
    if (!a) throw new Oops('Nobody has set a password yet.', 409);
    if (lock.until > now) throw new Oops(`Too many wrong tries. Wait ${Math.ceil((lock.until - now) / MIN)} minutes.`, 429);
    if (await hash(String(b.key)) !== a.hash) {
      const n = lock.n + 1;
      this.set('lock', n >= 8 ? { n: 0, until: now + 15 * MIN } : { n, until: 0 });
      throw new Oops('Wrong password.', 401);
    }
    this.del('lock');
    return this.session(b.label);
  }

  /** A one-time code that carries a sign-in from Safari into the home-screen app, which has its own storage. */
  async enter(b) {
    const c = this.get('code');
    if (!c || c.until < Date.now() || await hash(String(b.code)) !== c.hash) throw new Oops('That code has expired.', 401);
    this.del('code');
    return this.session(b.label);
  }

  async live(request) {
    if (request.headers.get('upgrade') !== 'websocket') throw new Oops('This address is for the live log.', 426);
    const [name, token] = (request.headers.get('sec-websocket-protocol') ?? '').split(',').map((s) => s.trim());
    if (name !== 'pdns') throw new Oops('Sign in again.', 401);
    await this.who(token);
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0], headers: { 'sec-websocket-protocol': 'pdns' } });
  }
  // ── "is this device using it?" ──
  saw(id, dev) { this.probes.set(id, dev); if (this.probes.size > 50) this.probes.delete(this.probes.keys().next().value); this.asked++; }

  // ── fresh blocklists ──
  async rebuild() {
    if (!this.cfg.hook) throw new Oops('Add your deploy hook first.');
    const r = await fetch(this.cfg.hook, { method: 'POST' }).catch(() => null);
    if (!r?.ok) throw new Oops('Cloudflare didn’t accept that deploy hook. Make a new one and paste it again.', 502);
  }
  /** Called by the weekly timer. */
  async weekly() { if (this.cfg.hook) await this.rebuild().catch((e) => console.error(e.message)); }

  webSocketMessage() { /* the app only listens */ }
  webSocketClose(ws, code) { try { ws.close(code === 1006 || code === 1005 ? 1000 : code); } catch { /* already gone */ } }

  // ── reading the log ──
  readLog({ before = Infinity, limit = 100, since = 0, keep = () => true }) {
    const out = []; let id = before, looked = 0;
    while (out.length < limit && looked < 1200) {
      const chunk = this.rows('SELECT id, t, rows FROM log WHERE id < ? AND t >= ? ORDER BY id DESC LIMIT 60', Number.isFinite(id) ? id : 9e15, since);
      if (!chunk.length) return { list: out, next: null };
      for (const c of chunk) {
        id = c.id; looked++;
        for (const r of JSON.parse(c.rows).reverse()) {
          const e = { t: r[0], name: r[1], stop: !!r[2], why: r[3], rule: r[4], dev: r[5], n: r[6], ms: r[7], type: r[8] };
          if (keep(e)) out.push(e);
        }
        if (out.length >= limit) break;
      }
    }
    return { list: out, next: id };
  }
  devices() { return this.rows('SELECT slug, name, kind, made, seen, n, stopped, colo FROM dev ORDER BY made'); }
}

const later = (mins, most) => { const m = Number(mins); if (!(m > 0 && m <= most)) throw new Oops('Pick how long.'); return Date.now() + m * MIN; };

const ROUTES = {
  'GET /home'(_, p, me, url) {
    this.flush();
    const now = Date.now(), { mins, date } = local(now, this.cfg.tz);
    const hour = this.readLog({ since: now - HOUR, limit: 3000 }).list;
    const midnight = Math.floor((now - mins * MIN) / HOUR), used = this.get('used');
    const hours = this.rows('SELECT h, n, stopped FROM hour WHERE h > ? ORDER BY h', Math.floor(now / HOUR) - 24);
    const today = this.rows('SELECT COALESCE(SUM(n), 0) n, COALESCE(SUM(stopped), 0) stopped FROM hour WHERE h >= ?', midnight)[0];
    const ever = this.rows('SELECT COALESCE(SUM(n), 0) n, COALESCE(SUM(stopped), 0) stopped FROM dev')[0];
    return {
      now, host: url.host, cfg: this.view(), today, ever, hours,
      top: this.rows('SELECT name, stopped, why, n FROM dom WHERE day = ? ORDER BY n DESC LIMIT 400', date),
      // the last hour as [seconds ago, blocked?], for the chart on the first screen
      strip: hour.filter((e) => now - e.t < HOUR).map((e) => [Math.max(0, Math.round((now - e.t) / 1000)), e.stop ? 1 : 0]),
      last: (hour.length >= 40 ? hour : this.readLog({ limit: 40 }).list).slice(0, 40),
      devices: this.devices(),
      used: used?.day === utcDay(now) ? used.n : 0, lists: listInfo,
    };
  },
  'GET /log'(_, p) {
    this.flush();
    const q = (p.get('q') ?? '').toLowerCase().trim(), act = p.get('act'), dev = p.get('dev'), until = Number(p.get('until')) || Infinity;
    // lookups are saved at most a minute or so after they happen, so the bundle holding this moment ends by then
    const from = Number.isFinite(until) ? (this.rows('SELECT id FROM log WHERE t >= ? ORDER BY id LIMIT 1', until + 2 * MIN)[0]?.id ?? 9e15) + 1 : Infinity;
    return this.readLog({
      before: Number(p.get('before')) || from, limit: 120,
      keep: (e) => e.t <= until && (!q || e.name.includes(q)) && (!act || e.stop === (act === 'stop')) && (!dev || e.dev === dev),
    });
  },
  'GET /top'(_, p) {
    this.flush();
    const days = Math.min(KEEP_DAYS, Math.max(1, Number(p.get('days')) || 7));
    const from = local(Date.now() - (days - 1) * DAY, this.cfg.tz).date;
    return { days, top: this.rows('SELECT name, stopped, MAX(why) why, SUM(n) n FROM dom WHERE day >= ? GROUP BY name, stopped ORDER BY n DESC LIMIT 1500', from) };
  },
  /** Every name looked up since a moment, newest first, one line per name. For "something isn't loading". */
  'GET /seen'(_, p) {
    this.flush();
    const now = Date.now(), since = Math.max(Number(p.get('since')) || now - 3 * MIN, now - 2 * HOUR), seen = new Map();
    for (const e of this.readLog({ since, limit: 4000, keep: (x) => x.t >= since }).list) {
      const k = `${+e.stop} ${e.name}`, s = seen.get(k); if (s) s.n += e.n; else seen.set(k, { ...e });
    }
    return { since, now, list: [...seen.values()] };
  },
  /** Is the device holding this app using this DNS? The app looks up a one-time name; if it reached us, yes. */
  async 'GET /here'(_, p) {
    const id = p.get('id') ?? '';
    for (let i = 0; i < 15 && !this.probes.has(id); i++) await new Promise((r) => setTimeout(r, 100));
    const dev = this.probes.get(id) ?? null;
    return { dev, devices: this.devices() };
  },
  'GET /check'(_, p) {
    const name = String(p.get('name') ?? '').toLowerCase().slice(0, 253), v = decide(prepare(this.cfg), lists, name, Date.now());
    return { name, ...v };
  },
  'PATCH /cfg'(b) { return this.change(cleanPatch(b, this.cfg)); },
  /** One name, or up to 200 at once. "temp" lets them through for a few minutes and leaves lasting rules alone. */
  'POST /rule'(b) {
    const names = [...new Set((Array.isArray(b.names) ? b.names.slice(0, 200) : [b.name]).map(cleanDomain))], hit = new Set(names);
    const out = (l) => l.filter((r) => !hit.has(r.d)), rule = names.map((d) => ({ d, at: Date.now() }));
    let { allow, deny, temp } = this.cfg;
    temp = out(temp);
    if (b.to === 'temp') { const until = later(b.mins ?? 10, 1440); temp = [...names.map((d) => ({ d, until })), ...temp]; }
    else if (b.to === 'allow') { allow = [...rule, ...out(allow)]; deny = out(deny); }
    else if (b.to === 'deny') {
      if (names.some((d) => covers(NEVER, d))) throw new Oops('That one always stays open. This app or your Wi-Fi’s login page needs it.');
      deny = [...rule, ...out(deny)]; allow = out(allow);
    } else if (b.to === 'none') { allow = out(allow); deny = out(deny); } else throw new Oops('Allow it or block it?');
    if (allow.length > 1000 || deny.length > 1000) throw new Oops('That’s a thousand rules already. Remove some first.');
    return this.change({ allow, deny, temp });
  },
  'POST /pause'(b) { return this.change({ pausedUntil: b.mins === 0 ? 0 : later(b.mins, 1440) }); },
  'POST /focus'(b) {
    const apps = b.apps ? appIds(b.apps) : this.cfg.focus.apps;
    if (b.mins && !apps.length) throw new Oops('Pick at least one app to block.');
    return this.change({ focus: { apps, until: b.mins ? later(b.mins, 1440) : 0 } });
  },
  'POST /device'(b) {
    const name = String(b.name ?? '').trim().slice(0, 30);
    if (!name) throw new Oops('Give the device a name.');
    const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 18) || 'device';
    let slug = base;
    for (let i = 2; this.rows('SELECT 1 FROM dev WHERE slug = ?', slug).length; i++) slug = `${base}-${i}`;
    this.sql.exec('INSERT INTO dev (slug, name, kind, made) VALUES (?, ?, ?, ?)', slug, name, ['iphone', 'browser'].includes(b.kind) ? b.kind : 'other', Date.now());
    return { slug, devices: this.devices() };
  },
  'POST /rename-device'(b) {
    const name = String(b.name ?? '').trim().slice(0, 30);
    if (!name) throw new Oops('Give the device a name.');
    this.sql.exec('UPDATE dev SET name = ? WHERE slug = ?', name, String(b.slug));
    return { devices: this.devices() };
  },
  'POST /forget-device'(b) { this.flush(); this.sql.exec('DELETE FROM dev WHERE slug = ?', String(b.slug)); return { devices: this.devices() }; },
  'GET /devices'() { this.flush(); return { devices: this.devices() }; },
  'POST /wipe'() {
    this.waiting = [];
    this.ctx.storage.transactionSync(() => { for (const t of ['log', 'dom', 'hour']) this.sql.exec(`DELETE FROM ${t}`); this.sql.exec('UPDATE dev SET n = 0, stopped = 0'); });
    return { ok: true };
  },
  /** A new secret address. Every device has to be set up again, so the app asks twice. */
  'POST /new-address'() { return this.change({ key: secretKey() }); },
  async 'POST /password'(b, p, me) {
    this.checkKey(b);
    if (await hash(String(b.old)) !== this.get('auth').hash) throw new Oops('The current password is wrong.', 403);
    this.set('auth', { salt: b.salt, hash: await hash(b.key) });
    this.sql.exec('DELETE FROM sess WHERE h <> ?', me); // everyone else has to sign in again
    return { ok: true };
  },
  /** Starts a new build on Cloudflare, which fetches the newest blocklists. */
  async 'POST /update'() { await this.rebuild(); return { ok: true }; },
  async 'POST /code'() { const code = random(24); this.set('code', { hash: await hash(code), until: Date.now() + 15 * MIN }); return { code }; },
  'POST /sign-out'(b, p, me) { this.sql.exec(b.all ? 'DELETE FROM sess WHERE 1 OR h = ?' : 'DELETE FROM sess WHERE h = ?', me); return { ok: true }; },
};
