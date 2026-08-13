import { describe, expect, it } from 'vitest';
import { BoundedQueue, isCandidate, MAX_IMAGE_BYTES, stableImageKey, validateAcquisition } from '../src/policy';

describe('candidate, queue, and deduplication policy', () => {
  it('requires minimum natural and rendered dimensions', () => {
    expect(isCandidate({ naturalWidth: 224, naturalHeight: 224, renderedWidth: 100, renderedHeight: 100 })).toBe(true);
    expect(isCandidate({ naturalWidth: 224, naturalHeight: 224, renderedWidth: 95, renderedHeight: 100 })).toBe(false);
  });
  it('bounds queue growth', () => {
    const queue = new BoundedQueue<number>(2);
    expect(queue.enqueue(1)).toBe(true); expect(queue.enqueue(2)).toBe(true); expect(queue.enqueue(3)).toBe(false);
    expect(queue.dequeue()).toBe(1); expect(queue.size).toBe(1);
  });
  it('uses source and dimensions as stable key', () => {
    expect(stableImageKey('https://x/a.jpg', 100, 200)).toBe(stableImageKey('https://x/a.jpg', 100, 200));
    expect(stableImageKey('https://x/a.jpg', 100, 200)).not.toBe(stableImageKey('https://x/a.jpg', 200, 200));
  });
});

describe('acquisition validation', () => {
  it('accepts bounded images and rejects type, empty, and oversized responses', () => {
    expect(validateAcquisition('image/jpeg; charset=binary', 100)).toBeNull();
    expect(validateAcquisition('text/html', 100)).toMatch(/not an image/);
    expect(validateAcquisition('image/png', 0)).toMatch(/empty/);
    expect(validateAcquisition('image/png', MAX_IMAGE_BYTES + 1)).toMatch(/byte limit/);
  });
});
