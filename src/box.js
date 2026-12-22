// Send: the box that files, links and copied text go through on their way between your phone and your PC.
// One Durable Object with its own SQLite database, apart from the DNS part, so a big video never slows a lookup down.
//
//   /send/api/*               the app, signed in with the same password as Private DNS
//   /send/f/<id>-<key>/<name> one file; the key makes the address impossible to guess
//   /send/in/<key>            for the iPhone's share sheet: can only put things in, never read
import { DurableObject } from 'cloudflare:workers';
import { Oops } from './config.js';
import { boundaryOf, fileNameOf, pageOf, readForm, typeOf } from './form.js';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const ROW = 1_835_008, PART = ROW * 4;     // SQLite here takes at most 2 MB a row; the app sends four rows at a time
const FULL = 900e6, KEEP = 3 * DAY, STALE = 2 * HOUR; // the free plan holds 1 GB; things leave after three days, broken uploads sooner
const SPAN = 1000;                                // row numbers set aside for each thing
const LONG = 200_000;                             // letters; anything longer is a file

const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const random = (n) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const link = (s) => { const t = s.trim(); if (/\s/.test(t) || t.length > 4000) return null; try { const u = new URL(t); return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : null; } catch { return null; } };
const join = (l, size) => { const d = new Uint8Array(size); let a = 0; for (const b of l) { d.set(b, a); a += b.length; } return d; };
/** A file name that every system accepts, and that can't climb out of a folder. */
export const cleanName = (s, fallback = 'file') => { const n = String(s ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\\/:*?"<>|]/g, '-').replace(/^[\s.]+|[\s.]+$/g, ''); const m = /^(.*?)(\.[a-z0-9]{1,8})?$/i.exec(n); return (m[1].slice(0, 120) + (m[2] ?? '')) || fallback; };
const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', mov: 'video/quicktime', mp4: 'video/mp4', m4v: 'video/mp4', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', pdf: 'application/pdf', txt: 'text/plain', zip: 'application/zip' };
const ENDS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'video/quicktime': 'mov', 'video/mp4': 'mp4', 'audio/x-m4a': 'm4a', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'application/pdf': 'pdf', 'text/plain': 'txt', 'application/zip': 'zip' };
/** Only these are ever shown inside the browser. Everything else is always saved, so a web page someone sent can't run here. */
const SHOWN = /^(image\/(jpeg|png|gif|webp|avif|heic|heif)|video\/(mp4|quicktime|webm)|audio\/(mp4|mpeg|wav|x-m4a|ogg))$/;

