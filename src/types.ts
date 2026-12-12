import type { SupportLevel } from './data/taxonomy';

export type QualitySeverity = 'info' | 'warn' | 'bad';

export interface QualityIssue {
  code: string;
  label: string;
  severity: QualitySeverity;
  detail: string;
}

export interface QualityReport {
  width: number;
  height: number;
  megapixels: number;
  meanLuma: number;
  lumaStdDev: number;
  blurScore: number;
  glareFraction: number;
  darkFraction: number;
  greenFraction: number;
  level: 'good' | 'warn' | 'bad';
  issues: QualityIssue[];
  cornerEdgeRatio: number;
  possibleOverlay: boolean;
}

export interface ExifInfo {
  cameraMake?: string;
  cameraModel?: string;
  software?: string;
  takenAt?: string;
  gps?: { lat: number; lon: number };
}

export interface DuplicateInfo {
  exact: boolean;
  exactOf?: string;
  similar: boolean;
  similarOf?: string;
  similarity?: number;
}

export interface TopPrediction {
  classId: string;
  label: string;
  confidence: number;
  support: SupportLevel;
  pathogenType: string;
}

export type PredictionStatus =
  | 'verified'
  | 'beta'
  | 'review'
  | 'unusable'
  | 'manual'
  | 'unlabeled';

export interface Prediction {
  cropId: string;
  classId: string;
  label: string;
  confidence: number;
  margin: number;
  support: SupportLevel;
  pathogenType: string;
  status: PredictionStatus;
  top: TopPrediction[];
  modelId: string;
  modelVersion: string;
  backend: string;
  latencyMs: number;
  usedFocusCrop: boolean;
  reasons: string[];
}

export type SampleStatus = PredictionStatus;

export interface JournalFlag {
  code: string;
  label: string;
  severity: 'info' | 'warn' | 'block';
  detail: string;
}

export interface ManualLabel {
  cropId: string;
  classId: string;
  label: string;
  pathogenType: string;
  note?: string;
}

export type SampleSource = 'camera' | 'upload' | 'sample';

export interface Sample {
  id: string;
  sessionId: string;
  fileName: string;
  mime: string;
  size: number;
  width: number;
  height: number;
  createdAt: number;
  source: SampleSource;
  thumbnail: string;
  cropScope: string;
  prediction?: Prediction;
  quality: QualityReport;
  exif?: ExifInfo;
  sha256: string;
  pHash: string;
  duplicate: DuplicateInfo;
  journal: JournalFlag[];
  status: SampleStatus;
  excluded: boolean;
  reviewed: boolean;
  manual?: ManualLabel;
  note?: string;
}

export interface SessionStats {
  total: number;
  verified: number;
  beta: number;
  review: number;
  unusable: number;
  manual: number;
  unlabeled: number;
  excluded: number;
  duplicates: number;
}

export interface CropScan {
  cropId: string;
  thumbnail: string;
  at: number;
  confidence?: number;
  source: 'manual' | 'model';
}

export interface Session {
  id: string;
  name: string;
  cropId: string;
  createdAt: number;
  updatedAt: number;
  cropScan?: CropScan;
  stats: SessionStats;
}

export interface Settings {
  confidenceThreshold: number;
  marginThreshold: number;
  focusCrop: boolean;
  nearDuplicateDistance: number;
  autoCaptureGuidance: boolean;
  reviewerName: string;
  exportUnreviewed: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  confidenceThreshold: 0.6,
  marginThreshold: 0.25,
  focusCrop: true,
  nearDuplicateDistance: 0,
  autoCaptureGuidance: true,
  reviewerName: '',
  exportUnreviewed: true,
};

export function emptyStats(): SessionStats {
  return {
    total: 0,
    verified: 0,
    beta: 0,
    review: 0,
    unusable: 0,
    manual: 0,
    unlabeled: 0,
    excluded: 0,
    duplicates: 0,
  };
}

export function statsFromSamples(samples: Sample[]): SessionStats {
  const stats = emptyStats();
  stats.total = samples.length;
  for (const s of samples) {
    if (s.excluded) stats.excluded++;
    if (s.duplicate.exact || s.duplicate.similar) stats.duplicates++;
    switch (s.status) {
      case 'verified':
        stats.verified++;
        break;
      case 'beta':
        stats.beta++;
        break;
      case 'review':
        stats.review++;
        break;
      case 'unusable':
        stats.unusable++;
        break;
      case 'manual':
        stats.manual++;
        break;
      case 'unlabeled':
        stats.unlabeled++;
        break;
    }
  }
  return stats;
}

export function counted(samples: Sample[]): Sample[] {
  return samples.filter((s) => !s.excluded && s.status !== 'unusable');
}

export function needsAttention(samples: Sample[]): number {
  return samples.filter(
    (s) => !s.excluded && (s.status === 'review' || s.status === 'unusable' || !s.reviewed),
  ).length;
}
