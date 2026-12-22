// Lists the app's own files with a version, so phones update all of them together or not at all.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const skip = /^(files\.json|sw\.js|_headers|robots\.txt|.*\.txt)$/, keep = new Set(['data/companies.txt']);
const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
  .map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').replace(/\/+/g, '/').slice(root.replaceAll('\\', '/').length))
  .filter((f) => keep.has(f) || !skip.test(f)).sort();
const h = createHash('sha256');
for (const f of files) h.update(f).update(readFileSync(root + f));
const version = h.digest('hex').slice(0, 12);
writeFileSync(`${root}files.json`, JSON.stringify({ version, files: files.map((f) => (f === 'index.html' ? '/' : `/${f}`)) }));
console.log(`app ${version}, ${files.length} files`);
