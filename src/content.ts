import type { AnalysisResult } from './types';

// Manifest V3 content scripts are classic scripts, not ES modules. Keep this
// small browser-facing policy local so the production bundle has no imports.
const MIN_IMAGE_SIDE = 96;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 40_000_000;

function isCandidate(dimensions: { naturalWidth: number; naturalHeight: number; renderedWidth: number; renderedHeight: number }): boolean {
  return dimensions.naturalWidth >= MIN_IMAGE_SIDE && dimensions.naturalHeight >= MIN_IMAGE_SIDE &&
    dimensions.renderedWidth >= MIN_IMAGE_SIDE && dimensions.renderedHeight >= MIN_IMAGE_SIDE &&
    dimensions.naturalWidth * dimensions.naturalHeight <= MAX_IMAGE_PIXELS;
}

function stableImageKey(src: string, width: number, height: number): string {
  return `${src}\u0000${width}x${height}`;
}

class BoundedQueue<T> {
  private readonly items: T[] = [];
  constructor(private readonly capacity: number) {}
  enqueue(value: T): boolean {
    if (this.items.length >= this.capacity) return false;
    this.items.push(value);
    return true;
  }
  dequeue(): T | undefined { return this.items.shift(); }
}

const queue = new BoundedQueue<HTMLImageElement>(64);
const observed = new WeakSet<HTMLImageElement>();
const loadHandlers = new WeakMap<HTMLImageElement, () => void>();
const completedKeys = new WeakMap<HTMLImageElement, string>();
const badges = new WeakMap<HTMLImageElement, HTMLElement>();
const pendingImages = new Set<HTMLImageElement>();
let processing = false;
let paused = false;

const intersection = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (entry.isIntersecting && entry.target instanceof HTMLImageElement) consider(entry.target);
  }
}, { rootMargin: '100px', threshold: 0.01 });

function watch(image: HTMLImageElement): void {
  if (observed.has(image)) return;
  observed.add(image);
  intersection.observe(image);
  const onLoad = () => consider(image);
  loadHandlers.set(image, onLoad);
  image.addEventListener('load', onLoad);
}

function consider(image: HTMLImageElement): void {
  if (paused || !image.isConnected || !image.complete || !image.currentSrc) return;
  const rect = image.getBoundingClientRect();
  if (!isCandidate({ naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight, renderedWidth: rect.width, renderedHeight: rect.height })) return;
  const key = stableImageKey(image.currentSrc, image.naturalWidth, image.naturalHeight);
  if (completedKeys.get(image) === key || pendingImages.has(image)) return;
  pendingImages.add(image);
  if (!queue.enqueue(image)) {
    pendingImages.delete(image);
    annotate(image, { state: 'error', message: 'Detector queue is full' });
    return;
  }
  void drain();
}

async function dataSource(image: HTMLImageElement): Promise<{ kind: 'url'; url: string } | { kind: 'data'; dataUrl: string }> {
  const url = new URL(image.currentSrc, location.href);
  if (url.protocol === 'http:' || url.protocol === 'https:') return { kind: 'url', url: url.href };
  if (url.protocol !== 'data:' && url.protocol !== 'blob:') throw new Error('Unsupported image URL scheme');
  if (url.protocol === 'data:') {
    if (url.href.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 1024) throw new Error('Data image exceeds byte limit');
    return { kind: 'data', dataUrl: url.href };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error('Could not read blob image');
    const mime = response.headers.get('content-type')?.split(';')[0] ?? '';
    if (!mime.startsWith('image/')) throw new Error('Blob is not an image');
    const declared = Number(response.headers.get('content-length') ?? '0');
    if (declared > MAX_IMAGE_BYTES) throw new Error('Blob image exceeds byte limit');
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Blob image body is unavailable');
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_IMAGE_BYTES) { await reader.cancel(); throw new Error('Blob image exceeds byte limit'); }
      chunks.push(value);
    }
    const blob = new Blob(chunks, { type: mime });
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const fileReader = new FileReader();
      fileReader.onerror = () => reject(new Error('Could not read blob image'));
      fileReader.onload = () => resolve(String(fileReader.result));
      fileReader.readAsDataURL(blob);
    });
    return { kind: 'data', dataUrl };
  } finally { clearTimeout(timer); }
}

