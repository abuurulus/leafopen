# Testing and proof

LeafOpen is tested at five levels: unit logic, production end-to-end journeys, a real camera
pipeline, an external labelled benchmark, and Android package inspection. Commands below are run from the repository root.

## 1. Unit tests — 55 passing

```bash
npm test
```

| File | Coverage |
| --- | --- |
| `src/lib/classifier.test.ts` | softmax, gating, confidence/margin, review routing |
| `src/lib/duplicate.test.ts` | SHA-256 exact duplicates, pHash advisory, manual-exclusion semantics |
| `src/lib/journal.test.ts` | QC flags, readiness, human review clearing model-review flags |
| `src/lib/quality.test.ts` | resolution gate: 224 px warns and still classifies, sub-128 px blocks |
| `src/lib/export.test.ts` | folder names, collisions, manifest/summary CSV, missing blobs |

Vitest 5, Node environment, no network or model needed.

## 2. Production regression — 60/60 checks

```bash
npm run build
npm run preview -- --port 4173 --strictPort
npm run regression
```

The suite runs against the production preview (service worker enabled) in Chromium, using four
real rice photos from `benchmark/external-rice/` and downloads the actual ZIPs. Run
`python training/download_benchmark.py` first to fetch those images.

It asserts, with hard failures:

- the app boots cross-origin isolated and loads the ONNX model,
- Leaf Blast, Brown Spot and Healthy classify correctly; ambiguous Leaf Scald goes to review,
- re-uploading the identical file keeps both copies, flags exactly one as an exact duplicate,
  points it at the original, and never auto-skips it,
- **the same file twice in one batch** also produces two samples, exactly one duplicate flag,
  and no console errors (verified with a fresh browser profile and IndexedDB inspection),
- the library badge and counts reflect the duplicate,
- default export includes both copies, excludes review, and writes
  `manifest.csv`, `session_summary.csv`, `README.txt`, `MODEL_CARD.md`,
- the manifest marks the review row `no` (not exported), records the duplicate hash/flag, and
  the summary reports the true exported count (4),
- manual exclusion persists after reload, keeps the file on disk, removes it from counts and
  later ZIPs, and updates the summary (3),
- manual relabelling replaces review status, records the reviewer note, clears the model-review
  warning, and exports into `manual/Rice/Brown Spot/`,
- the final export has all four folders/images and 100% journal readiness,
- offline reload still loads the model from Cache Storage with no network,
- six mobile routes have no horizontal overflow, no unnamed buttons, and a working bottom nav,
- there are zero console errors or page errors.

Saved outputs: `artifacts/downloads/journal-*.zip`,
`artifacts/regression/*.png`, `artifacts/regression/m-*.png`.

### What the checks look like

| Check | Screenshot |
| --- | --- |
| Dashboard | `docs/screenshots/dashboard.jpg` |
| Bulk upload finished | `docs/screenshots/bulk-upload.jpg` |
| Duplicate badge | `docs/screenshots/duplicates.jpg` |
| Human label | `docs/screenshots/manual-label.jpg` |
| Offline reload | `docs/screenshots/offline.jpg` |
| Field capture (fake camera) | `docs/screenshots/field-capture.jpg` |
| 150-image app benchmark | `docs/screenshots/benchmark-150.jpg` |

## 3. Camera pipeline

The camera flow was exercised in Chromium with a synthetic 1280×720 Y4M clip:

```bash
chromium --use-fake-device-for-media-stream \
  --use-fake-ui-for-media-stream \
  --use-file-for-fake-video-capture=artifacts/fake-camera.y4m \
  --autoplay-policy=no-user-gesture-required
```

Verified:

- crop-lock modal scans a frame, locks **Rice**, and shows the lock in the camera corner,
- shutter captures a frame, runs the model, and displays **Leaf Blast 93.1%**,
- quality is **good**, one image is stored, live counts update to 1,
- the crop/class/label controls remain usable at 412 px width.

## 4. External benchmark — 98.0% raw / 99.3% through the UI

| Metric | Raw ONNX | Production UI |
| --- | ---: | ---: |
| Images | 150 (25 × 6 classes) | 150 (25 × 6 classes) |
| Top-1 accuracy | 147/150 = **98.0%** | 149/150 = **99.3%** |
| Verified precision | — | 144/145 = **99.31%** |
| Review | — | 5 (all 5 top-1 labels correct) |
| Unusable / failed | — | 0 |
| Speed | — | 150 images in 30.7 s (≈205 ms/image) |
| Source | independent public rice dataset | same files, production build |

The UI run uses front-leaf focus and the default 0.60 confidence / 0.25 margin gates. Its single
accepted error was Sheath Blight → Bacterial Blight at 73.9%. Reproduce with:

```bash
python training/download_benchmark.py --per-class 25
npm run build
npm run preview -- --port 4173 --strictPort
npm run benchmark:ui
```

The run also exposed an over-strict quality gate: all 118 of the 224 × 224 images were marked
`unusable` without inference. The threshold is now 128 px for a hard block and 640 px for a
warning. A 24-image recheck then classified all 24 correctly, and the full 150-image UI run had
zero unusable images. Full method and limitations: [`BENCHMARK.md`](BENCHMARK.md). This is not
field accuracy and not a substitute for the user's own held-out field photos.

## 5. UI audit

- Desktop 1440 px and mobile 412 px screenshots for Dashboard, Capture, Upload, Library,
  Journal, Models and Settings.
- No browser console errors, page errors, unnamed icon buttons, or horizontal overflow on the
  six checked mobile routes.
- Copy is explicit about model coverage: 1 of 37 crops live, 10 verified / 7 beta / 1
  unsupported rice classes, and non-rice crops stored/manual until validated.
- The privacy policy at `/privacy.html` renders with no console errors and no horizontal
  overflow at 1280 px and 412 px; Settings → About links to it.

## 6. Android APK

The GitHub Actions workflow builds `assembleDebug`, uploads the artifact and replaces the rolling
[`android-latest`](https://github.com/abuurulus/leafopen/releases/tag/android-latest) release.
The published APK was downloaded and inspected with `pyaxmlparser` and `zipfile`:

| Field | Value |
| --- | --- |
| Package | `app.leafopen` |
| Version | `0.1.0` (`versionCode 1`) |
| Min / target SDK | 26 / 37 |
| Signing | debug, APK Signature Scheme v2 |
| Permissions | `CAMERA`, `INTERNET` only |
| Bundled assets | `index.html`, 16.6 MB `model.onnx`, 14.8 MB ORT WASM, `privacy.html` |
| Release checksum | `leafopen-debug.apk.sha256` next to the APK |

The WebView camera itself cannot be exercised in CI without a device/emulator; the browser
camera path is covered by the fake-device run above. The APK is a debug build for field testing,
not a Play Store upload.

## Known test limits

- Android APK is built in GitHub Actions; the WebView camera cannot be exercised in CI without
  a device/emulator. The browser camera path is tested with the fake device.
- The user's three Google Drive folders are not in this repository. Once supplied, they are
  scored against human labels and reported as the field benchmark; no accuracy claim is made
  for them yet.
- The regression suite needs the external benchmark images locally. Without them it fails
  early with a clear missing-file error rather than pretending to pass.
