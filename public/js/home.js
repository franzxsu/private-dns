// The first screen: is it on, what is happening right now, who is behind it.
import { keep } from './api.js';
import { S, cfg, change, focusLine, refresh, state } from './state.js';
import { Strip } from './strip.js';
import { companyRows } from './companies.js';
import { row } from './rows.js';
import { $, act, ago, busy, clock, closeSheet, head, hour, html, iOS, icon, num, put, sheet, sheetOpen, steady, toast, touching, when } from './ui.js';

/** The button on the panel when something is off. The same one shows on every screen. */
export const fix = (k) => ({ paused: ['Resume', 'resume', true], bad: ['Try again', 'retry', true], off: ['Turn on', iOS ? (S.home?.devices.some((d) => d.seen && d.kind === 'iphone') ? '#switch' : '#setup/this') : '#setup', true] })[k];

const ROWS = 7;
let root = null, strip = null, range = keep.get('range') ?? 'hour', late = false, picked = null, soon = 0, moved = 0; // the list moves once a second at most

export const home = {
  head() {
    const s = state(), h = S.home, today = h?.today, lead = [];
    if (s.k === 'on' && h) {
      lead.push(today.n ? html`<p><b>${num(today.stopped)}</b> of ${num(today.n)} lookups blocked today.</p>` : html`<p>No lookups yet today.</p>`);
      if (focusLine()) lead.push(html`<p>${focusLine()}</p>`);
      if (S.dev === null) lead.push(html`<p>This browser isn’t using it.</p>`);
    } else lead.push(html`<p>${s.text}</p>`);
    return { title: s.word, big: true, lead, action: s.k === 'on' && h && S.dev === null ? ['Set up', '#setup'] : (s.k === 'on' ? h && ['Pause', 'pause'] : fix(s.k)) };
  },
  enter(el) {
    root = el;
    put(el, html`<section class="act">
        <div class="top"><div class="pick" role="group" aria-label="Time shown"><button data-do="range" data-r="hour">Last hour</button><button data-do="range" data-r="day">24 hours</button></div>
          <div class="key num"><span><i class="s"></i>Blocked <b id="ks"></b></span><span><i></i>Allowed <b id="kp"></b></span></div></div>
        <canvas id="strip" tabindex="0" role="img"></canvas>
        <div class="axis num"><span id="a0"></span><button class="link" data-do="atlog" hidden>Show in log</button><span id="a1">now</span></div>
      </section>
      <a class="go first" href="#check"><span>Something not loading?<small>See what was just blocked, and let it through</small></span>${icon.next}</a>
      <div class="two"><section id="now"><h2><span id="nowt"></span><a class="more" href="#log">Full log</a></h2><div class="rows"></div></section>
      <section id="co"><h2>Who it talked to today<a class="more" href="#companies">All</a></h2><div></div></section></div>`);
    strip = new Strip($('#strip', el), pick);
    document.addEventListener('pointerdown', unpick);
    paintStrip(); paintNow(false); paintCompanies();
  },
  leave() { clearTimeout(soon); soon = 0; strip.destroy(); strip = null; root = null; picked = null; document.removeEventListener('pointerdown', unpick); },
  change(kind) {
    if (kind === 'problem') paintStrip();
    if (kind === 'q') { paintStrip(); soon ||= setTimeout(() => { soon = 0; paintNow(true); }, Math.max(0, 1000 - (Date.now() - moved))); }
    else if (kind === 'home' || kind === 'names') { paintStrip(); paintNow(false); paintCompanies(); }
    else if (kind === 'sheet') { if (late) paintNow(true); }
    else if (kind === 'live') title();
    else if (kind === 'cfg') paintStrip();
  },
  tick(n) {
    paintStrip(); title(); if (late && !sheetOpen()) paintNow(true);
    for (const e of root.querySelectorAll('[data-ago]')) e.textContent = ago(Date.now() - e.dataset.ago);
    if (n % 6 === 0) steady('co', paintCompanies);
  },
};
const unpick = (e) => { if (picked && !e.target.closest('.act')) strip?.pick(-1); };

