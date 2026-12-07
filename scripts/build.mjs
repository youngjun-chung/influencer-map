import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const [source, snapshot, html, css, app] = await Promise.all([
  readFile(resolve(root, 'worker/main.js'), 'utf8'),
  readFile(resolve(root, 'data/snapshot.json'), 'utf8'),
  readFile(resolve(root, 'web/index.html'), 'utf8'),
  readFile(resolve(root, 'web/app.css'), 'utf8'),
  readFile(resolve(root, 'web/app.js'), 'utf8'),
]);
const parsed = JSON.parse(snapshot);
if (!Array.isArray(parsed.rows)) throw new Error('snapshot.rows must be an array');
let output = source;
for (const [marker, value] of [
  ['__SNAPSHOT_JSON__', parsed],
  ['__HTML_JSON__', html],
  ['__CSS_JSON__', css],
  ['__APP_JSON__', app],
]) {
  if (!output.includes(marker)) throw new Error('Missing marker ' + marker);
  output = output.replace(marker, JSON.stringify(value));
}
const target = resolve(root, 'dist/server/index.js');
await mkdir(resolve(root, 'dist/server'), { recursive: true });
await writeFile(target, output, 'utf8');
console.log(`Built ${target} with ${parsed.rows.length} fallback rows`);
