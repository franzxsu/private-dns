// Tiny DNS packet builders for the tests, written separately from src/dns.js so mistakes can't cancel out.
export const nameBytes = (n) => { const o = []; for (const l of n.split('.').filter(Boolean)) o.push(l.length, ...Buffer.from(l, 'latin1')); return [...o, 0]; };
const n16 = (v) => [v >> 8 & 255, v & 255], n32 = (v) => [...n16(v >>> 16), ...n16(v & 65535)];
export function query(name, type = 1, { id = 0x1234, opt = false, dnssec = false } = {}) {
  return Uint8Array.from([...n16(id), 1, 0, 0, 1, 0, 0, 0, 0, 0, opt ? 1 : 0, ...nameBytes(name), ...n16(type), 0, 1, ...(opt ? [0, 0, 41, 16, 0, 0, 0, dnssec ? 0x80 : 0, 0, 0, 0] : [])]);
}
export const rr = (name, type, ttl, data) => [...(name === '@' ? [0xc0, 12] : nameBytes(name)), ...n16(type), 0, 1, ...n32(ttl), ...n16(data.length), ...data];
export function answer(q, { rcode = 0, an = [], ns = [], opt = true } = {}) {
  let o = 12; while (q[o]) o += q[o] + 1; o += 5;
  return Uint8Array.from([q[0], q[1], 0x81, 0x80 | rcode, 0, 1, ...n16(an.length), ...n16(ns.length), 0, opt ? 1 : 0, ...q.slice(12, o), ...an.flat(), ...ns.flat(), ...(opt ? [0, 0, 41, 2, 0, 0, 0, 0, 0, 0, 0] : [])]);
}
export function read(b) { // → { id, rcode, name, type, answers:[{type, ttl, data}], ar }
  const u = (o) => b[o] << 8 | b[o + 1]; let o = 12;
  const nm = () => { let s = [], p = o, end = 0; for (;;) { const n = b[p]; if (!n) { p++; break; } if (n >= 192) { end ||= p + 2; p = (n & 63) << 8 | b[p + 1]; continue; } s.push(Buffer.from(b.slice(p + 1, p + 1 + n)).toString('latin1')); p += n + 1; } o = end || p; return s.join('.'); };
  const r = { id: u(0), rcode: b[3] & 15, name: nm(), type: u(o), answers: [], ns: u(8), ar: u(10) }; o += 4;
  for (let i = 0; i < u(6); i++) { nm(); const type = u(o), ttl = (u(o + 4) * 65536) + u(o + 6), len = u(o + 8); r.answers.push({ type, ttl, data: [...b.slice(o + 10, o + 10 + len)] }); o += 10 + len; }
  return r;
}
