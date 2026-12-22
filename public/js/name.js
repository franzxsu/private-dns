// What opens when a server name is tapped: who it is, why it was blocked or not, and one tap to change that.
import { api } from './api.js';
import { S, cfg, change } from './state.js';
import { about } from './known.js';
import { appName } from './appnames.js';
import { baseOf, companyOf } from './names.js';
import { act, busy, clock, closeSheet, count, day, head, html, sheet, toast, when } from './ui.js';

let now = null;
act('name', (el) => {
  const d = el.dataset, name = d.name, own = name.replace(/^www\./, ''), base = baseOf(name);
  now = { name, own, base, scope: own, v: null, why: d.why, rule: d.rule, t: +d.t || 0, dev: d.dev };
  draw(); look();
});
async function look() {
  const me = now;
  try { me.v = await api('GET', `/check?name=${encodeURIComponent(me.name)}`); me.fail = ''; } catch (e) { me.fail = e.message; }
  // a hidden tracker only shows itself in the answer, so the log knows more about it than the lists do
  if (me.v && !me.v.stop && !me.v.why && me.why === 'cloak') me.v = { stop: true, why: 'cloak', rule: me.rule };
  if (now === me) draw(true);
}

function say({ stop, why, rule }, name) {
  const c = cfg(), all = rule && rule !== name ? `everything on ${rule}` : 'it';
  if (stop) {
    if (why === 'rule') return `Blocked, because you block ${all}.`;
    if (why === 'focus') return `Blocked by your ${appName(rule)} timer until ${when(c.focus.until)}.`;
    if (why === 'schedule') return `Blocked by your ${appName(rule)} schedule.`;
    if (why === 'bypass') return 'Blocked on purpose. It would let this device skip Private DNS.';
    if (why === 'scam') return 'Blocked. It’s on the list of scam and malware sites.';
    if (why === 'cloak') return `Blocked. It looks harmless but leads to a tracker, ${rule.split(' via ')[1] ?? rule}.`;
    return 'Blocked. It’s on the list of ads and trackers.';
  }
  if (why === 'paused') return `Let through, because blocking is paused until ${when(c.pausedUntil)}.`;
  if (why === 'temp') return `Let through until ${when(c.temp.find((x) => x.d === rule)?.until ?? Date.now())}.`;
  if (why === 'rule') return `Allowed, because you always allow ${all}.`;
  return 'Allowed. It isn’t on your blocklists.';
}
function buttons({ stop, why, rule }, care) {
  const b = (text, to, name, pri, mins) => html`<button class="btn ${pri ? 'pri' : ''}" data-do="rule" data-to="${to}" data-name="${name}" data-mins="${mins ?? ''}">${text}</button>`;
  const s = now.scope;
  if (stop && (why === 'focus' || why === 'schedule')) return html`<a class="btn" href="#apps" data-do="close">Change app blocking</a>`;
  if (stop && why === 'bypass') return html`<a class="btn" href="#settings" data-do="close">Change this in Settings</a>`;
  if (stop && why === 'rule') return html`${b('Stop blocking it', 'none', rule, true)}${b('Allow for 10 minutes', 'temp', now.own, false, 10)}`;
  if (stop) return html`${b('Allow for 10 minutes', 'temp', s, true, 10)}${b('Always allow', 'allow', s)}${why === 'scam' ? html`<p class="note">Only allow this if you’re sure what it is.</p>` : ''}`;
  if (why === 'paused') return html`<button class="btn pri" data-do="resume">Resume blocking</button>`;
  if (why === 'temp') return html`${b('Block it again', 'none', rule, true)}${b('Always allow', 'allow', s)}`;
  if (why === 'rule') return b('Stop allowing it', 'none', rule, true);
  return html`${b('Block', 'deny', s, true)}${care ? html`<p class="note">Blocking this will probably break something you use. You can undo it here any time.</p>` : ''}`;
}
function draw(again) {
  const { name, own, base, scope, v, fail, t, dev } = now, a = about(name), who = companyOf(name);
  const rows = S.home?.top.filter((x) => x.name === name) ?? [], n = rows.reduce((s, x) => s + x.n, 0), d = S.home?.devices.find((x) => x.slug === dev);
  const facts = [n ? `${count(n, 'lookup')} today.` : '', t ? `Last asked ${day(t) === 'Today' ? '' : `${day(t)}, `}at ${clock(t)}${d ? ` by ${d.name}` : ''}.` : ''].filter(Boolean).join(' ');
  const choose = v && own !== base && (v.stop ? ['ads', 'scam', 'cloak'].includes(v.why) : v.why === '' || v.why === 'temp');
  const el = sheet(html`<div class="sh">${head(name)}
    <p>${a ? html`<b>${a.title}.</b> ${a.text}` : who ? `Belongs to ${who}.` : 'Not in the company list.'}${facts ? html`<br>${facts}` : ''}</p>
    ${v ? html`<p class="st"><i class="mark ${v.stop ? 's' : ''}"></i><span>${say(v, name)}</span></p>` : fail ? html`<p class="st">${fail}</p>` : html`<p class="st">Checking</p>`}
    ${choose ? html`<div class="seg" role="group" aria-label="What to change">${[[own, 'Only this name'], [base, `All of ${base}`]].map(([k, l]) => html`<button data-do="scope" data-k="${k}" aria-pressed="${k === scope ? 'true' : 'false'}">${l}</button>`)}</div>` : ''}
    <div class="acts">${v ? buttons(v, a?.care) : ''}</div></div>`, { label: name });
  if (!again) el.scrollTop = 0;
}
act('scope', (el) => { now.scope = el.dataset.k; draw(true); });
act('rule', async (el) => {
  const { to, name, mins } = el.dataset, was = now.v, c = cfg();
  const before = c.allow.some((r) => r.d === name) ? 'allow' : c.deny.some((r) => r.d === name) ? 'deny' : 'none';
  if (!await busy(el, () => change('POST', '/rule', { name, to, mins: +mins || undefined }))) return;
  // phones remember "blocked" for 2 minutes and a real answer for up to 5
  const wait = `It takes up to ${to === 'deny' || (to === 'none' && was && !was.stop) ? 5 : 2} minutes.`;
  closeSheet();
  toast(`${{ deny: `Blocked ${name}.`, allow: `Always allowing ${name}.`, temp: `Allowing ${name} for ${mins} minutes.`, none: `Removed your rule for ${name}.` }[to]} ${wait}`,
    () => change('POST', '/rule', { name, to: before }).then(() => toast('Undone.')).catch((e) => toast(e.message)));
});
