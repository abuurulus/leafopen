import { downloadZip } from 'client-zip';
import { ALL_CLASSES, CROPS_BY_ID, RICE_MODEL } from '../data/taxonomy';
import type { Sample, Session } from '../types';
import { getSampleFile } from './db';

export interface ExportOptions {
  mode: 'journal' | 'archive';
  includeBeta: boolean;
  includeReview: boolean;
  includeUnusable: boolean;
  includeUnlabeled: boolean;
}

export const DEFAULT_EXPORT: ExportOptions = {
  mode: 'journal',
  includeBeta: true,
  includeReview: false,
  includeUnusable: false,
  includeUnlabeled: false,
};

export function isExportable(sample: Sample, options: ExportOptions): boolean {
  if (sample.excluded) return false;
  if (options.mode === 'archive') return true;
  switch (sample.status) {
    case 'verified':
    case 'manual':
      return true;
    case 'beta':
      return options.includeBeta;
    case 'review':
      return options.includeReview;
    case 'unusable':
      return options.includeUnusable;
    case 'unlabeled':
      return options.includeUnlabeled;
    default:
      return false;
  }
}

function statusFolder(sample: Sample): string {
  switch (sample.status) {
    case 'verified':
      return 'verified';
    case 'beta':
      return 'beta';
    case 'manual':
      return 'manual';
    case 'review':
      return 'review';
    case 'unusable':
      return 'unusable';
    case 'unlabeled':
      return 'needs_model';
    default:
      return 'other';
  }
}

function cropFolder(sample: Sample): string {
  const cropId = sample.manual?.cropId ?? sample.prediction?.cropId ?? sample.cropScope;
  return sanitizeSegment(CROPS_BY_ID.get(cropId)?.label ?? cropId);
}

function classFolder(sample: Sample): string {
  if (sample.manual) return sanitizeSegment(sample.manual.label);
  if (sample.prediction) return sanitizeSegment(sample.prediction.label);
  return 'unlabelled';
}

export function sanitizeSegment(value: string): string {
  return value
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'untitled';
}

function extensionFor(sample: Sample): string {
  const fromName = sample.fileName.includes('.') ? sample.fileName.split('.').pop() : '';
  if (fromName && fromName.length <= 5 && /^[a-z0-9]+$/i.test(fromName)) return `.${fromName.toLowerCase()}`;
  if (sample.mime === 'image/png') return '.png';
  if (sample.mime === 'image/webp') return '.webp';
  if (sample.mime === 'image/heic' || sample.mime === 'image/heif') return '.heic';
  return '.jpg';
}

function baseName(sample: Sample): string {
  const name = sample.fileName.replace(/\.[^.]+$/, '');
  return sanitizeSegment(name).slice(0, 60) || 'image';
}