async function drain(): Promise<void> {
  if (processing) return;
  processing = true;
  try {
    for (let image = queue.dequeue(); image; image = queue.dequeue()) {
      const key = stableImageKey(image.currentSrc, image.naturalWidth, image.naturalHeight);
      let analyzed = false;
      try {
        if (paused || !image.isConnected) continue;
        const source = await dataSource(image);
        const result = await chrome.runtime.sendMessage({ type: 'analyze', source }) as AnalysisResult;
        const currentKey = stableImageKey(image.currentSrc, image.naturalWidth, image.naturalHeight);
        if (paused || !image.isConnected || currentKey !== key) continue;
        annotate(image, result ?? { state: 'error', message: 'No detector response' });
        analyzed = true;
      } catch (error) {
        const currentKey = stableImageKey(image.currentSrc, image.naturalWidth, image.naturalHeight);
        if (!paused && image.isConnected && currentKey === key) {
          annotate(image, { state: 'error', message: error instanceof Error ? error.message : 'Analysis failed' });
          analyzed = true;
        }
      } finally {
        if (analyzed) completedKeys.set(image, key);
        pendingImages.delete(image);
        if (!paused && image.isConnected && stableImageKey(image.currentSrc, image.naturalWidth, image.naturalHeight) !== key) consider(image);
      }
    }
  } finally { processing = false; }
}

function annotate(image: HTMLImageElement, result: AnalysisResult): void {
  let badge = badges.get(image);
  if (!badge) {
    badge = document.createElement('span');
    badge.dataset.localAiDetectorBadge = 'true';
    Object.assign(badge.style, {
      position: 'absolute', zIndex: '2147483646', padding: '3px 6px', borderRadius: '4px',
      color: '#fff', font: '600 11px/1.25 system-ui,sans-serif', pointerEvents: 'none',
      boxShadow: '0 1px 4px #0008', maxWidth: '180px'
    });
    badge.setAttribute('role', 'status');
    document.documentElement.append(badge);
    badges.set(image, badge);
  }
  const percent = result.score === undefined ? '' : ` ${(result.score * 100).toFixed(1)}%`;
  const label = result.state === 'ai' ? `AI-generated${percent}` : result.state === 'real' ? `Likely real${percent}` : result.state === 'uncertain' ? `Uncertain${percent}` : `${result.state === 'unsupported' ? 'Unsupported' : 'Error'}: ${result.message ?? 'analysis unavailable'}`;
  badge.textContent = label;
  badge.setAttribute('aria-label', `Local AI image detector: ${label}. Operating-point score; not proof of origin.`);
  badge.title = `${label}. This score is not proof or a calibrated posterior.`;
  badge.style.background = result.state === 'ai' ? '#a21caf' : result.state === 'real' ? '#166534' : '#92400e';
  positionBadge(image, badge);
}

function positionBadge(image: HTMLImageElement, badge: HTMLElement): void {
  const rect = image.getBoundingClientRect();
  badge.style.left = `${Math.max(0, window.scrollX + rect.left + 4)}px`;
  badge.style.top = `${Math.max(0, window.scrollY + rect.top + 4)}px`;
  badge.hidden = !image.isConnected || rect.width === 0 || rect.height === 0;
}

function reposition(): void {
  document.querySelectorAll<HTMLImageElement>('img').forEach((image) => {
    const badge = badges.get(image);
    if (badge) positionBadge(image, badge);
  });
}

function removeBadge(image: HTMLImageElement): void {
  badges.get(image)?.remove();
  badges.delete(image);
  pendingImages.delete(image);
  intersection.unobserve(image);
  const onLoad = loadHandlers.get(image);
  if (onLoad) image.removeEventListener('load', onLoad);
  loadHandlers.delete(image);
  observed.delete(image);
}

const mutations = new MutationObserver((records) => {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node instanceof HTMLImageElement) watch(node);
      else if (node instanceof HTMLElement) node.querySelectorAll('img').forEach(watch);
    }
    for (const node of record.removedNodes) {
      if (node instanceof HTMLImageElement) removeBadge(node);
      else if (node instanceof HTMLElement) node.querySelectorAll('img').forEach(removeBadge);
    }
  }
});

async function start(): Promise<void> {
  const state = await chrome.runtime.sendMessage({ type: 'site-state', origin: location.origin });
  paused = state.paused;
  document.querySelectorAll('img').forEach(watch);
  mutations.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('scroll', reposition, { passive: true });
  window.addEventListener('resize', reposition, { passive: true });
  chrome.storage.onChanged.addListener((changes, area) => {
    const change = changes[`paused:${location.origin}`];
    if (area !== 'local' || !change) return;
    paused = change.newValue === true;
    if (!paused) document.querySelectorAll('img').forEach(consider);
  });
}

void start();
