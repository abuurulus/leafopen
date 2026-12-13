import { describe, expect, it } from 'vitest';
import { analyzePixels } from './quality';

/**
 * A textured, mid-tone green frame. The resolution thresholds only inspect the
 * original dimensions, so the analysis buffer can stay small and fast.
 */
function frame(originalWidth: number, originalHeight: number) {
  const width = 96;
  const height = 96;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const v = 70 + ((x * 7 + y * 13) % 120);
      rgba[i] = Math.round(v * 0.55);
      rgba[i + 1] = v;
      rgba[i + 2] = Math.round(v * 0.45);
      rgba[i + 3] = 255;
    }
  }
  return analyzePixels(rgba, width, height, originalWidth, originalHeight);
}

describe('resolution quality gate', () => {
  it('keeps a 224 px image (the model input size) as a warning, not unusable', () => {
    const report = frame(224, 224);
    const resolution = report.issues.filter((issue) => issue.code === 'low_resolution');
    expect(resolution).toHaveLength(1);
    expect(resolution[0].severity).toBe('warn');
    expect(report.level).toBe('warn');
  });

  it('blocks an image below 128 px on the short side', () => {
    const report = frame(127, 400);
    const resolution = report.issues.filter((issue) => issue.code === 'low_resolution');
    expect(resolution).toHaveLength(1);
    expect(resolution[0].severity).toBe('bad');
    expect(report.level).toBe('bad');
  });

  it('does not flag a normal phone capture', () => {
    const report = frame(1600, 1200);
    expect(report.issues.some((issue) => issue.code === 'low_resolution')).toBe(false);
  });
});
