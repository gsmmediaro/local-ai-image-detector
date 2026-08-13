export const MIN_IMAGE_SIDE = 96;
export const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 40_000_000;
export const ACQUISITION_TIMEOUT_MS = 15_000;

export interface ImageDimensions { naturalWidth: number; naturalHeight: number; renderedWidth: number; renderedHeight: number }

export function isCandidate(dimensions: ImageDimensions): boolean {
  return dimensions.naturalWidth >= MIN_IMAGE_SIDE && dimensions.naturalHeight >= MIN_IMAGE_SIDE &&
    dimensions.renderedWidth >= MIN_IMAGE_SIDE && dimensions.renderedHeight >= MIN_IMAGE_SIDE &&
    dimensions.naturalWidth * dimensions.naturalHeight <= MAX_IMAGE_PIXELS;
}

export function validateAcquisition(contentType: string | null, bytes: number): string | null {
  if (!contentType?.toLowerCase().split(';')[0]?.startsWith('image/')) return 'Response is not an image';
  if (bytes <= 0) return 'Image is empty';
  if (bytes > MAX_IMAGE_BYTES) return 'Image exceeds byte limit';
  return null;
}

export function stableImageKey(src: string, width: number, height: number): string {
  return `${src}\u0000${width}x${height}`;
}

export class BoundedQueue<T> {
  readonly items: T[] = [];
  constructor(readonly capacity: number) {}
  enqueue(value: T): boolean {
    if (this.items.length >= this.capacity) return false;
    this.items.push(value);
    return true;
  }
  dequeue(): T | undefined { return this.items.shift(); }
  get size(): number { return this.items.length; }
}
