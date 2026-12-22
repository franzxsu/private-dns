// Starts the app, switches screens and keeps the panel on top up to date.
import { signedIn } from './api.js';
import { S, connect, on, probe, refresh, state } from './state.js';
import { loadCompanies } from './names.js';
import { $, closeSheet, html, icon, put, sheetOpen, steady, toast } from './ui.js';
import { fix, home } from './home.js';
import { log } from './log.js';
import { apps } from './apps.js';
import { check } from './check.js';
import { companies } from './companies.js';
import { devices, lists, onoff, rules, settings } from './settings.js';
import { gate, iconPage, setup, useCode } from './setup.js';
import './name.js';

const VIEWS = { home, log, apps, settings, check, companies, rules, devices, lists, switch: onoff, setup, icon: iconPage };
const TABS = [['home', 'Home'], ['log', 'Log'], ['apps', 'Apps'], ['settings', 'Settings']];
const SOLO = new Set(['setup', 'icon']); // no tabs while setting up for the first time
const main = $('#main'), bar = $('#bar'), lead = $('#lead'), tabs = $('#tabs'), tint = $('meta[name=theme-color]');

let view = null, args = [], key = '', path = [], drawn = {}, ready = false;
const spots = new Map(); // how far each screen was scrolled

function paintHead() {
  const s = ready ? state() : { k: 'on' }, h = view.head(args);
  document.body.dataset.state = s.k;
  // on every other screen the panel only speaks up when something is off
  const a = h.big ? h.action : h.quiet ? null : fix(s.k);
  const top = String(html`${h.back ? html`<a class="back" href="${h.back}" data-back aria-label="Back">${icon.back}</a>` : ''}<h1 class="${h.big ? 'big' : ''}">${h.title}</h1>${a ? a[1][0] === '#' ? html`<a class="pbtn ${a[2] ? 'full' : ''}" href="${a[1]}">${a[0]}</a>` : html`<button class="pbtn ${a[2] ? 'full' : ''}" data-do="${a[1]}">${a[0]}</button>` : ''}`);
  const low = String(html`${h.big ? h.lead : s.k === 'on' || h.quiet ? '' : html`<p>${s.text}</p>`}`);
  // only touch what changed, so a button never disappears under a finger
  if (drawn.top !== top) { bar.innerHTML = top; drawn.top = top; }
  if (drawn.low !== low) { lead.innerHTML = low; drawn.low = low; }
  const c = getComputedStyle(bar).getPropertyValue('--field').trim(); if (tint.content !== c) tint.content = c;
}

function show() {
  const [name, ...rest] = location.hash.slice(1).split('/'), id = VIEWS[name] ? name : 'home';
  if (!signedIn() && id !== 'switch') { view?.leave(); view = gate; args = []; key = ''; document.body.className = 'solo'; paintHead(); gate.enter(main); return; }
  if (view) { spots.set(key, scrollY); view.leave(); }
  if (sheetOpen()) closeSheet();
  const at = location.hash || '#home', back = path.at(-2) === at, tab = TABS.some(([t]) => t === id) && !rest.length;
  if (back) path.pop(); else if (path.at(-1) !== at) path.push(at);
  key = at; view = VIEWS[id]; args = rest;
  document.body.className = SOLO.has(id) || !signedIn() ? 'solo' : '';
  const under = tab ? id : id === 'check' || id === 'companies' ? 'home' : 'settings';
  for (const a of tabs.children) if (a.dataset.tab === under) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  main.replaceChildren(); view.enter(main, rest); blank(); paintHead();
  scrollTo(0, back || tab ? spots.get(at) ?? 0 : 0);
}
/** A screen that has nothing to show without the server says so instead of staying empty. */
function blank() { if (!S.home && S.problem && !main.children.length) put(main, html`<p class="empty">This shows up once your server can be reached. If your internet isn’t working at all, you can <a href="#switch">turn Private DNS off</a>.</p>`); }
put(tabs, TABS.map(([id, t]) => html`<a href="#${id}" data-tab="${id}">${icon[id]}<span>${t}</span></a>`));
tabs.addEventListener('click', (e) => {
  const a = e.target.closest('a'); if (!a) return;
  e.preventDefault();
  const to = a.getAttribute('href');
  if ((location.hash || '#home') === to) { scrollTo({ top: 0, behavior: 'smooth' }); return; }
  path = []; location.replace(to); // tabs sit side by side, so they don't pile up in the history
});
// "back" really goes back when there is somewhere to go back to
bar.addEventListener('click', (e) => { if (e.target.closest('[data-back]') && path.length > 1) { e.preventDefault(); history.back(); } });
addEventListener('hashchange', show);
addEventListener('head', paintHead);
addEventListener('sheetclosed', () => view?.change?.('sheet'));

on((kind, data) => { if (!ready) return; view.change(kind, data); if (kind === 'problem') blank(); steady('head', paintHead); });
let beat = 0;
setInterval(() => { if (document.hidden || !ready) return; beat++; view.tick?.(beat); steady('head', paintHead); }, 5000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && ready) { refresh(); probe(); navigator.serviceWorker?.controller?.postMessage('check'); } });

function start() {
  ready = true; show(); refresh(); connect(); probe();
  loadCompanies().then(() => { view.change('names'); });
}
addEventListener('signedin', async (e) => {
  await refresh();
  ready = true; view = null; path = [];
  history.replaceState(null, '', e.detail ? (/iPhone|iPad/.test(navigator.userAgent) ? '#setup/this' : '#setup') : '#home');
  start();
});

// The first versions of iOS 27 can't load a home-screen icon from the network and show a grey letter instead.
// An icon that is part of the page itself still works there.
if (/iPhone|iPad|Macintosh/.test(navigator.userAgent) && /Version\/27\./.test(navigator.userAgent)) {
  fetch('/icons/icon-180.png').then((r) => r.blob()).then((b) => { const f = new FileReader(); f.onload = () => { $('link[rel=apple-touch-icon]').href = f.result; }; f.readAsDataURL(b); }).catch(() => {});
}
history.scrollRestoration = 'manual';
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then((r) => r.active?.postMessage('check')).catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data === 'updated') toast('There’s a new version of this app.', () => location.reload(), 'Reload'); });
}
if (signedIn() || await useCode()) { history.replaceState(null, '', `/${location.hash}`); start(); } else show();
