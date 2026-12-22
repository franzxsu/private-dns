import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { blockedReply, buildQuery, inspect, parseQuery, reply, subnetOf, tidy } from '../src/dns.js';
import { DEFAULTS, cleanDomain, cleanPatch } from '../src/config.js';
import { covers, decide, prepare, unmask } from '../src/filter.js';
import { openLists } from '../src/lists.js';
import { scheduleOn } from '../src/time.js';
import { boundaryOf, fileNameOf, pageOf, readForm, typeOf } from '../src/form.js';
import { answer, nameBytes, query, read, rr } from './packets.mjs';

const lists = openLists(new Uint8Array(readFileSync(new URL('../src/generated/lists.bin', import.meta.url))).buffer);
const conf = (over = {}) => prepare({ ...DEFAULTS, ...over });
const now = Date.UTC(2026, 11, 22, 4, 0); // Tuesday noon in Manila

test('reads a question, whatever its letter case', () => {
  const q = parseQuery(query('AdS.ExAmple.COM', 65, { opt: true, dnssec: true }));
  assert.deepEqual([q.name, q.type, q.opt, q.dnssec, q.id], ['ads.example.com', 65, true, true, 0x1234]);
});
test('rejects junk instead of crashing', () => {
  const good = query('example.com');
  for (const bad of [new Uint8Array(0), new Uint8Array(11), good.slice(0, 20), Uint8Array.from([...good.slice(0, 2), 0x81, ...good.slice(3)]), Uint8Array.from([...good.slice(0, 12), 0xc0, 12, 0, 1, 0, 1])]) assert.equal(parseQuery(bad), null);
  for (let i = 0; i < 20000; i++) { const b = Uint8Array.from({ length: 12 + (i % 60) }, () => Math.random() * 256); parseQuery(b); inspect(b); }
});
test('the forwarded question keeps its type and carries only part of the address', () => {
  const q = parseQuery(query('AAAA.com', 65)); // type 65 is the letter A as a byte, easy to lowercase by accident
  const b = buildQuery(q, subnetOf('203.0.113.77')), r = read(b);
  assert.deepEqual([r.name, r.type, r.ar], ['aaaa.com', 65, 1]);
  assert.deepEqual([...b.slice(-11)], [0, 8, 0, 7, 0, 1, 24, 0, 203, 0, 113]);
  assert.equal(subnetOf('192.168.1.5'), null); assert.equal(subnetOf('nonsense'), null);
  assert.deepEqual([...subnetOf('2001:4452:abc:de::1').bytes], [0x20, 0x01, 0x44, 0x52, 0x0a, 0xbc]);
});
test('a reply carries the asker’s id and spelling, and shrinking lifetimes', () => {
  const asked = query('WwW.Example.com', 1, { id: 77, opt: true }), q = parseQuery(asked);
  const up = answer(query('www.example.com'), { an: [rr('@', 5, 20, nameBytes('edge.example.net')), rr('edge.example.net', 1, 300, [1, 2, 3, 4])] });
  const info = inspect(up); assert.deepEqual([info.cnames, info.addrs, info.ttl], [['edge.example.net'], 1, 20]);
  const t = tidy(up, info, 60, 86400), r = read(reply(t, q, 25));
  assert.deepEqual([r.id, r.name, r.ar, r.answers.map((a) => a.ttl)], [77, 'WwW.Example.com', 1, [35, 275]]);
  assert.equal(read(reply(t, parseQuery(query('www.example.com')))).ar, 0);
});
test('"no such name" is remembered for as long as its owner says', () => {
  const soa = [0, 0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 4, 0, 0, 1, 44];
  const info = inspect(answer(query('gone.example.com'), { rcode: 3, ns: [rr('example.com', 6, 900, soa)] }));
  assert.deepEqual([info.rcode, info.ttl], [3, 300]);
});
test('blocked names point nowhere', () => {
  const v4 = read(blockedReply(parseQuery(query('ads.test', 1)), 120)), v6 = read(blockedReply(parseQuery(query('ads.test', 28, { opt: true })), 120)), h = read(blockedReply(parseQuery(query('ads.test', 65)), 120)), nx = read(blockedReply(parseQuery(query('mask.icloud.com')), 120, { nx: true }));
  assert.deepEqual([v4.answers[0].data, v4.answers[0].ttl, v6.answers[0].data.length, v6.ar], [[0, 0, 0, 0], 120, 16, 1]);
  assert.deepEqual([h.answers.length, h.ns, h.rcode, nx.rcode], [0, 1, 0, 3]);
});

