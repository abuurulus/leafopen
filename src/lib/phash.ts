/**
 * 64-bit perceptual hash (DCT pHash).
 * Input is a 32x32 grayscale buffer. Output is 16 hex characters.
 * Small, dependency-free and deterministic so it can be unit tested.
 */
const N = 32;

const COS = (() => {
  const table = new Float64Array(N * N);
  for (let u = 0; u < N; u++) {
    for (let x = 0; x < N; x++) {
      table[u * N + x] = Math.cos(((2 * x + 1) * u * Math.PI) / (2 * N));
    }
  }
  return table;
})();

export function phashFromGray(gray: Uint8Array | Float32Array): string {
  if (gray.length !== N * N) throw new Error(`pHash expects ${N * N} pixels, got ${gray.length}`);

  // Horizontal DCT: rows -> temp[y][u]
  const temp = new Float64Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let u = 0; u < N; u++) {
      let sum = 0;
      for (let x = 0; x < N; x++) sum += gray[y * N + x] * COS[u * N + x];
      temp[y * N + u] = sum;
    }
  }

  // Vertical DCT: temp[y][u] -> dct[v][u]
  const dct = new Float64Array(N * N);
  for (let v = 0; v < N; v++) {
    for (let u = 0; u < N; u++) {
      let sum = 0;
      for (let y = 0; y < N; y++) sum += temp[y * N + u] * COS[v * N + y];
      dct[v * N + u] = sum;
    }
  }

  const low: number[] = [];
  for (let v = 0; v < 8; v++) {
    for (let u = 0; u < 8; u++) {
      if (v === 0 && u === 0) continue;
      low.push(dct[v * N + u]);
    }
  }
  low.sort((a, b) => a - b);
  const median = low[Math.floor(low.length / 2)];

  let bits = '';
  for (let v = 0; v < 8; v++) {
    let byte = 0;
    for (let u = 0; u < 8; u++) {
      byte <<= 1;
      if ((v !== 0 || u !== 0) && dct[v * N + u] > median) byte |= 1;
    }
    bits += byte.toString(16).padStart(2, '0');
  }
  return bits;
}

export function hammingDistance(a: string, b: string): number {
  if (a.length !== b.length) return Number.POSITIVE_INFINITY;
  let distance = 0;
  for (let i = 0; i < a.length; i++) {
    let xor = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (xor) {
      distance += xor & 1;
      xor >>= 1;
    }
  }
  return distance;
}

/** Resize an RGBA buffer to 32x32 grayscale using area-ish sampling. */
export function gray32FromRgba(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const gray = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) {
    const sy0 = Math.floor((y * height) / N);
    const sy1 = Math.max(sy0 + 1, Math.floor(((y + 1) * height) / N));
    for (let x = 0; x < N; x++) {
      const sx0 = Math.floor((x * width) / N);
      const sx1 = Math.max(sx0 + 1, Math.floor(((x + 1) * width) / N));
      let sum = 0;
      let count = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const p = (sy * width + sx) * 4;
          sum += 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
          count++;
        }
      }
      gray[y * N + x] = Math.round(sum / Math.max(1, count));
    }
  }
  return gray;
}
