// Works out who a server name belongs to.
const TWO = new Set('co.uk org.uk ac.uk com.ph net.ph org.ph gov.ph edu.ph co.jp ne.jp or.jp ac.jp go.jp com.au net.au com.br com.sg com.my co.id co.th co.kr com.hk com.tw com.cn co.in co.nz com.mx com.tr com.vn'.split(' '));
/** "ads.shop.com.ph" → "shop.com.ph" */
export function baseOf(name) {
  const p = name.split('.');
  return p.slice(TWO.has(p.slice(-2).join('.')) ? -3 : -2).join('.');
}

const owner = new Map();
let ready = null;
export const loadCompanies = () => (ready ??= fetch('/data/companies.txt').then((r) => r.text()).then((t) => {
  for (const line of t.split('\n')) { const i = line.indexOf('|'); if (i > 0) { const c = line.slice(0, i); for (const d of line.slice(i + 1).split(' ')) owner.set(d, c); } }
}).catch(() => { ready = null; }));

export function companyOf(name) {
  for (let s = name; ;) { if (owner.has(s)) return owner.get(s); const i = s.indexOf('.'); if (i < 0) return null; s = s.slice(i + 1); }
}

/** Adds up lookups per company, busiest first. */
export function byCompany(top) {
  const m = new Map();
  for (const r of top) {
    const c = companyOf(r.name) ?? baseOf(r.name), x = m.get(c) ?? { company: c, n: 0, stopped: 0, names: new Map() };
    x.n += r.n; if (r.stopped) x.stopped += r.n;
    const y = x.names.get(r.name) ?? { name: r.name, n: 0, stopped: 0, why: '' };
    y.n += r.n; if (r.stopped) { y.stopped += r.n; y.why = r.why; }
    x.names.set(r.name, y); m.set(c, x);
  }
  return [...m.values()].sort((a, b) => b.n - a.n);
}