test('real trackers are stopped, everyday names are not', () => {
  const c = conf();
  for (const n of ['googleads.g.doubleclick.net', 'app-measurement.com', 'ms.applovin.com', 'www.google-analytics.com', 't.appsflyer.com', 'config.unityads.unity3d.com', 'log.tiktokv.com', 'iadsdk.apple.com', 'pagead2.googlesyndication.com', 'sessions.bugsnag.com']) assert.ok(decide(c, lists, n, now).stop, n);
  for (const n of ['www.google.com', 'gateway.icloud.com', 'courier.push.apple.com', 'itunes.apple.com', 'web.facebook.com', 'i.instagram.com', 'www.youtube.com', 'www.gcash.com', 'www.maya.ph', 'www.bpi.com.ph', 'online.bdo.com.ph', 'shopee.ph', 'www.lazada.com.ph', 'github.com', 'hk4e-sdk-os.hoyoverse.com', 'cdn.discordapp.com', 'api.grab.com', 'www.messenger.com', 'login.microsoftonline.com', 'web.whatsapp.com', 'open.spotify.com', 'claude.ai']) assert.ok(!decide(c, lists, n, now).stop, `${n} ${JSON.stringify(decide(c, lists, n, now))}`);
});
test('your own rules beat the lists, and the closer rule wins', () => {
  const c = conf({ allow: [{ d: 'doubleclick.net' }, { d: 'ok.shop.test' }], deny: [{ d: 'shop.test' }, { d: 'ads.doubleclick.net' }] });
  const v = (n) => decide(c, lists, n, now);
  assert.ok(!v('g.doubleclick.net').stop); assert.ok(v('x.ads.doubleclick.net').stop); assert.ok(v('www.shop.test').stop); assert.ok(!v('a.ok.shop.test').stop); assert.ok(!v('notshop.test').stop);
});
test('pause and "let in for 10 minutes" run out by themselves', () => {
  const c = conf({ pausedUntil: now + 1000 }), d = conf({ temp: [{ d: 'g.doubleclick.net', until: now + 1000 }] });
  assert.equal(decide(c, lists, 'stats.g.doubleclick.net', now).why, 'paused'); assert.ok(decide(c, lists, 'stats.g.doubleclick.net', now + 2000).stop);
  assert.equal(decide(d, lists, 'stats.g.doubleclick.net', now).why, 'temp'); assert.ok(decide(d, lists, 'stats.g.doubleclick.net', now + 2000).stop);
});
test('timers and schedules block only the chosen apps', () => {
  const f = conf({ focus: { apps: ['tiktok'], until: now + 6e4 } });
  assert.deepEqual([decide(f, lists, 'api.tiktokv.com', now).why, decide(f, lists, 'www.youtube.com', now).stop], ['focus', false]);
  const c = conf({ tz: 'Asia/Manila', schedule: { on: true, from: '23:00', to: '05:00', days: [2], apps: ['instagram'] } }), at = (h) => Date.UTC(2026, 11, 22, h - 8);
  assert.deepEqual([12, 23, 28, 29, 47].map((h) => decide(c, lists, 'i.instagram.com', at(h)).stop), [false, true, true, false, false]);
  assert.ok(!decide(c, lists, 'web.facebook.com', at(23)).stop, 'Facebook stays open when only Instagram is closed');
});
test('schedule hours: same day, across midnight, all day', () => {
  const at = (d, h) => Date.UTC(2026, 11, d, h), c = (o) => ({ on: true, from: '09:00', to: '17:00', days: [1, 2, 3, 4, 5], apps: ['x'], ...o });
  assert.deepEqual([at(22, 8), at(22, 9), at(22, 17), at(26, 12)].map((t) => scheduleOn(c(), t, 'UTC')), [false, true, false, false]);
  assert.ok(scheduleOn(c({ from: '00:00', to: '00:00' }), at(22, 3), 'UTC'));
  assert.ok(!scheduleOn(c({ apps: [] }), at(22, 10), 'UTC'));
});
test('Wi-Fi login pages and Cloudflare can never be blocked, not even by a rule', () => {
  const c = conf({ deny: [{ d: 'apple.com' }, { d: 'workers.dev' }, { d: 'cloudflare.com' }] });
  for (const n of ['captive.apple.com', 'private-dns.someone.workers.dev', 'dash.cloudflare.com']) assert.ok(!decide(c, lists, n, now).stop, n);
  assert.ok(decide(c, lists, 'www.apple.com', now).stop);
});
test('trackers hiding behind a site’s own name are found', () => {
  const c = conf(), v = decide(c, lists, 'metrics.example.com', now);
  assert.equal(unmask(c, lists, v, ['stats.g.doubleclick.net'])?.why, 'cloak'); assert.equal(unmask(c, lists, v, ['edge.example.net']), null);
  assert.equal(unmask(conf({ allow: [{ d: 'metrics.example.com' }] }), lists, { stop: false, why: 'rule' }, ['stats.g.doubleclick.net']), null);
});
test('settings are checked before they are saved', () => {
  assert.deepEqual(cleanPatch({ level: 3, key: 'stolen', schedule: { from: '22:30' } }, DEFAULTS), { level: 3, schedule: { ...DEFAULTS.schedule, from: '22:30' } });
  for (const bad of [{ level: 9 }, { scam: 'yes' }, { tz: 'Mars/Base' }, { schedule: { from: '25:00' } }, { nothing: 1 }]) assert.throws(() => cleanPatch(bad, DEFAULTS));
  assert.deepEqual(['https://www.shopee.ph/deals?x=1', '*.Example.COM.', 'a.b.co'].map(cleanDomain), ['shopee.ph', 'example.com', 'a.b.co']);
  for (const bad of ['', 'com', '1.2.3.4', 'hello world', 'http://']) assert.throws(() => cleanDomain(bad), undefined, bad);
});

