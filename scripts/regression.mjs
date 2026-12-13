/**
 * LeafOpen production regression suite.
 *
 * Runs against `vite preview` (service worker enabled) and asserts the real
 * user journeys: model inference, duplicate handling, manual exclusion,
 * manual relabelling, journal export contents, offline reload and mobile layout.
 *
 *   npm run build
 *   npm run preview -- --port 4173 --strictPort
 *   node scripts/regression.mjs
 */
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const ROOT = process.cwd();
const SHOTS = path.join(ROOT, 'artifacts', 'regression');
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(path.join(ROOT, 'artifacts', 'downloads'), { recursive: true });

const files = {
  blast: path.join(ROOT, 'benchmark/external-rice/Leaf_Blast/00001.jpg'),
  brown: path.join(ROOT, 'benchmark/external-rice/Brown_Spot/01903.jpg'),
  healthy: path.join(ROOT, 'benchmark/external-rice/Healthy/02571.jpg'),
  scald: path.join(ROOT, 'benchmark/external-rice/Leaf_Scald/03208.jpg'),
};

const passed = [];
function check(name, condition, detail = '') {
  assert.ok(condition, `${name}${detail ? ` — ${detail}` : ''}`);
  passed.push(name);
}

async function readSamples(page) {
  return page.evaluate(async () => {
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
      id: s.id,
      fileName: s.fileName,
      sha256: s.sha256,
      status: s.status,
      label: s.manual?.label ?? s.prediction?.label,
      confidence: s.prediction?.confidence,
      exactDuplicate: Boolean(s.duplicate?.exact),
      duplicateOf: s.duplicate?.exactOf,
      excluded: Boolean(s.excluded),
      reviewed: Boolean(s.reviewed),
      manual: Boolean(s.manual),
      journal: (s.journal ?? []).map((f) => `${f.severity}:${f.code}`),
      quality: s.quality?.level,
    }));
  });
}

async function waitForSamples(page, count, timeout = 180_000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const samples = await readSamples(page);
    if (samples.length === count) return samples;
    await page.waitForTimeout(500);
  }
  throw new Error(`Timed out waiting for ${count} samples`);
}

async function upload(page, paths) {
  await page.goto(`${BASE}/upload`, { waitUntil: 'networkidle' });
  await page.locator('input[type=file]').first().setInputFiles(paths);
  await page.getByText(`${paths.length} image${paths.length === 1 ? '' : 's'} queued.`).waitFor();
  await page.getByRole('button', { name: /Process queue/ }).click();
}

async function saveDownload(page, label) {
  const downloadPromise = page.waitForEvent('download', { timeout: 120_000 });
  await page.locator('.export-card').getByRole('button', { name: 'Export ZIP' }).click();
  const download = await downloadPromise;
  const target = path.join(ROOT, 'artifacts', 'downloads', label);
  await download.saveAs(target);
  return target;
}

function unzip(file) {
  return unzipSync(new Uint8Array(fs.readFileSync(file)));
}

function text(zip, name) {
  const entry = zip[name];
  assert.ok(entry, `ZIP is missing ${name}`);
  return strFromU8(entry);
}

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  acceptDownloads: true,
});
const page = await context.newPage();
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (error) => errors.push(`PAGEERROR: ${error.message}`));

