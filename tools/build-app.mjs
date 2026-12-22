// Lists the app's own files with a fingerprint each, so phones update all of them together or not at all.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/', import.meta.url)).replaceAll('\\', '/');
const skip = /^(files\.json|sw\.js|_headers|.*\.txt)$/, keep = new Set(['data/companies.txt']);
const names = readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
  .map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').replace(/\/+/g, '/').slice(root.length))
  .filter((f) => keep.has(f) || !skip.test(f)).sort();
const print = (data) => createHash('sha256').update(data).digest('hex').slice(0, 16);
const files = Object.fromEntries(names.map((f) => [f === 'index.html' ? '/' : `/${f}`, print(readFileSync(root + f))]));
const version = print(JSON.stringify(files)).slice(0, 12);
writeFileSync(`${root}files.json`, JSON.stringify({ version, files }));
console.log(`app ${version}, ${names.length} files`);
