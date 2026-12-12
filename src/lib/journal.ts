import type { JournalFlag, Prediction, QualityReport, Sample } from '../types';

const EDITORS: { pattern: RegExp; label: string }[] = [
  { pattern: /photoshop|lightroom/i, label: 'Adobe editing software' },
  { pattern: /snapseed/i, label: 'Snapseed' },
  { pattern: /canva/i, label: 'Canva' },
  { pattern: /picsart/i, label: 'PicsArt' },
  { pattern: /instagram/i, label: 'Instagram' },
  { pattern: /whatsapp/i, label: 'WhatsApp' },
  { pattern: /screenshot|screen shot/i, label: 'Screenshot tool' },
];

export interface JournalInput {
  quality: QualityReport;
  prediction?: Prediction;
  mime: string;
  size: number;
  width: number;
  height: number;
  exifSoftware?: string;
  exifMake?: string;
  duplicateExact: boolean;
  duplicateSimilar: boolean;
  excluded: boolean;
  reviewed: boolean;
}

/**
 * Publication-risk flags. These are heuristics to help the author check an
 * image; they are not a guarantee of journal acceptance.
 */
export function buildJournalFlags(input: JournalInput): JournalFlag[] {
  const flags: JournalFlag[] = [];

  for (const issue of input.quality.issues) {
    flags.push({
      code: issue.code,
      label: issue.label,
      severity: issue.severity === 'bad' ? 'block' : 'warn',
      detail: issue.detail,
    });
  }

  if (input.duplicateExact) {
    flags.push({
      code: 'duplicate_exact',
      label: 'Exact duplicate file',
      severity: 'block',
      detail: 'The same bytes already exist in this session. It is still counted; exclude it manually if it is accidental.',
    });
  } else if (input.duplicateSimilar) {
    flags.push({
      code: 'duplicate_similar',
      label: 'Visually similar photo',
      severity: 'info',
      detail: 'Similar composition to another capture. This is advisory only; different angles and lighting are kept.',
    });
  }

  if (!input.reviewed && input.prediction?.status === 'review') {
    flags.push({
      code: 'needs_review',
      label: 'Needs expert review',
      severity: 'warn',
      detail: 'The model was not confident enough to certify this label.',
    });
  }

  if (!input.reviewed && input.prediction?.status === 'beta') {
    flags.push({
      code: 'beta_class',
      label: 'Beta class evidence',
      severity: 'info',
      detail: 'The class is supported by limited held-out images. Review before publication.',
    });
  }

  if (input.exifSoftware) {
    const editor = EDITORS.find((e) => e.pattern.test(input.exifSoftware!));
    if (editor) {
      flags.push({
        code: 'edited_metadata',
        label: 'Edited image metadata',
        severity: 'warn',
        detail: `Software tag reports ${editor.label}. Journals may ask for unedited originals.`,
      });
    }
  }

  if (
    input.mime === 'image/png' &&
    !input.exifMake &&
    input.width >= 600 &&
    input.height >= 600
  ) {
    flags.push({
      code: 'possible_screenshot',
      label: 'No camera metadata',
      severity: 'info',
      detail: 'PNG without camera EXIF. If this is a screenshot or downloaded image, replace it with the original file.',
    });
  }

  const bytesPerPixel = input.size / Math.max(1, input.width * input.height);
  if (bytesPerPixel < 0.035) {
    flags.push({
      code: 'compressed',
      label: 'Heavily compressed',
      severity: 'warn',
      detail: 'Very small file for its dimensions. Compression artefacts can hide lesion texture.',
    });
  }

  if (input.excluded) {
    flags.push({
      code: 'excluded',
      label: 'Excluded from counts',
      severity: 'info',
      detail: 'This image is kept in the session but excluded from counts and default exports.',
    });
  }

  return dedupeFlags(flags);
}

function dedupeFlags(flags: JournalFlag[]): JournalFlag[] {
  const seen = new Set<string>();
  return flags.filter((f) => {
    const key = `${f.code}:${f.severity}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function blockFlags(sample: Sample): JournalFlag[] {
  return sample.journal.filter((f) => f.severity === 'block');
}

export function journalReady(sample: Sample): boolean {
  if (sample.excluded || sample.status === 'unusable' || sample.status === 'review') return false;
  return !sample.journal.some((f) => f.severity === 'block' || f.severity === 'warn');
}

export function journalScore(samples: Sample[]): { ready: number; total: number; percent: number } {
  const included = samples.filter((s) => !s.excluded);
  const ready = included.filter(journalReady).length;
  return {
    ready,
    total: included.length,
    percent: included.length ? Math.round((ready / included.length) * 100) : 0,
  };
}
