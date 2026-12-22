// First visit: set a password, turn it on for this device, put it on the home screen.
import { api, newSalt, setToken, stretch } from './api.js';
import { S, cfg, change, probe } from './state.js';
import { $, act, busy, copy, here, html, icon, iOS, iPhone, installed, put, toast } from './ui.js';

const label = iPhone ? 'iPhone' : iOS ? 'iPad' : /Windows/.test(navigator.userAgent) ? 'Windows browser' : 'Browser';
// profiles can only be downloaded in Safari itself, not in Chrome, not inside another app, not from the home screen
const safari = iOS && !installed && /Version\/[\d.]+.*Safari\//.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA\//.test(navigator.userAgent);

// ── password ──
export const gate = {
  head: () => ({ quiet: true, title: 'Private DNS' }),
  async enter(el) {
    put(el, html`<p class="empty">Loading</p>`);
    let who;
    try { who = await api('GET', '/hello'); } catch (e) { put(el, html`<div class="pad"><p>${e.message}</p><div class="acts"><button class="btn pri" data-do="reload">Try again</button><a class="btn" href="#switch">Turn it off on ${here}</a></div></div>`); return; }
    const first = !who.claimed;
    put(el, html`<div class="pad"><h2>${first ? 'Set a password' : 'Sign in'}</h2>
      <p class="lede">${first ? 'Anyone who finds this address can open this page, so your log and settings need a password. You type it once on each device.' : 'Type the password you set for this server.'}</p>
      <form><input class="vh" type="text" name="username" autocomplete="username" value="Private DNS" tabindex="-1" aria-hidden="true">
        <label class="f" for="pw">Password</label><div class="inrow"><input class="in" id="pw" type="password" autocomplete="${first ? 'new-password' : 'current-password'}" required><button type="button" data-do="showpw" aria-controls="pw">Show</button></div>
        <p class="err" role="alert"></p><div class="acts"><button class="btn pri">${first ? 'Set password' : 'Sign in'}</button></div></form>
      ${first ? html`<p class="note">Use at least 8 characters. If you forget it, you can reset it from Cloudflare without losing anything.</p>`
      : html`<details><summary>Forgot it?</summary><ol class="steps"><li>In Cloudflare, open <b>Workers & Pages</b>, then <b>private-dns</b>, then <b>Settings</b>.</li><li>Under <b>Variables and Secrets</b>, add one named <b>RESET</b>. Any value works.</li><li>Tap <b>Deploy</b>, then open this page again and set a new password.<small>Your rules, devices and log stay. Next time, use a different value.</small></li></ol></details>`}</div>`);
    $('form', el).addEventListener('submit', async (e) => {
      e.preventDefault();
      const pw = $('#pw', el).value, err = $('.err', el), b = $('.btn.pri', el); err.textContent = '';
      if (first && pw.length < 8) { err.textContent = 'Use at least 8 characters.'; return; }
      b.setAttribute('aria-busy', 'true');
      try {
        const salt = first ? newSalt() : who.salt, key = await stretch(pw, salt);
        const r = await api('POST', first ? '/claim' : '/login', { salt, key, label, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
        setToken(r.token); dispatchEvent(new CustomEvent('signedin', { detail: first }));
      } catch (x) { err.textContent = x.message; if (x.status === 409) setTimeout(() => location.reload(), 1800); } finally { b.removeAttribute('aria-busy'); }
    });
    if (!iOS) $('#pw', el).focus();
  },
  leave() {}, change() {},
};
act('showpw', (el) => { const i = $('#pw'), on = i.type === 'password'; i.type = on ? 'text' : 'password'; el.textContent = on ? 'Hide' : 'Show'; });
act('reload', () => location.reload());

// ── turning it on for a device ──
const KINDS = { this: [`${iPhone ? 'This iPhone' : 'This iPad'}`, 'Covers every app on it, on Wi-Fi and mobile data'], iphone: [iOS ? 'Another iPhone or iPad' : 'An iPhone or iPad', 'Covers every app on it, on Wi-Fi and mobile data'], browser: ['Chrome, Edge or Brave', 'Covers that browser on a computer, not other programs'], firefox: ['Firefox', 'Covers Firefox on a computer, not other programs'], other: ['Something else', 'Shows the address, for anything that takes a DNS-over-HTTPS address'] };
const NAMES = { this: iPhone ? 'iPhone' : 'iPad', iphone: 'iPhone', browser: 'Computer', firefox: 'Firefox', other: 'Device' };
let root = null, made = null, timer = 0, busyMake = false;
const address = (slug) => `https://${S.home.host}/d/${cfg().key}/${slug}`;
const profile = (d) => `/p/${cfg().key}/${d.slug}.mobileconfig?name=${encodeURIComponent(d.name)}`;

export const setup = {
  head: ([kind]) => ({ quiet: true, title: kind === 'this' ? `Turn it on for ${here}` : kind ? KINDS[kind]?.[0] ?? 'Set up' : 'What do you want to set up?', back: kind ? '#setup' : S.home?.devices.length ? '#devices' : '#home' }),
  enter(el, [kind, slug]) {
    root = el; made = null;
    if (!kind || !KINDS[kind]) { put(el, html`<section>${Object.entries(KINDS).filter(([k]) => k !== 'this' || iOS).map(([k, [t, s]], i) => html`<a class="go ${i ? '' : 'first'}" href="#setup/${k}"><span>${t}<small>${s}</small></span>${icon.next}</a>`)}</section>`); return; }
    if (!S.home) return;
    made = S.home.devices.find((d) => d.slug === slug);
    if (made) return this.guide(kind);
    if (kind === 'this') {
      // an earlier try that never got used can be used now, instead of piling up "iPhone 2" and "iPhone 3"
      made = S.home.devices.find((d) => d.kind === 'iphone' && !d.seen && d.name === NAMES.this);
      return made ? this.guide(kind) : this.make(kind, NAMES.this);
    }
    put(el, html`<form class="pad"><label class="f" for="dn">What should it be called?</label><input class="in" id="dn" maxlength="30" value="${NAMES[kind]}"><p class="note">Just so you can tell your devices apart in the log.</p><div class="acts"><button class="btn pri">Continue</button></div></form>`);
    $('form', el).addEventListener('submit', (e) => { e.preventDefault(); this.make(kind, $('#dn', el).value); });
  },
  leave() { root = null; clearInterval(timer); timer = 0; },
  change(kind, x) { if (kind === 'home' && !made && root && !root.children.length) this.enter(root, location.hash.split('/').slice(1)); if (kind === 'dev' || kind === 'q') this.look(); },
  async make(kind, name) {
    if (busyMake) return; busyMake = true;
    const r = await busy($('.btn.pri', root), () => change('POST', '/device', { name, kind: kind === 'this' ? 'iphone' : kind === 'firefox' ? 'browser' : kind }));
    busyMake = false;
    if (!r || !root) return;
    made = r.devices.find((d) => d.slug === r.slug); this.guide(kind);
  },
  guide(kind) {
    const d = made, addr = address(d.slug), copyBtn = (text, what, done) => html`<button class="sbtn" data-do="copy" data-text="${what}" data-done="${done}">${text}</button>`;
    const strict = html`<p class="note">A browser set up this way has no fallback. If your free lookups run out for the day, or your server is down, pages won’t load until you switch it off.</p>`;
    const paste = html`<li>Copy your address and paste it in the box.<small>Don’t share it. Whoever has it can use up your lookups.</small><code class="addr">${addr}</code>${copyBtn('Copy address', addr, 'Address copied')}</li>`;
    const g = {
      this: !safari ? html`<ol class="steps"><li>Open this address in <b>Safari</b>. Profiles can only be installed from there.<code class="addr">${location.origin}</code>${copyBtn('Copy', location.origin, 'Copied. Paste it in Safari.')}</li><li>Sign in there, then tap <b>Set up</b>.</li></ol>`
        : html`<ol class="steps"><li>Tap this, then tap <b>Allow</b>.<a class="btn pri" href="${profile(d)}">Download the profile</a></li>
        <li>Open the <b>Settings</b> app and tap <b>Profile Downloaded</b>, near the top.</li>
        <li>Tap <b>Install</b> and type your passcode. Tap <b>Install</b> again each time it asks.<small>It says “Not Signed” in red. That’s normal for a profile you made yourself.</small></li>
        <li>Come back to Safari. This page tells you when it works.</li></ol>`,
      iphone: html`<ol class="steps"><li>Send this link to the other device and open it in <b>Safari</b>.<code class="addr">${location.origin}${profile(d)}</code>${navigator.share ? html`<button class="sbtn" data-do="sharelink" data-url="${location.origin}${profile(d)}">Share the link</button>` : copyBtn('Copy the link', `${location.origin}${profile(d)}`, 'Link copied')}</li>
        <li>Tap <b>Allow</b>, open the <b>Settings</b> app and tap <b>Profile Downloaded</b>, near the top.</li><li>Tap <b>Install</b> and type the passcode. Tap <b>Install</b> again each time it asks.<small>It says “Not Signed” in red. That’s normal for a profile you made yourself.</small></li></ol>`,
      browser: html`<ol class="steps"><li>Open the browser’s Settings and search for <b>secure DNS</b>.</li><li>Turn on <b>Use secure DNS</b> and choose to add your own provider.<small>Chrome calls it “Add custom DNS service provider”. In Edge it’s “Choose a service provider”.</small></li>${paste}<li>Click somewhere else on the page so it saves, then open any site.</li></ol>${strict}`,
      firefox: html`<ol class="steps"><li>Open Settings and search for <b>DNS over HTTPS</b>.</li><li>Choose <b>Increased Protection</b>.<small>This one falls back to normal DNS if your server can’t be reached. Max Protection doesn’t.</small></li><li>Under <b>Choose provider</b>, pick <b>Custom</b>.</li>${paste}</ol>`,
      other: html`<div class="pad"><p>This is the address for ${d.name}. It works anywhere that accepts a DNS-over-HTTPS (DoH) address.</p><code class="addr">${addr}</code><div class="acts">${copyBtn('Copy address', addr, 'Address copied')}</div><p class="note">Don’t share it. Whoever has it can use up your lookups.</p></div>`,
    }[kind];
    put(root, html`<section>${g}<div class="wait" role="status"><i class="mark"></i><span>Waiting for its first lookup</span></div><div class="pad" id="after"></div></section>`);
    // for this device ask directly; for others watch the device list
    clearInterval(timer); timer = setInterval(() => { if (!document.hidden) this.poll(kind); }, 3500); this.poll(kind);
  },
  async poll(kind) {
    if (!root || !made || root.querySelector('.wait.ok')) return;
    if (kind === 'this' && safari) await probe({ force: true });
    else { try { S.home.devices = (await api('GET', '/devices')).devices; } catch { return; } }
    this.look();
  },
  look() {
    const w = root && $('.wait', root); if (!w || !made || w.classList.contains('ok')) return;
    const kind = location.hash.split('/')[1], d = S.home.devices.find((x) => x.slug === made.slug), ok = kind === 'this' ? S.dev === made.slug : d?.seen > 0;
    if (!ok) return;
    w.classList.add('ok'); $('span', w).textContent = kind === 'this' ? `It works. ${here[0].toUpperCase()}${here.slice(1)} is using Private DNS.` : `It works. ${d.name} is using Private DNS.`;
    put($('#after', root), kind === 'this' && !installed ? html`<a class="btn pri" href="#icon">Next: put it on your home screen</a><a class="btn" href="#home">Skip</a>` : html`<a class="btn pri" href="#home">Done</a>`);
    clearInterval(timer);
  },
};
act('sharelink', (el) => navigator.share({ title: 'Private DNS', url: el.dataset.url }).catch((e) => { if (e.name !== 'AbortError') copy(el.dataset.url, 'Link copied'); }));

// ── home screen. The app on the home screen has its own storage, so the icon carries a one-time sign-in code. ──
export const iconPage = {
  head: () => ({ quiet: true, title: 'Put it on your home screen', back: '#home' }),
  async enter(el) {
    put(el, html`<section><ol class="steps"><li>Tap <b>Share</b>.<small>In newer versions of Safari it’s inside the <b>…</b> button next to the address.</small></li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Leave <b>Open as Web App</b> on and tap <b>Add</b>.</li><li>Open it from your home screen.<small>Do this within 15 minutes and you’re already signed in.</small></li></ol><div class="pad"><a class="btn" href="#home">Done</a></div></section>`);
    try { const { code } = await api('POST', '/code', {}); if (location.hash === '#icon') history.replaceState(null, '', `/?in=${code}`); } catch (e) { toast(e.message); }
  },
  leave() {}, change() {},
};
export async function useCode() {
  const code = new URLSearchParams(location.search).get('in');
  if (!code) return false;
  history.replaceState(null, '', `/${location.hash}`);
  try { setToken((await api('POST', '/enter', { code, label: `${label}, home screen` })).token); return true; } catch { return false; }
}
