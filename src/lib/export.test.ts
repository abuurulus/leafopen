// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_EXPORT,
  classCounts,
  exportFilenamePreview,
  exportSession,
  isExportable,
  sanitizeSegment,
} from './export';
import { manualLabel, sample } from '../test/fixtures';
import type { Sample, Session } from '../types';

const { captured, getSampleFileMock, progress } = vi.hoisted(() => ({
  captured: [] as { name: string; text: () => Promise<string> }[],
  getSampleFileMock: vi.fn(),
  progress: [] as [number, number][],
}));

vi.mock('./db', () => ({ getSampleFile: getSampleFileMock }));

vi.mock('client-zip', () => ({
  downloadZip: vi.fn((iterable: AsyncIterable<{ name: string; input: Blob }>) => ({
    body: null,
    blob: async () => {
      captured.length = 0;
      for await (const entry of iterable) {
        captured.push({ name: entry.name, text: () => entry.input.text() });
      }
      return new Blob(['zip']);
    },
  })),
}));

const SESSION: Session = {
  id: 'session-1',
  name: 'Rice · Block A',
  cropId: 'rice',
  createdAt: Date.UTC(2026, 4, 1),
  updatedAt: Date.UTC(2026, 4, 1),
  stats: {
    total: 0,
    verified: 0,
    beta: 0,
    review: 0,
    unusable: 0,
    manual: 0,
    unlabeled: 0,
    excluded: 0,
    duplicates: 0,
  },
};

beforeEach(() => {
  captured.length = 0;
  progress.length = 0;
  getSampleFileMock.mockReset();
  getSampleFileMock.mockResolvedValue(new Blob(['jpeg'], { type: 'image/jpeg' }));
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:leafopen'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
});

describe('isExportable', () => {
  it('ships verified, manual and beta images by default', () => {
    for (const status of ['verified', 'manual', 'beta'] as const) {
      expect(isExportable(sample({ status }), DEFAULT_EXPORT)).toBe(true);
    }
  });

  it('keeps review, unusable and unlabeled out of the default journal export', () => {
    for (const status of ['review', 'unusable', 'unlabeled'] as const) {
      expect(isExportable(sample({ status }), DEFAULT_EXPORT)).toBe(false);
    }
  });

  it('includes review only when explicitly enabled', () => {
    expect(isExportable(sample({ status: 'review' }), { ...DEFAULT_EXPORT, includeReview: true })).toBe(
      true,
    );
  });

  it('never exports an excluded image, even in archive mode', () => {
    const excluded = sample({ status: 'verified', excluded: true });
    expect(isExportable(excluded, { ...DEFAULT_EXPORT, mode: 'archive' })).toBe(false);
  });

  it('archive mode includes every remaining status', () => {
    for (const status of ['review', 'unusable', 'unlabeled'] as const) {
      expect(isExportable(sample({ status }), { ...DEFAULT_EXPORT, mode: 'archive' })).toBe(true);
    }
  });
});

describe('sanitizeSegment', () => {
  it('replaces path and reserved characters', () => {
    expect(sanitizeSegment('A/B:C*D?E"F<G>H|I')).toBe('A-B-C-D-E-F-G-H-I');
  });

  it('collapses whitespace and trims', () => {
    expect(sanitizeSegment('  Rice   Block A  ')).toBe('Rice Block A');
  });

  it('falls back for empty names', () => {
    expect(sanitizeSegment('')).toBe('untitled');
    expect(sanitizeSegment('   ')).toBe('untitled');
  });

  it('preserves Unicode', () => {
    expect(sanitizeSegment('Rice · Block A')).toBe('Rice · Block A');
  });

  it('caps long names at 80 characters', () => {
    expect(sanitizeSegment('a'.repeat(120))).toHaveLength(80);
  });
});

describe('exportFilenamePreview', () => {
  it('uses the session name and a timestamp placeholder', () => {
    expect(exportFilenamePreview('Rice / Block A')).toBe(
      'leafopen_Rice - Block A_YYYYMMDD-HHMM.zip',
    );
  });
});

