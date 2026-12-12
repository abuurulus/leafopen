import { getCrop, RICE_MODEL } from '../data/taxonomy';
import type { Prediction, QualityReport, Settings, TopPrediction } from '../types';

export interface ClassifyOptions {
  cropId: string;
  logits: number[];
  quality: QualityReport;
  backend: string;
  latencyMs: number;
  usedFocusCrop: boolean;
  settings: Settings;
}

/**
 * Convert model logits into a gated prediction.
 *
 * Invariant: never return `verified` for a class with weak evidence, and never
 * force a class when the model is uncertain. Uncertain images become `review`.
 */
export function predictionFromLogits(options: ClassifyOptions): Prediction | undefined {
  const crop = getCrop(options.cropId);
  if (!crop || crop.id !== 'rice') return undefined;

  const probabilities = softmax(options.logits);
  const ranked = probabilities
    .map((confidence, index) => ({ confidence, index }))
    .sort((a, b) => b.confidence - a.confidence);

  const top: TopPrediction[] = ranked.slice(0, 3).flatMap(({ confidence, index }) => {
    const cls = crop.classes.find((c) => c.modelIndex === index);
    if (!cls) return [];
    return [
      {
        classId: cls.id,
        label: cls.label,
        confidence,
        support: cls.support,
        pathogenType: cls.pathogenType,
      },
    ];
  });

  const best = top[0];
  if (!best) return undefined;
  const bestClass = crop.classes.find((c) => c.id === best.classId)!;
  const margin = top.length > 1 ? top[0].confidence - top[1].confidence : top[0].confidence;
  const reasons: string[] = [];

  let status: Prediction['status'];
  if (options.quality.level === 'bad') {
    status = 'review';
    reasons.push('Image quality is below the reliable-diagnosis threshold.');
  } else if (best.confidence < options.settings.confidenceThreshold) {
    status = 'review';
    reasons.push(
      `Confidence ${(best.confidence * 100).toFixed(0)}% is below the ${(options.settings.confidenceThreshold * 100).toFixed(0)}% threshold.`,
    );
  } else if (margin < options.settings.marginThreshold) {
    status = 'review';
    reasons.push(
      `Top two classes are only ${(margin * 100).toFixed(0)} points apart; expert review needed.`,
    );
  } else if (best.support === 'beta') {
    status = 'beta';
    reasons.push('This class has limited held-out validation images (beta).');
  } else if (best.support === 'unsupported') {
    status = 'review';
    reasons.push('This class is not enabled in the current model.');
  } else {
    status = 'verified';
  }

  if (best.support === 'beta' && status === 'verified') status = 'beta';
  if (options.quality.level === 'warn' && status === 'verified') {
    reasons.push('Capture quality warning; check the image before publication.');
  }

  return {
    cropId: crop.id,
    classId: best.classId,
    label: bestClass.label,
    confidence: best.confidence,
    margin,
    support: best.support,
    pathogenType: best.pathogenType,
    status,
    top,
    modelId: RICE_MODEL.id,
    modelVersion: RICE_MODEL.version,
    backend: options.backend,
    latencyMs: options.latencyMs,
    usedFocusCrop: options.usedFocusCrop,
    reasons,
  };
}

export function softmax(logits: number[], temperature = 1): number[] {
  if (!logits.length) return [];
  const scaled = logits.map((v) => v / temperature);
  const max = Math.max(...scaled);
  const exps = scaled.map((v) => Math.exp(v - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((v) => v / sum);
}
