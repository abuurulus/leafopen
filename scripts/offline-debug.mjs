import { chromium } from '@playwright/test';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
const page = await context.newPage();
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`PAGEERROR: ${e.message}`));

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.getByText(/WASM · loaded in/).waitFor({ timeout: 120000 });
console.log('online loaded', await page.evaluate(() => caches.keys()));
console.log('cache entries', await page.evaluate(async () => {
  const out = {};
  for (const key of await caches.keys()) {
    const cache = await caches.open(key);
    out[key] = (await cache.keys()).map((r) => r.url);
  }
  return out;
}));

await context.setOffline(true);
await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(15000);
const body = await page.locator('body').innerText();
console.log('offline body', body.slice(0, 1200));
console.log('logs', logs.slice(-30));
await page.screenshot({ path: 'artifacts/regression/offline-debug.png', fullPage: true });
await browser.close();
