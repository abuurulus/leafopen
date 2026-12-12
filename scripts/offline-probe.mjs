import { chromium } from '@playwright/test';

const BASE = 'http://localhost:4173';
const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`PAGEERROR: ${e.message}`));

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.getByText(/WASM · loaded in/).waitFor({ timeout: 120000 });
console.log('online ready');
console.log(
  'caches',
  await page.evaluate(async () => {
    const out = {};
    for (const key of await caches.keys()) {
      const cache = await caches.open(key);
      out[key] = (await cache.keys()).map((r) => r.url);
    }
    return out;
  }),
);

await context.setOffline(true);
await page.goto(BASE, { waitUntil: 'domcontentloaded' });
let loaded = false;
for (let i = 0; i < 30; i++) {
  if (await page.getByText(/WASM · loaded in/).count()) {
    loaded = true;
    break;
  }
  await page.waitForTimeout(1000);
}
const body = await page.locator('body').innerText();
console.log('offline loaded badge', loaded);
console.log('model section', body.split('\n').filter((l) => /model|WASM|offline|error/i.test(l)).join('\n'));

const fetches = await page.evaluate(async () => {
  const main = await fetch('/models/rice-v1/model.onnx')
    .then((r) => `main ${r.status}`)
    .catch((e) => `main ERR ${e.message}`);
  const worker = await new Promise((resolve) => {
    const code = `fetch('/models/rice-v1/model.onnx').then(r=>postMessage('worker '+r.status)).catch(e=>postMessage('worker ERR '+e.message))`;
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = (event) => resolve(event.data);
    w.onerror = (event) => resolve(`worker ERROR event ${event.message}`);
    setTimeout(() => resolve('worker timeout'), 15000);
  });
  return { main, worker };
});
console.log(fetches);
console.log('logs', logs.slice(-20));
await browser.close();