export class Box extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql; this.full = Number(env.TEST_FULL) || FULL;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS item (id INTEGER PRIMARY KEY, k TEXT, kind TEXT, name TEXT, type TEXT, size INTEGER, parts TEXT, at INTEGER, moved INTEGER, done INTEGER, dev TEXT, who TEXT, body TEXT, thumb TEXT, got TEXT);
      CREATE TABLE IF NOT EXISTS chunk (n INTEGER PRIMARY KEY, d BLOB);
    `);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // ── small helpers ──
  rows(q, ...a) { return this.sql.exec(q, ...a).toArray(); }
  get(k) { const r = this.rows('SELECT v FROM kv WHERE k = ?', k)[0]; return r ? JSON.parse(r.v) : null; }
  set(k, v) { this.sql.exec('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v)); }
  /** The address for the share sheet. Made once, and again when you ask for a new one. */
  key(fresh) { let k = fresh ? null : this.get('key'); if (!k) { k = random(18); this.set('key', k); } return k; }
  view(r) { return { id: r.id, k: r.k, kind: r.kind, name: r.name, type: r.type, size: r.size, have: r.done ? r.size : this.have(r), at: r.at, done: !!r.done, dev: r.dev, who: r.who, text: r.body ?? undefined, thumb: r.thumb ?? undefined, got: r.got ? JSON.parse(r.got) : [] }; }
  have(r) { return Math.min(r.size, JSON.parse(r.parts || '[]').length * PART); }
  item(id) { const r = this.rows('SELECT * FROM item WHERE id = ?', Number(id) || 0)[0]; if (!r) throw new Oops('That’s gone already.', 404); return r; }
  used() { return this.rows('SELECT COALESCE(SUM(size), 0) n FROM item WHERE kind = ?', 'file')[0].n; }
  list() { return this.rows('SELECT * FROM item ORDER BY id DESC LIMIT 300').map((r) => this.view(r)); }
  tell(msg, not) { const s = JSON.stringify(msg); for (const ws of this.ctx.getWebSockets()) if (ws !== not) try { ws.send(s); } catch { /* it just closed */ } }
  /** Which devices have the page open right now. */
  here(gone) { const m = new Map(); for (const ws of this.ctx.getWebSockets()) { if (ws === gone) continue; const a = ws.deserializeAttachment(); if (a) m.set(a.dev, a); } return [...m.values()].sort((x, y) => (x.dev < y.dev ? -1 : 1)); }

  drop(id) { this.ctx.storage.transactionSync(() => { this.sql.exec('DELETE FROM chunk WHERE n >= ? AND n < ?', id * SPAN, (id + 1) * SPAN); this.sql.exec('DELETE FROM item WHERE id = ?', id); }); this.tell({ t: 'gone', id }); }
  /** Lets go of what is too old, and of uploads that stopped halfway. */
  sweep() { const now = Date.now(); for (const r of this.rows('SELECT id FROM item WHERE at < ? OR (done = 0 AND moved < ?)', now - KEEP, now - STALE)) this.drop(r.id); }
  async wake() { const r = this.rows('SELECT MIN(at) a FROM item')[0]; if (r?.a) await this.ctx.storage.setAlarm(Math.max(Date.now() + HOUR, r.a + KEEP + MIN)); }
  async alarm() { this.sweep(); await this.wake(); }

  add(o) {
    this.sweep();
    if (o.kind === 'file') {
      if (!(o.size >= 0) || !Number.isSafeInteger(o.size)) throw new Oops('That file has no size.');
      if (o.size > this.full) throw new Oops('That’s too big. The most that fits is 900 MB.', 413);
      // make room: the oldest go first
      for (const r of this.rows('SELECT id, size FROM item WHERE kind = ? AND done = 1 ORDER BY id', 'file')) { if (this.used() + o.size <= this.full) break; this.drop(r.id); }
      if (this.used() + o.size > this.full) throw new Oops('It’s full of files that are still being sent. Wait a moment.', 413);
    }
    const id = (this.get('last') ?? 0) + 1, now = Date.now(); this.set('last', id);
    this.sql.exec('INSERT INTO item (id, k, kind, name, type, size, parts, at, moved, done, dev, who, body, thumb, got) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, random(16), o.kind, o.name ?? '', o.type ?? '', o.size ?? 0, '[]', now, now, o.kind === 'file' && o.size > 0 ? 0 : 1, String(o.dev ?? '').slice(0, 24), String(o.who ?? '').slice(0, 24) || 'iPhone', o.text ?? null, o.thumb ?? null, '[]');
    this.ctx.waitUntil(this.wake());
    const v = this.view(this.item(id)); this.tell({ t: 'item', item: v }); return v;
  }
  words(text, dev, who) {
    const t = String(text ?? '').replace(/\r\n/g, '\n').slice(0, LONG); if (!t.trim()) throw new Oops('There’s nothing in it.');
    const url = link(t); return this.add({ kind: url ? 'link' : 'text', text: url ?? t, dev, who });
  }
  /** Stores one part. Sending the same part again is fine, that's how a broken upload goes on. */
  put(id, n, data) {
    const r = this.item(id), all = Math.ceil(r.size / PART), want = n === all - 1 ? r.size - n * PART : PART;
    if (r.done) return this.view(r);
    if (!Number.isInteger(n) || n < 0 || n >= all) throw new Oops('That part doesn’t belong here.');
    if (data.byteLength !== want) throw new Oops('That part arrived incomplete. Send it again.', 409);
    this.ctx.storage.transactionSync(() => {
      for (let i = 0; i * ROW < data.byteLength; i++) this.sql.exec('INSERT OR REPLACE INTO chunk (n, d) VALUES (?, ?)', r.id * SPAN + n * 4 + i, data.slice(i * ROW, (i + 1) * ROW));
      const p = new Set(JSON.parse(r.parts)); p.add(n); r.parts = JSON.stringify([...p]); r.done = p.size === all ? 1 : 0;
      this.sql.exec('UPDATE item SET parts = ?, moved = ?, done = ? WHERE id = ?', r.parts, Date.now(), r.done, r.id);
    });
    const v = this.view(r);
    if (v.done) this.tell({ t: 'item', item: v }); else this.tell({ t: 'part', id: v.id, have: v.have });
    return v;
  }

  // ── everything arrives here ──
  async fetch(request) {
    const url = new URL(request.url), [, , area, ...rest] = url.pathname.split('/');
    try {
      if (area === 'f') return this.file(request, url, rest);
      if (area === 'in') return await this.share(request, rest[0]);
      const path = `${request.method} /${rest.join('/')}`;
      if (path === 'GET /live') return this.live(request, url);
      if (path === 'PUT /part') return json(this.put(url.searchParams.get('id'), Number(url.searchParams.get('n')), await request.arrayBuffer()));
      const f = ROUTES[path]; if (!f) throw new Oops('No such page.', 404);
      const body = request.method === 'GET' ? {} : await request.json().catch(() => { throw new Oops('That request made no sense.'); });
      return json(await f.call(this, body, url));
    } catch (e) {
      if (e instanceof Oops) return json({ error: e.message }, e.status);
      console.error(e); return json({ error: 'Something broke on the server. Try again.' }, 500);
    }
  }

  live(request, url) {
    const pair = new WebSocketPair(), q = url.searchParams;
    this.ctx.acceptWebSocket(pair[1]);
    const me = { dev: String(q.get('dev') ?? '').slice(0, 24), who: String(q.get('who') ?? '').slice(0, 24) }; pair[1].serializeAttachment(me); this.met(me);
    this.sweep(); pair[1].send(JSON.stringify({ t: 'all', ...this.state() })); this.tell({ t: 'here', here: this.here() }, pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0], headers: { 'sec-websocket-protocol': 'pdns' } });
  }
  /** Remembers which devices have ever opened the app, so a phone knows whether there is a PC at all. */
  met({ dev, who }) {
    if (!dev || !who) return; const now = Date.now(), l = this.get('devs') ?? [], old = l.find((d) => d.dev === dev);
    if (old && now - old.at < HOUR) return;
    this.set('devs', [{ dev, who, at: now }, ...l.filter((d) => d.dev !== dev)].slice(0, 12));
  }
  state() { return { devs: this.get('devs') ?? [], items: this.list(), here: this.here(), used: this.used(), full: this.full, key: this.key() }; }
  webSocketMessage() { /* the app only listens */ }
  webSocketClose(ws, code) { try { ws.close(code === 1006 || code === 1005 ? 1000 : code); } catch { /* already gone */ } this.tell({ t: 'here', here: this.here(ws) }, ws); }
  webSocketError(ws) { this.tell({ t: 'here', here: this.here(ws) }, ws); }

  /** Hands out a file, whole or in pieces (iPhones ask for videos in pieces). */
  file(request, url, [tail, name]) {
    const [, id, k] = /^(\d+)-([\w-]{22})$/.exec(tail ?? '') ?? [], r = id && this.rows('SELECT * FROM item WHERE id = ? AND kind = ?', Number(id), 'file')[0];
    if (!r || r.k !== k || !r.done) return new Response('That file is gone. Files are kept for three days.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
    const size = r.size, m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? ''); let a = 0, b = size - 1, part = false;
    if (m && (m[1] || m[2]) && size) {
      if (m[1]) { a = Number(m[1]); if (m[2]) b = Math.min(b, Number(m[2])); } else a = Math.max(0, size - Number(m[2]));
      if (a > b) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
      part = true;
    }
    const show = SHOWN.test(r.type) && !url.searchParams.has('save'), long = size ? b - a + 1 : 0; let body = null;
    if (request.method !== 'HEAD' && long) {
      // a stream of known length: without one the size is lost on the way, and iPhones won't play the video
      const pipe = new FixedLengthStream(long); body = pipe.readable;
      this.ctx.waitUntil(this.pour(pipe.writable.getWriter(), r.id * SPAN, a, b).catch(() => { /* the other side stopped reading */ }));
    }
    return new Response(body, { status: part ? 206 : 200, headers: {
      'content-type': show ? r.type : 'application/octet-stream', 'content-length': String(long), 'accept-ranges': 'bytes', ...(part && { 'content-range': `bytes ${a}-${b}/${size}` }),
      'content-disposition': `${show ? 'inline' : 'attachment'}; filename="${r.name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(r.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      'cache-control': 'private, max-age=86400, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'referrer-policy': 'no-referrer',
    } });
  }

  /** Reads row after row, only as fast as the other side takes them. */
  async pour(to, base, a, b) {
    for (let at = a; at <= b;) {
      const i = Math.floor(at / ROW), row = this.sql.exec('SELECT d FROM chunk WHERE n = ?', base + i).toArray()[0];
      if (!row) { await to.abort(new Error('gone')); return; } // deleted while it was being read
      const from = at - i * ROW, end = Math.min(ROW, b + 1 - i * ROW); await to.write(new Uint8Array(row.d, from, end - from)); at = i * ROW + end;
    }
    await to.close();
  }

  /** The iPhone's share sheet. Shortcuts can send a form, a plain file or plain text, so all three are fine. */
  async share(request, key) {
    if (key !== this.key()) throw new Oops('This address is old. Open Send and copy the new one.', 404);
    if (request.method !== 'POST' && request.method !== 'PUT') return new Response('This address works. It belongs in the Send shortcut on your iPhone.', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    const ct = request.headers.get('content-type') ?? '', type = ct.split(';')[0].trim().toLowerCase(), all = [], words = [], text = (d) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(d); } catch { return null; } };
    const open = (name, t, plain) => { if (all.length >= 200) throw new Oops('That’s too much at once.', 413); const i = new Inlet(this, { name, plain, type: t && t !== 'application/octet-stream' ? t : TYPES[/\.([a-z0-9]+)$/i.exec(name ?? '')?.[1]?.toLowerCase()] ?? t, most: Number(request.headers.get('content-length')) || 100e6, words }); all.push(i); return i; };
    try {
      if (type === 'multipart/form-data') { if (!await readForm(request.body, boundaryOf(ct), (h) => { const name = fileNameOf(h); return open(name, typeOf(h), name == null); })) throw new Oops('It broke off halfway. Try again.'); }
      else if (type === 'application/x-www-form-urlencoded') { for (const [, v] of await request.formData()) words.push(String(v)); }
      else if (type === 'application/json') { const b = await request.json().catch(() => null), f = (x) => { if (typeof x === 'string') words.push(x); else if (x && typeof x === 'object') Object.values(x).forEach(f); }; f(b); }
      else { const i = open(fileNameOf(`; ${request.headers.get('content-disposition') ?? ''}`), type, type.startsWith('text/') || !type); for await (const c of request.body ?? []) i.push(c); i.end(); }
      for (const i of all) if (i.plain && !i.id) { const s = text(i.all()); if (s != null && s.length <= LONG) words.push(s); else { i.plain = false; i.type ||= s == null ? '' : 'text/plain'; i.finish(); } }
      // a shared web page comes as its address, as a bookmark, or as a copy of the page: the address is what counts
      let url = words.map(link).find(Boolean) ?? null; const notes = []; let n = 0;
      for (const i of all.filter((x) => !x.plain || x.id)) {
        if (i.web) { const u = url ?? (i.id ? null : pageOf(i.all())); if (u) { url = u; i.undo(); continue; } if (!i.id) i.finish(); }
        else if (i.note && !i.id) { const s = text(i.all()); if (s == null) i.finish(); else { const u = link(s); if (u) url ??= u; else if (s.trim()) notes.push(s); continue; } }
        if (i.id) n++;
      }
      for (const s of url ? [url, ...notes] : notes) { this.words(s, 'share', 'iPhone'); n++; }
      if (!n) { const t = words.find((w) => w.trim()); if (!t) throw new Oops('Nothing arrived. Check the steps of the shortcut.'); this.words(t, 'share', 'iPhone'); n++; }
      return new Response(n === 1 ? 'Sent' : `Sent ${n} things`, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
    } catch (e) { for (const i of all) i.undo(); throw e; }
  }
}

