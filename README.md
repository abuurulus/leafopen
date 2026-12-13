# LeafOpen

**Field diagnostics, measured.** On-device crop/leaf disease recognition with live counts,
bulk upload, duplicate transparency and journal-ready folder exports.

LeafOpen is a local-first PWA and Android app for photographing leaves in the field. It runs a
4.03M-parameter EfficientNet-B0 classifier **on the phone** with ONNX Runtime Web — no Gemini,
no paid vision API, no photo upload, no API key. Every prediction exposes its confidence and
top-2 margin; weak images go to **Needs review** instead of a forced disease name.

![LeafOpen dashboard](docs/screenshots/dashboard.jpg)

## What is live today

| Area | Status |
| --- | --- |
| Rice classifier | **Live** — 17 conditions, 10 verified, 7 beta, Leaf Smut disabled |
| Other 36 crops | Taxonomy + photo storage + quality checks + manual labels + export; **no classifier yet** |
| Field camera | Crop lock, front-leaf focus, shutter capture, live per-class counts |
| Bulk upload | 500–2,000 photos, streaming batch inference, per-image failure reasons |
| Duplicates | Exact SHA-256 duplicate is flagged and **counted**; manual exclusion only; different angles are never merged |
| Journal export | ZIP folders, `manifest.csv`, `session_summary.csv`, `README.txt`, `MODEL_CARD.md` |
| Offline | App shell, model and existing sessions work without a network after first load |
| Privacy | Photos and labels stay in IndexedDB/OPFS on the device |

The 37-crop / 251-class registry is complete, but model support is **gated per class**. The app
shows 1 of 37 crops live. Unsupported crops are not guessed; they are stored, quality-checked,
manually labelable and exportable until a validated model exists.

### Verified vs beta

- **Verified (10):** Bacterial Blight, Brown Spot, Healthy, Hispa, Leaf Blast, Leaf Scald,
  Narrow Brown Spot, Neck Blast, Sheath Blight, Tungro.
- **Beta (7):** Bacterial Streak, Bakanae, False Smut, Grassy Stunt Virus, Ragged Stunt Virus,
  Sheath Rot, Stem Rot.
- **Unsupported:** Leaf Smut — 1,460 of 1,500 public "smut" files were labelled blast and some
  were byte-identical to blast images.

## Accuracy, stated honestly

