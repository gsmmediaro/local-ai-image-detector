import { cp, mkdir, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const source = resolve('node_modules/onnxruntime-web/dist');
const target = resolve('dist/ort');
await mkdir(target, { recursive: true });
const required = [
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm'
];
const available = new Set(await readdir(source));
for (const name of required) if (!available.has(name)) throw new Error(`Missing ONNX Runtime asset: ${name}`);
await Promise.all(required.map((name) => cp(resolve(source, name), resolve(target, name))));
await mkdir(resolve('dist/THIRD_PARTY_LICENSES'), { recursive: true });
await Promise.all([
  cp(resolve('LICENSE'), resolve('dist/LICENSE')),
  cp(resolve('THIRD_PARTY_NOTICES.md'), resolve('dist/THIRD_PARTY_NOTICES.md')),
  cp(resolve('THIRD_PARTY_LICENSES/ONNX_RUNTIME_MIT.txt'), resolve('dist/THIRD_PARTY_LICENSES/ONNX_RUNTIME_MIT.txt')),
  cp(resolve('THIRD_PARTY_LICENSES/SENTRY_MODEL_APACHE-2.0.txt'), resolve('dist/THIRD_PARTY_LICENSES/SENTRY_MODEL_APACHE-2.0.txt')),
  cp(resolve('public/models/model-metadata.json'), resolve('dist/models/model-metadata.json'))
]);
console.log(`Packaged ${required.length} ONNX Runtime WASM assets plus license/notices.`);
