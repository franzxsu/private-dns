// Send: the screens. A phone gets big buttons and a drawn laptop that shows what's on yours, a PC gets two lists side by side.
import { address, again, api, dev, home, iOS, installed, keep, live, makeCode, mobile, onUpload, send, sending, setToken, signIn, signedIn, stop, ups, useCode, who } from './net.js';
import { isHeic, toJpg } from './heic.js';
import { $, act, ago, close, copy, html, icon, open, put, say, size } from './ui.js';

const app = $('#app'), S = { items: [], here: [], devs: [], used: 0, full: 9e8, key: '', up: false, ready: false, sent: 0 };
const set = { save: true, copy: true, jpg: true, tell: false, ...keep.get('set', {}) }, change = (o) => { Object.assign(set, o); keep.set('set', set); draw(); };
const small = (w) => ['iPhone', 'iPad', 'Android'].includes(w), pcName = (w) => (w === 'Mac' ? 'Mac' : w === 'Computer' ? 'computer' : 'PC');
// the share sheet has no device of its own: what comes from it belongs to the phones
const mine = (i) => i.dev === dev || (i.dev === 'share' && mobile), theirs = (i) => !mine(i) && i.done;
const pc = () => pcName((S.here.find((h) => !small(h.who)) ?? S.devs.find((d) => !small(d.who)) ?? { who: 'PC' }).who), phone = () => (S.here.find((h) => small(h.who)) ?? S.devs.find((d) => small(d.who)) ?? { who: 'iPhone' }).who;
const other = () => (mobile ? pc() : phone()), otherOpen = () => S.here.some((h) => h.dev !== dev && small(h.who) !== mobile), hadOther = () => S.devs.some((d) => d.dev !== dev && small(d.who) !== mobile);
const kindIcon = (i) => (i.kind === 'text' ? icon.text : i.kind === 'link' ? icon.link : /^image/.test(i.type) ? icon.photo : /^video/.test(i.type) ? icon.video : /^audio/.test(i.type) ? icon.sound : icon.file);
const short = (u) => { try { const x = new URL(u); return x.hostname.replace(/^www\./, '') + (x.pathname.length > 1 ? x.pathname : ''); } catch { return u; } };
const title = (i) => (i.kind === 'file' ? i.name : i.kind === 'link' ? short(i.text) : i.text.trim().split('\n')[0].slice(0, 160)), got = (i) => i.got.includes(who);
const shown = new Map(); // small pictures made here, for photos that came without one
const showable = (i) => /^image\/(jpeg|png|gif|webp)$/.test(i.type ?? '') || (iOS && isHeic(i)); // iPhones can show their own format
const bad = new Set(), pic = (i) => i.thumb ?? shown.get(i.id) ?? (showable(i) && i.done && i.size < 12e6 && !bad.has(address(i)) ? address(i) : null);
document.addEventListener('error', (e) => { if (e.target.matches?.('.pic img')) { bad.add(e.target.getAttribute('src')); draw(); } }, true); // a picture that can't be shown gets an icon
const thumb = (i) => html`<span class="pic">${pic(i) ? html`<img src="${pic(i)}" alt="" loading="lazy">` : kindIcon(i)}</span>`;