const DATA = '/home/claude/pdns-data';
test('the packed lists agree with the originals', { skip: !existsSync(DATA) }, () => {
  const load = (f) => readFileSync(`${DATA}/hagezi/${f}.txt`, 'utf8').split('\n').filter((l) => l && l[0] !== '#');
  const truth = new Set(['light', 'pro', 'pro.plus', 'tif.medium', 'fake'].flatMap(load));
  const names = Object.keys(JSON.parse(readFileSync(`${DATA}/ddg/domain_map.json`, 'utf8')));
  let same = 0, wrong = [];
  for (const n of names) for (const x of [n, `www.${n}`, `a.b.${n}`]) (!!covers(truth, x) === !!lists.find(x, 15)) ? same++ : wrong.push(x);
  assert.ok(wrong.length === 0, `${wrong.length} differ: ${wrong.slice(0, 5)}`); assert.ok(same > 100000);
});
test('a decision costs next to nothing', () => {
  const c = conf(), names = ['www.google.com', 'a.b.c.d.example.co.uk', 'googleads.g.doubleclick.net', 'gateway.icloud.com'];
  const s = performance.now(); for (let i = 0; i < 200000; i++) decide(c, lists, names[i & 3], now);
  const us = (performance.now() - s) / 200; assert.ok(us < 50, `${us} µs`); console.log(`    ${us.toFixed(2)} µs per decision`);
});

