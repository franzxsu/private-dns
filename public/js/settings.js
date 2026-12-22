// Settings and the smaller pages behind it.
import { api, newSalt, resetTime, setToken, stretch } from './api.js';
import { S, cfg, change, refresh } from './state.js';
import { $, act, ago, busy, clock, closeSheet, count, head, here, html, iOS, iPhone, icon, num, put, sheet, shortDate, steady, sure, toast } from './ui.js';

const LEVELS = [[1, 'Relaxed', 'Blocks the worst ads and trackers. Breaks almost nothing.'], [2, 'Balanced', 'Blocks most ads and trackers. Rarely breaks anything.'], [3, 'Strict', 'Blocks more, including some links in emails and shopping apps. Expect to allow a name now and then.']];
const SERVICES = [['google', 'Google', 'Fast, and finds servers near you.'], ['cloudflare', 'Cloudflare', 'Fast. Doesn’t look at where you are, so some videos and downloads can be slower.'], ['quad9', 'Quad9', 'Run by a non-profit. Also refuses known malware sites.']];
const CITY = { MNL: 'Manila', CEB: 'Cebu', SIN: 'Singapore', HKG: 'Hong Kong', TPE: 'Taipei', NRT: 'Tokyo', HND: 'Tokyo', KIX: 'Osaka', FUK: 'Fukuoka', OKA: 'Okinawa', ICN: 'Seoul', BKK: 'Bangkok', KUL: 'Kuala Lumpur', CGK: 'Jakarta', SGN: 'Ho Chi Minh City', HAN: 'Hanoi', LAX: 'Los Angeles', SJC: 'San Jose', SEA: 'Seattle' };
const LIMIT = 100000;
const go = (text, small, val, href, cls = '') => html`<a class="go ${cls}" href="${href}"><span>${text}${small ? html`<small>${small}</small>` : ''}</span>${val ? html`<span class="val">${val}</span>` : ''}${icon.next}</a>`;
const tap = (text, small, val, what, cls = '') => html`<button class="go ${cls}" data-do="${what}"><span>${text}${small ? html`<small>${small}</small>` : ''}</span>${val ? html`<span class="val">${val}</span>` : ''}${icon.next}</button>`;
const flip = (text, small, k) => html`<label class="go"><span>${text}<small>${small}</small></span><input class="sw" type="checkbox" switch data-cfg="${k}" ${cfg()[k] ? 'checked' : ''}></label>`;
/** A page that redraws itself when the settings change, but only when what it shows is different. */
const page = (title, back, draw, on = ['cfg', 'home', 'dev']) => { let root = null, was = ''; const paint = () => steady(title, () => { if (!root || !S.home) return; const s = String(draw()); if (s !== was) { was = s; root.innerHTML = s; } }); return { head: () => ({ title, back }), enter(el) { root = el; was = ''; paint(); }, leave() { root = null; }, change(k) { if (on.includes(k)) paint(); } }; };

