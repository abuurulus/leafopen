import { chromium } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const SHOTS = path.join(process.cwd(), 'artifacts', 'tour');
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`CONSOLE: ${msg.text()}`);
});
page.on('pageerror', (err) => errors.push(`PAGEERROR: ${err.message}`));
page.on('requestfailed', (req) => {
  if (!req.url().includes('favicon')) errors.push(`REQFAIL: ${req.url()} ${req.failure()?.errorText}`);
});

const shots = [];
async function shot(name, target = page) {
  const file = path.join(SHOTS, `${name}.png`);
  await target.screenshot({ path: file, fullPage: true });
  shots.push(file);
}

async function visit(route, name) {
  await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await shot(name);
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  return { route, overflow };
}

const layoutChecks = [];

await page.goto(`${BASE}/upload`, { waitUntil: 'networkidle' });
await page.locator('input[type=file]').first().setInputFiles([
  'benchmark/external-rice/Bacterial_Blight/01289.jpg',
  'benchmark/external-rice/Brown_Spot/01903.jpg',
  'benchmark/external-rice/Healthy/02552.jpg',
  'benchmark/external-rice/Leaf_Blast/00001.jpg',
  'benchmark/external-rice/Leaf_Scald/03208.jpg',
  'benchmark/external-rice/Sheath_Blight/00636.jpg',
  'benchmark/external-rice/Leaf_Blast/00001.jpg',
]);
await page.getByText('7 images queued').waitFor();
await shot('upload-queued');
await page.getByRole('button', { name: /Process queue/ }).click();
await page.getByText('Finished').first().waitFor({ timeout: 180000 });
await page.waitForTimeout(1200);
await shot('upload-finished');

layoutChecks.push(await visit('/', '01-dashboard'));
layoutChecks.push(await visit('/library', '02-library'));
layoutChecks.push(await visit('/journal', '03-journal'));
layoutChecks.push(await visit('/models', '04-models'));
layoutChecks.push(await visit('/models?crop=tomato', '05-models-tomato'));
layoutChecks.push(await visit('/settings', '06-settings'));
layoutChecks.push(await visit('/capture', '07-capture'));

// Library detail and manual label modal.
await page.goto(`${BASE}/library`, { waitUntil: 'networkidle' });
await page.locator('.library-tile, .sample-card, .lib-card').first().click().catch(async () => {
  await page.locator('a[href^="/library/"]').first().click();
});
await page.waitForTimeout(800);
await shot('08-library-detail');

const labelButton = page.getByRole('button', { name: /Correct label|Add manual label|Change label/i }).first();
if (await labelButton.count()) {
  await labelButton.click();
  await page.waitForTimeout(400);
  await shot('09-label-modal');
  await page.keyboard.press('Escape');
}

// Mobile pass with the same seeded context.
await page.setViewportSize({ width: 412, height: 915 });
for (const [route, name] of [
  ['/', 'm1-dashboard'],
  ['/library', 'm2-library'],
  ['/journal', 'm3-journal'],
  ['/capture', 'm4-capture'],
  ['/settings', 'm5-settings'],
]) {
  await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await shot(name);
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  layoutChecks.push({ route: `mobile ${route}`, overflow });
}

const db = await page.evaluate(async () => {
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open('leafopen');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const tx = database.transaction(['samples', 'sessions'], 'readonly');
  const all = await new Promise((resolve, reject) => {
    const request = tx.objectStore('samples').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const sessions = await new Promise((resolve, reject) => {
    const request = tx.objectStore('sessions').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return {
    samples: all.map((s) => ({
      fileName: s.fileName,
      status: s.status,
      label: s.prediction?.label ?? s.manual?.label ?? null,
      duplicate: s.duplicate,
      quality: s.quality.level,
      excluded: s.excluded,
    })),
    stats: sessions.map((s) => s.stats),
  };
});

console.log(JSON.stringify({ layoutChecks, db, errors, shots }, null, 2));
await browser.close();