test('a form is read the same way the built-in reader does, however it is cut up', async () => {
  const pick = (n) => Math.floor(Math.random() * n), nasty = ['\r\n', '\r\n--', '--', '\r', '\n', '\r\n\r\n', '\r\n----form', '\r\n----formdata', '\r\n----formY\r\n', '\r\n------formX', '----formX', 'plain', '\u00e9\u{1f3ac}'];
  for (let round = 0; round < 600; round++) {
    const parts = [], b = '--formX', names = ['IMG 1.HEIC', 'caf\u00e9 \u{1f3ac}.mov', 'a.txt'];
    for (let i = pick(5); i >= 0; i--) { const file = pick(2), data = Buffer.concat(Array.from({ length: pick(6) }, () => (pick(2) ? Buffer.from(nasty[pick(nasty.length)]) : crypto.getRandomValues(Buffer.alloc(pick(80)))))); if (data.includes(`\r\n--${b}`)) { i++; continue; } parts.push({ file: file ? names[pick(3)] : null, type: file ? 'image/heic' : '', data }); }
    if (!parts.length) continue;
    const whole = Buffer.concat([...parts.flatMap((p, i) => [Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="f${i}"${p.file ? `; filename="${p.file}"\r\nContent-Type: ${p.type}` : ''}\r\n\r\n`), p.data, Buffer.from('\r\n')]), Buffer.from(`--${b}--\r\n`)]);
    const cut = 1 + pick(round % 3 ? 40 : 3), body = async function* () { for (let a = 0; a < whole.length; a += cut) yield new Uint8Array(whole.subarray(a, a + cut)); }, got = [];
    const done = await readForm(body(), boundaryOf(`multipart/form-data; boundary=${b}`), (h) => { const x = { file: fileNameOf(h), type: typeOf(h), bits: [], push(d) { this.bits.push(Buffer.from(d)); }, end() { this.done = true; } }; got.push(x); return x; });
    assert.equal(done, true); assert.deepEqual(got.map((x) => [x.file, x.type, Buffer.concat(x.bits).toString('hex'), x.done]), parts.map((p) => [p.file, p.type, p.data.toString('hex'), true]));
    if (parts.some((p) => p.data.includes(`--${b}`))) continue; // Node's own reader trips over that, although it's allowed
    const theirs = [...await new Request('http://x', { method: 'POST', body: whole, headers: { 'content-type': `multipart/form-data; boundary=${b}` } }).formData()]; assert.equal(theirs.length, got.length);
    for (const [i, [, v]] of theirs.entries()) if (typeof v !== 'string') { assert.equal(v.name, got[i].file); assert.deepEqual(Buffer.from(await v.arrayBuffer()), Buffer.concat(got[i].bits)); }
  }
});
test('a form that stops halfway, or is no form at all, is noticed', async () => {
  const some = async function* (...l) { for (const x of l) yield new TextEncoder().encode(x); }, sink = () => ({ push() {}, end() {} });
  assert.equal(await readForm(some('--b\r\nContent-Disposition: form-data; name="a"\r\n\r\nhalf of i'), 'b', sink), false); assert.equal(await readForm(some('nothing here'), 'b', sink), false);
  assert.equal(await readForm(some(), 'b', sink), false); assert.equal(await readForm(some('x'), null, sink), false); assert.equal(await readForm(some('--b\r\n', 'x'.repeat(20000)), 'b', sink), false);
  assert.equal(boundaryOf('multipart/form-data; boundary="a b"'), 'a b'); assert.equal(boundaryOf('text/plain'), null); assert.equal(fileNameOf('\r\nContent-Disposition: form-data; name="filename=x"'), null); assert.equal(fileNameOf("x; filename*=UTF-8''caf%C3%A9.txt"), 'caf\u00e9.txt');
});
test('the address is found in a shared page or bookmark', () => {
  const at = (s) => pageOf(new TextEncoder().encode(s));
  assert.equal(at('<html><link href="https://a.com/x?a=1&amp;b=2" rel="canonical">'), 'https://a.com/x?a=1&b=2'); assert.equal(at("<html><meta content='https://b.com/' property='og:url'>"), 'https://b.com/'); assert.equal(at('<html><a href="https://c.com">'), null);
  assert.equal(at('<?xml version="1.0"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist><dict><key>URL</key><string>https://d.com/y</string></dict></plist>'), 'https://d.com/y');
  assert.equal(at('[InternetShortcut]\r\nURL=https://e.com/z\r\n'), 'https://e.com/z'); assert.equal(at('bplist00\u0001SURL_\u0010https://f.com/a\u0008\u000b'), 'https://f.com/a'); assert.equal(at(' https://g.com/a \n'), 'https://g.com/a');
  assert.equal(at('<plist><!-- http://www.apple.com/DTDs/PropertyList-1.0.dtd --><dict><key>Name</key><string>x</string></dict></plist>'), null); assert.equal(at('<link rel="canonical" href="javascript:alert(1)">'), null);
});
