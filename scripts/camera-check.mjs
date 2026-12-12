import { chromium } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const SHOTS = path.join(process.cwd(), 'artifacts', 'camera');
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
    `--use-file-for-fake-video-capture=${path.join(process.cwd(), 'artifacts', 'fake-camera.y4m')}`,
  ],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  permissions: ['camera'],
});
const page = await context.newPage();
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(`PAGEERROR: ${err.message}`));

await page.goto(`${BASE}/capture`, { waitUntil: 'networkidle' });
await page.locator('video').waitFor({ timeout: 30000 });
await page.waitForTimeout(2000);

const cameraLive = await page.locator('video').evaluate((video) => ({
  width: video.videoWidth,
  height: video.videoHeight,
  paused: video.paused,
}));

// Lock the crop through the modal.
await page.getByRole('button', { name: 'Scan & lock crop' }).click();
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(SHOTS, '01-crop-lock-modal.png'), fullPage: true });
await page.getByRole('button', { name: 'Lock crop', exact: true }).last().click();
await page.waitForTimeout(700);
const lockText = await page.locator('body').innerText();

// Wait for the model to be ready, then shoot.
await page.getByText(/on-device · ready/).waitFor({ timeout: 120000 });
await page.getByRole('button', { name: 'Capture leaf photo' }).click();
await page.getByText('Last capture').waitFor();
await page.waitForTimeout(3000);

const body = await page.locator('body').innerText();
const result = await page.evaluate(async () => {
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
    source: s.source,
    status: s.status,
    label: s.prediction?.label,
    confidence: s.prediction?.confidence,
    quality: s.quality.level,
    width: s.width,
    height: s.height,
    reasons: s.prediction?.reasons,
  }));
});

await page.screenshot({ path: path.join(SHOTS, '02-captured.png'), fullPage: true });
await page.setViewportSize({ width: 412, height: 915 });
await page.goto(`${BASE}/capture`, { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);
await page.screenshot({ path: path.join(SHOTS, '03-mobile-camera.png'), fullPage: true });

console.log(
  JSON.stringify(
    {
      cameraLive,
      cropLocked: !lockText.includes('Crop lock missing'),
      hasLastCapture: body.includes('Model confidence'),
      result,
      errors,
    },
    null,
    2,
  ),
);
await browser.close();
