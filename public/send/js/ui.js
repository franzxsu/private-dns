// Small helpers: safe HTML, gentle updates, words for sizes and times, messages and dialogs.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(esc).join('') : v == null || v === false || v === true ? '' : String(v).replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`));
/** Anything put in with ${} is escaped, so a strange file name can never turn into markup. */
export const html = (parts, ...v) => new Safe(parts.reduce((a, p, i) => a + p + (i < v.length ? esc(v[i]) : ''), ''));
export const $ = (q, root = document) => root.querySelector(q);

/** Changes only what is different, so pictures don't blink and a button stays the same button under your finger. */
export function put(el, content) { const t = document.createElement('template'); t.innerHTML = esc(content); match(el, t.content); return el; }
function match(old, now) {
  const a = [...old.childNodes], b = [...now.childNodes], keyed = new Map(a.filter((n) => n.dataset?.key).map((n) => [n.dataset.key, n]));
  b.forEach((n, i) => {
    let o = old.childNodes[i]; const same = n.dataset?.key && keyed.get(n.dataset.key);
    if (same && same !== o) { old.insertBefore(same, o ?? null); o = same; } // a row that moved stays the same row
    if (!o) { old.append(n); return; }
    if (o.nodeName !== n.nodeName || (o.dataset?.key ?? '') !== (n.dataset?.key ?? '')) { if (o.dataset?.key || n.dataset?.key) old.insertBefore(n, o); else o.replaceWith(n); return; }
    if (o.nodeType !== 1) { if (o.data !== n.data) o.data = n.data; return; }
    if (o.dataset.own !== undefined) return; // parts that take care of themselves, such as a box someone is typing in
    for (const { name } of [...o.attributes]) if (name !== 'style' && !n.hasAttribute(name)) o.removeAttribute(name);
    for (const { name, value } of n.attributes) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
    match(o, n);
  });
  while (old.childNodes.length > b.length) old.lastChild.remove();
}

const svg = (d) => new Safe(`<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`);
export const icon = {
  file: svg('<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5"/>'), text: svg('<path d="M5 6h14M5 11h14M5 16h8"/>'), link: svg('<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>'),
  video: svg('<path d="M4 6h11v12H4zM15 11l5-3v8l-5-3"/>'), sound: svg('<path d="M9 18V6l10-2v12"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="16.500" cy="16" r="2.500"/>'), photo: svg('<path d="M3 5h18v14H3z"/><path d="m3 16 5-5 4 4 3-3 6 6"/><circle cx="15.500" cy="9" r="1.500"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'), next: svg('<path d="m9 5 7 7-7 7"/>'), gear: svg('<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.600"/><circle cx="8" cy="17" r="2.600"/>'),
};
export const size = (n) => (n < 1000 ? `${n} bytes` : n < 999500 ? `${Math.round(n / 1000)} KB` : n < 99.5e6 ? `${(n / 1e6).toFixed(1).replace('.0', '')} MB` : `${Math.round(n / 1e6)} MB`);
export function ago(t) { const s = (Date.now() - t) / 1000; return s < 50 ? 'just now' : s < 3300 ? `${Math.max(1, Math.round(s / 60))} min ago` : s < 82800 ? `${Math.round(s / 3600)} h ago` : new Date(t).toLocaleDateString('en', { weekday: 'long' }); }

let timer = 0;
export function say(text, ms = 4200) { const t = $('#toast'), host = $('dialog[open]') ?? document.body; if (t.parentNode !== host) host.append(t); t.textContent = text; t.hidden = false; clearTimeout(timer); timer = setTimeout(() => { t.hidden = true; }, ms); }
export async function copy(text, done = 'Copied, ready to paste.') { try { await navigator.clipboard.writeText(text); say(done); return true; } catch { say('Couldn’t copy. Hold the text to select it instead.'); return false; } }

const sheet = $('#sheet'); let after = null;
export function open(content, onclose) { after = onclose ?? null; sheet.replaceChildren(); put(sheet, content); if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0; return sheet; }
export const close = () => sheet.open && sheet.close();
sheet.addEventListener('close', () => { if ($('#toast').parentNode === sheet) document.body.append($('#toast')); sheet.replaceChildren(); const f = after; after = null; f?.(); });
sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });

const acts = new Map(); export const act = (name, f) => acts.set(name, f);
document.addEventListener('click', (e) => { const el = e.target.closest('[data-do]'); if (el && !el.disabled) acts.get(el.dataset.do)?.(el, e); });
