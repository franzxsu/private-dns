// What the phone sees when parts of the server fail. Runs the real entry point with a broken Store.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { answer, query, read, rr } from './packets.mjs';

const root = new URL('..', import.meta.url).pathname;
async function start() { // a fresh copy each time, like a machine that has just been started
  const r = await build({ entryPoints: [`${root}src/index.js`], bundle: true, format: 'esm', write: false, plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: 'x', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export class DurableObject {}' }));
    b.onLoad({ filter: /\.bin$/ }, (a) => ({ contents: `import { readFileSync } from 'node:fs'; export default new Uint8Array(readFileSync(${JSON.stringify(a.path)})).buffer;` }));
    b.onResolve({ filter: /^node:/ }, (a) => ({ path: a.path, external: true }));
  } }] });
  const f = `${mkdtempSync(`${tmpdir()}/pdns-out-`)}/index.mjs`; writeFileSync(f, r.outputFiles[0].text);
  return (await import(f)).default;
}
globalThis.fetch = async (url, o) => new Response(answer(new Uint8Array(o.body), { an: [rr('@', 1, 300, [1, 2, 3, 4])] }));
const ctx = { waitUntil: (p) => p.catch(() => {}) };
const env = (s) => ({ STORE: { idFromName: () => 1, get: () => s } });
const ask = async (app, e, name, key = 'anything') => { const r = await app.fetch(new Request(`https://x.test/d/${key}/iphone`, { method: 'POST', body: query(name) }), e, ctx); return { status: r.status, ip: r.status === 200 && read(new Uint8Array(await r.arrayBuffer())).answers[0]?.data.join('.') }; };
const down = { config: async () => { throw new Error('over the daily limit'); }, record: async () => { throw new Error('over the daily limit'); } };

test('settings can’t be read: names still resolve and trackers are still blocked', async () => {
  const app = await start();
  assert.equal((await ask(app, env(down), 'example.com')).ip, '1.2.3.4'); assert.equal((await ask(app, env(down), 'app-measurement.com')).ip, '0.0.0.0');
});
test('settings never arrive: the phone waits 2.5 seconds at most, then works', async () => {
  const app = await start(), t = Date.now();
  assert.equal((await ask(app, env({ ...down, config: () => new Promise(() => {}) }), 'example.com')).ip, '1.2.3.4'); assert.ok(Date.now() - t < 2900);
});
test('settings were known and then the Store fails: the known ones stay in use', async () => {
  const app = await start(), { DEFAULTS } = await import('../src/config.js'); let broken = false;
  const s = { config: async () => { if (broken) throw new Error('gone'); return { ...DEFAULTS, key: 'secret', deny: [{ d: 'news.test' }] }; }, record: async () => ({ v: 1, live: false }), fetch: async () => { broken = true; return new Response('{}'); } };
  assert.equal((await ask(app, env(s), 'news.test', 'secret')).ip, '0.0.0.0'); assert.equal((await ask(app, env(s), 'example.com', 'wrong')).status, 404);
  await app.fetch(new Request('https://x.test/api/pause', { method: 'POST', body: '{}' }), env(s), ctx);
  assert.equal((await ask(app, env(s), 'news.test', 'secret')).ip, '0.0.0.0'); assert.equal((await ask(app, env(s), 'example.com', 'wrong')).status, 404);
});
