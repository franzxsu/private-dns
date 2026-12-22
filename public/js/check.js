// "Something not loading?": what was just blocked, one tap to let it through, and a way to watch a single app.
import { api, keep } from './api.js';
import { S, cfg, change, paused } from './state.js';
import { row, rowWith } from './rows.js';
import { act, ago, busy, clock, count, html, iOS, put, steady, toast, when } from './ui.js';

let root = null, since = keep.get('watch') ?? 0, got = null, timer = 0, let1 = false;
const order = new Map(); // where each name first appeared, so rows stay put while new ones come in

export const check = {
  head: () => ({ title: since ? 'Watching your phone' : 'Something not loading?', back: '#home' }),
  enter(el) { root = el; got = null; let1 = false; order.clear(); if (since && Date.now() - since > 7.2e6) stop(); paint(); load(); },
  leave() { root = null; clearTimeout(timer); timer = 0; },
  change(kind) {
    if (kind === 'home') load();
    if (kind === 'q') timer ||= setTimeout(() => { timer = 0; load(); }, 1500);
    if (kind === 'cfg' || kind === 'names') paint();
  },
};
const stop = () => { since = 0; keep.set('watch', null); };
async function load() { try { const r = await api('GET', `/seen${since ? `?since=${since}` : ''}`); if (root) { got = r; for (const e of r.list) if (!order.has(e.name)) order.set(e.name, order.size); paint(); } } catch (e) { if (root && !got) toast(e.message); } }

const freed = (n) => cfg().temp.find((r) => r.until > Date.now() && (n === r.d || n.endsWith(`.${r.d}`)));
const kept = (n) => cfg().allow.some((r) => n === r.d || n.endsWith(`.${r.d}`));
const mine = (e) => e.why === 'ads' || e.why === 'cloak' || e.why === 'scam' || e.why === 'rule';
function line(e) {
  const t = freed(e.name), k = kept(e.name), b = (text, what) => html`<button class="sbtn" data-do="${what}" data-name="${e.name}">${text}</button>`;
  return rowWith(e, !mine(e) ? '' : k ? html`<span class="end">Allowed</span>` : t ? b('Keep', 'keepit') : b('Allow', 'letit'), t && !k ? html`<b>Allowed until ${clock(t.until)}</b>` : undefined);
}
const paint = () => steady('check', draw);
function draw() {
  if (!root || !S.home) return;
  const list = [...got?.list ?? []].sort((a, b) => order.get(a.name) - order.get(b.name)), bad = list.filter((e) => e.stop), ok = list.filter((e) => !e.stop), all = bad.filter((e) => ['ads', 'cloak'].includes(e.why) && !freed(e.name) && !kept(e.name));
  const wait = iOS ? 'It can take 2 minutes. To skip the wait, turn Airplane Mode on and off.' : 'It can take 2 minutes. To skip the wait, restart the browser.';
  if (paused()) { put(root, html`<p class="empty">Blocking is paused until ${when(cfg().pausedUntil)}. If the app still doesn’t load now, the problem isn’t this DNS.</p>`); return; }
  put(root, html`${since ? html`<div class="pad"><p>Watching since ${clock(since)}. Open the app now, use it for a few seconds, then come back here.</p><button class="btn" data-do="watchend">Done</button></div>` : html`<p class="empty">Open the app or site and let it fail, then come back here.</p>`}
    <section><h2>${since ? 'Blocked' : 'Blocked in the last 3 minutes'}</h2>${bad.slice(0, 100).map(line)}
    ${!got ? html`<p class="empty">Loading</p>` : !bad.length ? html`<p class="empty">${since ? 'Nothing was blocked so far.' : 'Nothing was blocked, so this DNS isn’t what’s stopping it.'}</p>` : ''}
    ${all.length > 1 ? html`<div class="pad"><button class="btn pri" data-do="letall">Allow all ${all.length} ads and trackers for 10 minutes</button></div>` : ''}
    ${let1 ? html`<p class="note"><b>Now try the app again.</b> ${wait} If it works, tap Keep on the one it needed.</p>` : ''}</section>
    ${since ? html`<section><h2>Allowed</h2><div id="ok">${ok.length ? ok.slice(0, 200).map((e) => row(e, ago(Date.now() - e.t))) : html`<p class="empty">Nothing yet.</p>`}</div></section>`
    : html`<section><h2>Still not loading?</h2><p class="note">Pause blocking for 5 minutes and try again. If that doesn’t fix it either, the problem isn’t this DNS.</p><div class="pad"><button class="btn" data-do="pausefor" data-m="5">Pause for 5 minutes</button></div></section>
      <section><h2>Watch one app</h2><p class="note">See every server an app talks to. Tap Start, use the app for a few seconds, then come back.</p><div class="pad"><button class="btn" data-do="watch">Start</button></div></section>`}`);
}
act('letit', (el) => busy(el, async () => { let1 = true; await change('POST', '/rule', { name: el.dataset.name, to: 'temp', mins: 10 }); }));
act('letall', (el) => busy(el, async () => {
  const names = got.list.filter((e) => e.stop && ['ads', 'cloak'].includes(e.why) && !kept(e.name)).map((e) => e.name);
  let1 = true; await change('POST', '/rule', { names, to: 'temp', mins: 10 }); toast(`Allowing ${count(names.length, 'name')} for 10 minutes.`);
}));
act('keepit', (el) => busy(el, async () => { const name = el.dataset.name; await change('POST', '/rule', { name, to: 'allow' }); toast(`Always allowing ${name}.`, () => change('POST', '/rule', { name, to: 'none' }).catch((e) => toast(e.message))); }));
act('watch', () => { since = Date.now(); keep.set('watch', since); got = null; order.clear(); scrollTo(0, 0); paint(); load(); dispatchEvent(new Event('head')); });
act('watchend', () => { stop(); got = null; order.clear(); paint(); load(); dispatchEvent(new Event('head')); });
