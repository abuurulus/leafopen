import exifr from 'exifr';
import type { ExifInfo } from '../types';
import { analyzePixels } from './quality';
import { gray32FromRgba, phashFromGray } from './phash';

export interface DecodedImage {
  source: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  close: () => void;
}

export async function decodeImage(file: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      // Fall through to the <img> path (older Safari, odd HEIC payloads).
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('This file is not a decodable image.'));
      el.src = url;
    });
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    return { source: img, width, height, close: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export function toCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

export function drawScaled(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  maxDimension: number,
): HTMLCanvasElement {
  const scale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
  const canvas = toCanvas(sourceWidth * scale, sourceHeight * scale);
  const ctx = get2d(canvas);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function makeThumbnail(image: DecodedImage): string {
  const max = 420;
  const scale = Math.min(1, max / Math.max(image.width, image.height));
  const canvas = toCanvas(image.width * scale, image.height * scale);
  const ctx = get2d(canvas);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image.source, 0, 0, canvas.width, canvas.height);
  const webp = canvas.toDataURL('image/webp', 0.76);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.8);
}

export interface Analysis {
  quality: ReturnType<typeof analyzePixels>;
  pHash: string;
  analysisCanvas: HTMLCanvasElement;
}

export function analyzeImage(image: DecodedImage): Analysis {
  const max = 384;
  const scale = Math.min(1, max / Math.max(image.width, image.height));
  const width = Math.max(32, Math.round(image.width * scale));
  const height = Math.max(32, Math.round(image.height * scale));
  const canvas = toCanvas(width, height);
  const ctx = get2d(canvas);
  ctx.drawImage(image.source, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;

  const quality = analyzePixels(data, width, height, image.width, image.height);

  const gray = gray32FromRgba(data, width, height);
  const pHash = phashFromGray(gray);

  return { quality, pHash, analysisCanvas: canvas };
}

export async function sha256Hex(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  if (!crypto?.subtle) {
    // Insecure contexts (some embedded webviews) still need a stable ID.
    return fallbackHash(new Uint8Array(buffer));
  }
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function fallbackHash(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 0x01000193) >>> 0;
    h2 = Math.imul(h2 + bytes[i], 0x85ebca6b) >>> 0;
  }
  return `fnv-${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export async function readExif(file: Blob): Promise<ExifInfo | undefined> {
  try {
    const data = (await exifr.parse(file, {
      pick: ['Make', 'Model', 'Software', 'DateTimeOriginal', 'GPSLatitude', 'GPSLongitude'],
    })) as
      | {
          Make?: string;
          Model?: string;
          Software?: string;
          DateTimeOriginal?: Date;
          GPSLatitude?: number;
          GPSLongitude?: number;
        }
      | undefined;
    if (!data) return undefined;
    const info: ExifInfo = {};
    if (data.Make) info.cameraMake = String(data.Make).trim();
    if (data.Model) info.cameraModel = String(data.Model).trim();
    if (data.Software) info.software = String(data.Software).trim();
    if (data.DateTimeOriginal instanceof Date) info.takenAt = data.DateTimeOriginal.toISOString();
    if (typeof data.GPSLatitude === 'number' && typeof data.GPSLongitude === 'number') {
      info.gps = { lat: data.GPSLatitude, lon: data.GPSLongitude };
    }
    return Object.keys(info).length ? info : undefined;
  } catch {
    return undefined;
  }
}

export interface PreparedInput {
  data: Float32Array;
  usedFocusCrop: boolean;
  cropRect?: { x: number; y: number; w: number; h: number };
}

/**
 * Build a 1x3x224x224 NCHW tensor matching timm's canonical eval transform:
 * resize short side to 256 (bicubic-ish), centre crop 224, ImageNet normalise.
 *
 * When "front-leaf focus" is enabled we look for the dominant green blob near
 * the centre and crop to it with generous padding. This is deliberately a
 * heuristic: it is a UI aid, not a claim of instance segmentation.
 */
export function prepareModelInput(image: DecodedImage, focusCrop: boolean): PreparedInput {
  const size = 224;
  const resizeShort = 256;
  let sx = 0;
  let sy = 0;
  let sw = image.width;
  let sh = image.height;
  let usedFocusCrop = false;

  if (focusCrop) {
    const box = findCenterLeafBox(image);
    if (box) {
      const padX = box.w * 0.12;
      const padY = box.h * 0.12;
      sx = Math.max(0, box.x - padX);
      sy = Math.max(0, box.y - padY);
      sw = Math.min(image.width - sx, box.w + padX * 2);
      sh = Math.min(image.height - sy, box.h + padY * 2);
      usedFocusCrop = true;
    }
  }

  // Resize short side to 256.
  const scale = resizeShort / Math.min(sw, sh);
  const rw = Math.max(resizeShort, Math.round(sw * scale));
  const rh = Math.max(resizeShort, Math.round(sh * scale));
  const resized = toCanvas(rw, rh);
  const rctx = get2d(resized);
  rctx.imageSmoothingEnabled = true;
  rctx.imageSmoothingQuality = 'high';
  rctx.drawImage(image.source, sx, sy, sw, sh, 0, 0, rw, rh);

  const cropX = Math.floor((rw - size) / 2);
  const cropY = Math.floor((rh - size) / 2);
  const crop = toCanvas(size, size);
  const cctx = get2d(crop);
  cctx.drawImage(resized, cropX, cropY, size, size, 0, 0, size, size);
  const pixels = cctx.getImageData(0, 0, size, size).data;

  const out = new Float32Array(3 * size * size);
  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  const plane = size * size;
  for (let i = 0, p = 0; i < plane; i++, p += 4) {
    out[i] = (pixels[p] / 255 - mean[0]) / std[0];
    out[plane + i] = (pixels[p + 1] / 255 - mean[1]) / std[1];
    out[plane * 2 + i] = (pixels[p + 2] / 255 - mean[2]) / std[2];
  }

  return {
    data: out,
    usedFocusCrop,
    cropRect: usedFocusCrop ? { x: sx, y: sy, w: sw, h: sh } : undefined,
  };
}

function findCenterLeafBox(image: DecodedImage): { x: number; y: number; w: number; h: number } | null {
  const grid = 96;
  const canvas = toCanvas(grid, grid);
  const ctx = get2d(canvas);
  ctx.drawImage(image.source, 0, 0, grid, grid);
  const pixels = ctx.getImageData(0, 0, grid, grid).data;

  const mask = new Uint8Array(grid * grid);
  let greenCount = 0;
  for (let i = 0, p = 0; i < grid * grid; i++, p += 4) {
    const r = pixels[p];
    const g = pixels[p + 1];
    const b = pixels[p + 2];
    const exg = 2 * g - r - b;
    if (exg > 18 && g > 40) {
      mask[i] = 1;
      greenCount++;
    }
  }
  if (greenCount < grid * grid * 0.02) return null;

  // Connected components (4-neighbour).
  const labels = new Int32Array(grid * grid).fill(-1);
  const components: {
    size: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    centerDistance: number;
  }[] = [];
  const queue = new Int32Array(grid * grid);
  let nextLabel = 0;
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || labels[start] !== -1) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    labels[start] = nextLabel;
    let size = 0;
    let minX = grid;
    let maxX = 0;
    let minY = grid;
    let maxY = 0;
    while (head < tail) {
      const idx = queue[head++];
      const x = idx % grid;
      const y = (idx / grid) | 0;
      size++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const neighbours = [x > 0 ? idx - 1 : -1, x < grid - 1 ? idx + 1 : -1, y > 0 ? idx - grid : -1, y < grid - 1 ? idx + grid : -1];
      for (const nb of neighbours) {
        if (nb >= 0 && mask[nb] && labels[nb] === -1) {
          labels[nb] = nextLabel;
          queue[tail++] = nb;
        }
      }
    }
    const cx = (minX + maxX) / 2 / grid;
    const cy = (minY + maxY) / 2 / grid;
    components.push({
      size,
      minX,
      maxX,
      minY,
      maxY,
      centerDistance: Math.hypot(cx - 0.5, cy - 0.5),
    });
    nextLabel++;
  }

  const total = grid * grid;
  const candidates = components.filter((c) => c.size >= total * 0.015);
  if (!candidates.length) return null;

  // Prefer large components near the centre; penalise centre distance.
  candidates.sort((a, b) => {
    const scoreA = a.size / total - a.centerDistance * 0.8;
    const scoreB = b.size / total - b.centerDistance * 0.8;
    return scoreB - scoreA;
  });
  const chosen = candidates[0];
  const boxW = (chosen.maxX - chosen.minX + 1) / grid;
  const boxH = (chosen.maxY - chosen.minY + 1) / grid;
  const area = boxW * boxH;
  if (area > 0.92 || area < 0.045) return null;

  return {
    x: (chosen.minX / grid) * image.width,
    y: (chosen.minY / grid) * image.height,
    w: ((chosen.maxX - chosen.minX + 1) / grid) * image.width,
    h: ((chosen.maxY - chosen.minY + 1) / grid) * image.height,
  };
}

function get2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D is not available in this browser.');
  return ctx;
}