export const settings = page('Settings', null, () => {
  const c = cfg(), h = S.home, colo = [...h.devices].sort((a, b) => b.seen - a.seen)[0]?.colo, rules = c.allow.length + c.deny.length, used = Math.min(1, h.used / LIMIT);
  return html`<section><h2>How much to block</h2><div role="radiogroup" aria-label="How much to block" class="first">${LEVELS.map(([k, t, s]) => html`<button class="pickone" role="radio" data-do="level" data-k="${k}" aria-checked="${c.level === k ? 'true' : 'false'}"><span>${t}</span><small>${s}</small></button>`)}</div>
      ${flip('Block scam and malware sites', 'Fake shops, phishing pages and known malware.', 'scam')}
      ${flip('Keep apps from skipping this DNS', 'Turns off iCloud Private Relay and Firefox’s own DNS while you use this.', 'bypass')}
      ${go('Your rules', 'Names you always block or always allow', rules ? num(rules) : 'None', '#rules')}</section>
    <section><h2>Devices</h2>${go('Your devices', '', num(h.devices.length), '#devices', 'first')}${go(`Turn it on or off on ${here}`, '', S.dev === undefined ? '' : S.dev ? 'On' : 'Off', '#switch')}</section>
    <section><h2>Log</h2><div class="first">${flip('Keep a log', 'Names are deleted after 7 days. With this off, only totals are counted.', 'logs')}</div>${tap('Delete the log', '', '', 'wipe', 'danger')}</section>
    <section><h2>Looking up addresses</h2>${tap('Service', 'Your server asks this service for addresses. It sees your server, not your phone.', SERVICES.find((s) => s[0] === c.provider)[1], 'service', 'first')}
      ${c.provider === 'google' ? flip('Find nearby servers', 'Tells Google the first part of your IP address, so videos and downloads come from close by.', 'near') : ''}</section>
    <section><h2>Password</h2>${tap('Change password', '', '', 'password', 'first')}${tap('Sign out', '', '', 'signout')}${tap('Sign out everywhere', '', '', 'signoutall')}${tap('Get a new secret address', 'If somebody else got hold of yours. Every device has to be set up again.', '', 'newkey', 'danger')}</section>
    <section><h2>Your server</h2><div class="go first"><span>Free requests used today<small>${num(h.used)} of ${num(LIMIT)}. Starts over at ${resetTime()}.</small><svg class="meter" role="img" aria-label="${Math.round(used * 100)}% used"><rect class="track" width="100%" height="8" rx="4"/><rect class="used" width="${(used * 100).toFixed(2)}%" height="8" rx="4"/></svg></span></div>
      ${go('Blocklists', `${num(h.lists.names)} names, from ${shortDate(h.lists.built)}`, '', '#lists')}
      ${colo ? html`<div class="go"><span>Lookups are answered in</span><span class="val">${CITY[colo] ?? colo}</span></div>` : ''}
      <a class="go" href="/send/"><span>Send<small>Moves photos, files and text between your phone and your PC. It’s a second app on the same server.</small></span>${icon.next}</a>
      <a class="go" href="https://github.com/franzxsu/private-dns" target="_blank" rel="noopener"><span>Source code</span><span class="val">GitHub</span>${icon.next}</a></section>`;
});
document.addEventListener('change', async (e) => {
  const k = e.target.dataset?.cfg;
  if (k) try { await change('PATCH', '/cfg', { [k]: e.target.checked }); } catch (x) { e.target.checked = !e.target.checked; toast(x.message); }
});
act('level', (el) => busy(el, () => change('PATCH', '/cfg', { level: +el.dataset.k })));
act('service', () => sheet(html`<div class="sh">${head('Who looks up addresses')}<div class="rows" role="radiogroup">${SERVICES.map(([k, t, s]) => html`<button class="pickone" role="radio" data-do="setservice" data-k="${k}" aria-checked="${cfg().provider === k ? 'true' : 'false'}"><span>${t}</span><small>${s}</small></button>`)}</div></div>`, { label: 'Lookup service' }));
act('setservice', (el) => busy(el, async () => { await change('PATCH', '/cfg', { provider: el.dataset.k }); closeSheet(); }));
act('wipe', async () => { if (await sure('Delete the log?', 'This deletes every name, chart and total. Your rules and settings stay.', 'Delete the log')) busy(null, async () => { await api('POST', '/wipe', {}); await refresh(); toast('The log is empty.'); }); });
act('signout', async () => { if (await sure('Sign out?', `You’ll need your password to open the app on ${here} again. Blocking keeps working.`, 'Sign out')) busy(null, async () => { await api('POST', '/sign-out', {}); setToken(null); location.replace('/'); }); });
act('signoutall', async () => { if (await sure('Sign out everywhere?', 'Every phone and browser will need the password again. Blocking keeps working.', 'Sign out everywhere')) busy(null, async () => { await api('POST', '/sign-out', { all: true }); setToken(null); location.replace('/'); }); });
act('newkey', async () => { if (await sure('Get a new secret address?', 'The old one stops working at once. Every device, this one too, goes unprotected until you set it up again.', 'Get a new address')) busy(null, async () => { await change('POST', '/new-address', {}); location.hash = '#devices'; toast('Done. Set up your devices again.'); }); });
act('password', () => {
  const el = sheet(html`<div class="sh">${head('Change password')}<form class="acts"><input class="vh" type="text" name="username" autocomplete="username" value="Private DNS" tabindex="-1" aria-hidden="true">
    <label class="f" for="p1">Current password</label><input class="in" id="p1" type="password" autocomplete="current-password" required><div class="group"></div>
    <label class="f" for="p2">New password</label><input class="in" id="p2" type="password" autocomplete="new-password" minlength="8" required><p class="err" role="alert"></p>
    <div class="acts"><button class="btn pri">Change password</button></div><p class="note">Other phones and browsers get signed out.</p></form></div>`, { label: 'Change password' });
  $('form', el).addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = $('.btn', el), err = $('.err', el), next = $('#p2', el).value; err.textContent = '';
    if (next.length < 8) { err.textContent = 'Use at least 8 characters.'; return; }
    b.setAttribute('aria-busy', 'true');
    try { const { salt } = await api('GET', '/hello'), fresh = newSalt(); await api('POST', '/password', { old: await stretch($('#p1', el).value, salt), salt: fresh, key: await stretch(next, fresh) }); closeSheet(); toast('Password changed.'); } catch (x) { err.textContent = x.message; } finally { b.removeAttribute('aria-busy'); }
  });
});

