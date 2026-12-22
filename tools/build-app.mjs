// Lists the app's own files with a fingerprint each, so phones update all of them together or not at all.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/', import.meta.url)).replaceAll('\\', '/');
const skip = /(^|\/)(files\.json|sw\.js|_headers|.*\.txt)$/, keep = new Set(['data/companies.txt']);
const print = (data) => createHash('sha256').update(data).digest('hex').slice(0, 16);
/** One list per app: Private DNS in the main folder, Send in its own. */
function build(name, folder, mine) {
  const names = readdirSync(root + folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
    .map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').replace(/\/+/g, '/').slice(root.length))
    .filter((f) => mine(f) && (keep.has(f) || !skip.test(f))).sort();
  const files = Object.fromEntries(names.map((f) => [f === `${folder}index.html` ? `/${folder}` : `/${f}`, print(readFileSync(root + f))]));
  const version = print(JSON.stringify(files)).slice(0, 12);
  writeFileSync(`${root}${folder}files.json`, JSON.stringify({ version, files }));
  console.log(`${name} ${version}, ${names.length} files`);
}
build('Private DNS', '', (f) => !f.startsWith('send/'));
build('Send', 'send/', (f) => !f.startsWith('send/lib/')); // the converter and the QR maker are fetched when they're needed