/** One thing coming in from the share sheet. A big one is written away while it still arrives, because a video doesn't fit in memory. */
class Inlet {
  constructor(box, o) { Object.assign(this, o, { box, size: 0, bits: [], fill: 0, rows: [], n: 0, id: 0 }); this.web = /html|webarchive|plist|ur[il]/.test(this.type ?? '') || /\.(webloc|url|webarchive)$/i.test(this.name ?? ''); this.note = this.type === 'text/plain'; }
  push(u8) { for (let d = u8; d.length;) { const k = Math.min(ROW - this.fill, d.length); this.bits.push(d.subarray(0, k)); this.fill += k; this.size += k; d = d.subarray(k); if (this.fill === ROW) this.row(); } }
  row() { if (this.fill) { this.rows.push(join(this.bits, this.fill)); this.bits = []; this.fill = 0; } if (this.rows.length === 4) this.store(); }
  /** Text and web pages wait until everything is here, because what becomes of them depends on the rest. */
  end() { this.row(); if (this.id || !(this.plain || this.web || (this.note && this.size < 1e5))) this.finish(); }
  store() {
    const { box } = this;
    if (!this.id) {
      const t = this.type || 'application/octet-stream', end = ENDS[t], hint = this.words.find((w) => w.length < 120 && w.trim() && !link(w)); let name = cleanName(this.name && !/^(file|image|blob)$/i.test(this.name) ? this.name : hint, `From iPhone ${(box.get('last') ?? 0) + 1}`);
      if (end && !/\.[a-z][a-z0-9]{1,4}$/i.test(name)) name += `.${end}`;
      this.id = box.add({ kind: 'file', name, type: t, size: this.most, dev: 'share', who: 'iPhone' }).id;
    }
    const r = box.item(this.id); // if someone deleted it meanwhile, it stops here
    for (const d of this.rows) box.sql.exec('INSERT OR REPLACE INTO chunk (n, d) VALUES (?, ?)', this.id * SPAN + this.n++, d.buffer); this.rows = [];
    r.parts = JSON.stringify([...Array(Math.floor(this.n / 4)).keys()]); box.sql.exec('UPDATE item SET parts = ?, moved = ? WHERE id = ?', r.parts, Date.now(), r.id); box.tell({ t: 'part', id: r.id, have: box.have(r) });
  }
  finish() {
    if (!this.size) return; if (!this.id) this.most = this.size;
    this.store(); this.box.sql.exec('UPDATE item SET size = ?, done = 1 WHERE id = ?', this.size, this.id); this.box.tell({ t: 'item', item: this.box.view(this.box.item(this.id)) });
  }
  all() { return join([...this.rows, ...this.bits], this.size); }
  undo() { if (this.id) this.box.drop(this.id); this.id = 0; }
}