// ── the chart ──
function paintStrip() {
  if (!root) return;
  const h = S.home, hours = h?.hours ?? [], only = h && !cfg().logs; // with the log off there are only hourly totals
  // with no connection the last hour can be empty while the saved day still says something
  const mode = only || (S.problem && !S.events.length) ? 'day' : range;
  for (const b of root.querySelectorAll('.pick button')) { b.setAttribute('aria-pressed', b.dataset.r === mode); b.hidden = only && b.dataset.r === 'hour'; }
  strip.set(mode, S.events, hours);
  if (!picked) key();
}
function key() {
  const d = strip.data, s = d.reduce((a, b) => a + b.s, 0), p = d.reduce((a, b) => a + b.p, 0);
  put($('#ks', root), num(s)); put($('#kp', root), num(p));
  $('#a0', root).textContent = strip.mode === 'hour' ? clock(d[0].from) : `${hour(d[0].from)} yesterday`;
  $('#strip', root).setAttribute('aria-label', `${strip.mode === 'hour' ? 'Last hour' : 'Last 24 hours'}: ${num(s)} blocked and ${num(p)} allowed. Use the arrow keys to read one moment at a time.`);
}
function pick(b) {
  if (!root) return;
  picked = b;
  $('.axis .link', root).hidden = !b; $('#a1', root).hidden = !!b;
  if (!b) return key();
  put($('#ks', root), num(b.s)); put($('#kp', root), num(b.p));
  $('#a0', root).textContent = strip.mode === 'hour' ? `At ${clock(b.from)}` : `${hour(b.from)} to ${hour(b.from + 3600e3)}`;
}
act('range', (el) => { range = el.dataset.r; keep.set('range', range); paintStrip(); });
act('atlog', () => { if (picked) location.hash = `#log/${Math.round(picked.to)}`; });

// ── the live list ──
const title = () => { if (root) $('#nowt', root).textContent = S.live && Date.now() - (S.home?.last[0]?.t ?? 0) < 60e3 ? 'Right now' : 'Latest'; };
function paintNow(move) {
  if (!root) return;
  title();
  const box = $('#now .rows', root), h = S.home;
  if (h && !cfg().logs) return put(box, html`<p class="empty">The log is off, so names aren’t kept. You can turn it on in Settings.</p>`);
  if (!h?.last.length) return put(box, html`<p class="empty">Nothing yet. Lookups show up here a few seconds after your phone uses the internet.</p>`);
  if (move && sheetOpen()) { late = true; return; } // caught up as soon as the sheet closes
  if (move && touching()) { late = true; steady('now', () => paintNow(true)); return; }
  late = false; moved = Date.now();
  const seen = new Map(), old = new Map([...box.children].filter((x) => x.dataset.k).map((x) => [x.dataset.k, x]));
  for (const e of h.last) { const k = `${+e.stop} ${e.name}`; if (!seen.has(k)) seen.set(k, e); if (seen.size === ROWS) break; }
  const was = new Map(move ? [...old].map(([k, x]) => [k, x.getBoundingClientRect().top]) : []), focus = document.activeElement;
  const next = [...seen].map(([k, e]) => {
    const tpl = document.createElement('template');
    tpl.innerHTML = String(row(e, html`<span data-ago="${e.t}">${ago(Date.now() - e.t)}</span>`));
    const el = tpl.content.firstElementChild, had = old.get(k);
    el.dataset.k = k;
    if (!had) return el;
    if (had.innerHTML !== el.innerHTML) had.innerHTML = el.innerHTML;
    had.dataset.t = e.t;
    return had;
  });
  box.replaceChildren(...next);
  if (box.contains(focus)) focus.focus({ preventScroll: true });
  if (!move || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const el of next) {
    const d = was.get(el.dataset.k) - el.getBoundingClientRect().top;
    // whatever just happened fades in on top while the rest slides down, so rows never cross each other
    if (d < 0) el.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.7,.3,1)' });
    else if (d !== 0) el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { duration: 380, easing: 'ease-out' });
  }
}
function paintCompanies() {
  if (!root) return;
  const top = S.home?.top ?? [];
  put($('#co > div', root), top.length ? companyRows(top, 7) : html`<p class="empty">Nothing yet today.</p>`);
}

// ── pause ──
act('pause', () => sheet(html`<div class="sh">${head('Pause blocking')}<p>Everything loads, ads included. It turns itself back on.</p>
  <div class="acts">${[[5, '5 minutes'], [30, '30 minutes'], [120, '2 hours']].map(([m, t]) => html`<button class="btn" data-do="pausefor" data-m="${m}">${t}</button>`)}</div>
  <p class="note"><a href="#switch" data-do="close">Turn it off completely</a></p></div>`, { label: 'Pause blocking' }));
act('pausefor', (el) => busy(el, async () => { await change('POST', '/pause', { mins: +el.dataset.m }); closeSheet(); toast(`Paused until ${when(cfg().pausedUntil)}.`); }));
act('resume', (el) => busy(el, async () => { await change('POST', '/pause', { mins: 0 }); toast('Blocking is back on.'); }));
act('retry', (el) => busy(el, refresh));