// ---------- the drawn laptop on the phone's screen ----------
function laptop() {
  const up = ups.find((u) => u.state === 'sending') ?? ups.find((u) => u.state === 'waiting'), last = S.items.find((i) => mine(i) && i.done), t = up ? { name: up.name, thumb: up.thumb, kind: 'file', type: up.file.type, got: [] } : last;
  const line = up ? `${Math.floor(up.sent / Math.max(1, up.size) * 100)}%` : last ? (last.got.some((g) => !small(g)) ? (last.kind === 'file' ? 'Saved' : 'Copied') : 'Here') : '';
  return html`<div class="lap ${otherOpen() || !hadOther() || up ? '' : 'shut'}" aria-hidden="true"><div class="lid"><div class="scr"><div class="barr"><i></i><i></i><i></i><span>From your ${who}</span></div>${t ? html`<div class="on">${pic(t) ? html`<img src="${pic(t)}" alt="">` : html`<span class="big">${kindIcon(t)}</span>`}<div><b>${title(t)}</b><small>${t.size ? size(t.size) : up ? size(up.size) : ''}</small><em>${line}</em></div></div>` : html`<div class="on none">Nothing here yet</div>`}</div></div><div class="base"><i></i></div></div>`;
}
function headline() {
  const run = ups.filter((u) => u.state === 'sending' || u.state === 'waiting'), n = ups.filter((u) => u.state !== 'failed').length, P = pc();
  if (run.length) { const all = ups.reduce((a, u) => a + (u.state === 'failed' ? 0 : u.size), 0), s = ups.reduce((a, u) => a + (u.state === 'failed' ? 0 : u.sent), 0); return [n > 1 ? `Sending ${n - run.length + 1} of ${n}` : 'Sending', run.some((u) => u.wait) ? 'The connection broke. It goes on by itself.' : `${size(s)} of ${size(all)}. Keep Send open until it’s done.`]; }
  if (Date.now() - S.sent < 7000) return otherOpen() ? [`It’s on your ${P}`, ''] : ['Sent', `It shows up when you open Send on your ${P}.`];
  if (!S.up) return ['No connection', 'It connects again by itself.'];
  if (!hadOther()) return ['Now open Send on your PC', html`Go to <b class="addr">${location.host}/send</b> in its browser and sign in with the same password. <button class="lk" data-do="sharelink">Send yourself the link</button>`];
  return [`Send it to your ${P}`, otherOpen() ? `Send is open on your ${P}, so things show up right away.` : `Send isn’t open on your ${P}. Things wait there for three days.`];
}

// ---------- rows ----------
function state(i) {
  const g = i.got.filter((x) => small(x) !== mobile);
  return mine(i) ? (g.length ? `${i.kind === 'file' ? 'saved' : 'opened'} on your ${small(g[0]) ? g[0] : pcName(g[0])}` : otherOpen() ? `on your ${other()}` : `waiting for your ${other()}`) : '';
}
const sub = (i) => [i.kind === 'file' ? size(i.size) : '', mine(i) ? state(i) : got(i) && !mobile ? (i.kind === 'file' ? 'saved' : i.kind === 'text' ? 'copied' : 'opened') : '', ago(i.at)].filter(Boolean).join(', ');
const fetching = new Map(); // files on their way to this phone, and the finished ones waiting for a tap
function button(i) {
  if (i.kind === 'text') return html`<button class="b" data-do="copy" data-id="${i.id}">Copy</button>`;
  if (i.kind === 'link') return html`<a class="b" href="${i.text}" target="_blank" rel="noopener noreferrer" data-do="opened" data-id="${i.id}">Open</a>`;
  if (mobile) { const f = fetching.get(i.id); return html`<button class="b ${f?.file ? 'pri' : ''}" data-do="take" data-id="${i.id}" ${f && !f.file ? 'disabled' : ''}>${f && !f.file ? `${f.pct}%` : f?.file || got(i) ? 'Save' : 'Get'}</button>`; }
  return html`<button class="b ${got(i) ? '' : 'pri'}" data-do="save" data-id="${i.id}">${got(i) ? 'Save again' : 'Save'}</button>`;
}
const row = (i) => html`<li data-key="i${i.id}"><button class="it" data-do="look" data-id="${i.id}">${thumb(i)}<span class="tx"><b>${title(i)}</b><small>${sub(i)}</small></span></button>${mine(i) ? '' : button(i)}</li>`;
const coming = (i) => html`<li data-key="i${i.id}" class="coming"><span class="it">${thumb(i)}<span class="tx"><b>${i.name}</b><small>Coming in, ${Math.floor(i.have / Math.max(1, i.size) * 100)}% of ${size(i.size)}</small></span></span><i class="bar" data-w="${(i.have / Math.max(1, i.size)).toFixed(3)}"></i></li>`;
const upRow = (u) => html`<li data-key="u${u.key}" class="coming ${u.state}"><span class="it"><span class="pic">${u.thumb ? html`<img src="${u.thumb}" alt="">` : kindIcon({ kind: 'file', type: u.file.type })}</span><span class="tx"><b>${u.name}</b><small>${u.state === 'failed' ? u.error : u.wait ? 'Waiting for the internet' : u.state === 'waiting' ? `${size(u.size)}, next` : `${Math.floor(u.sent / Math.max(1, u.size) * 100)}% of ${size(u.size)}`}</small></span></span>${u.state === 'failed' ? html`<button class="b" data-do="again" data-key2="${u.key}">Try again</button>` : ''}<button class="x" data-do="stop" data-key2="${u.key}" aria-label="Stop sending ${u.name}">${icon.close}</button><i class="bar" data-w="${(u.sent / Math.max(1, u.size)).toFixed(3)}"></i></li>`;