| Evidence | Result |
| --- | --- |
| Upstream held-out test (grouped by leaf, n = 3,984) | **97.09% accuracy**, **94.73% macro-F1** |
| LeafOpen independent 6-class set (n = 150), raw ONNX | **98.0%** (147/150), 3 adjacent-class errors |
| Same 150 images through the production app UI | **99.3%** top-1 (149/150); 145 verified, 144 correct; 5 review; 0 unusable |
| LeafOpen retrain, same 150-image set | 97.3% (146/150) — **failed promotion**, not shipped |
| Live field photos (user's Pixel 7 Pro) | **Pending** — the three Drive folders still need to be supplied |

Neither external number is field accuracy. They are a small sanity check with 25 images per
class. The UI run uses front-leaf focus and the review gates; its single accepted error was
Sheath Blight → Bacterial Blight at 73.9%, and all five review cases happened to be correct. A
full retraining attempt on the noisier 18-class public set scored 79.1% on its own stricter
group-aware held-out split (76.3% macro-F1) and failed the promotion gate, so the bootstrap
checkpoint remains live. Negative results are documented, not hidden: see
[`training/experiments/rice-v2/`](training/experiments/rice-v2/README.md). The
model card, per-class table and failure cases are in [`docs/MODEL_CARD.md`](docs/MODEL_CARD.md)
and [`docs/BENCHMARK.md`](docs/BENCHMARK.md). The review gate exists because real fields are
harder than any benchmark.

<p align="center">
  <img src="docs/screenshots/field-capture.jpg" alt="Field capture with crop lock and live counts" width="720">
</p>

## Journal QC, not blind sorting

Bulk uploads produce a manifest that records what happened to every image, including the ones
that were **not** exported:

- quality warnings (blur, exposure, glare, resolution, compression),
- exact duplicate hash + pointer to the original,
- model version, confidence, top-2 margin and support gate,
- human label, reviewer note and review status,
- exclusion state and the reason a row was skipped.

Exact duplicates are never auto-deleted or auto-skipped. Re-uploading the same bytes adds a
second counted image with a non-blocking **Duplicate** badge; the user decides whether to
exclude it. Photos of the same leaf at a different angle, lighting or resolution are different
files and are not treated as duplicates.

<p align="center">
  <img src="docs/screenshots/journal.jpg" alt="Journal export readiness, issue breakdown and manifest contents" width="760">
</p>

| Bulk upload | Duplicate transparency |
| --- | --- |
| ![Bulk upload](docs/screenshots/bulk-upload.jpg) | ![Duplicate badge](docs/screenshots/duplicates.jpg) |

## Quick start

```bash
git clone https://github.com/abuurulus/leafopen.git
cd leafopen
npm ci
npm run dev          # http://localhost:5173
```

Production build and local preview:

```bash
npm run build
npm run preview -- --port 4173 --strictPort
```

Requirements: Node ≥ 24 (Capacitor CLI requirement), npm. The 16.6 MB model and 15 MB ORT WASM runtime live in
`public/`; `scripts/sync-ort.mjs` copies the runtime before dev/build.

## Tests

```bash
npm test           # 55 unit tests
npx tsc -b         # typecheck
npm run regression # 60 production checks; needs benchmark images + preview running
npm run benchmark:ui # 150-image app-level accuracy gate; same prerequisites
```

The regression suite drives real uploads, duplicates, manual exclusion, manual relabelling,
ZIP contents, offline reload and mobile layouts in Chromium. It asserts **zero console errors**.
The app-level benchmark uploads all 150 external images through the real UI and fails if
accuracy drops below 95%, any image becomes unusable, or verified precision falls below 95%.
See [`docs/TESTING.md`](docs/TESTING.md) for every check and the camera proof.

## Deploy

- **PWA:** Render static blueprint in [`render.yaml`](render.yaml); free, static, never sleeps.
- **APK:** GitHub Actions builds a debug APK and publishes the rolling
  [`android-latest`](https://github.com/abuurulus/leafopen/releases/tag/android-latest) release.
- **Play Store:** requires a publisher-owned release keystore and AAB; the exact path is in
  [`docs/DEPLOY.md`](docs/DEPLOY.md).

No server, API key or paid inference service is involved.

## How it works

```
Camera / file picker
        │
        ▼
Canvas crop + quality checks (blur, exposure, glare, resolution)
        │
        ▼
SHA-256 duplicate index + optional pHash advisory
        │
        ▼
Web Worker ── ONNX Runtime Web (WASM) ── rice-v1.onnx (16.6 MB)
        │
        ▼
Softmax → confidence + margin gate → verified / beta / review
        │
        ▼
IndexedDB samples + blobs in OPFS
        │
        ▼
client-zip stream → verified/ and manual/ crop-disease folders + CSV
```

- React 19 + TypeScript + Vite 8, custom CSS design system.
- Zustand state, IndexedDB (`idb`) for metadata, OPFS for original blobs.
- `client-zip` streaming export with an in-memory fallback.
- PWA service worker precaches the shell; runtime caches hold the model and ORT runtime.
- No analytics, no tracking, no remote inference.

## Android

Capacitor 9 wraps the same build in a WebView. The APK includes the model and runtime, so it
works offline after install. Camera access is declared in `AndroidManifest.xml` and handled by
Capacitor's permission bridge.

```text
https://github.com/abuurulus/leafopen/releases/download/android-latest/leafopen-debug.apk
```

The debug APK is for field testing, not a Play Store upload. Build instructions and signing
notes are in [`docs/DEPLOY.md`](docs/DEPLOY.md).

## Roadmap

1. Field benchmark against the user's three Google Drive folders and human labels.
2. Retrain rice with the field images; promote/demote class gates from measured results.
3. Add validated classifiers for the remaining crops in priority order (bean, chilli, tomato,
   cucumber, eggplant, okra, gourds, banana, papaya, brassicas...).
4. Play Store release with a publisher keystore and signed AAB.

Non-rice crops stay **manual/unlabeled** until step 3 passes its own external benchmark. The app
does not ship a fake class list to look complete.

## Privacy

No account, no analytics, no advertising and no image upload. Photos, labels and sessions stay in
IndexedDB/OPFS on the device. The full policy served with the app is
[`public/privacy.html`](public/privacy.html); it is also linked from Settings → About.

## Licence

- Application code: MIT — see [`LICENSE`](LICENSE).
- Rice bootstrap weights: Apache-2.0, upstream
  [`Huyt/rice-leaf-disease-efficientnet-b0`](https://huggingface.co/Huyt/rice-leaf-disease-efficientnet-b0).
  Attribution is in [`NOTICE`](NOTICE) and the model card.

LeafOpen is decision support, not a diagnostic device. Confirm treatment decisions with an
agronomist or plant clinic.
