import type {
  JournalFlag,
  ManualLabel,
  Prediction,
  QualityReport,
  Sample,
  SampleStatus,
  TopPrediction,
} from '../types';
import { DEFAULT_SETTINGS } from '../types';

export const QUALITY_GOOD: QualityReport = {
  width: 1280,
  height: 720,
  megapixels: 0.92,
  meanLuma: 118,
  lumaStdDev: 42,
  blurScore: 240,
  glareFraction: 0.01,
  darkFraction: 0.02,
  greenFraction: 0.46,
  level: 'good',
  issues: [],
  cornerEdgeRatio: 0.2,
  possibleOverlay: false,
};

export const TEST_SETTINGS = { ...DEFAULT_SETTINGS };

export function prediction(overrides: Partial<Prediction> = {}): Prediction {
  const base: Prediction = {
    cropId: 'rice',
    classId: 'blast',
    label: 'Leaf Blast',
    confidence: 0.93,
    margin: 0.81,
    support: 'verified',
    pathogenType: 'fungal',
    status: 'verified',
    top: [],
    modelId: 'rice-v1',
    modelVersion: '1.0.0',
    backend: 'wasm',
    latencyMs: 90,
    usedFocusCrop: true,
    reasons: [],
  };
  const merged = { ...base, ...overrides };
  if (!merged.top.length) {
    merged.top = [
      {
        classId: merged.classId,
        label: merged.label,
        confidence: merged.confidence,
        support: merged.support,
        pathogenType: merged.pathogenType,
      } satisfies TopPrediction,
    ];
  }
  return merged;
}

export function sample(overrides: Partial<Sample> = {}): Sample {
  const base: Sample = {
    id: 'sample-1',
    sessionId: 'session-1',
    fileName: 'leaf.jpg',
    mime: 'image/jpeg',
    size: 420_000,
    width: 1280,
    height: 720,
    createdAt: Date.UTC(2026, 4, 1, 8, 30),
    source: 'upload',
    thumbnail: 'data:image/jpeg;base64,AA==',
    cropScope: 'rice',
    prediction: prediction(),
    quality: { ...QUALITY_GOOD },
    sha256: 'a'.repeat(64),
    pHash: 'f0f0f0f0f0f0f0f0',
    duplicate: { exact: false, similar: false },
    journal: [],
    status: 'verified',
    excluded: false,
    reviewed: false,
  };
  return { ...base, ...overrides };
}

export function manualLabel(overrides: Partial<ManualLabel> = {}): ManualLabel {
  return {
    cropId: 'rice',
    classId: 'brown_spot',
    label: 'Brown Spot',
    pathogenType: 'fungal',
    note: 'Reviewed in field',
    ...overrides,
  };
}

export function flag(overrides: Partial<JournalFlag> = {}): JournalFlag {
  return {
    code: 'test_flag',
    label: 'Test flag',
    severity: 'info',
    detail: 'Test detail',
    ...overrides,
  };
}

export function statusSample(status: SampleStatus, overrides: Partial<Sample> = {}): Sample {
  return sample({ status, ...overrides });
}
