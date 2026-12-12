import { chromium } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const SHOTS = path.join(process.cwd(), 'artifacts');
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(`PAGEERROR: ${err.message}`));

await page.goto(`${BASE}/upload`, { waitUntil: 'networkidle' });
await page.locator('input[type=file]').first().setInputFiles([
  'benchmark/external-rice/Leaf_Blast/00001.jpg',
  'benchmark/external-rice/Brown_Spot/01903.jpg',
  'benchmark/external-rice/Leaf_Scald/03208.jpg',
]);
await page.getByText('3 images queued').waitFor();
await page.getByRole('button', { name: /Process queue/ }).click();
await page.getByText('Finished').first().waitFor({ timeout: 120000 });
await page.waitForTimeout(1000);

await page.goto(`${BASE}/journal`, { waitUntil: 'networkidle' });
await page.screenshot({ path: path.join(SHOTS, '05-journal.png'), fullPage: true });
const journalText = await page.locator('body').innerText();

// First export: journal mode, review excluded.
const firstDownloadPromise = page.waitForEvent('download', { timeout: 60000 });
await page.locator('.export-card').getByRole('button', { name: 'Export ZIP' }).click();
const firstDownload = await firstDownloadPromise;
const firstPath = path.join(SHOTS, firstDownload.suggestedFilename());
await firstDownload.saveAs(firstPath);

// Second export: include review.
await page.getByText('Include needs-review').click();
const secondDownloadPromise = page.waitForEvent('download', { timeout: 60000 });
await page.locator('.export-card').getByRole('button', { name: 'Export ZIP' }).click();
const secondDownload = await secondDownloadPromise;
const secondPath = path.join(SHOTS, 'with-review-' + secondDownload.suggestedFilename());
await secondDownload.saveAs(secondPath);

console.log(
  JSON.stringify(
    {
      journalHasScore: journalText.includes('journal-ready'),
      firstZip: firstPath,
      secondZip: secondPath,
      firstSize: fs.statSync(firstPath).size,
      secondSize: fs.statSync(secondPath).size,
      errors,
    },
    null,
    2,
  ),
);
await browser.close();
