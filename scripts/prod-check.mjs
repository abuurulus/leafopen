import { chromium } from '@playwright/test';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
const page = await context.newPage();
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(`PAGEERROR: ${err.message}`));
page.on('requestfailed', (req) => {
  if (!req.url().includes('favicon')) errors.push(`REQFAIL: ${req.url()} ${req.failure()?.errorText}`);
});

await page.goto(BASE, { waitUntil: 'networkidle' });
const crossOriginIsolated = await page.evaluate(() => globalThis.crossOriginIsolated);
const swControlled = await page.evaluate(() => Boolean(navigator.serviceWorker?.controller));

await page.goto(`${BASE}/models`, { waitUntil: 'networkidle' });
const loadButton = page.getByRole('button', { name: 'Load model', exact: true });
if (await loadButton.count()) {
  await loadButton.click().catch(() => undefined);
}
await page.getByText('Loaded in').waitFor({ timeout: 120000 });
const modelText = await page.locator('.tiny').filter({ hasText: 'Loaded in' }).first().innerText();

await page.goto(`${BASE}/upload`, { waitUntil: 'networkidle' });
await page.locator('input[type=file]').first().setInputFiles([
  'benchmark/external-rice/Leaf_Blast/00001.jpg',
  'benchmark/external-rice/Brown_Spot/01903.jpg',
]);
await page.getByText('2 images queued').waitFor({ timeout: 10000 });
const queueRows = await page.locator('.queue-row').count();
await page.getByRole('button', { name: /Process queue/ }).click();
await page.getByText('Finished').first().waitFor({ timeout: 120000 });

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
    quality: s.quality.level,
  }));
});

// Wait for the service worker to finish precaching the model and runtime.
await page.waitForTimeout(4000);
const caches = await page.evaluate(async () => {
  const names = await caches.keys();
  const out = {};
  for (const name of names) {
    const cache = await caches.open(name);
    out[name] = (await cache.keys()).map((request) => new URL(request.url).pathname);
  }
  return out;
});

console.log(
  JSON.stringify(
    {
      crossOriginIsolated,
      swControlled,
      queueRows,
      modelText,
      samples,
      cacheCounts: Object.fromEntries(Object.entries(caches).map(([k, v]) => [k, v.length])),
      modelCached: Object.values(caches).some((paths) => paths.includes('/models/rice-v1/model.onnx')),
      ortCached: Object.values(caches).some((paths) => paths.includes('/ort/ort-wasm-simd-threaded.wasm')),
      errors,
    },
    null,
    2,
  ),
);

await browser.close();
