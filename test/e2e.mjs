// Runs the real thing in Cloudflare's own runtime (workerd) against two fake DNS services, and breaks it on purpose.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { pbkdf2Sync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { answer, nameBytes, query, read, rr } from './packets.mjs';

const PORT = 8799, FAKE = 5399, base = `http://127.0.0.1:${PORT}`, dir = mkdtempSync(`${tmpdir()}/pdns-`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const got = { a: [], b: [] };
const fake = http.createServer((req, res) => {
  const svc = req.url.slice(1), parts = [];
  req.on('data', (d) => parts.push(d)).on('end', () => {
    const q = new Uint8Array(Buffer.concat(parts)), r = read(q), n = r.name;
    got[svc].push({ name: n, type: r.type, raw: q });
    const send = (b, wait = 0) => setTimeout(() => { res.writeHead(200, { 'content-type': 'application/dns-message' }); res.end(Buffer.from(b)); }, wait);
    const ip = (last, ttl = 5) => answer(q, { an: r.type === 1 ? [rr('@', 1, ttl, [203, 0, 113, last])] : [] });
    if (n.startsWith('down.') && svc === 'a') { res.writeHead(502); return res.end(); }
    if (n.startsWith('dead.')) { res.writeHead(502); return res.end(); }
    if (n.startsWith('slow.') && svc === 'a') return send(ip(1), 2500);
    if (n.startsWith('junk.') && svc === 'a') return send([1, 2, 3]);
    if (n.startsWith('broken.')) return send(answer(q, { rcode: 2 }));
    if (n.startsWith('long.')) return send(ip(9, 50000));
    if (n.startsWith('gone.')) return send(answer(q, { rcode: 3 }));
    if (n.startsWith('metrics.')) return send(answer(q, { an: [rr('@', 5, 300, nameBytes('stats.g.doubleclick.net')), rr('stats.g.doubleclick.net', 1, 300, [8, 8, 8, 8])] }));
    send(ip(svc === 'a' ? 1 : 2));
  });
}).listen(FAKE, '127.0.0.1');

const svc = (x) => `http://127.0.0.1:${FAKE}/${x}`;
const child = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', dir, '--show-interactive-dev-session=false', '--var', `TEST_SERVICES:${JSON.stringify({ google: svc('a'), cloudflare: svc('b'), quad9: svc('b') })}`], { env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' }, detached: true });
let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
const stop = () => { try { process.kill(-child.pid, 'SIGTERM'); } catch { /* gone */ } fake.close(); try { rmSync(dir, { recursive: true, force: true }); } catch { /* busy */ } };

