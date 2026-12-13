import { getCrop, RICE_MODEL } from '../data/taxonomy';
import { inference } from './inference-client';
import { predictionFromLogits } from './classifier';
import {
  analyzeImage,
  decodeImage,
  makeThumbnail,
  prepareModelInput,
  readExif,
  sha256Hex,
} from './image';
import { buildJournalFlags } from './journal';
import { hammingDistance } from './phash';
import type { DuplicateInfo, JournalFlag, QualityReport, Sample, Settings } from '../types';

export interface ProcessInput {
  file: File;
  sessionId: string;
  cropScope: string;
  settings: Settings;
  source: Sample['source'];
  duplicates: DuplicateIndex;
  priority?: 'interactive' | 'batch';
}

export interface ProcessResult {
  sample: Sample;
  blob: Blob;
}

export class DuplicateIndex {
  private exact = new Map<string, string>();
  private perceptual: { id: string; hash: string }[] = [];
  private threshold: number;

  constructor(samples: Sample[], threshold: number) {
    this.threshold = threshold;
    for (const sample of samples) this.add(sample);
  }

  add(sample: Pick<Sample, 'id' | 'sha256' | 'pHash'>) {
    if (sample.sha256) this.exact.set(sample.sha256, sample.id);
    if (sample.pHash && !/^0+$/.test(sample.pHash)) {
      this.perceptual.push({ id: sample.id, hash: sample.pHash });
    }
  }

  find(sha256: string, pHash: string): DuplicateInfo {
    const exactOf = this.exact.get(sha256);
    if (exactOf) return { exact: true, exactOf, similar: false };

    if (this.threshold > 0 && pHash && !/^0+$/.test(pHash)) {
      let best: { id: string; distance: number } | null = null;
      for (const candidate of this.perceptual) {
        const distance = hammingDistance(pHash, candidate.hash);
        if (distance <= this.threshold && (!best || distance < best.distance)) {
          best = { id: candidate.id, distance };
        }
      }
      if (best) {
        return {
          exact: false,
          similar: true,
          similarOf: best.id,
          similarity: 1 - best.distance / 64,
        };
      }
    }
    return { exact: false, similar: false };
  }
}

function decodeFailureQuality(error: string): QualityReport {
  return {
    width: 0,
    height: 0,
    megapixels: 0,
    meanLuma: 0,
    lumaStdDev: 0,
    blurScore: 0,
    glareFraction: 0,
    darkFraction: 0,
    greenFraction: 0,
    level: 'bad',
    issues: [
      {
        code: 'decode_failed',
        label: 'Cannot read this file',
        severity: 'bad',
        detail: error,
      },
    ],
    cornerEdgeRatio: 0,
    possibleOverlay: false,
  };
}

export async function processImage(input: ProcessInput): Promise<ProcessResult> {
  const { file, sessionId, cropScope, settings, duplicates } = input;
  const id = crypto.randomUUID();
  const createdAt = Date.now();
  const sha256 = await sha256Hex(file);
  const exif = await readExif(file);

  let decoded;
  try {
    decoded = await decodeImage(file);
  } catch (error) {
    const detail =
      /heic|heif/i.test(file.name) || /heic|heif/i.test(file.type)
        ? 'HEIC/HEIF is not supported by this browser. Convert the photo to JPEG first.'
        : error instanceof Error
          ? error.message
          : 'The file could not be decoded.';
    const quality = decodeFailureQuality(detail);
    const duplicate = duplicates.find(sha256, '');
    const journal: JournalFlag[] = [
      {
        code: 'decode_failed',
        label: 'Unreadable image',
        severity: 'block',
        detail,
      },
    ];
    const sample: Sample = {
      id,
      sessionId,
      fileName: file.name || 'capture',
      mime: file.type || 'application/octet-stream',
      size: file.size,
      width: 0,
      height: 0,
      createdAt,
      source: input.source,
      thumbnail: '',
      cropScope,
      quality,
      exif,
      sha256,
      pHash: '',
      duplicate,
      journal,
      status: 'unusable',
      excluded: false,
      reviewed: false,
    };
    duplicates.add({ id, sha256, pHash: '' });
    return { sample, blob: file };
  }

  try {
    const thumbnail = makeThumbnail(decoded);
    const analysis = analyzeImage(decoded);
    const duplicate = duplicates.find(sha256, analysis.pHash);

    let prediction;
    let processingError: string | undefined;
    const crop = getCrop(cropScope);
    // Only skip the model for a genuinely featureless frame. Blur, low light,
    // glare and low resolution are quality warnings: inference still runs, and
    // classifier.ts routes every `bad` capture to review instead of certifying it.
    const qualityBlocksModel = analysis.quality.issues.some((issue) => issue.code === 'flat');

    if (crop?.modelStatus === 'live' && !qualityBlocksModel) {
      try {
        await inference.init();
        const prepared = prepareModelInput(decoded, settings.focusCrop);
        const result = await inference.classify(prepared.data, input.priority ?? 'interactive');
        prediction = predictionFromLogits({
          cropId: crop.id,
          logits: result.logits,
          quality: analysis.quality,
          backend: result.backend,
          latencyMs: result.latencyMs,
          usedFocusCrop: prepared.usedFocusCrop,
          settings,
        });
      } catch (error) {
        processingError = error instanceof Error ? error.message : String(error);
      }
    }

    let status: Sample['status'];
    if (prediction) status = prediction.status;
    else if (qualityBlocksModel) status = 'unusable';
    else status = 'unlabeled';

    const journal = buildJournalFlags({
      quality: analysis.quality,
      prediction,
      mime: file.type || mimeFromName(file.name),
      size: file.size,
      width: decoded.width,
      height: decoded.height,
      exifSoftware: exif?.software,
      exifMake: exif?.cameraMake,
      duplicateExact: duplicate.exact,
      duplicateSimilar: duplicate.similar,
      excluded: false,
      reviewed: false,
    });
    if (processingError) {
      journal.push({
        code: 'model_error',
        label: 'Model could not process this image',
        severity: 'warn',
        detail: processingError,
      });
    }
    if (crop?.modelStatus !== 'live') {
      journal.push({
        code: 'model_not_enabled',
        label: `No validated model for ${crop?.label ?? cropScope}`,
        severity: 'info',
        detail: 'The image is quality-checked and stored. Add a manual label or wait for this crop model.',
      });
    }

    const sample: Sample = {
      id,
      sessionId,
      fileName: file.name || 'capture.jpg',
      mime: file.type || mimeFromName(file.name),
      size: file.size,
      width: decoded.width,
      height: decoded.height,
      createdAt,
      source: input.source,
      thumbnail,
      cropScope,
      prediction,
      quality: analysis.quality,
      exif,
      sha256,
      pHash: analysis.pHash,
      duplicate,
      journal,
      status: processingError && status !== 'unusable' ? 'review' : status,
      excluded: false,
      reviewed: false,
    };
    duplicates.add(sample);
    return { sample, blob: file };
  } finally {
    decoded.close();
  }
}

export function mimeFromName(name: string): string {
  const ext = name.toLowerCase().split('.').pop();
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'heic':
    case 'heif':
      return 'image/heic';
    case 'avif':
      return 'image/avif';
    default:
      return 'application/octet-stream';
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const MODEL_FILE_SIZE = RICE_MODEL.fileSizeBytes;
