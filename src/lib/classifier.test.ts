import { describe, expect, it } from 'vitest';
import { predictionFromLogits, softmax } from './classifier';
import { DEFAULT_SETTINGS } from '../types';
import { QUALITY_GOOD, TEST_SETTINGS } from '../test/fixtures';

/** 17-class rice model output; index 8 = Leaf Blast, 1 = Bacterial Streak (beta). */
function logits(entries: Record<number, number>): number[] {
  const out = new Array<number>(17).fill(0);
  for (const [index, value] of Object.entries(entries)) out[Number(index)] = value;
  return out;
}

describe('softmax', () => {
  it('returns a normalised distribution', () => {
    const probabilities = softmax([1, 2, 3]);
    expect(probabilities.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 10);
    expect(probabilities[2]).toBeGreaterThan(probabilities[1]);
  });

  it('returns an empty array for empty logits', () => {
    expect(softmax([])).toEqual([]);
  });

  it('is numerically stable for large logits', () => {
    const probabilities = softmax([1000, 1001]);
    expect(probabilities.every(Number.isFinite)).toBe(true);
    expect(probabilities.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 10);
  });
});

describe('predictionFromLogits', () => {
  const options = {
    cropId: 'rice',
    quality: QUALITY_GOOD,
    backend: 'wasm',
    latencyMs: 84,
    usedFocusCrop: true,
    settings: TEST_SETTINGS,
  };

  it('promotes a confident, well-separated verified class', () => {
    const result = predictionFromLogits({ ...options, logits: logits({ 8: 8 }) });
    expect(result?.label).toBe('Leaf Blast');
    expect(result?.status).toBe('verified');
    expect(result?.confidence).toBeGreaterThan(0.99);
    expect(result?.margin).toBeGreaterThan(0.9);
    expect(result?.reasons).toEqual([]);
  });

  it('keeps the measured gate for a beta class', () => {
    const result = predictionFromLogits({ ...options, logits: logits({ 1: 8 }) });
    expect(result?.label).toBe('Bacterial Leaf Streak');
    expect(result?.support).toBe('beta');
    expect(result?.status).toBe('beta');
    expect(result?.reasons.join(' ')).toMatch(/limited held-out validation/);
  });

  it('sends low-confidence output to review instead of guessing', () => {
    const result = predictionFromLogits({ ...options, logits: logits({ 8: 0.2 }) });
    expect(result?.status).toBe('review');
    expect(result?.reasons.join(' ')).toMatch(/below the 60% threshold/);
  });

  it('sends close calls to review instead of squeezing them into a folder', () => {
    const result = predictionFromLogits({
      ...options,
      logits: logits({ 8: 3, 3: 2.9 }),
      settings: { ...DEFAULT_SETTINGS, confidenceThreshold: 0.3 },
    });
    expect(result?.confidence).toBeGreaterThan(0.3);
    expect(result?.status).toBe('review');
    expect(result?.reasons.join(' ')).toMatch(/only .* points apart/);
  });

  it('never certifies an unusable image even with confident logits', () => {
    const result = predictionFromLogits({
      ...options,
      logits: logits({ 8: 8 }),
      quality: { ...QUALITY_GOOD, level: 'bad', issues: [] },
    });
    expect(result?.status).toBe('review');
    expect(result?.reasons.join(' ')).toMatch(/quality/);
  });

  it('adds a quality warning without changing a verified status', () => {
    const result = predictionFromLogits({
      ...options,
      logits: logits({ 8: 8 }),
      quality: { ...QUALITY_GOOD, level: 'warn' },
    });
    expect(result?.status).toBe('verified');
    expect(result?.reasons.join(' ')).toMatch(/quality warning/);
  });

  it('returns undefined for crops without a live model', () => {
    const result = predictionFromLogits({ ...options, cropId: 'tomato', logits: logits({ 8: 8 }) });
    expect(result).toBeUndefined();
  });
});
