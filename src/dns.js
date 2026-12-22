// DNS wire format: just enough to read a question, pass it on, and answer it.
// Layout reference: RFC 1035 (messages), RFC 6891 (OPT), RFC 7871 (client subnet).

export const TYPES = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 12: 'PTR', 15: 'MX', 16: 'TXT', 28: 'AAAA', 33: 'SRV', 43: 'DS', 48: 'DNSKEY', 64: 'SVCB', 65: 'HTTPS', 255: 'ANY', 257: 'CAA' };
const A = 1, CNAME = 5, SOA = 6, AAAA = 28, OPT = 41;

const u16 = (b, o) => (b[o] << 8) | b[o + 1];
const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const w16 = (b, o, v) => { b[o] = v >>> 8; b[o + 1] = v & 255; };
const w32 = (b, o, v) => { w16(b, o, v >>> 16); w16(b, o + 2, v & 65535); };

/** Reads a name that may use compression. Returns [lowercase name, offset after it]. */
export function readName(b, o) {
  let name = '', end = -1, hops = 0;
  for (;;) {
    if (o >= b.length) throw new RangeError('name runs past the packet');
    const n = b[o];
    if (n === 0) { o++; break; }
    if ((n & 0xc0) === 0xc0) {
      if (o + 1 >= b.length || ++hops > 20) throw new RangeError('bad compression pointer');
      if (end < 0) end = o + 2;
      o = ((n & 0x3f) << 8) | b[o + 1];
      continue;
    }
    if (n & 0xc0 || o + 1 + n > b.length) throw new RangeError('bad label');
    let label = '';
    for (let i = o + 1; i <= o + n; i++) {
      let c = b[i];
      if (c >= 65 && c <= 90) c += 32;
      label += c > 32 && c < 127 && c !== 46 && c !== 92 ? String.fromCharCode(c) : '\\' + String(c).padStart(3, '0');
    }
    name += (name ? '.' : '') + label;
    if (name.length > 1024) throw new RangeError('name too long');
    o += n + 1;
  }
  return [name, end < 0 ? o : end];
}

/** Reads a query. Returns null if it isn't one normal question. */
export function parseQuery(b) {
  if (b.length < 17) return null;
  const flags = u16(b, 2);
  if (flags & 0x8000 || (flags >> 11) & 15 || u16(b, 4) !== 1) return null;
  let o = 12;
  while (b[o]) { // questions never use compression, so anything else is junk
    if (b[o] & 0xc0) return null;
    o += b[o] + 1;
    if (o >= b.length || o > 12 + 255) return null;
  }
  o++;
  if (o + 4 > b.length) return null;
  const q = {
    id: u16(b, 0), rd: !!(flags & 0x100), cd: !!(flags & 0x10),
    name: readName(b, 12)[0], type: u16(b, o), cls: u16(b, o + 2),
    question: b.slice(12, o + 4), opt: false, dnssec: false,
  };
  o += 4;
  try {
    for (let left = u16(b, 6) + u16(b, 8) + u16(b, 10); left > 0 && o < b.length; left--) {
      [, o] = readName(b, o);
      if (o + 10 > b.length) break;
      if (u16(b, o) === OPT) { q.opt = true; q.dnssec = !!(b[o + 6] & 0x80); }
      o += 10 + u16(b, o + 8);
    }
  } catch { /* the question itself is fine, so a broken tail doesn't matter */ }
  return q;
}

/** The first part of an IP address, for "send me a server near this person". */
export function subnetOf(ip) {
  if (!ip) return null;
  if (!ip.includes(':')) {
    const p = ip.split('.').map(Number);
    if (p.length !== 4 || p.some((x) => !(x >= 0 && x <= 255))) return null;
    if (p[0] === 127 || p[0] === 10 || (p[0] === 192 && p[1] === 168)) return null;
    return { family: 1, prefix: 24, bytes: Uint8Array.from(p.slice(0, 3)) };
  }
  const [head, tail] = ip.split('::');
  const h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  const groups = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  if (groups.length !== 8 || !/^[23]/.test(groups[0].padStart(4, '0'))) return null;
  const bytes = new Uint8Array(6);
  for (let i = 0; i < 3; i++) { const v = parseInt(groups[i], 16); if (!(v >= 0 && v <= 65535)) return null; w16(bytes, i * 2, v); }
  return { family: 2, prefix: 48, bytes };
}

/** Builds the query we send on. The name is lowercased; its length never changes. */
export function buildQuery(q, subnet) {
  const extra = subnet ? 8 + subnet.bytes.length : 0;
  const b = new Uint8Array(12 + q.question.length + 11 + extra);
  w16(b, 2, 0x100 | (q.cd ? 0x10 : 0)); w16(b, 4, 1); w16(b, 10, 1);
  const nameEnd = q.question.length - 4; // the last four bytes are type and class, not letters
  for (let i = 0; i < q.question.length; i++) { const c = q.question[i]; b[12 + i] = i < nameEnd && c >= 65 && c <= 90 ? c + 32 : c; }
  let o = 12 + q.question.length;
  w16(b, o + 1, OPT); w16(b, o + 3, 1232); w16(b, o + 7, q.dnssec ? 0x8000 : 0); w16(b, o + 9, extra);
  if (subnet) {
    o += 11;
    w16(b, o, 8); w16(b, o + 2, 4 + subnet.bytes.length); w16(b, o + 4, subnet.family);
    b[o + 6] = subnet.prefix; b.set(subnet.bytes, o + 8);
  }
  return b;
}

