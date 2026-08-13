import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

const optional = process.argv.includes('--optional');
const metadata = JSON.parse(await readFile(resolve('public/models/model-metadata.json'), 'utf8'));
if (metadata.filename !== 'sentry-convnext-small.onnx') throw new Error('Model metadata filename is not the required packaged filename');
if (!Number.isSafeInteger(metadata.bytes) || metadata.bytes <= 0) throw new Error('Model metadata bytes is invalid');
const path = resolve('public/models', metadata.filename);
try {
  const info = await stat(path);
  if (!info.isFile() || info.size !== metadata.bytes) throw new Error(`Model size mismatch: expected ${metadata.bytes}, got ${info.size}`);
  const hash = createHash('sha256').update(await readFile(path)).digest('hex');
  if (!/^[a-f0-9]{64}$/.test(metadata.sha256) || hash !== metadata.sha256) throw new Error(`Model SHA-256 mismatch: got ${hash}`);
  console.log(`Verified model ${metadata.filename} (${info.size} bytes, sha256 ${hash})`);
} catch (error) {
  if (optional && error?.code === 'ENOENT') console.warn('MODEL ABSENT: build will succeed, but inference will report a model-missing state. Run npm run verify:model after conversion.');
  else throw error;
}
