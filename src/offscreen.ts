import * as ort from 'onnxruntime-web/wasm';
import { calibrate, isAiGenerated, softmaxFake } from './calibration';
import { MAX_IMAGE_PIXELS } from './policy';
import type { AnalysisResult, ExtensionMessage, Status } from './types';

const MODEL_URL = chrome.runtime.getURL('models/sentry-convnext-small.onnx');
ort.env.wasm.wasmPaths = chrome.runtime.getURL('ort/');
ort.env.wasm.numThreads = 1;

let sessionPromise: Promise<{ session: ort.InferenceSession; backend: 'wasm' }> | null = null;

function report(status: Status): void {
  void chrome.runtime.sendMessage({ type: 'model-status', status } satisfies ExtensionMessage).catch(() => undefined);
}

async function createSession(): Promise<{ session: ort.InferenceSession; backend: 'wasm' }> {
  report({ model: 'loading', backend: 'unknown', offline: true });
  try {
    // The deployed graph is intentionally pinned to WASM. Browser validation
    // found material WebGPU/CPU score drift for this ConvNeXt graph, while WASM
    // tracked CPU ONNX Runtime. Accuracy takes priority over an unsafe speedup.
    const created = { session: await ort.InferenceSession.create(MODEL_URL, { executionProviders: ['wasm'] }), backend: 'wasm' as const };
    report({ model: 'ready', backend: 'wasm', offline: true, message: 'Using packaged WASM; WebGPU is disabled after numerical-parity validation.' });
    return created;
  } catch (wasmError) {
    const missing = await fetch(MODEL_URL).then((response) => response.status === 404).catch(() => false);
    const wasmMessage = wasmError instanceof Error ? wasmError.message : String(wasmError);
    const message = missing ? 'Packaged model is missing. Install the verified ONNX model and rebuild.' : `WASM model initialization failed: ${wasmMessage}`;
    report({ model: missing ? 'missing' : 'error', backend: 'unknown', offline: true, message });
    throw new Error(message);
  }
}

function getSession() {
  sessionPromise ??= createSession().catch((error) => { sessionPromise = null; throw error; });
  return sessionPromise;
}

async function initializeStatus(): Promise<void> {
  const response = await fetch(MODEL_URL, { method: 'HEAD' });
  if (!response.ok) {
    report({ model: response.status === 404 ? 'missing' : 'error', backend: 'unknown', offline: true, message: response.status === 404 ? 'Packaged model is missing. Install the verified ONNX model and rebuild.' : `Packaged model check failed (${response.status}).` });
  } else {
    report({ model: 'loading', backend: 'unknown', offline: true, message: 'Packaged model found; backend initializes on first analysis.' });
  }
}

void initializeStatus().catch(() => report({ model: 'error', backend: 'unknown', offline: true, message: 'Packaged model check failed.' }));

async function preprocess(bytes: Uint8Array, mime: string): Promise<Float32Array> {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
  try {
    if (bitmap.width * bitmap.height > MAX_IMAGE_PIXELS) throw new Error('Decoded image exceeds pixel limit');
    const scale = 256 / Math.min(bitmap.width, bitmap.height);
    const resizedWidth = Math.round(bitmap.width * scale);
    const resizedHeight = Math.round(bitmap.height * scale);
    if (resizedWidth * resizedHeight > MAX_IMAGE_PIXELS) throw new Error('Resized image exceeds pixel limit');
    const resized = new OffscreenCanvas(resizedWidth, resizedHeight);
    const resizeContext = resized.getContext('2d', { alpha: false });
    if (!resizeContext) throw new Error('Image canvas unavailable');
    resizeContext.imageSmoothingEnabled = true;
    resizeContext.imageSmoothingQuality = 'high';
    resizeContext.drawImage(bitmap, 0, 0, resizedWidth, resizedHeight);
    const crop = new OffscreenCanvas(224, 224);
    const cropContext = crop.getContext('2d', { alpha: false, willReadFrequently: true });
    if (!cropContext) throw new Error('Image crop canvas unavailable');
    cropContext.drawImage(resized, Math.floor((resizedWidth - 224) / 2), Math.floor((resizedHeight - 224) / 2), 224, 224, 0, 0, 224, 224);
    const rgba = cropContext.getImageData(0, 0, 224, 224).data;
    const output = new Float32Array(3 * 224 * 224);
    const mean = [123.675 / 255, 116.28 / 255, 103.53 / 255];
    const std = [58.395 / 255, 57.12 / 255, 57.375 / 255];
    const plane = 224 * 224;
    for (let pixel = 0; pixel < plane; pixel += 1) {
      output[pixel] = (rgba[pixel * 4]! / 255 - mean[0]!) / std[0]!;
      output[plane + pixel] = (rgba[pixel * 4 + 1]! / 255 - mean[1]!) / std[1]!;
      output[plane * 2 + pixel] = (rgba[pixel * 4 + 2]! / 255 - mean[2]!) / std[2]!;
    }
    return output;
  } finally { bitmap.close(); }
}

async function infer(message: Extract<ExtensionMessage, { type: 'infer' }>): Promise<AnalysisResult> {
  try {
    const { session, backend } = await getSession();
    const input = await preprocess(Uint8Array.from(message.bytes), message.mime);
    const inputName = session.inputNames[0];
    if (!inputName) throw new Error('Model has no input');
    const outputs = await session.run({ [inputName]: new ort.Tensor('float32', input, [1, 3, 224, 224]) });
    const outputName = session.outputNames[0];
    const values = outputName ? outputs[outputName]?.data : undefined;
    if (!values || values.length !== 2) throw new Error('Model must output two logits (fake, real)');
    const rawProbability = softmaxFake([Number(values[0]), Number(values[1])]);
    const score = calibrate(rawProbability);
    return { state: isAiGenerated(score) ? 'ai' : 'real', score, rawProbability, backend };
  } catch (error) {
    return { state: 'error', message: error instanceof Error ? error.message : 'Inference failed' };
  }
}

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  if (message.type !== 'infer') return false;
  void infer(message).then(sendResponse);
  return true;
});