/** Walks an answer. Returns null when it can't be trusted. */
export function inspect(b) {
  if (b.length < 12 || !(b[2] & 0x80)) return null;
  const r = { rcode: b[3] & 15, ttlAt: [], cnames: [], addrs: 0, ttl: 60, optAt: -1, qlen: 0 };
  let o = 12, low = Infinity, neg = -1;
  try {
    if (u16(b, 4) !== 1) return null;
    [, o] = readName(b, o); o += 4; r.qlen = o - 12;
    const an = u16(b, 6), ns = u16(b, 8), all = an + ns + u16(b, 10);
    for (let i = 0; i < all; i++) {
      const at = o; [, o] = readName(b, o);
      if (o + 10 > b.length) return null;
      const type = u16(b, o), ttl = u32(b, o + 4), len = u16(b, o + 8), data = o + 10;
      if (data + len > b.length) return null;
      if (type === OPT) { if (i === all - 1) r.optAt = at; }
      else {
        r.ttlAt.push(o + 4);
        if (i < an) {
          low = Math.min(low, ttl);
          if (type === CNAME) r.cnames.push(readName(b, data)[0]);
          else if (type === A || type === AAAA) r.addrs++;
        } else if (i < an + ns && type === SOA) {
          const p = readName(b, readName(b, data)[1])[1];
          neg = Math.min(ttl, u32(b, p + 16));
        }
      }
      o = data + len;
    }
  } catch { return null; }
  r.ttl = low !== Infinity ? low : neg >= 0 ? neg : 60;
  return r;
}

/** Drops the resolver's OPT record and evens out very short lifetimes, so the result can be cached and reused. */
export function tidy(b, info, floor, ceil) {
  const out = info.optAt > 0 ? b.slice(0, info.optAt) : b.slice();
  if (info.optAt > 0) w16(out, 10, u16(out, 10) - 1);
  for (const at of info.ttlAt) w32(out, at, Math.min(ceil, Math.max(floor, u32(out, at))));
  return { body: out, ttlAt: info.ttlAt, ttl: Math.min(ceil, Math.max(floor, info.ttl)), rcode: info.rcode };
}

/** Turns a tidied answer into the reply for this exact question. */
export function reply(t, q, age = 0, cap = Infinity) {
  const out = new Uint8Array(t.body.length + (q.opt ? 11 : 0));
  out.set(t.body);
  w16(out, 0, q.id);
  out.set(q.question, 12); // same length as ours, but keeps the sender's own upper and lower case
  for (const at of t.ttlAt) w32(out, at, Math.min(cap, Math.max(1, u32(out, at) - age)));
  if (q.opt) addOpt(out, t.body.length, q);
  return out;
}

function addOpt(out, o, q) {
  w16(out, 10, u16(out, 10) + 1);
  w16(out, o + 1, OPT); w16(out, o + 3, 1232); w16(out, o + 7, q.dnssec ? 0x8000 : 0);
}

function shell(q, rcode, answers, authority, body) {
  const base = 12 + q.question.length + body.length;
  const out = new Uint8Array(base + (q.opt ? 11 : 0));
  w16(out, 0, q.id); w16(out, 2, 0x8080 | (q.rd ? 0x100 : 0) | rcode);
  w16(out, 4, 1); w16(out, 6, answers); w16(out, 8, authority);
  out.set(q.question, 12); out.set(body, 12 + q.question.length);
  if (q.opt) addOpt(out, base, q);
  return out;
}

/** The answer for a blocked name: an address that goes nowhere. */
export function blockedReply(q, ttl, { nx = false } = {}) {
  if (!nx && (q.type === A || q.type === AAAA)) {
    const len = q.type === A ? 4 : 16, rr = new Uint8Array(12 + len);
    w16(rr, 0, 0xc00c); w16(rr, 2, q.type); w16(rr, 4, 1); w32(rr, 6, ttl); w16(rr, 10, len);
    return shell(q, 0, 1, 0, rr);
  }
  // no record of this type; the SOA tells the phone how long to remember that
  const rr = new Uint8Array(12 + 22);
  w16(rr, 0, 0xc00c); w16(rr, 2, SOA); w16(rr, 4, 1); w32(rr, 6, ttl); w16(rr, 10, 22);
  w32(rr, 14, 1); w32(rr, 18, 3600); w32(rr, 22, 900); w32(rr, 26, 86400); w32(rr, 30, ttl);
  return shell(q, nx ? 3 : 0, 0, 1, rr);
}

export const failReply = (q) => shell(q, 2, 0, 0, new Uint8Array(0));