// ── rules ──
const ruleRow = (r, stop, small) => html`<div class="row"><i class="mark ${stop ? 's' : ''}"></i><button class="tx" data-do="name" data-name="${r.d}"><span class="nm"><span class="base">${r.d}</span></span><span class="why">${small}</span></button><button class="sbtn" data-do="unrule" data-name="${r.d}" aria-label="Remove the rule for ${r.d}">Remove</button></div>`;
export const rules = page('Your rules', '#settings', () => {
  const { allow, deny, temp } = cfg(), now = temp.filter((r) => r.until > Date.now());
  return html`<div class="pad"><label class="f" for="rn">Add a name</label><input class="in" id="rn" type="text" inputmode="url" placeholder="example.com" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false"><div class="ftwo"><button class="btn pri" data-do="addrule" data-to="deny">Block</button><button class="btn" data-do="addrule" data-to="allow">Allow</button></div></div>
    <p class="note">A rule covers the name and everything under it, so example.com also covers ads.example.com.</p>
    <section><h2>Always blocked</h2>${deny.length ? deny.map((r) => ruleRow(r, true, `Added ${shortDate(r.at)}`)) : html`<p class="empty">None yet. Tap any name in the log to block it.</p>`}</section>
    <section><h2>Always allowed</h2>${allow.length ? allow.map((r) => ruleRow(r, false, `Added ${shortDate(r.at)}`)) : html`<p class="empty">None yet.</p>`}</section>
    ${now.length ? html`<section><h2>Allowed for now</h2>${now.map((r) => ruleRow(r, false, `Until ${clock(r.until)}`))}</section>` : ''}`;
}, ['cfg']);
act('addrule', (el) => busy(el, async () => { const name = $('#rn').value.trim(); if (!name) { $('#rn').focus(); return; } await change('POST', '/rule', { name, to: el.dataset.to }); toast(el.dataset.to === 'deny' ? 'Blocked.' : 'Allowed.'); }));
act('unrule', (el) => { const name = el.dataset.name, to = cfg().deny.some((r) => r.d === name) ? 'deny' : cfg().allow.some((r) => r.d === name) ? 'allow' : ''; busy(el, async () => { await change('POST', '/rule', { name, to: 'none' }); toast(`Removed ${name}.`, to && (() => change('POST', '/rule', { name, to }).catch((e) => toast(e.message)))); }); });

// ── devices ──
export const devices = page('Your devices', '#settings', () => html`<section>${S.home.devices.map((d, i) => html`<button class="go ${i ? '' : 'first'}" data-do="device" data-slug="${d.slug}"><span>${d.name}<small>${d.seen ? `Last lookup ${ago(Date.now() - d.seen) === 'now' ? 'just now' : `${ago(Date.now() - d.seen)} ago`}. ${count(d.n, 'lookup')} so far.` : 'Not used yet'}</small></span>${d.slug === S.dev ? html`<span class="val">This one</span>` : ''}${icon.next}</button>`)}
  ${S.home.devices.length ? '' : html`<p class="empty">None yet.</p>`}<div class="pad"><a class="btn pri" href="#setup">Add a device</a></div></section>`);
act('device', (el) => {
  const d = S.home.devices.find((x) => x.slug === el.dataset.slug); if (!d) return;
  const box = sheet(html`<div class="sh">${head(d.name)}<p>${d.seen ? `${count(d.n, 'lookup')} so far, ${num(d.stopped)} blocked.` : 'It hasn’t looked anything up yet.'}</p><form class="acts"><label class="f" for="dn">Name</label><input class="in" id="dn" maxlength="30" value="${d.name}"></form>
    <div class="acts"><button class="btn pri" data-rename>Save the name</button><a class="btn" data-do="close" href="#setup/${d.kind}/${d.slug}">Show the setup steps</a><button class="btn" data-forget>Remove from this list</button></div>
    <p class="note">Removing it here only clears its line. To stop a device from using this DNS, turn it off on the device itself.</p></div>`, { label: d.name });
  const save = (e) => { e?.preventDefault(); busy($('[data-rename]', box), async () => { await change('POST', '/rename-device', { slug: d.slug, name: $('#dn', box).value }); closeSheet(); }); };
  $('form', box).addEventListener('submit', save); $('[data-rename]', box).addEventListener('click', save);
  $('[data-forget]', box).addEventListener('click', (e) => busy(e.currentTarget, async () => { await change('POST', '/forget-device', { slug: d.slug }); closeSheet(); }));
});

