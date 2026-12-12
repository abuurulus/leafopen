import { describe, expect, it } from 'vitest';
import { buildJournalFlags, journalReady, journalScore } from './journal';
import type { JournalInput } from './journal';
import { QUALITY_GOOD, flag, prediction, sample } from '../test/fixtures';

function input(overrides: Partial<JournalInput> = {}): JournalInput {
  return {
    quality: { ...QUALITY_GOOD },
    prediction: prediction(),
    mime: 'image/jpeg',
    size: 420_000,
    width: 1280,
    height: 720,
    duplicateExact: false,
    duplicateSimilar: false,
    excluded: false,
    reviewed: false,
    ...overrides,
  };
}

describe('buildJournalFlags', () => {
  it('maps a bad quality issue to a blocking flag', () => {
    const flags = buildJournalFlags(
      input({
        quality: {
          ...QUALITY_GOOD,
          level: 'bad',
          issues: [
            { code: 'blur', label: 'Too soft', severity: 'bad', detail: 'Blur score 4' },
          ],
        },
      }),
    );
    expect(flags).toContainEqual(
      expect.objectContaining({ code: 'blur', label: 'Too soft', severity: 'block' }),
    );
  });

  it('maps a warning quality issue to a warning flag', () => {
    const flags = buildJournalFlags(
      input({
        quality: {
          ...QUALITY_GOOD,
          level: 'warn',
          issues: [
            { code: 'glare', label: 'Glare', severity: 'warn', detail: 'Highlight 9%' },
          ],
        },
      }),
    );
    expect(flags).toContainEqual(expect.objectContaining({ code: 'glare', severity: 'warn' }));
  });

  it('blocks exact duplicates but keeps the image counted', () => {
    const flags = buildJournalFlags(input({ duplicateExact: true }));
    const duplicate = flags.find((f) => f.code === 'duplicate_exact');
    expect(duplicate?.severity).toBe('block');
    expect(duplicate?.detail).toMatch(/still counted/);
  });

  it('uses an advisory flag for visually similar photos', () => {
    const flags = buildJournalFlags(input({ duplicateSimilar: true }));
    expect(flags).toContainEqual(
      expect.objectContaining({ code: 'duplicate_similar', severity: 'info' }),
    );
    expect(flags.some((f) => f.code === 'duplicate_exact')).toBe(false);
  });

  it('flags review and beta predictions without blocking the file', () => {
    const review = buildJournalFlags(input({ prediction: prediction({ status: 'review' }) }));
    expect(review).toContainEqual(expect.objectContaining({ code: 'needs_review', severity: 'warn' }));
    const beta = buildJournalFlags(
      input({ prediction: prediction({ status: 'beta', support: 'beta' }) }),
    );
    expect(beta).toContainEqual(expect.objectContaining({ code: 'beta_class', severity: 'info' }));
  });

  it('drops model-review flags once a human has reviewed the label', () => {
    const flags = buildJournalFlags(
      input({ prediction: prediction({ status: 'review' }), reviewed: true }),
    );
    expect(flags.some((f) => f.code === 'needs_review')).toBe(false);
  });

  it('detects editing software in EXIF', () => {
    const flags = buildJournalFlags(input({ exifSoftware: 'Adobe Photoshop 26.0' }));
    expect(flags).toContainEqual(
      expect.objectContaining({ code: 'edited_metadata', severity: 'warn' }),
    );
  });

  it('notes large PNGs without camera metadata as a possible screenshot', () => {
    const flags = buildJournalFlags(
      input({ mime: 'image/png', exifMake: undefined, prediction: undefined }),
    );
    expect(flags).toContainEqual(
      expect.objectContaining({ code: 'possible_screenshot', severity: 'info' }),
    );
  });

  it('flags heavily compressed files', () => {
    const flags = buildJournalFlags(input({ size: 20_000, width: 1280, height: 720 }));
    expect(flags).toContainEqual(expect.objectContaining({ code: 'compressed', severity: 'warn' }));
  });

  it('marks manually excluded images as excluded, not deleted', () => {
    const flags = buildJournalFlags(input({ excluded: true }));
    expect(flags).toContainEqual(expect.objectContaining({ code: 'excluded', severity: 'info' }));
  });

  it('deduplicates identical code/severity pairs', () => {
    const quality = {
      ...QUALITY_GOOD,
      level: 'warn' as const,
      issues: [
        { code: 'glare', label: 'Glare', severity: 'warn' as const, detail: 'a' },
        { code: 'glare', label: 'Glare again', severity: 'warn' as const, detail: 'b' },
      ],
    };
    const flags = buildJournalFlags(input({ quality }));
    expect(flags.filter((f) => f.code === 'glare')).toHaveLength(1);
  });
});

describe('journalReady', () => {
  it('accepts a confident verified image with no QC flags', () => {
    expect(journalReady(sample({ status: 'verified', journal: [] }))).toBe(true);
  });

  it('accepts informational notes but blocks warnings', () => {
    const info = sample({ status: 'verified', journal: [flag({ severity: 'info' })] });
    const warn = sample({ status: 'verified', journal: [flag({ severity: 'warn' })] });
    expect(journalReady(info)).toBe(true);
    expect(journalReady(warn)).toBe(false);
  });

  it('rejects excluded, review and unusable images', () => {
    expect(journalReady(sample({ status: 'verified', excluded: true }))).toBe(false);
    expect(journalReady(sample({ status: 'review' }))).toBe(false);
    expect(journalReady(sample({ status: 'unusable' }))).toBe(false);
  });

  it('rejects any blocking flag even when the status says verified', () => {
    expect(journalReady(sample({ status: 'verified', journal: [flag({ severity: 'block' })] }))).toBe(
      false,
    );
  });

  it('computes the score over included images only', () => {
    const samples = [
      sample({ id: '1', status: 'verified', journal: [] }),
      sample({ id: '2', status: 'verified', journal: [flag({ severity: 'warn' })] }),
      sample({ id: '3', status: 'verified', excluded: true, journal: [] }),
      sample({ id: '4', status: 'review', journal: [] }),
    ];
    expect(journalScore(samples)).toEqual({ ready: 1, total: 3, percent: 33 });
  });

  it('reports zero percent for an empty session', () => {
    expect(journalScore([])).toEqual({ ready: 0, total: 0, percent: 0 });
  });
});
