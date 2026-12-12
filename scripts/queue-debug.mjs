import { chromium } from '@playwright/test';

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
const page = await context.newPage();
page.on('pageerror', (err) => console.log('PAGEERROR', err.message));
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log('CONSOLE', msg.text());
});

await page.goto('http://localhost:5173/upload', { waitUntil: 'networkidle' });
await page.locator('input[type=file]').first().setInputFiles([
  'benchmark/external-rice/Leaf_Blast/00001.jpg',
  'benchmark/external-rice/Brown_Spot/01903.jpg',
]);
await page.waitForTimeout(300);
console.log('QUEUE ROWS BEFORE:', await page.locator('.queue-row').count());
console.log('BODY QUEUED:', (await page.locator('body').innerText()).includes('2 images queued'));

await page.getByRole('button', { name: /Process queue/ }).click();
for (let i = 0; i < 40; i++) {
  const rows = await page.locator('.queue-row').count();
  const finished = await page.locator('text=Finished').count();
  const working = await page.locator('text=Reading').count();
  const text = await page.locator('.upload-progress').innerText().catch(() => '');
  const stats = text.split('\n').slice(0, 14).join(' | ');
  console.log(i, { rows, finished, working, stats });
  if (finished) break;
  await page.waitForTimeout(1000);
}

const dbSamples = await page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('leafopen');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const tx = db.transaction('samples', 'readonly');
  return await new Promise((resolve, reject) => {
    const request = tx.objectStore('samples').getAll();
    request.onsuccess = () => resolve(request.result.map((s) => s.fileName));
    request.onerror = () => reject(request.error);
  });
});
console.log('DB', dbSamples);
await browser.close();
