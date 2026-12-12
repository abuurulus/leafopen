import { chromium } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = process.cwd();
const SHOTS = path.join(ROOT, 'artifacts');
fs.mkdirSync(SHOTS, { recursive: true });

const files = [
  'benchmark/external-rice/Bacterial_Blight/01289.jpg',
  'benchmark/external-rice/Brown_Spot/01903.jpg',
  'benchmark/external-rice/Healthy/02552.jpg',
  'benchmark/external-rice/Leaf_Blast/00001.jpg',
  'benchmark/external-rice/Leaf_Scald/03208.jpg',
  'benchmark/external-rice/Sheath_Blight/00636.jpg',
].map((f) => path.join(ROOT, f));

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
const page = await context.newPage();
const logs = [];
page.on('console', (msg) => logs.push(`${msg.type()}: ${msg.text()}`));
page.on('pageerror', (err) => logs.push(`PAGEERROR: ${err.message}`));

await page.goto('http://localhost:5173/', { waitUntil: 'networkidle' });
await page.screenshot({ path: path.join(SHOTS, '01-dashboard.png'), fullPage: true });

// Wait for the shell and the preloaded model state.
await page.getByText('Rice Bootstrap v1').first().waitFor({ timeout: 30000 });

// Give the worker time to load the 16 MB ONNX model.
let modelReady = false;
for (let i = 0; i < 60; i++) {
  const ready = await page.getByText('WASM · loaded in').count();
  if (ready) {
    modelReady = true;
    break;
  }
  await page.waitForTimeout(1000);
}

await page.goto('http://localhost:5173/upload', { waitUntil: 'networkidle' });
await page.screenshot({ path: path.join(SHOTS, '02-upload-empty.png'), fullPage: true });

const fileInputs = page.locator('input[type=file]');
await fileInputs.first().setInputFiles(files);
await page.getByText('Process queue').click();

// Wait for processing to finish (Finished badge or no Working badge after started).
const started = Date.now();
let finished = false;
while (Date.now() - started < 180000) {
  const finishedCount = await page.getByText('Finished').count();
  const workingCount = await page.getByText('Working').count();
  if (finishedCount > 0 && workingCount === 0) {
    finished = true;
    break;
  }
  await page.waitForTimeout(1000);
}

await page.screenshot({ path: path.join(SHOTS, '03-upload-finished.png'), fullPage: true });

const samples = await page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('leafopen');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const tx = db.transaction('samples', 'readonly');
  const all = await new Promise((resolve, reject) => {
    const request = tx.objectStore('samples').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return all.map((s) => ({
    fileName: s.fileName,
    status: s.status,
    prediction: s.prediction?.label,
    confidence: s.prediction?.confidence,
    error: s.prediction?.reasons,
    quality: s.quality.level,
  }));
});

await page.goto('http://localhost:5173/library', { waitUntil: 'networkidle' });
await page.screenshot({ path: path.join(SHOTS, '04-library.png'), fullPage: true });

console.log(JSON.stringify({ modelReady, finished, samples, logs: logs.slice(-20) }, null, 2));

await browser.close();
