// Downloads the newest blocklists and packs them into src/generated/lists.bin.
// Wrangler runs this before every deploy (see "build" in wrangler.jsonc), so a deploy always ships fresh lists.
// If a download fails or looks wrong, the build stops and the version that is already online keeps running.
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { eachSuffix, openLists, BIT } from '../src/lists.js';

const OUT = new URL('../src/generated/lists.bin', import.meta.url);
const META = new URL('../src/generated/lists.json', import.meta.url);
const MIRRORS = [
  'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/',
  'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/wildcard/',
  'https://gitlab.com/hagezi/mirror/-/raw/main/dns-blocklists/wildcard/',
];
// [file, list bit, the fewest names it can plausibly have]
const LISTS = [
  ['light', BIT.light, 40_000], ['pro', BIT.pro, 90_000], ['pro.plus', BIT.plus, 90_000],
  ['tif.medium', BIT.scam, 60_000], ['fake', BIT.scam, 2_000],
];

const fresh = async () => { try { return Date.now() - (await stat(OUT)).mtimeMs < 12 * 3600e3 && (await stat(META)).size > 0; } catch { return false; } };

async function download(file, least) {
  let why = '';
  for (const base of MIRRORS) for (let go = 0; go < 2; go++) {
    try {
      const r = await fetch(`${base}${file}-onlydomains.txt`, { signal: AbortSignal.timeout(90_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const text = await r.text();
      const names = text.split('\n').map((l) => l.trim().toLowerCase()).filter((l) => l && !l.startsWith('#') && l.includes('.'));
      if (names.length < least) throw new Error(`only ${names.length} names`);
      return { names, version: /^# Version: (.+)$/m.exec(text)?.[1] ?? '' };
    } catch (e) { why = `${base}: ${e.message}`; }
  }
  throw new Error(`Couldn't download the ${file} list (${why})`);
}

async function main() {
  if (!process.argv.includes('--force') && await fresh()) { console.log('Blocklists are less than 12 hours old, keeping them.'); return; }
  const got = await Promise.all(LISTS.map(([file, , least]) => download(file, least)));
  const all = new Map(); // name → list bits
  LISTS.forEach(([, bit], i) => { for (const n of got[i].names) all.set(n, (all.get(n) ?? 0) | bit); });

  const rows = [];
  for (const [name, bits] of all) {
    let a = 0, b = 0;
    eachSuffix(name, (x, y, at) => { if (at === 0) { a = x; b = y; } return false; });
    rows.push([a, b, bits]);
  }
  rows.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const kept = [];
  for (const r of rows) { const l = kept.at(-1); if (l && l[0] === r[0] && l[1] === r[1]) l[2] |= r[2]; else kept.push(r); }

  const n = kept.length, buf = new ArrayBuffer(12 + 65537 * 4 + n * 5);
  const built = Math.floor(Date.now() / 1000);
  new Uint32Array(buf, 0, 3).set([0x534e4450, n, built]);
  const start = new Uint32Array(buf, 12, 65537);
  let o = 12 + 65537 * 4;
  const mid = new Uint16Array(buf, o, n); o += n * 2;
  const lo = new Uint16Array(buf, o, n); o += n * 2;
  const bits = new Uint8Array(buf, o, n);
  kept.forEach(([a, b, c], i) => { mid[i] = a & 0xffff; lo[i] = b; bits[i] = c; start[(a >>> 16) + 1]++; });
  for (let i = 1; i <= 65536; i++) start[i] += start[i - 1];

  // check the finished table against the text it came from before anyone relies on it
  const lists = openLists(buf);
  let i = 0;
  for (const [name, b] of all) if (i++ % 97 === 0 && !lists.find(name, b)) throw new Error(`self-check failed on ${name}`);
  for (const name of ['apple.com', 'icloud.com', 'google.com', 'github.com', 'cloudflare.com', 'facebook.com']) if (lists.find(name, 7 | BIT.scam)) throw new Error(`${name} should never be on a list`);

  await mkdir(new URL('.', OUT), { recursive: true });
  await writeFile(OUT, new Uint8Array(buf));
  const counts = Object.fromEntries(LISTS.map(([f], k) => [f, got[k].names.length]));
  await writeFile(META, JSON.stringify({ built: built * 1000, version: got[1].version, names: n, counts }) + '\n');
  console.log(`Packed ${n.toLocaleString('en')} names into ${(buf.byteLength / 1048576).toFixed(1)} MB.`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