// ---------- the two layouts ----------
function onPhone() {
  const [h, p] = headline(), run = ups.filter((u) => u.state !== 'sent'), from = S.items.filter(theirs), sent = S.items.filter((i) => mine(i) && i.done), fresh = from.filter((i) => !got(i)).length;
  return html`<div class="phone"><header>${laptop()}<h1>${h}</h1><p>${p}</p></header>
  <main><button class="go" data-do="pick" data-for="photos">Photos and videos</button>
  <div class="ways"><button data-do="paste">Send what I just copied</button><button data-do="pick" data-for="files">Send a file</button><button data-do="write">Write something</button></div>
  ${run.length ? html`<section><ul>${run.map(upRow)}</ul></section>` : ''}
  <section><h2>From your ${pc()} ${fresh ? html`<span class="n">${fresh}</span>` : ''}</h2>${from.length ? html`<ul>${from.slice(0, 40).map(row)}</ul>` : html`<p class="none">Things you send from your ${pc()} show up here.</p>`}</section>
  ${sent.length ? html`<section><h2>Sent</h2><ul>${sent.slice(0, 40).map(row)}</ul></section>` : ''}
  <nav>${iOS ? html`<button data-do="guide"><span>Send from any app<small>Adds it to the iPhone’s share sheet</small></span>${icon.next}</button>` : ''}${iOS && !installed ? html`<button data-do="icon"><span>Put it on your home screen</span>${icon.next}</button>` : ''}<button data-do="settings"><span>Settings</span>${icon.next}</button></nav></main></div>`;
}
function onPC() {
  const from = S.items.filter((i) => !mine(i)), sent = S.items.filter((i) => mine(i) && i.done), run = ups.filter((u) => u.state !== 'sent'), P = phone();
  return html`<div class="pc"><header><h1>Send</h1><p class="${S.up ? '' : 'off'}">${!S.up ? 'No connection. It connects again by itself.' : otherOpen() ? `Send is open on your ${P}` : ''}</p><button class="b" data-do="qr">Open it on your phone</button><button class="b" data-do="settings">Settings</button></header>
  <div class="cols"><main><h2>From your ${P}</h2>
    ${from.length ? html`<ul class="big">${from.slice(0, 80).map((i) => (i.done ? row(i) : coming(i)))}</ul>` : html`<div class="hello"><p>${hadOther() ? html`Nothing yet. Send something from your ${P} and it shows up here.` : html`Nothing yet. Open Send on your phone first, then anything you send there shows up here.`}</p>${hadOther() ? '' : html`<button class="go" data-do="qr">Open it on your phone</button>`}</div>`}</main>
  <aside><h2>To your ${P}</h2><div class="drop"><p><b>Drop files here</b>or anywhere on this page. Pasting with Ctrl V works too.</p><button class="b" data-do="pick" data-for="files">Choose files</button></div>
    <form data-own><textarea rows="3" placeholder="Write or paste text or a link" aria-label="Text to send"></textarea><button class="b pri">Send</button></form>
    ${run.length || sent.length ? html`<ul>${run.map(upRow)}${sent.slice(0, 30).map(row)}</ul>` : ''}</aside></div></div>`;
}

