/**
 * Public-validation operating-point transformation. This score is useful for
 * the fixed decision rule below, but is not proof of origin or a perfectly
 * calibrated posterior probability.
 */
export const DECISION_THRESHOLD = 0.65;
export const CALIBRATION_OFFSET = 10.02739302028289;

export function sigmoid(value: number): number {
  if (value >= 0) return 1 / (1 + Math.exp(-value));
  const exponential = Math.exp(value);
  return exponential / (1 + exponential);
}

export function calibrate(rawFakeProbability: number): number {
  const bounded = Math.min(1 - Number.EPSILON, Math.max(Number.EPSILON, rawFakeProbability));
  return sigmoid(Math.log(bounded / (1 - bounded)) + CALIBRATION_OFFSET);
}

export function isAiGenerated(calibratedScore: number): boolean {
  return calibratedScore >= DECISION_THRESHOLD;
}

export function softmaxFake(logits: readonly number[]): number {
  if (logits.length !== 2) throw new Error('Expected exactly two logits');
  const max = Math.max(logits[0]!, logits[1]!);
  const fake = Math.exp(logits[0]! - max);
  const real = Math.exp(logits[1]! - max);
  return fake / (fake + real);
}
