// Everything that was looked up, newest first.
import { api } from './api.js';
import { S, cfg } from './state.js';
import { row } from './rows.js';
import { $, act, clock, count, day, html, put, sheetOpen, touching, when } from './ui.js';

const f = { q: '', act: '', dev: '', until: 0 };
let root = null, next = null, loading = false, turn = 0, prev = null, lastDay = '', newest = 0, held = [], eye = null, typing = 0;

export const log = {
  head: () => ({ title: 'Log' }),
  enter(el, [until]) {
    root = el; f.until = +until || 0; held = [];
    const devs = S.home?.devices.filter((d) => d.n) ?? [];
    if (!devs.some((d) => d.slug === f.dev)) f.dev = '';
    put(el, html`<div class="find"><input class="in" type="search" id="q" placeholder="Search names" value="${f.q}" aria-label="Search names" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" enterkeyhint="search">
        <div class="ft"><div class="seg" role="group" aria-label="Show">${[['', 'All'], ['stop', 'Blocked'], ['pass', 'Allowed']].map(([k, t]) => html`<button data-do="logact" data-k="${k}" aria-pressed="${k === f.act ? 'true' : 'false'}">${t}</button>`)}</div>
        ${devs.length > 1 ? html`<select id="dev" aria-label="Device"><option value="">All devices</option>${devs.map((d) => html`<option value="${d.slug}" ${d.slug === f.dev ? 'selected' : ''}>${d.name}</option>`)}</select>` : ''}</div></div>
      <button class="fresh" data-do="fresh" hidden></button>
      ${f.until ? html`<p class="note">Showing ${when(f.until)} and earlier. <a href="#log">Go to the latest</a></p>` : ''}
      <div id="rows"></div><p class="empty" id="end"></p>`);
    $('#q', el).addEventListener('input', (e) => { clearTimeout(typing); typing = setTimeout(() => { f.q = e.target.value.trim().toLowerCase(); load(true); }, 250); });
    $('#q', el).addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
    $('#dev', el)?.addEventListener('change', (e) => { f.dev = e.target.value; load(true); });
    eye = new IntersectionObserver((s) => { if (s.some((x) => x.isIntersecting) && next) load(false); }, { rootMargin: '900px' });
    eye.observe($('#end', el));
    load(true);
  },
  leave() { eye.disconnect(); clearTimeout(typing); turn++; loading = false; root = null; },
  change(kind, data) {
    if (kind === 'names') load(true);
    if (kind === 'home' && !f.until && newest && scrollY < 40 && !sheetOpen()) load(true);
    if (kind !== 'q' || f.until || !cfg().logs) return;
    held.push(...data.filter((e) => e.name && (!f.q || e.name.includes(f.q)) && (!f.act || e.stop === (f.act === 'stop')) && (!f.dev || e.dev === f.dev) && e.t > newest - 60e3));
    show();
  },
};

function draw(list) {
  const out = [];
  for (const e of list) {
    if (prev && prev.name === e.name && prev.stop === e.stop && Math.abs(prev.t - e.t) < 120e3) continue; // the same name again and again is one row
    const d = day(e.t);
    if (d !== lastDay) { out.push(html`<h2 class="day">${d}</h2>`); lastDay = d; }
    out.push(row(e, clock(e.t))); prev = e;
  }
  return out;
}
async function load(first) {
  if (loading && !first) return;
  const me = ++turn; loading = true;
  if (first) next = null;
  const p = new URLSearchParams({ ...(f.q && { q: f.q }), ...(f.act && { act: f.act }), ...(f.dev && { dev: f.dev }), ...(next ? { before: next } : f.until && { until: f.until }) });
  try {
    const r = await api('GET', `/log?${p}`);
    if (me !== turn || !root) return;
    const box = $('#rows', root), end = $('#end', root);
    if (first) { prev = null; lastDay = ''; held = []; newest = r.list[0]?.t ?? Date.now(); box.replaceChildren(); $('.fresh', root).hidden = true; }
    next = r.next;
    const t = document.createElement('template'); t.innerHTML = draw(r.list).join(''); box.append(t.content);
    put(end, next ? 'Loading more' : box.children.length ? 'That’s everything. Names are kept for 7 days.' : f.q || f.act || f.dev ? 'Nothing matches.' : cfg()?.logs ? 'Nothing yet. Lookups show up here a few seconds after your phone uses the internet.' : 'The log is off, so names aren’t kept. You can turn it on in Settings.');
    // a filter can match nothing for a long stretch, so keep going until the screen is full
    if (next && end.getBoundingClientRect().top < innerHeight + 900) { loading = false; load(false); }
  } catch (e) { if (me === turn && root) put($('#end', root), e.message); } finally { if (me === turn) loading = false; }
}
/** Adds new lookups on top, or offers them when that would push the page around under a finger. */
function show(now) {
  if (!root || !held.length) return;
  const b = $('.fresh', root);
  if (!now && (scrollY > 40 || touching() || sheetOpen())) { b.hidden = false; b.textContent = `Show ${count(held.length, 'new lookup')}`; return; }
  const box = $('#rows', root), list = held.sort((a, c) => c.t - a.t); held = []; b.hidden = true;
  newest = Math.max(newest, list[0].t);
  const keepDay = lastDay, keepPrev = prev; lastDay = ''; prev = null;
  const t = document.createElement('template'); t.innerHTML = draw(list).join('');
  const day0 = box.querySelector('.day'), mine = t.content.querySelectorAll('.day');
  if (day0 && mine.length && mine[mine.length - 1].textContent === day0.textContent) day0.remove();
  const top = box.querySelector('.row'); // the newest row again: replace it instead of repeating it
  if (top && prev?.name === top.dataset.name && !!prev.stop === !!top.querySelector('.mark.s')) top.remove();
  box.prepend(t.content);
  if (keepDay) lastDay = keepDay;
  if (keepPrev) prev = keepPrev;
  if (now) scrollTo(0, 0);
}
act('fresh', () => show(true));
act('logact', (el) => { f.act = el.dataset.k; for (const b of el.parentNode.children) b.setAttribute('aria-pressed', b === el); load(true); });