const ROUTES = {
  'GET /list'() { this.sweep(); return this.state(); },
  'POST /words'(b) { return this.words(b.text, b.dev, b.who); },
  'POST /start'(b) {
    const name = cleanName(b.name), type = String(b.type ?? '').toLowerCase().split(';')[0].slice(0, 80) || TYPES[/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()] || 'application/octet-stream';
    const thumb = typeof b.thumb === 'string' && b.thumb.length < 90_000 && /^data:image\/(jpeg|webp|png);base64,[\w+/=]+$/.test(b.thumb) ? b.thumb : null;
    return { ...this.add({ kind: 'file', name, type, size: b.size, dev: b.dev, who: b.who, thumb }), part: PART };
  },
  /** Which parts have arrived, to go on after a break. */
  'GET /parts'(_, url) { const r = this.item(url.searchParams.get('id')); return { done: !!r.done, parts: JSON.parse(r.parts), part: PART }; },
  /** The other side has it. */
  'POST /got'(b) { const r = this.item(b.id), g = new Set(JSON.parse(r.got || '[]')); g.add(String(b.who ?? '').slice(0, 24)); this.sql.exec('UPDATE item SET got = ? WHERE id = ?', JSON.stringify([...g]), r.id); this.tell({ t: 'got', id: r.id, got: [...g] }); return { ok: true }; },
  'POST /drop'(b) { this.drop(Number(b.id)); return { ok: true }; },
  'POST /empty'() { for (const r of this.rows('SELECT id FROM item')) this.drop(r.id); return { ok: true }; },
  'POST /key'() { return { key: this.key(true) }; },
};