try {
  // 1. App shell + on-device model.
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.getByText(/WASM · loaded in/).waitFor({ timeout: 180_000 });
  assert.equal(await page.evaluate(() => crossOriginIsolated), true);
  check('desktop app boots and loads the rice model', true);
  await page.screenshot({ path: path.join(SHOTS, '01-dashboard.png'), fullPage: true });

  // 2. First upload: four labelled reference photos.
  await upload(page, [files.blast, files.brown, files.healthy, files.scald]);
  let samples = await waitForSamples(page, 4);
  const blast = samples.find((s) => s.fileName === '00001.jpg');
  const brown = samples.find((s) => s.fileName === '01903.jpg');
  const healthy = samples.find((s) => s.fileName === '02571.jpg');
  const scald = samples.find((s) => s.fileName === '03208.jpg');
  check('first batch processed all four images', Boolean(blast && brown && healthy && scald));
  check('Leaf Blast is labelled Leaf Blast', blast?.label === 'Leaf Blast', blast?.label);
  check('Brown Spot is labelled Brown Spot', brown?.label === 'Brown Spot', brown?.label);
  check('Healthy is labelled Healthy', healthy?.label === 'Healthy', healthy?.label);
  check('ambiguous Leaf Scald is routed to review', scald?.status === 'review', scald?.status);
  check(
    'all first-batch captures pass quality',
    samples.every((s) => s.quality === 'good'),
    samples.map((s) => `${s.fileName}:${s.quality}`).join(', '),
  );
  await page.screenshot({ path: path.join(SHOTS, '02-upload-finished.png'), fullPage: true });

  // 3. Exact duplicate: counted, flagged, never auto-skipped.
  await upload(page, [files.blast]);
  samples = await waitForSamples(page, 5);
  const copies = samples.filter((s) => s.sha256 === blast.sha256);
  check('re-uploading the same bytes keeps both images', copies.length === 2);
  check('exactly one copy is flagged as an exact duplicate', copies.filter((s) => s.exactDuplicate).length === 1);
  check('the flagged copy points at the original', copies.some((s) => s.exactDuplicate && s.duplicateOf === copies.find((c) => !c.exactDuplicate)?.id));
  const duplicate = copies.find((s) => s.exactDuplicate);
  const original = copies.find((s) => !s.exactDuplicate);

  await page.goto(`${BASE}/library`, { waitUntil: 'networkidle' });
  await page.getByText('Duplicate', { exact: true }).first().waitFor();
  check('library shows the duplicate badge', true);
  await page.screenshot({ path: path.join(SHOTS, '03-library-duplicate.png'), fullPage: true });

  // 4. Default journal export: duplicate included, review excluded.
  await page.goto(`${BASE}/journal`, { waitUntil: 'networkidle' });
  await page.getByText('journal-ready').waitFor();
  const firstZipPath = await saveDownload(page, 'journal-default.zip');
  const firstZip = unzip(firstZipPath);
  const firstNames = Object.keys(firstZip);
  check('default export includes both duplicate copies', firstNames.includes('verified/Rice/Leaf Blast/00001.jpg') && firstNames.includes('verified/Rice/Leaf Blast/00001_2.jpg'));
  check('default export excludes the review image', !firstNames.some((name) => name.startsWith('review/')));
  check('export writes the expected verified folders', firstNames.includes('verified/Rice/Brown Spot/01903.jpg') && firstNames.includes('verified/Rice/Healthy/02571.jpg'));
  check('export ships manifest, summary, README and model card', ['manifest.csv', 'session_summary.csv', 'README.txt', 'MODEL_CARD.md'].every((name) => firstNames.includes(name)));

  const firstManifest = text(firstZip, 'manifest.csv');
  const firstSummary = text(firstZip, 'session_summary.csv');
  const reviewRow = firstManifest.split(/\r?\n/).find((row) => row.includes('03208.jpg'));
  check('review row is present but marked not exported', reviewRow?.startsWith('no,,03208.jpg'), reviewRow);
  check('duplicate hash is recorded in the manifest', (firstManifest.match(/duplicate_exact/g) ?? []).length >= 1);
  check('manifest records the exact duplicate flag', firstManifest.split(/\r?\n/).some((row) => row.includes('00001.jpg') && row.includes(',yes,') && row.includes('Exact duplicate file')));
  check('summary reports four exported images', firstSummary.includes('exported_images,4'), firstSummary.slice(0, 300));
  check('README documents the no-auto-skip policy', text(firstZip, 'README.txt').includes('never auto-deletes or auto-skips'));

  // 5. Manual exclusion: the duplicate is removed from counts/exports, not deleted.
  await page.goto(`${BASE}/library/${duplicate.id}`, { waitUntil: 'networkidle' });
  await page.getByText('Exact duplicate', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Exclude from counts', exact: true }).click();
  await page.getByText('Excluded from counts and default exports.', { exact: true }).waitFor();
  await page.getByText('Excluded', { exact: true }).first().waitFor();
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByText('Excluded', { exact: true }).first().waitFor();
  check('manual exclusion persists after reload', true);

  let afterExclude = await readSamples(page);
  const excluded = afterExclude.find((s) => s.id === duplicate.id);
  check('excluded sample is kept in local storage', Boolean(excluded));
  check('excluded sample is marked excluded', excluded.excluded === true);
  check('original image remains counted', afterExclude.find((s) => s.id === original.id)?.excluded === false);

  await page.goto(`${BASE}/library`, { waitUntil: 'networkidle' });
  const libraryCopy = await page.locator('body').innerText();
  check('library header excludes the excluded copy from labelled counts', libraryCopy.includes('5 images · 3 counted with a label · 1 needs attention'), libraryCopy.slice(0, 220));

  // 6. Re-export: excluded image and review image are both skipped.
  await page.goto(`${BASE}/journal`, { waitUntil: 'networkidle' });
  const secondZipPath = await saveDownload(page, 'journal-excluded.zip');
  const secondZip = unzip(secondZipPath);
  const secondNames = Object.keys(secondZip);
  const secondManifest = text(secondZip, 'manifest.csv');
  const secondSummary = text(secondZip, 'session_summary.csv');
  check('excluded duplicate is no longer written to the ZIP', !secondNames.includes('verified/Rice/Leaf Blast/00001_2.jpg'));
  check('only the original copy remains', secondNames.includes('verified/Rice/Leaf Blast/00001.jpg'));
  check('excluded row is marked not exported', secondManifest.split(/\r?\n/).some((row) => row.includes('00001.jpg') && row.startsWith('no,,')));
  check('summary reports three exported images', secondSummary.includes('exported_images,3'), secondSummary.slice(0, 300));

  // 7. Manual relabel: a human can override the review image.
  const reviewSample = afterExclude.find((s) => s.fileName === '03208.jpg');
  await page.goto(`${BASE}/library/${reviewSample.id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Add manual label' }).click();
  await page.locator('#label-class').selectOption('brown_spot');
  await page.locator('#label-note').fill('Confirmed with field officer on the lower leaf.');
  await page.getByRole('button', { name: 'Save label' }).click();
  await page.getByText('Label saved: Rice · Brown Spot').waitFor();
  await page.getByRole('heading', { name: 'Human label' }).waitFor();
  await page.getByText('Reviewed', { exact: true }).waitFor();
  await page.getByText('Human-reviewed label').waitFor();
  check('manual label replaces the review status', true);
  check('model-review warning clears after human review', !(await page.locator('body').innerText()).includes('Needs expert review'));

  const afterLabel = await readSamples(page);
  const labelled = afterLabel.find((s) => s.id === reviewSample.id);
  check('manual label persisted with reviewer note', labelled.status === 'manual' && labelled.manual && labelled.reviewed);
  await page.screenshot({ path: path.join(SHOTS, '04-manual-label.png'), fullPage: true });

  // 8. Final export: manual folder, ready score.
  await page.goto(`${BASE}/journal`, { waitUntil: 'networkidle' });
  const finalZipPath = await saveDownload(page, 'journal-final.zip');
  const finalZip = unzip(finalZipPath);
  const finalNames = Object.keys(finalZip);
  const finalManifest = text(finalZip, 'manifest.csv');
  const finalSummary = text(finalZip, 'session_summary.csv');
  check('manual label exports into the manual folder', finalNames.includes('manual/Rice/Brown Spot/03208.jpg'));
  check('manual note is recorded in the manifest', finalManifest.includes('Confirmed with field officer'));
  check('final summary reports four exported images', finalSummary.includes('exported_images,4'), finalSummary.slice(0, 300));
  check('journal readiness reaches 100%', (await page.locator('body').innerText()).includes('100% journal-ready'));

  // 9. Offline reload: shell and model come from the service worker cache.
  await context.setOffline(true);
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.getByText(/WASM · loaded in/).waitFor({ timeout: 120_000 });
  const offlineState = await page.evaluate(async () => ({
    controlled: Boolean(navigator.serviceWorker.controller),
    caches: await caches.keys(),
  }));
  check('service worker controls the offline page', offlineState.controlled);
  check('model and ORT runtimes are cached', offlineState.caches.includes('leafopen-models-v1') && offlineState.caches.includes('leafopen-ort-v1'), offlineState.caches.join(','));
  check('model still loads with the network offline', true);
  await page.screenshot({ path: path.join(SHOTS, '05-offline.png'), fullPage: true });
  await context.setOffline(false);

  // 10. Mobile: no horizontal overflow and the bottom nav is usable.
  await page.setViewportSize({ width: 412, height: 915 });
  for (const [name, route] of [
    ['dashboard', '/'],
    ['library', '/library'],
    ['journal', '/journal'],
    ['models', '/models'],
    ['settings', '/settings'],
    ['capture', '/capture'],
  ]) {
    await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle' });
    const layout = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      navDisplay: getComputedStyle(document.querySelector('.mobile-nav')).display,
      unnamedButtons: [...document.querySelectorAll('button')].filter(
        (button) => !(button.innerText.trim() || button.getAttribute('aria-label') || button.getAttribute('title')),
      ).length,
    }));
    check(`mobile ${name} has no horizontal overflow`, layout.scrollWidth <= layout.innerWidth + 1, `${layout.scrollWidth} > ${layout.innerWidth}`);
    check(`mobile ${name} has no unnamed buttons`, layout.unnamedButtons === 0);
    if (name !== 'capture') check(`mobile ${name} shows bottom navigation`, layout.navDisplay !== 'none');
    await page.screenshot({ path: path.join(SHOTS, `m-${name}.png`), fullPage: true });
  }

  check('no browser console or page errors', errors.length === 0, errors.join(' | '));

  // 11. Same-batch exact duplicates: a fresh profile uploads one file twice in
  // a single picker selection. Both must be stored; exactly one is flagged.
  const fresh = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const freshPage = await fresh.newPage();
  const freshErrors = [];
  freshPage.on('console', (msg) => {
    if (msg.type() === 'error') freshErrors.push(msg.text());
  });
  freshPage.on('pageerror', (error) => freshErrors.push(error.message));
  await freshPage.goto(`${BASE}/upload`, { waitUntil: 'networkidle' });
  await freshPage.locator('input[type=file]').first().setInputFiles([files.blast, files.blast]);
  await freshPage.getByText('2 images queued.').waitFor();
  await freshPage.getByRole('button', { name: /Process queue/ }).click();
  const sameBatch = await (async () => {
    const started = Date.now();
    while (Date.now() - started < 120_000) {
      const all = await readSamples(freshPage);
      if (all.length === 2) return all;
      await freshPage.waitForTimeout(500);
    }
    throw new Error('Timed out waiting for the same-batch duplicate pair');
  })();
  check('same-batch duplicate stores both copies', sameBatch.length === 2);
  check(
    'same-batch duplicate flags exactly one copy',
    sameBatch.filter((sample) => sample.exactDuplicate).length === 1,
    sameBatch.map((sample) => sample.exactDuplicate).join(','),
  );
  check('same-batch duplicate has no console errors', freshErrors.length === 0, freshErrors.join(' | '));
  await fresh.close();

  console.log(
    JSON.stringify(
      {
        base: BASE,
        passed: passed.length,
        checks: passed,
        zip: {
          first: path.relative(ROOT, firstZipPath),
          second: path.relative(ROOT, secondZipPath),
          final: path.relative(ROOT, finalZipPath),
        },
        errors,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
