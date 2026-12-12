import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
for (const route of ['/', '/library', '/journal', '/models', '/settings', '/capture']) {
  await page.goto('http://localhost:4173' + route, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  const out = await page.evaluate(() => {
    const vw = window.innerWidth;
    const bad = [];
    for (const el of document.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1 && r.width > 0) {
        bad.push(`${el.tagName.toLowerCase()}.${typeof el.className === 'string' ? el.className : ''} [${Math.round(r.width)}w] ${(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 50)}`);
      }
    }
    return { vw, scrollWidth: document.documentElement.scrollWidth, bad: bad.slice(0, 8) };
  });
  console.log(route, JSON.stringify(out, null, 1));
}
await browser.close();
