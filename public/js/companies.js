// Who the phone talks to, added up per company.
import { api } from './api.js';
import { S } from './state.js';
import { byCompany } from './names.js';
import { row } from './rows.js';
import { $, act, count, head, html, num, put, sheet } from './ui.js';

const AGES = [[1, 'Today'], [7, '7 days'], [30, '30 days']];
let days = 1, top = null, root = null;
let shown = []; // whatever list is on screen, so a tap can find its company

export function companyRows(rows, most) {
  shown = byCompany(rows);
  const max = shown[0]?.n ?? 1;
  return shown.slice(0, most).map((c) => {
    const s = c.stopped / max * 100, p = (c.n - c.stopped) / max * 100, gap = s && p ? 0.7 : 0;
    return html`<button class="co" data-do="company" data-name="${c.company}">
      <span class="t"><span>${c.company}</span><span class="num">${num(c.n)}<span class="vh"> ${c.n === 1 ? 'lookup' : 'lookups'}, ${num(c.stopped)} blocked</span></span></span>
      <svg class="meter" aria-hidden="true">${s ? html`<rect class="s" x="0" width="${Math.max(0.8, s).toFixed(2)}%" height="8" rx="2"/>` : ''}${p ? html`<rect class="p" x="${(s + gap).toFixed(2)}%" width="${Math.max(0.8, p - gap).toFixed(2)}%" height="8" rx="2"/>` : ''}</svg></button>`;
  });
}
act('company', (el) => {
  const c = shown.find((x) => x.company === el.dataset.name);
  if (!c) return;
  const names = [...c.names.values()].sort((a, b) => b.n - a.n);
  sheet(html`<div class="sh">${head(c.company)}<p>${count(c.n, 'lookup')} to ${count(names.length, 'name')}. ${c.stopped ? `${num(c.stopped)} blocked.` : 'None blocked.'}</p>
    <div class="rows">${names.slice(0, 150).map((n) => row({ name: n.name, stop: n.stopped > n.n / 2, why: n.stopped > n.n / 2 ? n.why : '' }, num(n.n)))}</div></div>`, { label: c.company });
});

export const companies = {
  head: () => ({ title: 'Who it talked to', back: '#home' }),
  enter(el) {
    root = el;
    put(el, html`<div class="pad"><div class="seg" role="group" aria-label="How far back">${AGES.map(([d, t]) => html`<button data-do="age" data-d="${d}" aria-pressed="${d === days ? 'true' : 'false'}">${t}</button>`)}</div></div>
      <p class="note">One bar per company. Red is what was blocked.</p><section class="list"></section>`);
    load();
  },
  leave() { root = null; },
  change(kind) { if (kind === 'names' || (kind === 'home' && days === 1)) paint(); },
};
async function load() {
  if (days === 1) { top = null; return paint(); }
  const want = days;
  try { const r = await api('GET', `/top?days=${want}`); if (want === days) { top = r.top; paint(); } } catch (e) { if (root) put($('.list', root), html`<p class="empty">${e.message}</p>`); }
}
function paint() {
  if (!root || (days > 1 && !top)) return;
  const rows = days === 1 ? S.home?.top ?? [] : top;
  put($('.list', root), rows.length ? companyRows(rows, 200) : html`<p class="empty">Nothing yet. Companies show up here as your phone uses the internet.</p>`);
}
act('age', (el) => { days = +el.dataset.d; for (const b of el.parentNode.children) b.setAttribute('aria-pressed', b === el); load(); });
