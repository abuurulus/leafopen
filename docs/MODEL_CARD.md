# LeafOpen model card — Rice Bootstrap v1

| Field | Value |
| --- | --- |
| Model ID | `rice-v1` |
| Version | 1.0.0 (bootstrap) |
| Task | Single-label classification of rice leaf / plant photos into 17 conditions |
| Architecture | EfficientNet-B0, ImageNet-pretrained, fine-tuned |
| Parameters | 4.03 M |
| Input | RGB, short side 256 px → centre crop 224 × 224, bicubic |
| Normalisation | ImageNet mean / std |
| Output | 17 logits → softmax |
| Runtime | ONNX Runtime Web (WASM), on device, inside a Web Worker |
| File size | 16.58 MB (`model.onnx`) |
| Licence | Apache-2.0 |
| Upstream weights | [`Huyt/rice-leaf-disease-efficientnet-b0`](https://huggingface.co/Huyt/rice-leaf-disease-efficientnet-b0) |
| Exported by | `training/export_rice_onnx.py` (PyTorch → ONNX opset 17) |
| Default confidence gate | 0.60 |
| Default top-2 margin gate | 0.25 |

## Classes and evidence gates

The 17 classes are:

Bacterial Blight, Bacterial Streak, Bakanae, Brown Spot, False Smut, Grassy Stunt Virus,
Healthy, Hispa, Leaf Blast, Leaf Scald, Narrow Brown Spot, Neck Blast, Ragged Stunt Virus,
Sheath Blight, Sheath Rot, Stem Rot, Tungro.

LeafOpen does not treat every class equally:

- **Verified (10):** held-out support ≥ 30 images and per-class F1 ≥ 0.85 — Bacterial Blight,
  Brown Spot, Healthy, Hispa, Leaf Blast, Leaf Scald, Narrow Brown Spot, Neck Blast,
  Sheath Blight, Tungro.
- **Beta (7):** small held-out support (15 images) but the class is still available with a beta
  badge and review prompts — Bacterial Streak, Bakanae, False Smut, Grassy Stunt Virus,
  Ragged Stunt Virus, Sheath Rot, Stem Rot.
- **Unsupported:** Leaf Smut. The public source dataset labelled blast images as leaf smut
  (1,460 of 1,500 files conflicted). LeafOpen does not predict it.

## Training data

Derived from the public *Rice Leaf Disease Images* collection (~29.4k files, 18 folders), as
documented by the upstream model author:

- Leaf Smut dropped after label auditing (1,460/1,500 files were named `BLAST*` and showed
  blast lesions; some were byte-identical to Leaf Blast images).
- 1,839 exact-duplicate files collapsed; 45 hash groups had conflicting labels.
- Group-aware split by source-leaf identity to prevent augmented copies of the same leaf
  appearing in both train and test.
- Final split: **18,601 train / 3,984 validation / 3,984 test** (70/15/15), with zero group
  overlap.

This is a third-party dataset. LeafOpen did not collect it and cannot vouch for every label.
The Leaf Smut audit shows why image-level label noise is a real risk.

## Held-out metrics (upstream author's grouped test set, n = 3,984)

| Metric | Score |
| --- | --- |
| Accuracy | **97.09%** |
| Macro-F1 | **94.73%** |

Per-class F1:

| Class | Precision | Recall | F1 | Support |
| --- | ---: | ---: | ---: | ---: |
| Bacterial Blight | 0.981 | 0.984 | 0.983 | 579 |
| Bacterial Streak | 0.812 | 0.867 | 0.839 | 15 |
| Bakanae | 1.000 | 1.000 | 1.000 | 15 |
| Brown Spot | 0.972 | 0.976 | 0.974 | 632 |
| False Smut | 1.000 | 0.933 | 0.966 | 15 |
| Grassy Stunt Virus | 0.933 | 0.933 | 0.933 | 15 |
| Healthy | 0.942 | 0.952 | 0.947 | 442 |
| Hispa | 0.924 | 0.913 | 0.918 | 333 |
| Leaf Blast | 0.954 | 0.961 | 0.957 | 513 |
| Leaf Scald | 0.990 | 0.992 | 0.991 | 385 |
| Narrow Brown Spot | 0.989 | 0.989 | 0.989 | 269 |
| Neck Blast | 1.000 | 1.000 | 1.000 | 150 |
| Ragged Stunt Virus | 0.933 | 0.933 | 0.933 | 15 |
| Sheath Blight | 1.000 | 0.957 | 0.978 | 93 |
| Sheath Rot | 1.000 | 0.533 | 0.696 | 15 |
| Stem Rot | 1.000 | 1.000 | 1.000 | 15 |
| Tungro | 1.000 | 1.000 | 1.000 | 483 |

Rare-class F1 is unstable: with 15 test images, one image moves F1 by roughly 0.07. Treat the
beta badges as honest uncertainty, not decoration.

## Independent export check (LeafOpen, external 6-class set)

A separate public dataset (`Project-AgML/rice_leaf_disease_classification`, 150 images,
25 per class) was downloaded **after** the checkpoint was fixed, then scored through the shipped
ONNX pipeline:

| Metric | Result |
| --- | --- |
| Accuracy | **98.0%** (147/150) |
| Errors | 3 |
| Confusions | Sheath Blight → Bacterial Blight; Brown Spot → Narrow Brown Spot; Leaf Scald → Narrow Brown Spot |

The same files were then replayed through the production app UI (quality gate, front-leaf focus,
confidence 0.60 and top-2 margin 0.25) on 2026-12-13:

| Metric | Result |
| --- | ---: |
| Top-1 accuracy | **99.3%** (149/150) |
| Verified predictions | 145, of which 144 correct (**99.31% precision**) |
| Routed to review | 5 (all five top-1 labels correct) |
| Unusable / failed | 0 |
| Single accepted error | Sheath Blight → Bacterial Blight, 73.9% confidence |

This is an external sanity check, **not field validation**. The dataset is small, its split is
unknown, and it may share capture conditions with the training collection. The honest field
benchmark is the user's own photos, scored against human-confirmed labels. The app-level run is
reproduced by `npm run benchmark:ui`; evidence is in
[`training/experiments/ui-benchmark-2026-12-13/result.json`](../training/experiments/ui-benchmark-2026-12-13/result.json).

## Preprocessing and gating

1. Decode the image, honour EXIF orientation, cover-crop the centre square.
2. Resize to 256 px on the short side, centre-crop 224, bicubic.
3. Normalise with ImageNet mean/std; NCHW float32 batch of 1.
4. Softmax the 17 logits.
5. Gate the top prediction:
   - confidence < 0.60 → **Needs review**
   - top-1 minus top-2 < 0.25 → **Needs review**
   - unsupported / unmapped label → **Needs review**
   - otherwise the class's gate (verified / beta) is shown.
6. The UI always shows the measured confidence, the runner-up, and the reason for review.
   It never forces a disease label.

## Intended use

Decision support and record keeping for rice disease triage by growers, students, extension
workers and researchers. Photos and predictions stay on the device. The journal export records
model version, confidence, margin, quality checks and duplicate status so a human can audit
every image.

## Out of scope / limitations

- **Not a diagnostic device.** Do not use it as the sole basis for pesticide or fungicide
  decisions. Confirm with an agronomist or plant clinic.
- **Rice only in this release.** All other crops are stored, quality-checked, manually
  labelable and exportable, but their classifier is not live. The app says so.
- **Single-source evaluation.** The upstream test split is from one public collection. The
  lab/field confound in that collection may inflate accuracy.
- **Whole-plant and panicle diseases.** Bakanae, False Smut and Neck Blast are not reliably
  diagnosed from one leaf; the app shows this guidance and routes weak results to review.
- **Out-of-distribution inputs.** Other crops, drawings, screenshots, severe blur, extreme
  glare and composite images can produce a confident wrong answer. Quality checks and the
  review gate reduce this but cannot eliminate it.
- **No severity grading.** The model predicts a condition, not lesion severity or yield loss.

## Privacy

Inference happens locally in the browser/WebView. No image, label or session is uploaded to a
LeafOpen server. The app has no API keys and makes no inference API calls.

## Licence and attribution

The upstream model and this ONNX export are distributed under **Apache-2.0**. See
[`NOTICE`](../NOTICE) for attribution. The LeafOpen application code is MIT-licensed; see
[`LICENSE`](../LICENSE).