// ── on and off. These steps are part of the app itself, so they open even with no internet. ──
const offline = (title, back, draw) => ({ head: () => ({ quiet: true, title, back }), enter: (el) => put(el, draw()), leave() {}, change(k) { if (k === 'dev') put($('#main'), draw()); } });
export const onoff = offline('Turn it on or off', '#settings', () => html`${iOS ? html`<section><h2>Turn it off</h2><ol class="steps"><li>Open the <b>Settings</b> app.</li><li>Tap <b>General</b>, then <b>VPN & Device Management</b>, then <b>DNS</b>.</li><li>Tap <b>Automatic</b>.<small>Your ${iPhone ? 'iPhone' : 'iPad'} uses normal DNS again right away, so ads come back.</small></li></ol></section>
    <section><h2>Turn it back on</h2><ol class="steps"><li>Go to the same place: <b>Settings</b>, <b>General</b>, <b>VPN & Device Management</b>, <b>DNS</b>.</li><li>Tap <b>Private DNS</b>.<small>If it isn’t in the list, <a href="#setup">set it up again</a>.</small></li></ol></section>
    <section><h2>Remove it completely</h2><ol class="steps"><li>In <b>VPN & Device Management</b>, tap the <b>Private DNS</b> profile.</li><li>Tap <b>Remove Profile</b>.</li></ol></section>`
  : html`<section><h2>In Chrome, Edge or Brave</h2><ol class="steps"><li>Open Settings and search for <b>secure DNS</b>.</li><li>Turn <b>Use secure DNS</b> off, or pick a different provider.</li></ol></section><section><h2>In Firefox</h2><ol class="steps"><li>Open Settings and search for <b>DNS over HTTPS</b>.</li><li>Choose <b>Off</b> or <b>Default Protection</b>.</li></ol></section><section><h2>Turn it on</h2><div class="pad"><a class="btn pri" href="#setup">Set it up</a></div></section>`}`);

// ── blocklists ──
export const lists = page('Blocklists', '#settings', () => {
  const l = S.home.lists, n = l.counts;
  return html`<section><p class="note"><b>${num(l.names)} names</b>, downloaded ${shortDate(l.built)}. New ad and tracker names appear all the time, so it’s worth getting fresh ones every week or so.</p></section>
    ${cfg().hook ? html`<section><h2>Updates every Monday</h2><p class="note">Your server gets new lists by itself. It takes about 2 minutes and doesn’t interrupt anything.</p><div class="pad"><button class="btn pri" data-do="update">Update now</button><button class="btn" data-do="unhook">Stop updating</button></div></section>`
    : html`<section><h2>Update them every week</h2><ol class="steps"><li>In Cloudflare, open <b>Workers & Pages</b>, then <b>private-dns</b>.</li><li>Tap <b>Settings</b>, then <b>Builds</b>, then <b>Deploy Hooks</b>.</li><li>Type any name, pick the <b>main</b> branch, and tap <b>Create</b>.</li><li>Copy the address it shows and paste it here.<input class="in" id="hook" type="url" placeholder="https://api.cloudflare.com/…" aria-label="Deploy hook address" autocapitalize="off" autocorrect="off" spellcheck="false"><button class="btn pri" data-do="hook">Update every week</button></li></ol></section>`}
    <section><h2>What’s in them</h2><div class="go first"><span>Relaxed</span><span class="val num">${num(n.light)}</span></div><div class="go"><span>Balanced</span><span class="val num">${num(n.pro)}</span></div><div class="go"><span>Strict</span><span class="val num">${num(n['pro.plus'])}</span></div><div class="go"><span>Scams and malware</span><span class="val num">${num(n['tif.medium'] + n.fake)}</span></div><p class="note">The lists are made by <a href="https://github.com/hagezi/dns-blocklists" target="_blank" rel="noopener">HaGeZi</a>. Many names are on more than one.</p></section>`;
});
act('hook', (el) => busy(el, async () => { await change('PATCH', '/cfg', { hook: $('#hook').value }); toast('Your lists now update every Monday.'); }));
act('unhook', (el) => busy(el, () => change('PATCH', '/cfg', { hook: '' })));
act('update', (el) => busy(el, async () => { await api('POST', '/update', {}); toast('Updating. New lists are in use in about 2 minutes.'); }));
