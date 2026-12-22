// Checks on the app's own files that don't need a browser.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { APPS } from '../src/apps.js';
import { GROUPS, appName } from '../public/js/appnames.js';
import { about } from '../public/js/known.js';
import { baseOf, byCompany } from '../public/js/names.js';

const pub = new URL('../public/', import.meta.url), read = (f) => readFileSync(new URL(f, pub), 'utf8');

test('the app and the server agree on which apps can be blocked', () => {
  const mine = Object.entries(GROUPS).flatMap(([group, a]) => a.map(([id, name]) => ({ id, name, group })));
  assert.deepEqual(mine, APPS.map(({ id, name, group }) => ({ id, name, group })));
  assert.equal(appName('tiktok'), 'TikTok');
});
test('a name is traced to the domain somebody owns', () => {
  for (const [name, base] of [['a.b.example.com', 'example.com'], ['www.bir.gov.ph', 'bir.gov.ph'], ['shop.rakuten.co.jp', 'rakuten.co.jp'], ['localhost', 'localhost'], ['x.com', 'x.com']]) assert.equal(baseOf(name), base, name);
});
test('common names have a plain description, and the most specific one wins', () => {
  assert.equal(about('rv.applovin.com').title, 'AppLovin'); assert.equal(about('fcm.googleapis.com').title, 'Google notifications'); assert.equal(about('something.googleapis.com').title, 'Google services');
  assert.ok(about('1-courier.push.apple.com').care, 'blocking notifications needs a warning'); assert.equal(about('nobody.example'), null);
});
test('lookups are added up per company', () => {
  const [a, b] = byCompany([{ name: 'a.one.test', stopped: 1, why: 'ads', n: 3 }, { name: 'b.one.test', stopped: 0, why: '', n: 4 }, { name: 'two.test', stopped: 0, why: '', n: 1 }]);
  assert.deepEqual([a.company, a.n, a.stopped, a.names.size, b.company, b.n], ['one.test', 7, 3, 2, 'two.test', 1]);
});
test('the company list is complete and has no duplicates', () => {
  const seen = new Set(); let n = 0;
  for (const line of read('data/companies.txt').trim().split('\n')) { const [who, names, more] = line.split('|'); assert.ok(who && names && !more, line.slice(0, 60)); for (const d of names.split(' ')) { assert.ok(!seen.has(d), d); seen.add(d); n++; } }
  assert.ok(n > 15000);
});
test('everything the page points to exists, and the offline copy includes every script', () => {
  const page = read('index.html');
  for (const [, f] of page.matchAll(/(?:href|src)="\/([^"]+)"/g)) assert.ok(existsSync(new URL(f, pub)), f);
  for (const i of JSON.parse(read('app.webmanifest')).icons) assert.ok(existsSync(new URL(i.src.slice(1), pub)), i.src);
  execFileSync('node', [new URL('../tools/build-app.mjs', import.meta.url).pathname]);
  const { files, version } = JSON.parse(read('files.json')); assert.match(version, /^[0-9a-f]{12}$/); assert.match(files['/'], /^[0-9a-f]{16}$/);
  for (const f of readdirSync(new URL('js/', pub))) assert.ok(files[`/js/${f}`], f);
  assert.ok(!/<script(?![^>]*src=)|\son\w+=|style="/.test(page), 'nothing inline, because the security headers forbid it');
});
