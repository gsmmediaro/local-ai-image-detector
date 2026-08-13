import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

async function walk(directory) {
  return (await readdir(directory, { withFileTypes: true })).flatMap((entry) => entry.isDirectory() ? [] : [join(directory, entry.name)]).concat(...await Promise.all((await readdir(directory, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => walk(join(directory, entry.name)))));
}
const root = resolve('dist');
const files = await walk(root);
const required = ['manifest.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_LICENSES/ONNX_RUNTIME_MIT.txt', 'THIRD_PARTY_LICENSES/SENTRY_MODEL_APACHE-2.0.txt', 'assets/background.js', 'assets/content.js', 'src/offscreen.html', 'src/popup.html', 'models/model-metadata.json'];
for (const requiredPath of required) if (!files.some((file) => file === join(root, requiredPath))) throw new Error(`Missing build artifact: ${requiredPath}`);
if (!files.some((file) => extname(file) === '.wasm')) throw new Error('Packaged ORT WASM is missing');
for (const file of files.filter((path) => ['.js', '.html'].includes(extname(path)))) {
  const text = await readFile(file, 'utf8');
  if (/\b(?:import|src\s*=)[^\n]{0,200}https?:\/\//i.test(text)) throw new Error(`Remote executable reference in ${file}`);
  if (/\beval\s*\(|new\s+Function\s*\(/.test(text)) throw new Error(`Forbidden dynamic code in ${file}`);
}
const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
if (manifest.manifest_version !== 3 || !manifest.content_security_policy?.extension_pages) throw new Error('Invalid MV3/CSP manifest');
for (const script of manifest.content_scripts?.flatMap((entry) => entry.js ?? []) ?? []) {
  const text = await readFile(join(root, script), 'utf8');
  if (/^\s*(?:import|export)\s/m.test(text)) throw new Error(`MV3 content script must be a classic script without ESM syntax: ${script}`);
}
const modelMetadata = JSON.parse(await readFile(join(root, 'models/model-metadata.json'), 'utf8'));
const modelPath = join(root, 'models', modelMetadata.filename);
if (!files.includes(modelPath)) throw new Error(`Packaged model declared by metadata is missing: ${modelMetadata.filename}`);
const model = await readFile(modelPath);
const modelHash = createHash('sha256').update(model).digest('hex');
if (model.byteLength !== modelMetadata.bytes || modelHash !== modelMetadata.sha256) throw new Error('Packaged model does not match metadata');
console.log(`Audited ${files.length} dist files: required assets and WASM present; no remote executable references or eval.`);
