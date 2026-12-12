import { getClass, getCrop } from '../data/taxonomy';
import { buildJournalFlags } from './journal';
import type { Sample } from '../types';

export function manualLabelPatch(
  sample: Sample,
  cropId: string,
  classId: string,
  note?: string,
): Partial<Sample> {
  const crop = getCrop(cropId);
  const cls = getClass(cropId, classId);
  if (!crop || !cls) return {};
  const journal = buildJournalFlags({
    quality: sample.quality,
    prediction: sample.prediction,
    mime: sample.mime,
    size: sample.size,
    width: sample.width,
    height: sample.height,
    exifSoftware: sample.exif?.software,
    exifMake: sample.exif?.cameraMake,
    duplicateExact: sample.duplicate.exact,
    duplicateSimilar: sample.duplicate.similar,
    excluded: sample.excluded,
    reviewed: true,
  });
  if (!journal.some((f) => f.code === 'manual_label')) {
    journal.push({
      code: 'manual_label',
      label: 'Human-reviewed label',
      severity: 'info',
      detail: 'Set by a reviewer, not by the model.',
    });
  }
  return {
    status: 'manual',
    reviewed: true,
    manual: {
      cropId,
      classId,
      label: cls.label,
      pathogenType: cls.pathogenType,
      note,
    },
    note,
    journal,
  };
}

export function clearManualLabel(sample: Sample): Partial<Sample> {
  const journal = buildJournalFlags({
    quality: sample.quality,
    prediction: sample.prediction,
    mime: sample.mime,
    size: sample.size,
    width: sample.width,
    height: sample.height,
    exifSoftware: sample.exif?.software,
    exifMake: sample.exif?.cameraMake,
    duplicateExact: sample.duplicate.exact,
    duplicateSimilar: sample.duplicate.similar,
    excluded: sample.excluded,
    reviewed: false,
  });
  return {
    manual: undefined,
    status: sample.prediction?.status ?? (sample.quality.level === 'bad' ? 'unusable' : 'unlabeled'),
    reviewed: false,
    journal,
  };
}

export function excludedPatch(sample: Sample, excluded: boolean): Partial<Sample> {
  const journal = buildJournalFlags({
    quality: sample.quality,
    prediction: sample.prediction,
    mime: sample.mime,
    size: sample.size,
    width: sample.width,
    height: sample.height,
    exifSoftware: sample.exif?.software,
    exifMake: sample.exif?.cameraMake,
    duplicateExact: sample.duplicate.exact,
    duplicateSimilar: sample.duplicate.similar,
    excluded,
    reviewed: sample.reviewed,
  });
  return { excluded, journal };
}

export function reviewedPatch(_sample: Sample, reviewed: boolean): Partial<Sample> {
  return { reviewed };
}

export function sampleClassLabel(sample: Sample): string {
  return sample.manual?.label ?? sample.prediction?.label ?? 'Unlabelled';
}

export function sampleCropId(sample: Sample): string {
  return sample.manual?.cropId ?? sample.prediction?.cropId ?? sample.cropScope;
}

export function sampleCropLabel(sample: Sample): string {
  return getCrop(sampleCropId(sample))?.label ?? sample.cropScope;
}
