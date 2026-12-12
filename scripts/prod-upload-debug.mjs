import { chromium } from '@playwright/test';

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
const page = await context.newPage();
page.on('pageerror', (err) => console.log('PAGEERROR', err.message));
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log('CONSOLE', msg.text());
});

await page.goto('http://localhost:4173/upload', { waitUntil: 'networkidle' });
await page.locator('input[type=file]').first().setInputFiles([
  'benchmark/external-rice/Leaf_Blast/00001.jpg',
  'benchmark/external-rice/Brown_Spot/01903.jpg',
]);
await page.getByText('2 images queued').waitFor();
await page.getByRole('button', { name: /Process queue/ }).click();
await page.getByText('Finished').first().waitFor({ timeout: 120000 });
await page.waitForTimeout(1000);

console.log('ROWS');
for (const row of await page.locator('.queue-row').all()) console.log(await row.innerText());
console.log('COUNTS', await page.locator('.card').filter({ hasText: 'Session counts' }).innerText());

const data = await page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('leafopen');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const tx = db.transaction(['samples', 'sessions', 'files'], 'readonly');
  const getAll = (store) =>
    new Promise((resolve, reject) => {
      const request = tx.objectStore(store).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  const [samples, sessions, files] = await Promise.all([
    getAll('samples'),
    getAll('sessions'),
    getAll('files'),
  ]);
  return {
    samples: samples.map((s) => ({
      fileName: s.fileName,
      status: s.status,
      sessionId: s.sessionId,
      id: s.id,
    })),
    sessions: sessions.map((s) => ({ id: s.id, name: s.name, stats: s.stats })),
    files: files.length,
  };
});
console.log(JSON.stringify(data, null, 2));
await page.screenshot({ path: 'artifacts/prod-upload-debug.png', fullPage: true });
await browser.close();
