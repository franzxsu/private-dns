// One lookup as a row, the same everywhere it appears.
import { about } from './known.js';
import { baseOf, companyOf } from './names.js';
import { appName } from './appnames.js';
import { html } from './ui.js';

const WHY = { ads: 'Blocked', scam: 'Blocked, scam or malware', cloak: 'Blocked, hidden tracker', rule: 'Blocked by you', bypass: 'Blocked, would skip this DNS' };
const LET = { paused: 'Blocking was paused', temp: 'Allowed for now', rule: 'Allowed by you', failed: 'No answer' };
export const whyText = (e) => (e.stop ? (e.why === 'focus' || e.why === 'schedule' ? `Blocked by your ${appName(e.rule)} ${e.why === 'focus' ? 'timer' : 'schedule'}` : WHY[e.why] ?? 'Blocked') : LET[e.why] ?? '');

/** The part that says who it belongs to stays readable; the front gets cut off when it's too long. */
export function nameHtml(name) {
  const base = baseOf(name), sub = name.slice(0, name.length - base.length);
  return html`<span class="nm">${sub ? html`<span class="sub">${sub}</span>` : ''}<span class="base">${base || '(the root)'}</span></span>`;
}
export function whyHtml(e) {
  const who = about(e.name)?.title ?? companyOf(e.name), w = whyText(e);
  return html`${w ? html`<b>${w}</b>` : ''}${who || !w ? html`<span>${who ?? 'Unknown company'}</span>` : ''}`;
}
const tap = (e) => html`data-do="name" data-name="${e.name}" data-t="${e.t}" data-dev="${e.dev}" data-why="${e.why}" data-rule="${e.rule}"`;
export const row = (e, end) => html`<button class="row" ${tap(e)}><i class="mark ${e.stop ? 's' : ''}"></i><span class="tx">${nameHtml(e.name)}<span class="why">${whyHtml(e)}</span></span><span class="end num">${end}</span></button>`;
/** The same row with a button of its own at the end. */
export const rowWith = (e, button, why = whyHtml(e)) => html`<div class="row"><i class="mark ${e.stop ? 's' : ''}"></i><button class="tx" ${tap(e)}>${nameHtml(e.name)}<span class="why">${why}</span></button>${button}</div>`;
