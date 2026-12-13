/**
 * App-level external benchmark.
 *
 * Uploads the 150 labelled rice photos in `benchmark/external-rice/` through the
 * real production UI (file picker → queue → worker → quality gate → gating),
 * then compares the stored prediction with the folder label. This measures what
 * a user actually sees, not just the ONNX graph.
 *
 *   python training/download_benchmark.py --per-class 25
 *   npm run build
 *   npm run preview -- --port 4173 --strictPort
 *   node scripts/benchmark_ui.mjs
 *
 * Output: `artifacts/ui-benchmark.json` (or BENCHMARK_OUT).
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const ROOT = process.cwd();
const OUT = process.env.BENCHMARK_OUT ?? path.join(ROOT, 'artifacts', 'ui-benchmark.json');
const DATA = path.join(ROOT, 'benchmark', 'external-rice');

const truthByClassId = {
  bacterial_leaf_blight: 'Bacterial_Blight',
  brown_spot: 'Brown_Spot',
  healthy: 'Healthy',
  blast: 'Leaf_Blast',
  leaf_scald: 'Leaf_Scald',
  sheath_blight: 'Sheath_Blight',
};

const truthByLabel = {
  'Bacterial Leaf Blight': 'Bacterial_Blight',
  'Brown Spot': 'Brown_Spot',
  Healthy: 'Healthy',
  'Leaf Blast': 'Leaf_Blast',
  'Leaf Scald': 'Leaf_Scald',
  'Sheath Blight': 'Sheath_Blight',
};

const truth = new Map();
const files = [];
for (const folder of fs.readdirSync(DATA)) {
  const dir = path.join(DATA, folder);
  if (!fs.statSync(dir).isDirectory()) continue;
  for (const name of fs.readdirSync(dir)) {
    if (!/\.jpe?g$/i.test(name)) continue;
    files.push(path.join(dir, name));
    truth.set(name, folder);
  }
}
if (files.length !== 150) {
  throw new Error(`expected 150 benchmark images, found ${files.length}; run training/download_benchmark.py`);
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('pageerror', (error) => errors.push(error.message));

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.getByText(/WASM · loaded in/).waitFor({ timeout: 180_000 });
await page.goto(`${BASE}/upload`, { waitUntil: 'networkidle' });
await page.locator('input[type=file]').first().setInputFiles(files);
await page.getByText(`${files.length} images queued.`).waitFor({ timeout: 120_000 });
const started = Date.now();
await page.getByRole('button', { name: /Process queue/ }).click();

let samples = [];
while (Date.now() - started < 900_000) {
  samples = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('leafopen');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('samples', 'readonly');
    return await new Promise((resolve, reject) => {
      const request = tx.objectStore('samples').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  });
  if (samples.length >= files.length) break;
  await page.waitForTimeout(1_000);
}
const elapsedMs = Date.now() - started;
if (samples.length !== files.length) {
  throw new Error(`timed out after ${samples.length}/${files.length} samples`);
}

const rows = [];
let correct = 0;
let verified = 0;
let verifiedCorrect = 0;
for (const sample of samples) {
  const expected = truth.get(sample.fileName);
  const predicted =
    truthByClassId[sample.prediction?.classId] ??
    truthByLabel[sample.prediction?.label] ??
    null;
  const right = predicted === expected;
  if (right) correct++;
  if (sample.status === 'verified') {
    verified++;
    if (right) verifiedCorrect++;
  }
  rows.push({
    file: sample.fileName,
    expected,
    predicted,
    label: sample.prediction?.label ?? null,
    confidence: sample.prediction?.confidence ?? null,
    margin: sample.prediction?.margin ?? null,
    status: sample.status,
    quality: sample.quality?.level ?? null,
    right,
  });
}

const result = {
  base: BASE,
  date: new Date().toISOString(),
  total: samples.length,
  elapsedMs,
  msPerImage: Math.round(elapsedMs / samples.length),
  accuracy: +(correct / samples.length).toFixed(4),
  verified,
  verifiedCorrect,
  verifiedPrecision: verified ? +(verifiedCorrect / verified).toFixed(4) : null,
  review: samples.filter((sample) => sample.status === 'review').length,
  unusable: samples.filter((sample) => sample.status === 'unusable').length,
  quality: samples.reduce(
    (acc, sample) => ((acc[sample.quality.level] = (acc[sample.quality.level] ?? 0) + 1), acc),
    {},
  ),
  confusions: rows
    .filter((row) => !row.right)
    .reduce((acc, row) => {
      const key = `${row.expected} -> ${row.predicted ?? row.status}`;
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {}),
  rows,
  errors,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`, 'utf-8');
await page.screenshot({ path: path.join(ROOT, 'artifacts', 'ui-benchmark.png'), fullPage: true });

const minAccuracy = Number(process.env.BENCHMARK_MIN_ACCURACY ?? 0.95);
const failures = [];
if (result.accuracy < minAccuracy) failures.push(`accuracy ${result.accuracy} < ${minAccuracy}`);
if (result.unusable !== 0) failures.push(`${result.unusable} images marked unusable`);
if ((result.verifiedPrecision ?? 0) < 0.95) {
  failures.push(`verified precision ${result.verifiedPrecision} < 0.95`);
}
if (result.errors.length) failures.push(`${result.errors.length} console errors`);

console.log(
  JSON.stringify(
    {
      total: result.total,
      accuracy: result.accuracy,
      verified: result.verified,
      verifiedPrecision: result.verifiedPrecision,
      review: result.review,
      unusable: result.unusable,
      msPerImage: result.msPerImage,
      confusions: result.confusions,
      errors: result.errors,
      out: path.relative(ROOT, OUT),
      gate: failures.length ? failures : 'pass',
    },
    null,
    2,
  ),
);
await browser.close();
if (failures.length) {
  console.error(`Benchmark gate failed: ${failures.join('; ')}`);
  process.exitCode = 1;
}