function exportPath(sample: Sample, used: Map<string, number>): string {
  const folder = `${statusFolder(sample)}/${cropFolder(sample)}/${classFolder(sample)}`;
  const base = baseName(sample);
  const key = `${folder}/${base}`.toLowerCase();
  const count = used.get(key) ?? 0;
  used.set(key, count + 1);
  const suffix = count === 0 ? '' : `_${count + 1}`;
  return `${folder}/${base}${suffix}${extensionFor(sample)}`;
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function toCsv(rows: unknown[][]): string {
  return '\ufeff' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function manifestCsv(rows: { sample: Sample; exported: boolean; file: string }[]): string {
  const header = [
    'exported',
    'file',
    'original_file',
    'crop',
    'class',
    'status',
    'support',
    'confidence',
    'margin',
    'quality_level',
    'quality_issues',
    'duplicate_exact',
    'duplicate_similar',
    'journal_flags',
    'reviewed',
    'excluded',
    'captured_at',
    'width',
    'height',
    'sha256',
    'source',
    'model',
    'model_version',
    'note',
  ];
  const rowsOut = rows.map(({ sample, exported, file }) => {
    const cropId = sample.manual?.cropId ?? sample.prediction?.cropId ?? sample.cropScope;
    const crop = CROPS_BY_ID.get(cropId);
    const cls = sample.manual
      ? sample.manual
      : sample.prediction
        ? { label: sample.prediction.label, cropId: sample.prediction.cropId }
        : undefined;
    return [
      exported ? 'yes' : 'no',
      file,
      sample.fileName,
      crop?.label ?? cropId,
      cls?.label ?? '',
      sample.status,
      sample.prediction?.support ?? '',
      sample.prediction ? sample.prediction.confidence.toFixed(4) : '',
      sample.prediction ? sample.prediction.margin.toFixed(4) : '',
      sample.quality.level,
      sample.quality.issues.map((i) => i.label).join('; '),
      sample.duplicate.exact ? 'yes' : 'no',
      sample.duplicate.similar ? 'yes' : 'no',
      sample.journal.map((j) => `${j.severity}:${j.label}`).join('; '),
      sample.reviewed ? 'yes' : 'no',
      sample.excluded ? 'yes' : 'no',
      new Date(sample.createdAt).toISOString(),
      sample.width,
      sample.height,
      sample.sha256,
      sample.source,
      sample.prediction?.modelId ?? '',
      sample.prediction?.modelVersion ?? '',
      sample.note ?? sample.manual?.note ?? '',
    ];
  });
  return toCsv([header, ...rowsOut]);
}

function summaryCsv(session: Session, samples: Sample[], exportedCount: number): string {
  const statuses = ['verified', 'beta', 'review', 'manual', 'unusable', 'unlabeled'];
  const rows: unknown[][] = [['metric', 'value']];
  rows.push(['session', session.name]);
  rows.push(['session_id', session.id]);
  rows.push(['crop_scope', CROPS_BY_ID.get(session.cropId)?.label ?? session.cropId]);
  rows.push(['generated_at', new Date().toISOString()]);
  rows.push(['total_images', samples.length]);
  rows.push(['exported_images', exportedCount]);
  for (const status of statuses) {
    rows.push([`count_${status}`, samples.filter((s) => s.status === status).length]);
  }
  rows.push(['exact_duplicates', samples.filter((s) => s.duplicate.exact).length]);
  rows.push(['excluded', samples.filter((s) => s.excluded).length]);
  rows.push(['model', RICE_MODEL.name]);
  rows.push(['model_version', RICE_MODEL.version]);
  rows.push(['held_out_accuracy', RICE_MODEL.heldOutAccuracy]);
  rows.push(['held_out_macro_f1', RICE_MODEL.heldOutMacroF1]);
  rows.push([]);
  rows.push(['crop', 'class', 'status', 'count']);
  const counts = new Map<string, { crop: string; cls: string; status: string; count: number }>();
  for (const sample of samples) {
    if (sample.excluded) continue;
    const cropId = sample.manual?.cropId ?? sample.prediction?.cropId ?? sample.cropScope;
    const crop = CROPS_BY_ID.get(cropId)?.label ?? cropId;
    const cls = sample.manual?.label ?? sample.prediction?.label ?? 'Unlabelled';
    const status = sample.status;
    const key = `${cropId}|${cls}|${status}`;
    const existing = counts.get(key);
    if (existing) existing.count++;
    else counts.set(key, { crop, cls, status, count: 1 });
  }
  const sorted = [...counts.values()].sort(
    (a, b) => a.crop.localeCompare(b.crop) || a.cls.localeCompare(b.cls),
  );
  for (const row of sorted) rows.push([row.crop, row.cls, row.status, row.count]);
  return toCsv(rows);
}

function readme(session: Session): string {
  const crop = CROPS_BY_ID.get(session.cropId);
  return `LeafOpen export
===============

Session: ${session.name}
Crop lock: ${crop?.label ?? session.cropId}
Generated: ${new Date().toISOString()}

Folders
-------
verified/    Images that passed the quality and confidence gates.
beta/        Class labels with limited held-out validation (read the model card).
manual/      Images labelled by a human reviewer.
review/      Images the model was not confident about. Do not publish without review.
unusable/    Files that could not be decoded or were too degraded for a reliable label.
needs_model/ Images for crops with no validated model yet.

Files
-----
manifest.csv         One row per image with predictions, QC flags and hashes.
session_summary.csv  Session totals and per-class counts.
MODEL_CARD.md        Model provenance, measured metrics and limitations.

Duplicate policy
----------------
LeafOpen never auto-deletes or auto-skips an image. Re-uploading the exact same
file is flagged in the manifest, but every image stays in the session and is
counted until you exclude it manually. Different angles, lighting or resolutions
are never treated as duplicates.

Important
---------
Disease labels are model predictions, not a laboratory diagnosis. Journal QC
flags are heuristics to help you check images; they do not guarantee acceptance.
Images stay on this device unless you export or share them.
`;
}

function modelCard(): string {
  const rows = ALL_CLASSES.filter((c) => c.cropId === 'rice' && c.metrics)
    .map(
      (c) =>
        `| ${c.label} | ${c.support} | ${((c.metrics?.f1 ?? 0) * 100).toFixed(1)}% | ${c.metrics?.support ?? 0} |`,
    )
    .join('\n');
  return `# LeafOpen model card - ${RICE_MODEL.name}

- Version: ${RICE_MODEL.version}
- Architecture: ${RICE_MODEL.architecture} (${RICE_MODEL.parameters} parameters)
- Input: ${RICE_MODEL.inputSize}x${RICE_MODEL.inputSize} RGB, ImageNet normalisation
- Source: ${RICE_MODEL.source} (${RICE_MODEL.license})
- Held-out accuracy: ${(RICE_MODEL.heldOutAccuracy * 100).toFixed(1)}%
- Held-out macro-F1: ${(RICE_MODEL.heldOutMacroF1 * 100).toFixed(1)}%
- Held-out images: ${RICE_MODEL.heldOutImages.toLocaleString()}

The checkpoint is a public bootstrap model, exported to ONNX by LeafOpen. It was
trained with group-aware splits so augmented copies of the same leaf do not cross
train/test. It has not yet been validated on LeafOpen's own field test set; that
validation is required before any class is promoted beyond its current gate.

| Class | Gate | Test F1 | Test support |
|---|---|---|---|
${rows}

## Limitations

- Rare classes (15 held-out images) are labelled beta.
- Leaf Smut is disabled: the public training data contains mislabelled blast images in that class.
- A lab-to-field accuracy drop is expected. LeafOpen's field benchmark is reported separately.
- This is not a substitute for an agronomist's diagnosis.
`;
}

async function writeZip(
  iterable: AsyncIterable<{ name: string; input: Blob; lastModified?: Date }>,
  fileName: string,
): Promise<void> {
  const response = downloadZip(iterable, { buffersAreUTF8: true });

  if (navigator.storage?.getDirectory && response.body) {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('exports', { create: true });
    const handle = await dir.getFileHandle(fileName, { create: true });
    const writable = await handle.createWritable();
    await response.body.pipeTo(writable);
    const file = await handle.getFile();
    const url = URL.createObjectURL(file);
    triggerDownload(url, fileName);
    window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
    window.setTimeout(() => {
      void dir.removeEntry(fileName).catch(() => undefined);
    }, 600_000);
    return;
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  triggerDownload(url, fileName);
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function triggerDownload(url: string, fileName: string) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export async function exportSession(
  session: Session,
  samples: Sample[],
  options: ExportOptions,
  onProgress?: (done: number, total: number) => void,
): Promise<{ exported: number; skipped: number; fileName: string }> {
  const used = new Map<string, number>();
  const included = samples.filter((s) => isExportable(s, options));
  const manifestRows = samples.map((sample) => {
    const exported = isExportable(sample, options);
    return { sample, exported, file: exported ? exportPath(sample, used) : '' };
  });
  const fileBySample = new Map(manifestRows.map((row) => [row.sample.id, row.file]));
  const generatedAt = new Date();
  const stamp = `${generatedAt.getFullYear()}${String(generatedAt.getMonth() + 1).padStart(2, '0')}${String(generatedAt.getDate()).padStart(2, '0')}-${String(generatedAt.getHours()).padStart(2, '0')}${String(generatedAt.getMinutes()).padStart(2, '0')}`;
  const baseNameZip = `leafopen_${sanitizeSegment(session.name)}_${stamp}`;
  const fileName = `${baseNameZip}.zip`;

  let done = 0;
  let written = 0;
  onProgress?.(0, included.length);

  async function* entries(): AsyncGenerator<{ name: string; input: Blob; lastModified?: Date }> {
    for (const sample of included) {
      const file = fileBySample.get(sample.id);
      if (!file) continue;
      const blob = await getSampleFile(sample.id);
      if (!blob) {
        // The metadata survived but the original file did not (for example a
        // partially cleared browser store). Keep the row, mark it not exported,
        // and never claim it is in the archive.
        const row = manifestRows.find((r) => r.sample.id === sample.id);
        if (row) {
          row.exported = false;
          row.file = '';
        }
        continue;
      }
      yield { name: file, input: blob, lastModified: new Date(sample.createdAt) };
      done++;
      written++;
      onProgress?.(done, included.length);
    }
    yield {
      name: 'manifest.csv',
      input: new Blob([manifestCsv(manifestRows)], { type: 'text/csv' }),
    };
    yield {
      name: 'session_summary.csv',
      input: new Blob([summaryCsv(session, samples, written)], { type: 'text/csv' }),
    };
    yield {
      name: 'README.txt',
      input: new Blob([readme(session)], { type: 'text/plain' }),
    };
    yield {
      name: 'MODEL_CARD.md',
      input: new Blob([modelCard()], { type: 'text/markdown' }),
    };
  }

  await writeZip(entries(), fileName);
  return {
    exported: written,
    skipped: samples.length - written,
    fileName,
  };
}

export function classCounts(samples: Sample[]): { label: string; count: number; status: string }[] {
  const map = new Map<string, { label: string; count: number; status: string }>();
  for (const sample of samples) {
    if (sample.excluded || sample.status === 'unusable') continue;
    const label =
      sample.manual?.label ??
      sample.prediction?.label ??
      `${CROPS_BY_ID.get(sample.cropScope)?.label ?? sample.cropScope} · unlabelled`;
    const key = `${sample.manual?.cropId ?? sample.prediction?.cropId ?? sample.cropScope}:${label}`;
    const existing = map.get(key);
    if (existing) existing.count++;
    else
      map.set(key, {
        label,
        count: 1,
        status: sample.manual ? 'manual' : (sample.prediction?.status ?? 'unlabeled'),
      });
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

export function exportFilenamePreview(sessionName: string): string {
  return `leafopen_${sanitizeSegment(sessionName)}_YYYYMMDD-HHMM.zip`;
}
