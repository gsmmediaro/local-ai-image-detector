import { describe, expect, it } from 'vitest';
import { calibrate, DECISION_THRESHOLD, isAiGenerated, softmaxFake } from '../src/calibration';

describe('calibration and decision', () => {
  it('softmax treats class zero as fake', () => {
    expect(softmaxFake([2, 1])).toBeCloseTo(0.7310586);
    expect(softmaxFake([1, 2])).toBeCloseTo(0.2689414);
  });
  it('applies the documented operating-point offset', () => {
    const raw = 0.0001;
    expect(calibrate(raw)).toBeCloseTo(1 / (1 + Math.exp(-(Math.log(raw / (1 - raw)) + 10.02739302028289))));
  });
  it('decides AI exactly when calibratedScore >= 0.65', () => {
    expect(DECISION_THRESHOLD).toBe(0.65);
    expect(isAiGenerated(0.649999999)).toBe(false);
    expect(isAiGenerated(0.65)).toBe(true);
  });
});