let waiting = false;
/** Draws at most once a frame. */
function draw() {
  if (waiting) return; waiting = true;
  requestAnimationFrame(() => {
    waiting = false; if (!signedIn()) return;
    document.body.className = mobile ? 'onphone' : 'onpc'; put(app, S.ready ? (mobile ? onPhone() : onPC()) : html`<p class="load">${S.tried ? 'No connection. It connects again by itself.' : 'Connecting'}</p>`);
    for (const b of app.querySelectorAll('[data-w]')) b.style.transform = `scaleX(${b.dataset.w})`;
    const n = S.items.filter((i) => theirs(i) && !got(i)).length; document.title = !mobile && n && document.hidden ? `(${n}) Send` : 'Send';
  });
}
setInterval(draw, 20000);

// ---------- what arrives ----------
function heard(m) {
  if (m.t === 'all') { Object.assign(S, { items: m.items, here: m.here, devs: m.devs, used: m.used, full: m.full, key: m.key, ready: true }); for (const i of S.items) arrived(i, false); }
  else if (m.t === 'item') { const k = S.items.findIndex((i) => i.id === m.item.id), was = S.items[k]; if (k < 0) S.items.unshift(m.item); else S.items[k] = m.item; if (m.item.done && !was?.done) arrived(m.item, true); }
  else if (m.t === 'part') { const i = S.items.find((x) => x.id === m.id); if (i) i.have = m.have; }
  else if (m.t === 'gone') { S.items = S.items.filter((i) => i.id !== m.id); fetching.delete(m.id); }
  else if (m.t === 'got') { const i = S.items.find((x) => x.id === m.id); if (i) i.got = m.got; }
  else if (m.t === 'here') { S.here = m.here; for (const h of m.here) if (!S.devs.some((d) => d.dev === h.dev)) S.devs.push({ ...h, at: Date.now() }); }
  draw();
}
const mark = (i) => { if (got(i)) return; i.got = [...i.got, who]; api('POST', '/got', { id: i.id, who }).catch(() => {}); draw(); };
const handled = new Set(); let toCopy = null;
function arrived(i, now) {
  if (mine(i) || !i.done || handled.has(i.id)) return; handled.add(i.id);
  if (!mobile && isHeic(i) && !i.thumb && !iOS) toJpg(i).then((r) => { shown.set(i.id, URL.createObjectURL(r.small)); draw(); }).catch(() => {});
  if (mobile) { if (i.kind === 'file' && i.size < 12e6 && !got(i) && document.visibilityState === 'visible') bring(i); return; }
  const fresh = !got(i); if (!fresh) return;
  if (i.kind === 'file' && set.save) { if (now || Date.now() - i.at < 2 * 86400e3) queue(i); }
  else if (i.kind === 'text' && set.copy && now) { toCopy = i; copyNow(); }
  if (now && set.tell && document.hidden && Notification?.permission === 'granted') { const n = new Notification(i.kind === 'file' ? i.name : i.kind === 'link' ? 'A link from your phone' : 'Text from your phone', { body: i.kind === 'file' ? `${size(i.size)}${set.save ? ', saved to your downloads' : ''}` : title(i), icon: '/send/icons/icon-192.png', tag: `s${i.id}` }); n.onclick = () => { focus(); n.close(); }; }
}
/** A page can only copy while you're looking at it, so text that came in before that is copied when you come back. */
async function copyNow() { if (!toCopy || !document.hasFocus()) return; const i = toCopy; toCopy = null; try { await navigator.clipboard.writeText(i.text); say(`“${title(i).slice(0, 40)}” is copied, ready to paste.`); mark(i); } catch { /* the Copy button is still there */ } }
addEventListener('focus', copyNow); document.addEventListener('visibilitychange', draw);

