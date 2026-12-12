import { chromium } from '@playwright/test';

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
const page = await context.newPage();
const logs = [];
page.on('console', (msg) => logs.push(`${msg.type()}: ${msg.text()}`));
page.on('pageerror', (err) => logs.push(`PAGEERROR: ${err.message}`));
page.on('requestfailed', (req) => logs.push(`REQFAIL: ${req.url()} ${req.failure()?.errorText}`));

await page.goto('http://localhost:5173/models', { waitUntil: 'networkidle' });
await page.getByRole('button', { name: 'Load model', exact: true }).click();

const started = Date.now();
let status = 'unknown';
while (Date.now() - started < 120000) {
  const ready = await page.getByText('Loaded in').count();
  const error = await page.locator('text=Model failed to load').count();
  const errText = await page.locator('.tiny').filter({ hasText: /failed|error|timed out/i }).count();
  if (ready) {
    status = 'ready';
    break;
  }
  if (error || errText) {
    status = 'error';
    break;
  }
  await page.waitForTimeout(1000);
}

const body = await page.locator('body').innerText();
console.log(JSON.stringify({ status, logs, snippet: body.slice(0, 1500) }, null, 2));
await page.screenshot({ path: 'artifacts/model-load.png', fullPage: true });
await browser.close();
