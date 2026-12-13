# External benchmark — Rice Bootstrap v1

This is the measured evidence behind the accuracy claims in the app. It is deliberately
separate from the upstream model card: the model was exported, then scored on a dataset it was
not trained on by LeafOpen.

## Dataset

| Field | Value |
| --- | --- |
| Dataset | [`Project-AgML/rice_leaf_disease_classification`](https://huggingface.co/datasets/Project-AgML/rice_leaf_disease_classification) |
| Images | 150 (25 per class) |
| Classes | Bacterial Blight, Brown Spot, Healthy, Leaf Blast, Leaf Scald, Sheath Blight |
| Download | Hugging Face datasets server, `train` split, sampled by class |
| Selection | First 25 rows per class encountered, capped at 4,000 scanned rows |
| Leakage control | Dataset is independent of the upstream model's training collection |
| Labels | Dataset-provided; **not re-audited image by image** |
| Stored locally | `benchmark/external-rice/` (excluded from git due to size/licence) |

The images are **not** committed. Run `python training/download_benchmark.py` to fetch them.

## Method

1. Load the exact shipped `public/models/rice-v1/model.onnx`.
2. Use the app's preprocessing: EXIF transpose, centre square crop, short side 256, centre crop
   224, bicubic, ImageNet normalisation.
3. Argmax over 17 logits.
4. Compare with the dataset label. No threshold gating is applied in this benchmark, so these
   numbers measure raw classifier accuracy, **not** the app's review routing.

Command:

```bash
python training/download_benchmark.py
python training/evaluate_onnx_benchmark.py
```

The run wrote `training/external_benchmark.json` (per-image truth, prediction, confidence,
top-3). `evaluate_onnx_benchmark.py` is deterministic.

## Result

| Metric | Result |
| --- | --- |
| Accuracy | **147 / 150 = 98.0%** |
| Macro accuracy (mean per class) | 98.7% |
| Errors | 3 |

| Class | Correct / total | Accuracy |
| --- | ---: | ---: |
| Leaf Blast | 25 / 25 | 100% |
| Bacterial Blight | 25 / 25 | 100% |
| Healthy | 25 / 25 | 100% |
| Sheath Blight | 24 / 25 | 96% |
| Brown Spot | 24 / 25 | 96% |
| Leaf Scald | 24 / 25 | 96% |

Confusions:

| Truth | Prediction | Count |
| --- | --- | ---: |
| Sheath Blight | Bacterial Blight | 1 |
| Brown Spot | Narrow Brown Spot | 1 |
| Leaf Scald | Narrow Brown Spot | 1 |

All three confusions are between visually related classes in the same disease family; two were
routed to review by the app's confidence or margin gate, one was accepted.

## Production app benchmark — same 150 images through the UI

The raw ONNX check above bypasses the app's quality analysis and review gate. To measure what a
user actually sees, the same 150 files were loaded through the production build's bulk-upload UI
(file picker → queue → worker → quality gate → IndexedDB) with default settings: front-leaf focus
on, confidence gate 0.60, top-2 margin gate 0.25.

| Metric | Result |
| --- | ---: |
| Top-1 accuracy | **149 / 150 = 99.3%** |
| Model-labelled (verified) | 145 |
| Correct among verified | 144 / 145 = **99.31% verified precision** |
| Sent to review | 5 (all 5 predictions were correct, but below a gate) |
| Unusable / failed | **0** |
| Throughput | 150 images in 30.7 s on the test desktop (≈205 ms/image) |

The single accepted error was `Sheath_Blight/00655.jpg` → Bacterial Blight at 73.9% confidence
and a 67.8-point margin. The five review cases were four Leaf Scald/Bacterial/Sheath/Brown images
with low confidence or a close top-2, all of which happened to be correct. Across the set,
121 of 150 images carry a low-resolution warning; the old quality gate marked 224 px images
`unusable` without running the model, hiding the answer for 118 images — every one of which had a
correct top-1 in this run. The gate now treats low resolution as a warning and still runs the
model, while `classifier.ts` routes any `bad` quality capture to review instead of certifying it.

Reproduce with the production preview:

```bash
python training/download_benchmark.py --per-class 25
npm run build
npm run preview -- --port 4173 --strictPort
npm run benchmark:ui
```

The script writes `artifacts/ui-benchmark.json`. The canonical run used here is preserved at
[`training/experiments/ui-benchmark-2026-12-13/result.json`](../training/experiments/ui-benchmark-2026-12-13/result.json);
the upload-complete screen is in
[`docs/screenshots/benchmark-150.jpg`](screenshots/benchmark-150.jpg).

## Why this is not "field accuracy"

- The dataset is small (150 images) and has no published split or collection protocol.
- Some images may share capture conditions with the upstream training data.
- It covers only 6 of the 17 classes. The rare beta classes have no external validation here.
- The user's own field photos (Pixel 7 Pro, mixed sunlight, blur, backgrounds) are a harder
  distribution. That benchmark is the next gate and is reported separately when available.

LeafOpen therefore ships:

- verified / beta / unsupported gates per class,
- measured confidence and top-2 margin on every prediction,
- a review queue instead of a forced answer,
- a journal export that records the model version and every QC flag.

## Reproducing exactly

```bash
python -m pip install -r training/requirements.txt
python training/download_benchmark.py --per-class 25
python training/evaluate_onnx_benchmark.py
```

`training/evaluate_onnx_benchmark.py` prints the metrics and rewrites
`training/external_benchmark.json`. The JSON in this repository is the canonical run used by the
app's model card.

## Retraining comparison — rice-v2 (2026-12-13)

A LeafOpen-trained EfficientNet-B0 was produced from the public 18-folder rice dataset and scored
on the **same** 150 images:

| Model | External 150 | Its own held-out split |
| --- | ---: | --- |
| `rice-v1` bootstrap (live) | **147/150 = 98.0%** | 97.09% accuracy / 94.73% macro-F1 (upstream, n = 3,984) |
| `rice-v2` retrain (not shipped) | 146/150 = 97.3% | 79.07% accuracy / 76.31% macro-F1 (LeafOpen, n = 4,925) |

The held-out rows are not directly comparable: they use different splits and cleaning rules. The
retrain failed the promotion gate (macro-F1 < 0.9473, five verified classes below 0.85 F1) and
was not shipped. Its external score being one image lower than v1 reinforces the decision. Full
report: [`training/experiments/rice-v2/`](../training/experiments/rice-v2/README.md).