// saving on a PC, one after the other, because browsers drop downloads that start at the same moment
const line = []; let saving = false;
function queue(i) { line.push(i); if (!saving) run(); }
async function run() { saving = true; for (let i; (i = line.shift());) { try { await save(i, set.jpg); } catch { /* the Save button is still there */ } await new Promise((r) => setTimeout(r, 450)); } saving = false; }
async function save(i, jpg) {
  const a = document.createElement('a');
  if (jpg && isHeic(i)) { const { jpg: b } = await toJpg(i); a.href = URL.createObjectURL(b); a.download = i.name.replace(/\.hei[cf]$/i, '') + '.jpg'; setTimeout(() => URL.revokeObjectURL(a.href), 60e3); } else { a.href = address(i, true); a.download = i.name; }
  document.body.append(a); a.click(); a.remove(); mark(i);
}
/** Brings a file onto the phone. It can only be saved from a tap, so that waits until the file is here. */
async function bring(i) {
  if (fetching.has(i.id)) return; const f = { pct: 0 }; fetching.set(i.id, f); draw();
  try {
    const r = await fetch(address(i)); if (!r.ok) throw new Error('gone'); const all = [], rd = r.body.getReader(); let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; all.push(value); n += value.length; f.pct = Math.floor(n / Math.max(1, i.size) * 100); draw(); }
    f.file = new File(all, i.name, { type: i.type });
  } catch { fetching.delete(i.id); } draw();
}

// ---------- what you can do ----------
const find = (el) => S.items.find((i) => i.id === Number(el.dataset.id)), upOf = (el) => ups.find((u) => String(u.key) === el.dataset.key2);
act('copy', async (el) => { const i = find(el); if (i && await copy(i.text)) mark(i); });
act('opened', (el) => { const i = find(el); if (i) mark(i); });
act('save', (el) => { const i = find(el); if (i) save(i, set.jpg).catch(() => say('That photo can’t be turned into a JPG. Save the original instead.')); });
act('original', (el) => { const i = find(el); if (i) save(i, false); });
act('take', async (el) => {
  const i = find(el), f = i && fetching.get(i.id); if (!i) return;
  if (!f) { if (i.size > 300e6) window.open(address(i, true), '_blank'); else bring(i); return; }
  if (!f.file) return;
  try { if (!navigator.canShare?.({ files: [f.file] })) throw new Error('no'); await navigator.share({ files: [f.file] }); mark(i); } catch (e) { if (e.name !== 'AbortError') { window.open(address(i, true), '_blank'); mark(i); } }
});
act('again', (el) => again(upOf(el))); act('stop', (el) => stop(upOf(el)));
act('drop', async (el) => { const i = find(el); close(); try { await api('POST', '/drop', { id: i.id }); say('Deleted.'); } catch (e) { say(e.message); } });
act('close', close);
act('look', (el) => {
  const i = find(el); if (!i) return; const p = pic(i), v = /^video\/(mp4|quicktime|webm)$/.test(i.type ?? '');
  open(html`<div class="see">${i.kind === 'file' ? html`${v ? html`<video src="${address(i)}" controls playsinline preload="metadata" ${p ? html`poster="${p}"` : ''}></video>` : p ? html`<img src="${showable(i) && i.done ? address(i) : p}" alt="">` : ''}<h2>${i.name}</h2>` : html`<h2>${i.kind === 'link' ? 'Link' : 'Text'}</h2><pre>${i.text}</pre>`}<p>${[i.kind === 'file' ? size(i.size) : '', `from your ${i.dev === dev ? who : i.who}`, ago(i.at), mine(i) ? state(i) : ''].filter(Boolean).join(', ')}</p>
  <div class="acts">${mine(i) && i.kind === 'file' ? '' : button(i)}${!mobile && isHeic(i) ? html`<button class="b" data-do="original" data-id="${i.id}">Save the HEIC original</button>` : ''}${i.kind === 'link' ? html`<button class="b" data-do="copy" data-id="${i.id}">Copy</button>` : ''}<button class="b" data-do="drop" data-id="${i.id}">Delete</button><button class="b" data-do="close">Close</button></div></div>`);
});
async function words(text) { try { await api('POST', '/words', { text, dev, who }); S.sent = Date.now(); draw(); setTimeout(draw, 7100); return true; } catch (e) { say(e.message); return false; } }
act('paste', async () => {
  try {
    if (navigator.clipboard.read) for (const c of await navigator.clipboard.read()) { const t = c.types.find((x) => x.startsWith('image/')); if (t) { const b = await c.getType(t); send([new File([b], `Copied picture ${stamp()}.${t.split('/')[1].replace('jpeg', 'jpg')}`, { type: t })]); return; } if (c.types.includes('text/plain')) { const s = await (await c.getType('text/plain')).text(); if (s.trim()) { await words(s); return; } } }
    const s = await navigator.clipboard.readText(); if (s.trim()) await words(s); else say('There’s nothing copied right now.');
  } catch (e) { if (e.name === 'NotAllowedError') say('Tap Paste when your phone asks. That lets Send read what you copied.'); else say('Couldn’t read what you copied.'); }
});
const stamp = () => new Date().toLocaleString('sv').slice(0, 16).replace(':', '.');
act('write', () => { const s = open(html`<form class="see"><h2>Write something</h2><textarea rows="6" aria-label="Text to send" placeholder="Text or a link"></textarea><div class="acts"><button class="b pri">Send</button><button type="button" class="b" data-do="close">Cancel</button></div></form>`); const t = $('textarea', s); t.focus(); $('form', s).addEventListener('submit', async (e) => { e.preventDefault(); if (t.value.trim() && await words(t.value)) close(); }); });
act('sharelink', async () => { const url = `${location.origin}/send/`; try { if (!navigator.share) throw new Error('no'); await navigator.share({ title: 'Send', url }); } catch (e) { if (e.name !== 'AbortError') copy(url, 'Link copied. Open it on your PC.'); } });

