import type { QualityIssue, QualityReport } from '../types';

/**
 * Quality analysis runs on a downscaled RGB(A) buffer (long side <= 384).
 * Thresholds are tuned for field photography, not studio images: low-cost
 * phone shots that are usable are kept, only genuinely unreadable images are
 * blocked.
 */
export function analyzePixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  originalWidth: number,
  originalHeight: number,
): QualityReport {
  const n = width * height;
  const luma = new Float32Array(n);
  let sum = 0;
  let green = 0;
  let glare = 0;
  let dark = 0;

  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    luma[i] = y;
    sum += y;
    if (y > 250) glare++;
    if (y < 32) dark++;
    if (2 * g - r - b > 18) green++;
  }

  const mean = sum / n;
  let variance = 0;
  for (let i = 0; i < n; i++) {
    const d = luma[i] - mean;
    variance += d * d;
  }
  const stdDev = Math.sqrt(variance / n);

  // 4-neighbour Laplacian (3x3 kernel 0 1 0 / 1 -4 1 / 0 1 0).
  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const v = luma[i - 1] + luma[i + 1] + luma[i - width] + luma[i + width] - 4 * luma[i];
      lapSum += v;
      lapSqSum += v * v;
      lapCount++;
    }
  }
  const lapMean = lapCount ? lapSum / lapCount : 0;
  const blurScore = lapCount ? lapSqSum / lapCount - lapMean * lapMean : 0;

  // Coarse Sobel energy in the corners vs the centre. Used only as a soft
  // "possible overlay/watermark" prompt, never to reject an image.
  let cornerMax = 0;
  const cw = Math.max(8, Math.floor(width * 0.18));
  const ch = Math.max(8, Math.floor(height * 0.18));
  const corners = [
    [0, 0],
    [width - cw, 0],
    [0, height - ch],
    [width - cw, height - ch],
  ];
  for (const [cx, cy] of corners) {
    cornerMax = Math.max(cornerMax, sobelMean(luma, width, height, cx, cy, cw, ch));
  }
  const centerW = Math.max(8, Math.floor(width * 0.3));
  const centerH = Math.max(8, Math.floor(height * 0.3));
  const centerEdge = sobelMean(
    luma,
    width,
    height,
    Math.floor((width - centerW) / 2),
    Math.floor((height - centerH) / 2),
    centerW,
    centerH,
  );

  const glareFraction = glare / n;
  const darkFraction = dark / n;
  const greenFraction = green / n;
  const megapixels = (originalWidth * originalHeight) / 1_000_000;
  const cornerEdgeRatio = centerEdge > 0.001 ? cornerMax / centerEdge : 0;
  const possibleOverlay =
    Math.min(originalWidth, originalHeight) >= 600 &&
    cornerMax > 0.11 &&
    cornerEdgeRatio > 2.4;

  const issues: QualityIssue[] = [];

  if (blurScore < 18) {
    issues.push({
      code: 'blur',
      label: 'Too blurry',
      severity: 'bad',
      detail: 'Fine lesion edges are lost. Rest your hand or tap to focus and retake.',
    });
  } else if (blurScore < 40) {
    issues.push({
      code: 'soft_focus',
      label: 'Slightly soft',
      severity: 'warn',
      detail: 'The image is a little soft; diagnosis may still work but check the result.',
    });
  }

  if (mean < 35) {
    issues.push({
      code: 'underexposed',
      label: 'Too dark',
      severity: 'bad',
      detail: 'Underexposed images hide lesion colour. Move into shade or add light.',
    });
  } else if (mean < 55) {
    issues.push({
      code: 'dark',
      label: 'Dark',
      severity: 'warn',
      detail: 'Low light reduces colour accuracy.',
    });
  } else if (mean > 226) {
    issues.push({
      code: 'overexposed',
      label: 'Overexposed',
      severity: 'bad',
      detail: 'Highlights are clipped. Move out of direct harsh sun.',
    });
  } else if (mean > 208) {
    issues.push({
      code: 'bright',
      label: 'Very bright',
      severity: 'warn',
      detail: 'Bright sun may wash out fine lesions.',
    });
  }

  if (glareFraction > 0.12) {
    issues.push({
      code: 'glare',
      label: 'Strong glare',
      severity: 'bad',
      detail: 'Large blown-out areas. Change your angle to remove reflections.',
    });
  } else if (glareFraction > 0.045) {
    issues.push({
      code: 'glare',
      label: 'Some glare',
      severity: 'warn',
      detail: 'Reflections may hide part of the leaf.',
    });
  }

  if (stdDev < 6) {
    issues.push({
      code: 'flat',
      label: 'No usable subject',
      severity: 'bad',
      detail: 'The frame is nearly uniform. Point the camera at a leaf.',
    });
  }

  if (Math.min(originalWidth, originalHeight) < 128) {
    issues.push({
      code: 'low_resolution',
      label: 'Resolution too low',
      severity: 'bad',
      detail: 'Under 128 px on the short side; lesions cannot be resolved.',
    });
  } else if (Math.min(originalWidth, originalHeight) < 640) {
    issues.push({
      code: 'low_resolution',
      label: 'Low resolution',
      severity: 'warn',
      detail: 'Below 640 px on the short side; fine detail may be missing. The model still runs; check the result.',
    });
  }

  if (greenFraction < 0.02 && stdDev > 8) {
    issues.push({
      code: 'no_leaf',
      label: 'Little leaf colour',
      severity: 'warn',
      detail: 'Very little green detected. Make sure a leaf fills the frame.',
    });
  }

  if (possibleOverlay) {
    issues.push({
      code: 'possible_overlay',
      label: 'Possible text or watermark',
      severity: 'warn',
      detail: 'High-contrast detail near a corner can indicate an overlay or watermark. Check before journal submission.',
    });
  }

  const level: QualityReport['level'] = issues.some((i) => i.severity === 'bad')
    ? 'bad'
    : issues.some((i) => i.severity === 'warn')
      ? 'warn'
      : 'good';

  return {
    width: originalWidth,
    height: originalHeight,
    megapixels,
    meanLuma: round(mean, 2),
    lumaStdDev: round(stdDev, 2),
    blurScore: round(blurScore, 2),
    glareFraction: round(glareFraction, 4),
    darkFraction: round(darkFraction, 4),
    greenFraction: round(greenFraction, 4),
    level,
    issues,
    cornerEdgeRatio: round(cornerEdgeRatio, 2),
    possibleOverlay,
  };
}

function sobelMean(
  luma: Float32Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
): number {
  const x1 = Math.min(width - 2, x0 + w);
  const y1 = Math.min(height - 2, y0 + h);
  let sum = 0;
  let count = 0;
  for (let y = Math.max(1, y0); y < y1; y++) {
    for (let x = Math.max(1, x0); x < x1; x++) {
      const i = y * width + x;
      const gx =
        -luma[i - width - 1] + luma[i - width + 1] -
        2 * luma[i - 1] + 2 * luma[i + 1] -
        luma[i + width - 1] + luma[i + width + 1];
      const gy =
        -luma[i - width - 1] - 2 * luma[i - width] - luma[i - width + 1] +
        luma[i + width - 1] + 2 * luma[i + width] + luma[i + width + 1];
      sum += Math.sqrt(gx * gx + gy * gy) / 1020;
      count++;
    }
  }
  return count ? sum / count : 0;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function qualitySummary(report: QualityReport): string {
  if (report.level === 'good') return 'Good capture';
  const first = report.issues[0];
  return first ? first.label : 'Check capture';
}