describe('exportSession', () => {
  const first = sample({
    id: 's1',
    fileName: '00001.jpg',
    sha256: 'a'.repeat(64),
  });
  const copy = sample({
    id: 's2',
    fileName: '00001.jpg',
    sha256: 'a'.repeat(64),
    duplicate: { exact: true, exactOf: 's1', similar: false },
  });
  const review = sample({ id: 's3', fileName: 'review.jpg', status: 'review' });
  const unusable = sample({ id: 's4', fileName: 'broken.jpg', status: 'unusable' });
  const missing = sample({ id: 's5', fileName: 'missing.jpg', sha256: 'b'.repeat(64) });
  const manual = sample({
    id: 's6',
    fileName: 'field-note.jpg',
    sha256: 'c'.repeat(64),
    status: 'manual',
    manual: manualLabel(),
    prediction: undefined,
  });
  const samples: Sample[] = [first, copy, review, unusable, missing, manual];

  it('writes journal folders, de-duplicates names and records missing blobs honestly', async () => {
    getSampleFileMock.mockImplementation(async (id: string) =>
      id === 's5' ? null : new Blob(['jpeg'], { type: 'image/jpeg' }),
    );

    const result = await exportSession(SESSION, samples, DEFAULT_EXPORT, (done, total) => {
      progress.push([done, total]);
    });

    const names = captured.map((entry) => entry.name);
    expect(names).toEqual([
      'verified/Rice/Leaf Blast/00001.jpg',
      'verified/Rice/Leaf Blast/00001_2.jpg',
      'manual/Rice/Brown Spot/field-note.jpg',
      'manifest.csv',
      'session_summary.csv',
      'README.txt',
      'MODEL_CARD.md',
    ]);
    expect(result.exported).toBe(3);
    expect(result.skipped).toBe(3);
    expect(result.fileName).toMatch(/^leafopen_Rice · Block A_\d{8}-\d{4}\.zip$/);
    expect(progress.at(-1)).toEqual([3, 4]);
  });

  it('marks an image with a missing original as not exported in the manifest', async () => {
    getSampleFileMock.mockImplementation(async (id: string) =>
      id === 's5' ? null : new Blob(['jpeg'], { type: 'image/jpeg' }),
    );
    await exportSession(SESSION, samples, DEFAULT_EXPORT);

    const manifest = captured.find((entry) => entry.name === 'manifest.csv');
    expect(manifest).toBeDefined();
    const text = await manifest!.text();
    const rows = text.trim().split(/\r?\n/);
    const missingRow = rows.find((row) => row.includes('missing.jpg'));
    expect(missingRow).toBeDefined();
    expect(missingRow!.startsWith('no,,missing.jpg')).toBe(true);
    expect(rows.find((row) => row.includes('00001.jpg'))).toContain('yes,verified/Rice/Leaf Blast/');
    expect(text).toContain('duplicate_exact');
    expect(text).toContain('yes');
  });

  it('summarises counts and keeps the review image out by default', async () => {
    await exportSession(SESSION, samples, DEFAULT_EXPORT);
    const summary = captured.find((entry) => entry.name === 'session_summary.csv');
    const text = await summary!.text();
    expect(text).toContain('total_images,6');
    expect(text).toContain('exported_images,4');
    expect(text).toContain('count_verified,3');
    expect(text).toContain('count_review,1');
    expect(text).toContain('exact_duplicates,1');
  });

  it('includes review images when the user asks for them', async () => {
    await exportSession(SESSION, samples, { ...DEFAULT_EXPORT, includeReview: true });
    expect(captured.map((entry) => entry.name)).toContain(
      'review/Rice/Leaf Blast/review.jpg',
    );
  });

  it('explains the no-auto-skip duplicate policy in the README', async () => {
    await exportSession(SESSION, samples, DEFAULT_EXPORT);
    const readme = captured.find((entry) => entry.name === 'README.txt');
    const text = await readme!.text();
    expect(text).toMatch(/never auto-deletes or auto-skips/);
    expect(text).toMatch(/Different angles, lighting or resolutions\s+are never treated as duplicates/);
  });
});

describe('classCounts', () => {
  it('counts included samples per class and skips excluded or unusable ones', () => {
    const counts = classCounts([
      sample({ id: '1' }),
      sample({ id: '2' }),
      sample({ id: '3', manual: manualLabel(), prediction: undefined, status: 'manual' }),
      sample({ id: '4', excluded: true }),
      sample({ id: '5', status: 'unusable' }),
    ]);
    expect(counts).toEqual([
      { label: 'Leaf Blast', count: 2, status: 'verified' },
      { label: 'Brown Spot', count: 1, status: 'manual' },
    ]);
  });

  it('labels unlabelled crops rather than inventing a disease', () => {
    const counts = classCounts([
      sample({ cropScope: 'tomato', prediction: undefined, status: 'unlabeled', excluded: false }),
    ]);
    expect(counts[0].label).toBe('Tomato · unlabelled');
  });
});
