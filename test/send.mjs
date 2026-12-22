// Runs Send in Cloudflare's own runtime (workerd) and treats it badly.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, pbkdf2Sync, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const PORT = 8797, base = `http://127.0.0.1:${PORT}`, dir = mkdtempSync(`${tmpdir()}/send-`), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let child, out = '';
const boot = async () => {
  child = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', dir, '--show-interactive-dev-session=false', '--var', 'TEST_FULL:60000000'], { env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' }, detached: true });
  child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  for (let i = 0; ; i++) { try { if ((await fetch(`${base}/api/hello`)).ok) return; } catch { /* still starting */ } if (i > 120) throw new Error(`never started\n${out}`); await sleep(500); }
};
const stop = async () => { try { process.kill(-child.pid, 'SIGTERM'); } catch { /* gone */ } await sleep(800); };
const salt = Buffer.from('0123456789abcdef').toString('base64url'), stretch = (pw) => pbkdf2Sync(pw, Buffer.from(salt, 'base64url'), 210000, 32, 'sha256').toString('base64url');
let token = '', passed = 0;
const step = async (name, fn) => { await fn(); passed++; console.log(`✔ ${name}`); };
const call = async (method, path, body, tk = token) => { const raw = body instanceof Uint8Array, r = await fetch(`${base}${path}`, { method, headers: { ...(tk && { authorization: `Bearer ${tk}` }), ...(body && { 'content-type': raw ? 'application/octet-stream' : 'application/json' }) }, body: raw ? body : body && JSON.stringify(body) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
const api = (method, path, body, tk) => call(method, `/send/api${path}`, body, tk);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const addr = (i, q = '') => `${base}/send/f/${i.id}-${i.k}/${encodeURIComponent(i.name)}${q}`;
async function upload(name, type, data, { order = (a) => a, skip = [], thumb } = {}) {
  const i = await api('POST', '/start', { name, type, size: data.length, dev: 'phone1', who: 'iPhone', thumb }); if (i.status !== 200) return i;
  const n = Math.ceil(data.length / i.part), ids = order([...Array(n).keys()]).filter((x) => !skip.includes(x));
  await Promise.all(ids.map((x) => api('PUT', `/part?id=${i.id}&n=${x}`, new Uint8Array(data.subarray(x * i.part, (x + 1) * i.part))))); return i;
}

try {
  await boot();
  await step('nothing works before signing in', async () => {
    for (const [m, p] of [['GET', '/list'], ['POST', '/words'], ['POST', '/start'], ['PUT', '/part?id=1&n=0']]) assert.equal((await api(m, p, m === 'GET' ? undefined : {}, '')).status, 401, p);
    assert.equal((await api('GET', '/list', undefined, 'made-up')).status, 401);
    token = (await call('POST', '/api/claim', { salt, key: stretch('correct horse'), label: 'iPhone' }, '')).token; assert.ok(token);
    const l = await api('GET', '/list'); assert.deepEqual([l.status, l.items.length, l.used], [200, 0, 0]); assert.match(l.key, /^[\w-]{24}$/);
  });
  await step('copied text and links', async () => {
    const a = await api('POST', '/words', { text: '482 913', dev: 'phone1', who: 'iPhone' }), b = await api('POST', '/words', { text: ' https://example.com/a?b=1 ', dev: 'phone1', who: 'iPhone' }), c = await api('POST', '/words', { text: 'see https://example.com for more', dev: 'pc1', who: 'PC' });
    assert.deepEqual([a.kind, a.text, b.kind, b.text, c.kind], ['text', '482 913', 'link', 'https://example.com/a?b=1', 'text']);
    assert.equal((await api('POST', '/words', { text: '   ' })).status, 400); assert.equal((await api('POST', '/words', { text: 'javascript:alert(1)' })).kind, 'text');
  });
  const photo = randomBytes(3_400_000);
  await step('a photo arrives exactly as it was', async () => {
    const i = await upload('IMG_4021.jpeg', 'image/jpeg', photo, { thumb: 'data:image/jpeg;base64,AAAA' }), v = (await api('GET', '/list')).items[0];
    assert.deepEqual([v.id, v.name, v.done, v.size, v.thumb], [i.id, 'IMG_4021.jpeg', true, photo.length, 'data:image/jpeg;base64,AAAA']);
    const r = await fetch(addr(v)), d = Buffer.from(await r.arrayBuffer()); assert.equal(sha(d), sha(photo)); assert.deepEqual([r.headers.get('content-type'), r.headers.get('content-length')], ['image/jpeg', String(photo.length)]); assert.match(r.headers.get('content-disposition'), /^inline/);
    assert.match((await fetch(addr(v, '?save'))).headers.get('content-disposition'), /^attachment; filename="IMG_4021.jpeg"/);
    assert.equal((await fetch(addr({ ...v, k: 'A'.repeat(22) }))).status, 404); assert.equal((await fetch(`${base}/send/f/${v.id}/x`)).status, 404);
  });
  const film = randomBytes(41_000_123); let v2;
  await step('a big video in parts, out of order, broken off and carried on', async () => {
    const i = await upload('film 🎬.mov', 'video/quicktime', film, { order: (a) => a.reverse(), skip: [2, 4] });
    let p = await api('GET', `/parts?id=${i.id}`); assert.deepEqual([p.done, p.parts.sort()], [false, [0, 1, 3, 5]]); assert.equal((await fetch(addr(i))).status, 404, 'not there yet');
    assert.equal((await api('PUT', `/part?id=${i.id}&n=2`, new Uint8Array(1000))).status, 409, 'half a part is refused'); assert.equal((await api('PUT', `/part?id=${i.id}&n=9`, new Uint8Array(10))).status, 400);
    for (const n of [2, 4, 2]) await api('PUT', `/part?id=${i.id}&n=${n}`, new Uint8Array(film.subarray(n * i.part, (n + 1) * i.part)));
    p = await api('GET', `/parts?id=${i.id}`); assert.equal(p.done, true); v2 = (await api('GET', '/list')).items[0];
    const t = Date.now(), d = Buffer.from(await (await fetch(addr(v2))).arrayBuffer()); assert.equal(sha(d), sha(film)); console.log(`    41 MB came back in ${Date.now() - t} ms`);
  });
  await step('an iPhone can ask for pieces of a video', async () => {
    for (const [h, a, b] of [['bytes=0-1', 0, 1], ['bytes=1835000-1835020', 1835000, 1835020], ['bytes=40999000-', 40999000, 41000122], ['bytes=-50', 41000073, 41000122], ['bytes=5000000-12000000', 5000000, 12000000]]) {
      const r = await fetch(addr(v2), { headers: { range: h } }), d = Buffer.from(await r.arrayBuffer()); assert.equal(r.status, 206, h); assert.equal(r.headers.get('content-range'), `bytes ${a}-${b}/41000123`); assert.equal(sha(d), sha(film.subarray(a, b + 1)), h);
    }
    assert.equal((await fetch(addr(v2), { headers: { range: 'bytes=41000123-' } })).status, 416); const h = await fetch(addr(v2), { method: 'HEAD' }); assert.equal(h.headers.get('content-length'), '41000123');
  });
  await step('a web page someone sends can never run here', async () => {
    const i = await upload('../../evil".html', 'text/html', Buffer.from('<script>alert(1)</script>')), v = (await api('GET', '/list')).items[0], r = await fetch(addr(v));
    assert.equal(v.name, '-..-evil-.html'); assert.equal(r.headers.get('content-type'), 'application/octet-stream'); assert.match(r.headers.get('content-disposition'), /^attachment/); assert.match(r.headers.get('content-security-policy'), /sandbox/); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    const s = await upload('x.svg', 'image/svg+xml', Buffer.from('<svg/>')); assert.match((await fetch(addr(s))).headers.get('content-disposition'), /^attachment/); assert.ok(i);
    assert.equal((await api('POST', '/start', { name: 'x', size: 5, thumb: 'data:text/html;base64,AAAA' })).thumb, undefined);
  });
  await step('the other side sees everything at once', async () => {
    const open = async (dev, who) => { const ws = new WebSocket(`ws://127.0.0.1:${PORT}/send/api/live?dev=${dev}&who=${who}`, ['pdns', token]), got = []; ws.onmessage = (m) => got.push(JSON.parse(m.data === 'pong' ? '{"t":"pong"}' : m.data)); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no socket')); }); await sleep(150); return [ws, got]; };
    const [pc, a] = await open('pc1', 'PC'); assert.equal(a[0].t, 'all'); assert.ok(a[0].items.length > 5); const [ph] = await open('phone1', 'iPhone'); assert.deepEqual(a.at(-1), { t: 'here', here: [{ dev: 'pc1', who: 'PC' }, { dev: 'phone1', who: 'iPhone' }] });
    const i = await upload('two parts.bin', '', randomBytes(9_000_000)); await sleep(200); const mine = a.filter((m) => (m.item?.id ?? m.id) === i.id); assert.deepEqual(mine.map((m) => m.t), ['item', 'part', 'item']); assert.equal(mine.at(-1).item.done, true);
    await api('POST', '/got', { id: i.id, who: 'PC' }); await sleep(100); assert.deepEqual(a.at(-1), { t: 'got', id: i.id, got: ['PC'] });
    ph.close(); await sleep(300); assert.deepEqual(a.at(-1).here, [{ dev: 'pc1', who: 'PC' }]); await api('POST', '/drop', { id: i.id }); await sleep(100); assert.deepEqual(a.at(-1), { t: 'gone', id: i.id }); pc.close();
    await assert.rejects(new Promise((ok, no) => { const w = new WebSocket(`ws://127.0.0.1:${PORT}/send/api/live`, ['pdns', 'wrong']); w.onopen = ok; w.onerror = () => no(new Error('refused')); }));
  });
  await step('the iPhone share sheet can only put things in', async () => {
    let { key } = await api('GET', '/list'); const to = `${base}/send/in/${key}`, last = async () => (await api('GET', '/list')).items[0];
    const form = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, ...(Array.isArray(v) ? v : [v])); return { method: 'POST', body: f }; };
    let r = await fetch(to, form({ file: [new Blob([photo], { type: 'image/heic' }), 'IMG_5000.HEIC'] })); assert.equal(await r.text(), 'Sent'); let v = await last(); assert.deepEqual([v.name, v.type, v.size, v.who], ['IMG_5000.HEIC', 'image/heic', photo.length, 'iPhone']); assert.equal(sha(Buffer.from(await (await fetch(addr(v))).arrayBuffer())), sha(photo));
    r = await fetch(to, { method: 'POST', body: film.subarray(0, 9_000_000), headers: { 'content-type': 'video/quicktime' } }); assert.equal(r.status, 200); v = await last(); assert.match(v.name, /^From iPhone \d+\.mov$/); assert.equal(v.size, 9_000_000);
    await fetch(to, form({ file: 'https://www.youtube.com/watch?v=abc' })); v = await last(); assert.deepEqual([v.kind, v.text], ['link', 'https://www.youtube.com/watch?v=abc']);
    await fetch(to, form({ file: [new Blob(['<html>'], { type: 'text/html' }), 'page.html'], text: 'https://example.com/story' })); v = await last(); assert.deepEqual([v.kind, v.text], ['link', 'https://example.com/story']);
    await fetch(to, { method: 'POST', body: 'plain words', headers: { 'content-type': 'text/plain' } }); assert.equal((await last()).text, 'plain words'); await fetch(to, form({ file: [new Blob(['note text'], { type: 'text/plain' }), 'Text.txt'] })); assert.equal((await last()).text, 'note text');
    await fetch(to, { method: 'POST', body: JSON.stringify({ a: { b: 'deep' } }), headers: { 'content-type': 'application/json' } }); assert.equal((await last()).text, 'deep');
    r = await fetch(to, form({ a: [new Blob(['1'], { type: 'image/png' }), 'a.png'], b: [new Blob(['2'], { type: 'image/png' }), 'b.png'] })); assert.equal(await r.text(), 'Sent 2 things');
    assert.equal((await fetch(to, { method: 'POST', body: '' })).status, 400); assert.match(await (await fetch(to)).text(), /This address works/); assert.equal((await fetch(`${base}/send/in/nope`, { method: 'POST', body: 'x' })).status, 404);
    key = (await api('POST', '/key', {})).key; assert.equal((await fetch(to, { method: 'POST', body: 'x' })).status, 404); assert.equal((await fetch(`${base}/send/in/${key}`, { method: 'POST', body: 'x', headers: { 'content-type': 'text/plain' } })).status, 200);
  });
  await step('a shared web page becomes a link, whatever it comes as', async () => {
    const { key } = await api('GET', '/list'), to = `${base}/send/in/${key}`, one = async (data, type, name, more) => { const f = new FormData(); f.append('file', new Blob([data], { type }), name); if (more) f.append('text', more); const r = await fetch(to, { method: 'POST', body: f }); assert.equal(await r.text(), 'Sent', name); const v = (await api('GET', '/list')).items[0]; return [v.kind, v.text ?? v.name]; };
    assert.deepEqual(await one('https://a.com/x', 'text/plain', 'Link.txt'), ['link', 'https://a.com/x']); assert.deepEqual(await one('https://a.com/x', 'text/plain', 'Link.txt', 'https://a.com/x'), ['link', 'https://a.com/x']);
    assert.deepEqual(await one('<html><head><link rel="canonical" href="https://a.com/story">', 'text/html', 'Story.html'), ['link', 'https://a.com/story']); assert.deepEqual(await one('<plist><dict><key>URL</key><string>https://a.com/w</string></dict></plist>', 'application/octet-stream', 'w.webloc'), ['link', 'https://a.com/w']);
    assert.deepEqual(await one('<html><p>my own page', 'text/html', 'index.html'), ['file', 'index.html']); assert.deepEqual(await one(Buffer.from([0x83, 0x65, 0x83, 0x58]), 'text/plain', 'sjis.txt'), ['file', 'sjis.txt']); assert.deepEqual(await one('x'.repeat(150_000), 'text/plain', 'long.txt'), ['file', 'long.txt']);
  });
  await step('when it is full, the oldest files make room', async () => {
    assert.equal((await api('POST', '/start', { name: 'huge', size: 60_000_001 })).status, 413); assert.equal((await api('POST', '/start', { name: 'x', size: -1 })).status, 400); assert.equal((await api('POST', '/start', { name: 'x', size: 1.5 })).status, 400);
    const before = (await api('GET', '/list')).items; assert.ok(before.some((x) => x.id === v2.id)); const big = await upload('new.bin', '', randomBytes(30_000_000)); assert.equal(big.kind, 'file'); const l = await api('GET', '/list'); assert.ok(!l.items.some((x) => x.id === v2.id), 'the old video left'); assert.ok(l.used <= 60_000_000); assert.ok(l.items.some((x) => x.text === '482 913'), 'text stays');
    assert.equal((await fetch(addr(v2))).status, 404);
  });
  await step('a big video from the share sheet, and one that breaks off', async () => {
    const { key } = await api('GET', '/list'), to = `${base}/send/in/${key}`, clip = randomBytes(33_000_001), f = new FormData(); f.append('text', 'IMG_9000'); f.append('file', new Blob([clip], { type: 'video/quicktime' }), 'IMG_9000.MOV'); f.append('file2', new Blob([photo], { type: 'image/heic' }), 'IMG_9001.HEIC');
    assert.equal(await (await fetch(to, { method: 'POST', body: f })).text(), 'Sent 2 things'); const [a, b] = (await api('GET', '/list')).items; assert.deepEqual([a.name, a.size, a.done, b.name, b.size, b.done], ['IMG_9001.HEIC', photo.length, true, 'IMG_9000.MOV', clip.length, true]);
    assert.equal(sha(Buffer.from(await (await fetch(addr(b))).arrayBuffer())), sha(clip)); assert.equal(sha(Buffer.from(await (await fetch(addr(a))).arrayBuffer())), sha(photo)); await api('POST', '/drop', { id: b.id });
    // a phone that loses its connection leaves nothing behind
    const has = async (n) => (await api('GET', '/list')).items.find((x) => x.name === n), { connect } = await import('node:net'), s = connect(PORT, '127.0.0.1'); s.write(`POST /send/in/${key} HTTP/1.1\r\nHost: 127.0.0.1:${PORT}\r\nContent-Type: multipart/form-data; boundary=zz\r\nContent-Length: 30000000\r\n\r\n--zz\r\nContent-Disposition: form-data; name="file"; filename="half.mov"\r\nContent-Type: video/quicktime\r\n\r\n`);
    await new Promise((ok) => s.write(clip.subarray(0, 12_000_000), ok)); await sleep(900); const half = await has('half.mov'); assert.equal(half.done, false); assert.ok(half.have > 7e6); s.destroy(); await sleep(1500); assert.equal(await has('half.mov'), undefined);
    // a complete request with an incomplete form
    const r = await fetch(to, { method: 'POST', body: Buffer.concat([Buffer.from('--zz\r\nContent-Disposition: form-data; name="file"; filename="cut.mov"\r\n\r\n'), clip.subarray(0, 9_000_000)]), headers: { 'content-type': 'multipart/form-data; boundary=zz' } }); assert.equal(r.status, 400); assert.equal(await has('cut.mov'), undefined);
  });
  await step('an empty file works too', async () => { const i = await api('POST', '/start', { name: 'empty.txt', size: 0 }); assert.equal(i.done, true); const r = await fetch(addr(i)); assert.equal(r.status, 200); assert.equal((await r.arrayBuffer()).byteLength, 0); });
  await step('everything survives a restart, and signing out locks it', async () => {
    const n = (await api('GET', '/list')).items.length; await stop(); await boot(); assert.equal((await api('GET', '/list')).items.length, n);
    await call('POST', '/api/sign-out', {}); await sleep(100); assert.equal((await api('GET', '/list')).status, 401);
  });
  await step('Private DNS next to it is untouched', async () => { const r = await fetch(`${base}/`); assert.equal(r.status, 200); assert.match(await r.text(), /Private DNS/); });
  console.log(`${passed} steps passed`);
} catch (e) { console.error(e); console.error(out.split('\n').filter((l) => /error|Error/.test(l)).slice(-12).join('\n')); process.exitCode = 1; } finally { await stop(); rmSync(dir, { recursive: true, force: true }); }
