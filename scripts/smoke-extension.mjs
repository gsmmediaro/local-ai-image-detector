import { chromium } from 'playwright-core';
import http from 'node:http';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const extensionPath = resolve('dist');
const fixturePath = resolve('fixtures/smoke-gradient.png');
const chromeCandidates = [
  process.env.CHROME_PATH,
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);
const executablePath = chromeCandidates.find((candidate) => existsSync(candidate));
if (!executablePath) throw new Error('Chrome not found. Set CHROME_PATH to a Chrome/Chromium executable.');
if (!existsSync(join(extensionPath, 'manifest.json'))) throw new Error('Build dist/ before running the extension smoke test.');

const image = await readFile(fixturePath);
const dataUrl = `data:image/png;base64,${image.toString('base64')}`;
const html = `<!doctype html><html><head><meta charset="utf-8"><style>img{display:block;width:160px;height:160px;margin:20px}</style></head><body><img id="initial" src="${dataUrl}"><script>setTimeout(()=>{const image=document.createElement('img');image.id='dynamic';image.src='${dataUrl}';document.body.append(image)},100)</script></body></html>`;
const server = http.createServer((request, response) => {
  if (request.url === '/') { response.setHeader('content-type', 'text/html'); response.end(html); return; }
  if (request.url?.startsWith('/smoke.png')) { response.setHeader('content-type', 'image/png'); response.end(image); return; }
  response.statusCode = 404; response.end();
});
await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
const address = server.address();
const port = typeof address === 'object' && address ? address.port : 0;
const profile = await mkdtemp(join(tmpdir(), 'local-ai-detector-chrome-'));
let context;
try {
  const args = [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`];
  if (process.env.EXTRA_CHROME_ARGS) args.push(...JSON.parse(process.env.EXTRA_CHROME_ARGS));
  context = await chromium.launchPersistentContext(profile, {
    executablePath,
    headless: true,
    args
  });
  let workers = context.serviceWorkers();
  if (!workers.length) workers = [await context.waitForEvent('serviceworker', { timeout: 30_000 })];
  const extensionId = new URL(workers[0].url()).host;
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelectorAll('[data-local-ai-detector-badge]').length === 2, undefined, { timeout: 180_000 });
  const badges = await page.locator('[data-local-ai-detector-badge]').allTextContents();
  if (badges.some((text) => text.startsWith('Error:'))) throw new Error(`Inference badge reported an error: ${badges.join(' | ')}`);
  const percentages = badges.map((text) => Number(/([0-9.]+)%/.exec(text)?.[1]));
  if (badges.some((text) => !text.startsWith('Likely real')) || percentages.some((value) => value < 18 || value > 28)) {
    throw new Error(`Golden preprocessing/runtime score drift: ${badges.join(' | ')} (expected likely-real, 18–28%)`);
  }
  if (pageErrors.length) throw new Error(`Page errors: ${pageErrors.join(' | ')}`);

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/src/popup.html`);
  await popup.waitForFunction(() => document.body.innerText.includes('Model: ready'), undefined, { timeout: 30_000 });
  const popupText = await popup.locator('body').innerText();
  if (!popupText.includes('Backend: wasm')) throw new Error(`Popup did not report the validated WASM backend: ${popupText}`);
  if (process.env.EXPECT_BACKEND && !popupText.includes(`Backend: ${process.env.EXPECT_BACKEND}`)) throw new Error(`Expected ${process.env.EXPECT_BACKEND} backend: ${popupText}`);
  console.log(JSON.stringify({ extensionId, badges, popup: popupText.replaceAll('\n', ' · ') }, null, 2));
} finally {
  if (context) await context.close();
  server.close();
  await rm(profile, { recursive: true, force: true });
}