// ---------- files from the pickers, by dropping, by pasting ----------
act('pick', (el) => $(`#${el.dataset.for}`).click());
for (const id of ['photos', 'files']) $(`#${id}`).addEventListener('change', (e) => { const l = [...e.target.files]; e.target.value = ''; if (l.length) take(l); });
function take(l) {
  const ok = l.filter((f) => f.size <= S.full); if (ok.length < l.length) say(`The most that fits is ${size(S.full)}, so ${l.length - ok.length === 1 ? 'one file was' : 'some files were'} left out.`, 6000);
  // photos straight from the camera are all called image.jpg
  send(ok.map((f) => (/^image\.(jpe?g|png|heic)$/i.test(f.name) ? new File([f], `Photo ${stamp()}${f.name.slice(5)}`, { type: f.type }) : f)));
}
let deep = 0; const files = (e) => e.dataTransfer?.types?.includes('Files');
addEventListener('dragenter', (e) => { if (files(e)) { deep++; document.body.classList.add('over'); } }); addEventListener('dragleave', (e) => { if (files(e) && --deep <= 0) { deep = 0; document.body.classList.remove('over'); } }); addEventListener('dragover', (e) => { if (files(e)) e.preventDefault(); });
addEventListener('drop', (e) => {
  if (!files(e)) return; e.preventDefault(); deep = 0; document.body.classList.remove('over'); if (!signedIn()) return;
  const all = [...e.dataTransfer.items].filter((x) => x.kind === 'file'), dirs = all.filter((x) => x.webkitGetAsEntry?.()?.isDirectory).length, l = all.filter((x) => !x.webkitGetAsEntry?.()?.isDirectory).map((x) => x.getAsFile()).filter(Boolean);
  if (dirs) say('Folders can’t be sent as they are. Zip it first, then drop the zip.', 6000); if (l.length) take(l);
});
addEventListener('paste', (e) => { if (!signedIn() || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return; const f = [...(e.clipboardData?.files ?? [])]; if (f.length) { take(f.map((x) => (x.name === 'image.png' ? new File([x], `Pasted picture ${stamp()}.png`, { type: x.type }) : x))); return; } const t = e.clipboardData?.getData('text/plain'); if (t?.trim()) words(t); });
document.addEventListener('submit', async (e) => { const f = e.target; if (!f.matches('aside form')) return; e.preventDefault(); const t = $('textarea', f); if (t.value.trim() && await words(t.value)) t.value = ''; });
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target.matches('aside textarea')) e.target.form.requestSubmit(); });
let before = 0; onUpload(() => { const left = ups.filter((u) => u.state !== 'sent' && u.state !== 'failed').length; if (before && !left && ups.some((u) => u.state === 'sent')) { S.sent = Date.now(); setTimeout(draw, 7100); for (const u of ups.filter((x) => x.state === 'sent')) ups.splice(ups.indexOf(u), 1); } before = left; draw(); });

