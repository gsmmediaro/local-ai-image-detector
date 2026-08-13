import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import yazl from 'yazl';

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name)]));
  return nested.flat().sort();
}
const dist = resolve('dist');
const release = resolve('release');
await rm(release, { recursive: true, force: true });
await mkdir(release, { recursive: true });
const files = await walk(dist);
const hashes = [];
const zip = new yazl.ZipFile();
for (const file of files) {
  const data = await readFile(file);
  const name = relative(dist, file).replaceAll('\\', '/');
  hashes.push(`${createHash('sha256').update(data).digest('hex')}  ${name}`);
  zip.addBuffer(data, name, { mtime: new Date('2000-01-01T00:00:00Z'), mode: 0o100644, compress: true });
}
zip.end();
const chunks = [];
for await (const chunk of zip.outputStream) chunks.push(chunk);
const archive = Buffer.concat(chunks);
const zipPath = join(release, 'local-ai-image-detector.zip');
await writeFile(zipPath, archive);
await writeFile(join(release, 'SHA256SUMS.txt'), `${hashes.join('\n')}\n${createHash('sha256').update(archive).digest('hex')}  local-ai-image-detector.zip\n`);
console.log(`Created deterministic release archive (${archive.length} bytes).`);