let token = '', key = '', passed = 0;
const api = async (method, path, body, tk = token) => { const r = await fetch(`${base}/api${path}`, { method, headers: { ...(tk && { authorization: `Bearer ${tk}` }), ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
const dns = async (name, type = 1, o = {}) => {
  const q = query(name, type, o), u = `${base}/d/${o.key ?? key}/${o.dev ?? 'iphone'}`;
  const r = o.get ? await fetch(`${u}?dns=${Buffer.from(q).toString('base64url')}`) : await fetch(u, { method: 'POST', headers: { 'content-type': 'application/dns-message', 'cf-connecting-ip': '203.0.113.50' }, body: q });
  const b = new Uint8Array(await r.arrayBuffer());
  return { status: r.status, ...(r.status === 200 ? read(b) : {}), cache: r.headers.get('cache-control') };
};
const ip = (r) => r.answers[0]?.data.join('.');
const step = async (name, fn) => { await fn(); passed++; console.log(`✔ ${name}`); };
const stretch = (pw, salt) => pbkdf2Sync(pw, Buffer.from(salt, 'base64url'), 210000, 32, 'sha256').toString('base64url');
const salt = Buffer.from('0123456789abcdef').toString('base64url');

async function run() {
  for (let i = 0; ; i++) { try { if ((await fetch(`${base}/api/hello`)).ok) break; } catch { /* still starting */ } if (i > 120) throw new Error(`never started\n${out}`); await sleep(500); }

  await step('nothing is readable before a password is set', async () => {
    assert.deepEqual(await api('GET', '/hello'), { status: 200, claimed: false, salt: null });
    assert.equal((await api('GET', '/home')).status, 401); assert.equal((await api('POST', '/login', { key: stretch('x', salt) })).status, 409);
  });
  await step('setting the password works once', async () => {
    const r = await api('POST', '/claim', { salt, key: stretch('correct horse', salt), tz: 'Asia/Manila', label: 'iPhone' });
    assert.equal(r.status, 200); token = r.token;
    assert.equal((await api('POST', '/claim', { salt, key: stretch('mine now', salt) })).status, 409);
    const h = await api('GET', '/home'); key = h.cfg.key; assert.match(key, /^[a-z2-9]{24}$/); assert.equal(h.cfg.tz, 'Asia/Manila');
  });
  await step('lookups need the secret address', async () => { assert.equal((await dns('example.com', 1, { key: 'wrongwrongwrongwrongwrong' })).status, 404); assert.equal(got.a.length, 0); });
  await step('a normal name is looked up, with only part of the IP address sent along', async () => {
    const r = await dns('Example.COM', 1, { id: 4242, opt: true });
    assert.deepEqual([r.id, r.name, ip(r), r.answers[0].ttl, r.ar, r.cache], [4242, 'Example.COM', '203.0.113.1', 60, 1, 'private, max-age=60']);
    assert.deepEqual([...got.a[0].raw.slice(-3)], [203, 0, 113]); assert.equal(got.a[0].name, 'example.com');
  });
  await step('asking again is answered from memory, and GET works like POST', async () => { const n = got.a.length; const r = await dns('example.com', 1, { get: true }); assert.equal(r.status, 200); await dns('example.com'); assert.equal(got.a.length, n + 1); /* GET has no IP header here, so it is kept separately */ });
  await step('trackers never reach a DNS service', async () => {
    const n = got.a.length + got.b.length;
    assert.equal(ip(await dns('app-measurement.com')), '0.0.0.0'); assert.equal(ip(await dns('t.appsflyer.com', 28)), Array(16).fill(0).join('.')); assert.equal((await dns('t.appsflyer.com', 65)).answers.length, 0);
    assert.equal((await dns('mask.icloud.com')).rcode, 3); assert.equal(got.a.length + got.b.length, n);
  });
  await step('a tracker hiding behind a normal name is caught', async () => { assert.equal(ip(await dns('metrics.shop.test')), '0.0.0.0'); });
  await step('if the first service is down, slow or talking nonsense, the second one answers', async () => {
    assert.equal(ip(await dns('down.test')), '203.0.113.2'); assert.equal(ip(await dns('junk.test')), '203.0.113.2');
    const t = Date.now(); assert.equal(ip(await dns('slow.test')), '203.0.113.2'); assert.ok(Date.now() - t < 1700, `${Date.now() - t} ms`);
    assert.equal(got.b.find((x) => x.name === 'down.test').raw.length, 12 + 11 + 4 + 11, 'the backup is not told the location');
  });
  await step('if both are down the phone gets a clean failure, and nothing bad is remembered', async () => {
    assert.equal((await dns('dead.test')).rcode, 2); assert.equal((await dns('broken.test')).rcode, 2); assert.equal((await dns('gone.test')).rcode, 3);
    const n = got.a.filter((x) => x.name === 'dead.test').length; await dns('dead.test'); assert.equal(got.a.filter((x) => x.name === 'dead.test').length, n + 1);
  });
  await step('nonsense is refused politely', async () => {
    const r = await fetch(`${base}/d/${key}/iphone`, { method: 'POST', body: 'hello' }); assert.equal(r.status, 400);
    assert.equal((await fetch(`${base}/d/${key}/iphone?dns=%%%`)).status, 400); assert.equal((await fetch(`${base}/d/${key}`)).status, 200);
  });
  await step('rules, pause and timers take effect on the next lookup', async () => {
    await api('POST', '/rule', { name: 'https://app-measurement.com/x', to: 'allow' }); assert.equal(ip(await dns('app-measurement.com')), '203.0.113.1');
    await api('POST', '/rule', { name: 'app-measurement.com', to: 'none' }); assert.equal(ip(await dns('app-measurement.com')), '0.0.0.0');
    await api('POST', '/rule', { name: 'news.test', to: 'deny' }); assert.equal(ip(await dns('www.news.test')), '0.0.0.0');
    await api('POST', '/rule', { name: 'news.test', to: 'temp', mins: 10 }); assert.equal(ip(await dns('www.news.test')), '203.0.113.1');
    assert.equal((await api('GET', '/home')).cfg.deny.length, 1, 'a temporary allow leaves the rule in place');
    await api('POST', '/pause', { mins: 5 }); assert.equal(ip(await dns('t.appsflyer.com')), '203.0.113.1');
    await api('POST', '/pause', { mins: 0 }); assert.equal(ip(await dns('t.appsflyer.com')), '0.0.0.0');
    await api('POST', '/focus', { mins: 30, apps: ['tiktok'] }); assert.equal(ip(await dns('www.tiktok.com')), '0.0.0.0'); assert.equal(ip(await dns('www.instagram.com')), '203.0.113.1');
    await api('POST', '/focus', { mins: 0 }); assert.equal(ip(await dns('www.tiktok.com')), '203.0.113.1');
    await api('PATCH', '/cfg', { schedule: { on: true, from: '00:00', to: '00:00', apps: ['instagram'] } }); assert.equal(ip(await dns('i.instagram.com')), '0.0.0.0');
    await api('PATCH', '/cfg', { schedule: { on: false } });
    assert.equal((await api('PATCH', '/cfg', { level: 99 })).status, 400); assert.equal((await api('POST', '/rule', { name: 'not a site', to: 'allow' })).status, 400);
    const c = await api('GET', '/check?name=t.appsflyer.com'); assert.deepEqual([c.stop, c.why], [true, 'ads']);
  });
  await step('the log fills up, merges repeats and can be searched', async () => {
    await sleep(4600); const h = await api('GET', '/home');
    assert.ok(h.today.n > 15 && h.today.stopped > 5 && h.today.stopped < h.today.n, JSON.stringify(h.today)); assert.ok(h.used > 40); assert.equal(h.devices[0].slug, 'iphone');
    const l = await api('GET', '/log?q=appsflyer&act=stop'); assert.ok(l.list.length && l.list.every((e) => e.name === 't.appsflyer.com' && e.stop && e.why === 'ads'));
    const cloak = (await api('GET', '/log?q=metrics')).list[0]; assert.deepEqual([cloak.why, cloak.stop], ['cloak', true]); assert.match(cloak.rule, /via stats\.g\.doubleclick\.net$/);
    const s = (await api('GET', `/seen?since=${Date.now() - 3e5}`)).list; assert.ok(s.some((e) => e.name === 'www.news.test' && e.stop)); assert.ok(s.some((e) => !e.stop)); assert.equal(new Set(s.map((e) => `${e.stop} ${e.name}`)).size, s.length);
    const mid = l.list[0].t, then = await api('GET', `/log?until=${mid}`); assert.ok(then.list.length && then.list.every((e) => e.t <= mid)); assert.ok(h.last.length > 5 && h.last[0].name); assert.ok((await api('GET', '/top?days=7')).top.length > 5);
  });
  await step('the live log shows a lookup within a second or two', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/api/live`, ['pdns', token]), msgs = [];
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no socket')); }); ws.onmessage = (m) => msgs.push(m.data);
    await dns('warmup.test'); await sleep(4300); const t = Date.now(); await dns('live.test');
    while (!msgs.some((m) => m.includes('live.test'))) { if (Date.now() - t > 3000) throw new Error('too slow'); await sleep(50); }
    console.log(`    arrived after ${Date.now() - t} ms`);
    ws.send('ping'); await sleep(200); assert.ok(msgs.includes('pong')); await api('PATCH', '/cfg', { level: 3 }); await sleep(200); assert.ok(msgs.some((m) => m.startsWith('{"t":"cfg"'))); await api('PATCH', '/cfg', { level: 2 }); ws.close();
    await assert.rejects(new Promise((ok, no) => { const w = new WebSocket(`ws://127.0.0.1:${PORT}/api/live`, ['pdns', 'wrong']); w.onopen = ok; w.onerror = () => no(new Error('refused')); }));
  });
  await step('with the log switched off, names are not kept', async () => {
    await api('POST', '/wipe', {}); await api('PATCH', '/cfg', { logs: false }); await dns('secret.test'); await sleep(4600);
    const h = await api('GET', '/home'); assert.ok(h.today.n >= 1); assert.ok(!JSON.stringify(h).includes('secret.test')); await api('PATCH', '/cfg', { logs: true });
  });
  await step('the iPhone profile is valid and points at this address', async () => {
    const d = await api('POST', '/device', { name: 'My iPhone 15', kind: 'iphone' }); assert.equal(d.slug, 'my-iphone-15');
    const r = await fetch(`${base}/p/${key}/${d.slug}.mobileconfig?name=${encodeURIComponent('Ann & <co>')}`); assert.equal(r.headers.get('content-type'), 'application/x-apple-aspen-config');
    const p = JSON.parse(execFileSync('python3', ['-I', '-c', 'import plistlib,sys,json;print(json.dumps(plistlib.loads(sys.stdin.buffer.read())))'], { input: await r.text() }));
    const dn = p.PayloadContent[0]; assert.deepEqual(dn.DNSSettings, { AllowFailover: true, DNSProtocol: 'HTTPS', ServerURL: `https://127.0.0.1:${PORT}/d/${key}/${d.slug}` });
    assert.deepEqual([dn.PayloadType, p.PayloadType, p.PayloadDisplayName], ['com.apple.dnsSettings.managed', 'Configuration', 'Private DNS']); assert.match(p.PayloadUUID, /^[0-9A-F]{8}-[0-9A-F]{4}-5[0-9A-F]{3}-A[0-9A-F]{3}-[0-9A-F]{12}$/); assert.match(p.PayloadDescription, /Ann & <co>/);
    assert.equal((await fetch(`${base}/p/oldkey/${d.slug}.mobileconfig`)).status, 404);
  });
  await step('the sign-in code for the home-screen app works once', async () => {
    const { code } = await api('POST', '/code', {}); const a = await api('POST', '/enter', { code }, ''); assert.equal((await api('GET', '/home', null, a.token)).status, 200);
    assert.equal((await api('POST', '/enter', { code }, '')).status, 401); assert.equal((await api('POST', '/enter', { code: '' }, '')).status, 401);
    await dns('strip.test'); await dns('t.appsflyer.com'); await sleep(4600);
    const h = await api('GET', '/home'); assert.ok(h.strip.length > 1 && h.strip.every(([s, b]) => s >= 0 && s <= 3600 && (b === 0 || b === 1)));
  });
  await step('the app can tell which device it is running on', async () => {
    const id = 'q8w3e7r1t5y2'; const r = await dns(`${id}.check.127.0.0.1`, 1, { dev: 'my-iphone-15' }); assert.equal(r.rcode, 3);
    assert.equal((await api('GET', `/here?id=${id}`)).dev, 'my-iphone-15');
    const t = Date.now(); assert.equal((await api('GET', '/here?id=nobody')).dev, null); assert.ok(Date.now() - t < 2500);
    assert.ok(!(await api('GET', `/log?q=${id}`)).list.length, 'the check stays out of the log');
  });
  await step('several names can be let through at once, and some can never be blocked', async () => {
    await api('POST', '/rule', { names: ['t.appsflyer.com', 'api.mixpanel.com'], to: 'temp', mins: 10 }); for (const n of ['t.appsflyer.com', 'api.mixpanel.com']) assert.equal(ip(await dns(n)), '203.0.113.1');
    await api('POST', '/rule', { names: ['t.appsflyer.com', 'api.mixpanel.com'], to: 'none' }); assert.equal(ip(await dns('t.appsflyer.com')), '0.0.0.0');
    for (const n of ['workers.dev', 'my-app.someone.workers.dev', 'captive.apple.com']) assert.equal((await api('POST', '/rule', { name: n, to: 'deny' })).status, 400, n);
  });
  await step('phones forget answers soon enough for a new block to work', async () => {
    const ttl = async (n) => (await dns(n)).answers[0].ttl; assert.equal(await ttl('long.example.org'), 300); assert.equal(await ttl('long.tiktok.com'), 60);
  });
  await step('only a real deploy hook is accepted', async () => {
    assert.equal((await api('POST', '/update', {})).status, 400); assert.equal((await api('PATCH', '/cfg', { hook: 'https://evil.test/x' })).status, 400);
    const good = 'https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/0f1e2d3c-aaaa-bbbb-cccc-1234567890ab'; assert.equal((await api('PATCH', '/cfg', { hook: good })).cfg.hook, good); assert.equal((await api('PATCH', '/cfg', { hook: '' })).cfg.hook, '');
  });
  await step('a new address shuts out the old one', async () => { const old = key; key = (await api('POST', '/new-address', {})).cfg.key; assert.notEqual(old, key); assert.equal((await dns('example.org', 1, { key: old })).status, 404); assert.equal((await dns('example.org')).status, 200); });
  await step('wrong passwords get locked out, and a changed password signs other devices out', async () => {
    const two = (await api('POST', '/login', { key: stretch('correct horse', salt) }, '')).token; assert.ok(two);
    assert.equal((await api('POST', '/password', { old: stretch('nope', salt), salt, key: stretch('new one', salt) })).status, 403);
    assert.equal((await api('POST', '/password', { old: stretch('correct horse', salt), salt, key: stretch('new one', salt) })).status, 200);
    assert.equal((await api('GET', '/home', null, two)).status, 401); assert.equal((await api('GET', '/home')).status, 200);
    const codes = []; for (let i = 0; i < 9; i++) codes.push((await api('POST', '/login', { key: stretch(`guess ${i}`, salt) }, '')).status); assert.deepEqual(codes, [401, 401, 401, 401, 401, 401, 401, 401, 429]);
  });
  await step('4,000 lookups in a burst', async () => {
    const pool = Array.from({ length: 300 }, (_, i) => (i % 4 ? `host${i}.site${i % 60}.test` : ['app-measurement.com', 't.appsflyer.com', 'api.mixpanel.com', 'log.tiktokv.com'][i / 4 % 4])), ms = []; let next = 0, bad = 0; const t0 = Date.now();
    await Promise.all(Array.from({ length: 24 }, async () => { while (next < 4000) { const n = pool[next++ * 7 % 300], t = performance.now(), r = await dns(n); ms.push(performance.now() - t); if (r.status !== 200 || r.rcode) bad++; } }));
    ms.sort((a, b) => a - b); console.log(`    ${(4000 / (Date.now() - t0) * 1000).toFixed(0)} a second, half under ${ms[2000].toFixed(1)} ms, 99% under ${ms[3960].toFixed(1)} ms`); assert.equal(bad, 0);
    await sleep(4600); const h = await api('GET', '/home'); assert.ok(h.used > 4000, `${h.used}`);
  });
}
run().then(() => { console.log(`${passed} steps passed`); if (/error/i.test(out.replace(/errorMap/gi, ''))) console.log(out.split('\n').filter((l) => /error/i.test(l)).slice(0, 8).join('\n')); }).catch((e) => { console.error('✖', e); console.error(out.split('\n').slice(-25).join('\n')); process.exitCode = 1; }).finally(() => { stop(); setTimeout(() => process.exit(), 500); });