// ---------- settings and guides ----------
const sw = (k, t, d) => html`<label class="set"><span>${t}<small>${d}</small></span><input type="checkbox" role="switch" data-set="${k}" ${set[k] ? 'checked' : ''}></label>`;
act('settings', () => { open(html`<div class="see"><h2>Settings</h2>${mobile ? '' : html`${sw('save', 'Save new files by themselves', 'They go to your downloads. Your browser asks once if that’s all right.')}${sw('copy', 'Copy new text by itself', 'So a code from your phone is ready to paste')}${sw('jpg', 'Turn HEIC photos into JPG', 'HEIC is the iPhone’s own format, and many PCs can’t open it')}${sw('tell', 'Tell me when something arrives', 'When this page is open but you’re looking at something else')}`}
  <p>${size(S.used)} of ${size(S.full)} used. Everything leaves by itself after three days, and the oldest files go first when it’s full.</p>
  <div class="acts"><button class="b" data-do="empty">Delete everything now</button><a class="b" href="/">Private DNS</a><button class="b" data-do="out">Sign out here</button><button class="b" data-do="close">Close</button></div></div>`); api('GET', '/list').then((r) => { S.used = r.used; }).catch(() => {}); });
document.addEventListener('change', async (e) => { const k = e.target.dataset?.set; if (!k) return; let on = e.target.checked; if (k === 'tell' && on) { if (!('Notification' in window) || await Notification.requestPermission() !== 'granted') { on = false; e.target.checked = false; say('Your browser blocks notifications for this page. You can allow them next to the address.', 6000); } } change({ [k]: on }); });
act('empty', async () => { try { await api('POST', '/empty', {}); close(); say('Everything is deleted.'); } catch (e) { say(e.message); } });
act('out', async () => { try { await home('POST', '/sign-out', {}); } catch { /* gone anyway */ } setToken(null); location.reload(); });
act('qr', async () => {
  const s = open(html`<div class="see"><h2>Open it on your phone</h2><p>Point your phone’s camera at this and open the link. It signs you in, and works once, for 15 minutes.</p><div class="qr"></div><p>Then tap <b>Put it on your home screen</b> there.</p><div class="acts"><button class="b" data-do="close">Done</button></div></div>`);
  try { const [url, { default: make }] = await Promise.all([makeCode(), import('../lib/qr.js')]), q = make(0, 'M'); q.addData(url); q.make(); const n = q.getModuleCount(); let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`; const box = $('.qr', s); if (box) box.innerHTML = `<svg viewBox="-3 -3 ${n + 6} ${n + 6}" role="img" aria-label="Code for your phone" shape-rendering="crispEdges"><path d="${d}"/></svg>`; } catch (e) { say(e.message); }
});
act('icon', async () => {
  open(html`<div class="see"><h2>Put it on your home screen</h2><ol><li>Tap <b>Share</b>.<small>In newer versions of Safari it’s inside the <b>…</b> button next to the address.</small></li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Leave <b>Open as Web App</b> on and tap <b>Add</b>.</li><li>Open it from your home screen.<small>Do this within 15 minutes and you’re already signed in.</small></li></ol><div class="acts"><button class="b" data-do="close">Got it</button></div></div>`);
  try { history.replaceState(null, '', new URL(await makeCode()).search); } catch (e) { say(e.message); }
});
const shareAddress = () => `${location.origin}/send/in/${S.key}`;
act('copyaddr', () => copy(shareAddress(), 'Address copied. Now open Shortcuts.'));
act('newaddr', async () => { try { S.key = (await api('POST', '/key', {})).key; say('Done. The old address stopped working, so paste the new one into your shortcut.', 7000); } catch (e) { say(e.message); } });
act('guide', () => open(html`<div class="see"><h2>Send from any app</h2><p>This adds “Send to ${pc()}” to the share sheet. You build it once in Apple’s Shortcuts app, in about two minutes.</p>
  <ol><li>Copy your address.<div class="acts"><button class="b pri" data-do="copyaddr">Copy address</button></div><small>Keep it to yourself. Anyone who has it can put files in here, but can’t see anything.</small></li>
  <li>Open the <b>Shortcuts</b> app and tap <b>+</b> at the top.</li><li>Search for <b>Get Contents of URL</b> and tap it.</li><li>Tap the word <b>URL</b> in it and paste.</li>
  <li>Tap the small arrow at the end of that line. Set <b>Method</b> to <b>POST</b> and <b>Request Body</b> to <b>Form</b>.</li>
  <li>Tap <b>Add new field</b> and choose <b>File</b>. For <b>Key</b> type <b>file</b>. Tap the space next to it and choose <b>Shortcut Input</b>.<small>If it isn’t in the list, do step 7 first.</small></li>
  <li>Tap the <b>ⓘ</b> at the bottom and turn on <b>Show in Share Sheet</b>.</li><li>Tap the name at the top, choose <b>Rename</b>, type <b>Send to ${pc()}</b> and tap the check mark.</li></ol>
  <p>To try it, open a photo, tap Share, scroll down and tap <b>Send to ${pc()}</b>. The first time, tap <b>Always Allow</b>. For many photos at once, or a video over 100 MB, use this app instead.</p>
  <div class="acts"><button class="b" data-do="close">Done</button><button class="b" data-do="newaddr">Make a new address</button></div></div>`));

// ---------- signing in ----------
async function gate() {
  document.body.className = 'gate'; put(app, html`<p class="load">Connecting</p>`); let hello;
  try { hello = await home('GET', '/hello'); } catch (e) { put(app, html`<main class="door"><h1>Send</h1><p>${e.message}</p><button class="go" data-do="retry">Try again</button></main>`); return; }
  put(app, html`<main class="door"><h1>${hello.claimed ? 'Sign in to Send' : 'Set a password'}</h1><p>${hello.claimed ? 'It’s the password you set for Private DNS. You type it once on each device.' : 'Anyone who finds this address can open this page, so your files need a password. Private DNS uses the same one.'}</p><form data-own><input class="vh" type="text" name="username" autocomplete="username" value="Private DNS" tabindex="-1" aria-hidden="true"><label for="pw">Password</label><input id="pw" type="password" autocomplete="${hello.claimed ? 'current-password' : 'new-password'}" required minlength="${hello.claimed ? 1 : 8}"><p class="err" role="alert"></p><button class="go">${hello.claimed ? 'Sign in' : 'Set password'}</button></form></main>`);
  $('form', app).addEventListener('submit', async (e) => { e.preventDefault(); const b = $('.go', app), err = $('.err', app); b.disabled = true; err.textContent = ''; try { await signIn($('#pw').value, hello); app.replaceChildren(); begin(); } catch (x) { err.textContent = x.message; b.disabled = false; } });
}
act('retry', gate);
let sock = null;
function begin() { S.ready = false; draw(); if (sock) sock.again(); else sock = live(heard, (up) => { S.up = up; S.tried ||= !up; draw(); }); }
addEventListener('signedout', gate);

await useCode();
if (signedIn()) begin(); else gate();
document.addEventListener('gesturestart', (e) => e.preventDefault());
// iOS 27.0 and 27.1 only show a home-screen icon that is part of the page itself
if (/Version\/27\.[01]/.test(navigator.userAgent)) fetch('/send/icons/icon-180.png').then((r) => r.blob()).then((b) => { const f = new FileReader(); f.onload = () => { $('link[rel=apple-touch-icon]').href = f.result; }; f.readAsDataURL(b); }).catch(() => {});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/send/sw.js', { scope: '/send/' }).then((r) => document.addEventListener('visibilitychange', () => { if (!document.hidden) r.active?.postMessage('check'); })).catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data === 'updated' && !sending() && !$('dialog[open]')) location.reload(); });
}
