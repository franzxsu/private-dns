// Blocking whole apps: for a while, or at set times.
import { keep } from './api.js';
import { S, cfg, change, focused } from './state.js';
import { GROUPS, appName } from './appnames.js';
import { $, act, busy, clock, closeSheet, count, head, html, icon, lasts, list, put, sheet, toast, when } from './ui.js';

const MINS = [[15, '15 min'], [30, '30 min'], [60, '1 hour'], [120, '2 hours']], DAYS = [['S', 'Sunday'], ['M', 'Monday'], ['T', 'Tuesday'], ['W', 'Wednesday'], ['T', 'Thursday'], ['F', 'Friday'], ['S', 'Saturday']];
let root = null, picks = null, mins = keep.get('mins') ?? 30, was = '';

const goText = () => (picks.size ? `Block ${count(picks.size, 'app')} for ${lasts(mins * 60e3)}` : 'Pick an app first');
const appsRow = (ids, what) => html`<button class="go" data-do="${what}"><span>Apps<small>${ids.length ? list(ids.map(appName)) : 'None picked yet'}</small></span>${icon.next}</button>`;

export const apps = {
  head: () => ({ title: 'Block apps' }),
  enter(el) { root = el; picks ??= new Set(keep.get('apps') ?? cfg()?.focus.apps ?? []); was = ''; paint(); },
  leave() { root = null; },
  change(kind) { if (kind === 'cfg' || kind === 'home') paint(); },
  tick() { const t = $('#left', root); if (t) { if (focused()) t.textContent = lasts(cfg().focus.until - Date.now()); else paint(); } },
};
function paint() {
  if (!root || !S.home) return;
  const { focus, schedule: s } = cfg(), on = focused(), now = JSON.stringify([focus, s, on]);
  if (now === was) return; // don't redraw under someone's finger when nothing changed
  was = now;
  put(root, html`${on ? html`<section><h2>Blocked right now</h2><div class="pad"><p>${list(focus.apps.map(appName), 30)}.</p><p class="note"><b id="left">${lasts(focus.until - Date.now())}</b> left, until ${when(focus.until)}.</p>
        <button class="btn" data-do="more">Add 30 minutes</button><button class="btn" data-do="stopfocus">Stop now</button></div></section>`
    : html`<section><h2>For a while</h2><div class="first">${appsRow([...picks], 'pickapps')}</div><div class="pad"><div class="seg" role="group" aria-label="How long">${MINS.map(([m, t]) => html`<button data-do="mins" data-m="${m}" aria-pressed="${m === mins ? 'true' : 'false'}">${t}</button>`)}</div>
        <button class="btn pri" id="gofocus" data-do="focus" ${picks.size ? '' : 'disabled'}>${goText()}</button></div></section>`}
    <p class="note">New posts, videos and messages stop loading within a minute or two. The app itself stays open, and whatever it already loaded can still be used.</p>
    <section><h2>On a schedule</h2>
      <label class="go first"><span>Block apps at set times<small>For example every night from 11 PM to 5 AM</small></span><input class="sw" type="checkbox" switch data-sched="on" ${s.on ? 'checked' : ''}></label>
      ${s.on ? html`<label class="go"><span>From</span><input class="in time" type="time" data-sched="from" value="${s.from}"></label><label class="go"><span>To<small>${s.to < s.from ? 'The next morning' : s.to === s.from ? 'All day' : ''}</small></span><input class="in time" type="time" data-sched="to" value="${s.to}"></label>
      <div class="go"><span class="week" role="group" aria-label="Days">${DAYS.map(([d, full], i) => html`<button class="tag" data-do="day" data-i="${i}" aria-label="${full}" aria-pressed="${s.days.includes(i) ? 'true' : 'false'}">${d}</button>`)}</span></div>
      ${appsRow(s.apps, 'schedapps')}` : ''}</section>`);
}
// native switches and time fields report through "change", not a tap
document.addEventListener('change', async (e) => {
  const k = e.target.dataset?.sched;
  if (!k) return;
  const v = k === 'on' ? e.target.checked : e.target.value;
  if (v === '') { e.target.value = cfg().schedule[k]; return; }
  try { await change('PATCH', '/cfg', { schedule: { [k]: v } }); } catch (x) { toast(x.message); was = ''; paint(); }
});
act('mins', (el) => { mins = +el.dataset.m; keep.set('mins', mins); for (const b of el.parentNode.children) b.setAttribute('aria-pressed', b === el); $('#gofocus', root).textContent = goText(); });
act('focus', (el) => busy(el, async () => { await change('POST', '/focus', { mins, apps: [...picks] }); scrollTo(0, 0); toast(`Blocked until ${clock(cfg().focus.until)}.`); }));
act('more', (el) => busy(el, () => change('POST', '/focus', { mins: Math.min(1440, (cfg().focus.until - Date.now()) / 60e3 + 30) })));
act('stopfocus', (el) => busy(el, async () => { await change('POST', '/focus', { mins: 0 }); toast('Stopped. Apps load again within 2 minutes.'); }));
act('day', (el) => { const i = +el.dataset.i, d = cfg().schedule.days; busy(el, () => change('PATCH', '/cfg', { schedule: { days: d.includes(i) ? d.filter((x) => x !== i) : [...d, i] } })); });

// ── the app picker, for both ──
let draft = null, save = null;
function choose(title, ids, done) {
  draft = new Set(ids); save = done;
  sheet(html`<div class="sh">${head(title)}${Object.entries(GROUPS).map(([g, apps]) => html`<h3 class="group">${g}</h3><div class="tags">${apps.map(([id, label]) => html`<button class="tag" data-do="draft" data-id="${id}" aria-pressed="${draft.has(id) ? 'true' : 'false'}">${label}</button>`)}</div>`)}
    <div class="acts stick"><button class="btn pri" data-do="saveapps">${doneText()}</button></div></div>`, { label: title });
}
const doneText = () => (draft.size ? `Use ${draft.size === 1 ? 'this app' : `these ${draft.size} apps`}` : 'Use none');
act('draft', (el) => { const id = el.dataset.id; if (!draft.delete(id)) draft.add(id); el.setAttribute('aria-pressed', draft.has(id)); $('dialog[open] .stick .btn').textContent = doneText(); });
act('saveapps', (el) => busy(el, async () => { await save([...draft]); closeSheet(); }));
act('pickapps', () => choose('Which apps?', picks, (ids) => { picks = new Set(ids); keep.set('apps', ids); was = ''; paint(); }));
act('schedapps', () => choose('Apps on the schedule', cfg().schedule.apps, (ids) => change('PATCH', '/cfg', { schedule: { apps: ids } })));
