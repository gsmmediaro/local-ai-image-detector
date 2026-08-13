import { ACQUISITION_TIMEOUT_MS, MAX_IMAGE_BYTES, validateAcquisition } from './policy';
import type { AnalysisResult, ExtensionMessage, Status } from './types';

let creating: Promise<void> | null = null;
let status: Status = { model: 'unknown', backend: 'unknown', offline: true };

async function ensureOffscreen(): Promise<void> {
  if (await chrome.offscreen.hasDocument()) return;
  creating ??= chrome.offscreen.createDocument({
    url: 'src/offscreen.html',
    reasons: [chrome.offscreen.Reason.WORKERS],
    justification: 'Run packaged ONNX model locally without page access.'
  }).finally(() => { creating = null; });
  await creating;
}

function decodeDataUrl(dataUrl: string): { bytes: Uint8Array; mime: string } {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=]+)$/i.exec(dataUrl);
  if (!match) throw new Error('Unsupported data image encoding');
  const binary = atob(match[2]!);
  if (binary.length > MAX_IMAGE_BYTES) throw new Error('Image exceeds byte limit');
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return { bytes, mime: match[1]! };
}

async function readBoundedBody(response: Response): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array(await response.arrayBuffer());
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_IMAGE_BYTES) { await reader.cancel(); throw new Error('Image exceeds byte limit'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

function assertPublicImageUrl(url: URL): void {
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Unsupported image URL scheme');
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) throw new Error('Private-network image targets are not analyzed');
  if (hostname === '::' || hostname === '::1' || hostname.startsWith('fe8') || hostname.startsWith('fe9') || hostname.startsWith('fea') || hostname.startsWith('feb') || hostname.startsWith('fc') || hostname.startsWith('fd') || hostname.startsWith('::ffff:')) throw new Error('Private-network image targets are not analyzed');
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname)?.slice(1).map(Number);
  if (ipv4 && (ipv4.some((part) => part > 255) || ipv4[0] === 0 || ipv4[0] === 10 || ipv4[0] === 127 || (ipv4[0] === 169 && ipv4[1] === 254) || (ipv4[0] === 172 && ipv4[1]! >= 16 && ipv4[1]! <= 31) || (ipv4[0] === 192 && ipv4[1] === 168))) throw new Error('Private-network image targets are not analyzed');
}

async function fetchImage(initialUrl: string): Promise<{ bytes: Uint8Array; mime: string }> {
  let url = new URL(initialUrl);
  assertPublicImageUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ACQUISITION_TIMEOUT_MS);
  try {
    for (let redirects = 0; redirects <= 3; redirects += 1) {
      const response = await fetch(url, { redirect: 'manual', signal: controller.signal, credentials: 'omit' });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || redirects === 3) throw new Error('Image redirect limit exceeded');
        url = new URL(location, url);
        assertPublicImageUrl(url);
        continue;
      }
      if (!response.ok) throw new Error(`Image request failed (${response.status})`);
      const mime = response.headers.get('content-type');
      const declared = Number(response.headers.get('content-length') ?? '0');
      if (declared > MAX_IMAGE_BYTES) throw new Error('Image exceeds byte limit');
      const bytes = await readBoundedBody(response);
      const invalid = validateAcquisition(mime, bytes.byteLength);
      if (invalid) throw new Error(invalid);
      return { bytes, mime: mime!.split(';')[0]! };
    }
    throw new Error('Image redirect limit exceeded');
  } finally { clearTimeout(timer); }
}

async function currentStatus(): Promise<Status> {
  if (status.model === 'unknown') {
    await ensureOffscreen();
    for (let attempt = 0; attempt < 20 && status.model === 'unknown'; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  return status;
}

async function analyze(message: Extract<ExtensionMessage, { type: 'analyze' }>): Promise<AnalysisResult> {
  try {
    const acquired = message.source.kind === 'url' ? await fetchImage(message.source.url) : decodeDataUrl(message.source.dataUrl);
    await ensureOffscreen();
    const result = await chrome.runtime.sendMessage({ type: 'infer', bytes: Array.from(acquired.bytes), mime: acquired.mime });
    if (!result) throw new Error('Inference document did not respond');
    return result as AnalysisResult;
  } catch (error) {
    return { state: 'error', message: error instanceof Error ? error.message : 'Image analysis failed' };
  }
}

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  if (message.type === 'infer') return false;
  if (message.type === 'model-status') { status = message.status; sendResponse({ ok: true }); return false; }
  if (message.type === 'analyze') { void analyze(message).then(sendResponse); return true; }
  if (message.type === 'status') { void currentStatus().then(sendResponse); return true; }
  if (message.type === 'pause') { void chrome.storage.local.set({ [`paused:${message.origin}`]: message.paused }).then(() => sendResponse({ ok: true })); return true; }
  if (message.type === 'site-state') { void chrome.storage.local.get(`paused:${message.origin}`).then((value) => sendResponse({ paused: value[`paused:${message.origin}`] === true })); return true; }
  return false;
});
