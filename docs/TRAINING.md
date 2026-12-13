# Training and model promotion

LeafOpen does not ship a class just because a folder has a name. A crop becomes **live** only
after its own audit, group-aware split, held-out report and external benchmark.

## Current checkpoint

`public/models/rice-v1/` is an exported Apache-2.0 bootstrap checkpoint
(`Huyt/rice-leaf-disease-efficientnet-b0`) while the LeafOpen-trained checkpoint is produced.
The app records this explicitly in the model card. Do not describe it as field-trained.

The scripts here are used to retrain rice on the public 18-folder **Rice Disease** dataset
(`alamshihab075/rice-leaf-disease-an-images-dataset`) and to build future crop models.

## 1. Prepare and audit

```bash
python -m pip install -r training/requirements.txt
python training/prepare_dataset.py \
  --data "/path/to/Rice Disease" \
  --out training/data/rice \
  --exclude "Leaf Smut" \
  --workers 4
```

Outputs:

| File | Meaning |
| --- | --- |
| `manifest.csv` | path, class, split, group, SHA-256, dHash, dimensions, cache path |
| `labels.json` | class counts and per-split counts |
| `audit.json` | decode failures, exact duplicates, near-duplicate groups, label conflicts |
| `cache/*.jpg` | 256 px short-side cache for fast epochs |

What the preparation does:

- decodes with EXIF orientation, rejects files below 96 px,
- collapses exact byte duplicates by SHA-256,
- finds augmentation families with 8-band dHash bucketing + union-find
  (Hamming ≤ 5 by default),
- drops near-duplicate clusters whose members carry contradictory labels,
- groups the split by source-leaf identity (70/15/15), so an augmented copy cannot appear in
  both train and test.

Do not skip the audit. The upstream model card found 1,839 exact duplicates and 45
label-conflicting hash groups in this collection; Leaf Smut had 1,460/1,500 files that were
actually blast.

## 2. Train

```bash
python training/train_classifier.py \
  --data training/data/rice \
  --out training/runs/rice-v2 \
  --epochs 12 \
  --batch 64 \
  --workers 4 \
  --patience 3 \
  --label-order public/models/rice-v1/labels.json
```

- EfficientNet-B0 (timm), ImageNet pretrained, 224 px.
- Random resized crop 0.55–1.0, flips, rotation, colour jitter, random erasing.
- AdamW, OneCycle (max LR 3e-4), weight decay 0.05, label smoothing 0.1.
- Model selection on **validation macro-F1**, not accuracy (the data is long-tailed).
- Per-class precision/recall/F1, confusion matrix and top confusion pairs saved in
  `metrics.json`.
- Best checkpoint exported to ONNX opset 17; PyTorch↔ONNX parity must be < 1e-3.

CPU smoke test (random weights, 1 epoch, no accuracy claim):

```bash
python training/prepare_dataset.py --data benchmark/external-rice --out training/data/smoke
python training/train_classifier.py --data training/data/smoke --out training/runs/smoke --smoke
```

## 3. Kaggle GPU run

[`training/kaggle/leafopen_rice_v2.ipynb`](kaggle/leafopen_rice_v2.ipynb) runs the whole
pipeline on a Kaggle GPU with the public 10.6 GB rice dataset attached. It clones this
repository, audits and splits the data, trains for 12 epochs, downloads the 150-image external
benchmark, evaluates the new ONNX model and writes:

```
/kaggle/working/leafopen-rice-v2.zip
  model.onnx
  labels.json
  metrics.json
  dataset_audit.json
  dataset_split.json
  external_benchmark.json
  README.txt
```

Run it with the Kaggle CLI:

```bash
python -m kaggle kernels push -p training/kaggle
python -m kaggle kernels status abuurulus/leafopen-rice-v2-training
python -m kaggle kernels output abuurulus/leafopen-rice-v2-training -p training/kaggle/output
```

Expected runtime is 1.5–3 h on a T4/P100. A full run is not claimed until the output exists.

## 4. Promotion gate

Before replacing `public/models/rice-v1`:

1. **Audit:** no unresolved label conflicts; class counts recorded.
2. **Held-out:** group-aware test macro-F1 at least equal to the bootstrap (0.9473) and no
   verified class below 0.85 F1.
3. **External:** 150-image independent benchmark at least as good as 98.0%, with no new
   cross-family confusion.
4. **Browser parity:** the app's preprocessing and ONNX output match the training transform;
   a real photo produces the same label in the UI.
5. **Field:** the user's Pixel 7 Pro photos, labelled by a human, are reported separately.
   Small samples are reported with counts, not a single “99%” headline.
6. **Rollback:** keep the previous model directory and update the model card/source metadata.

If any gate fails, the bootstrap stays live and the run is documented as a negative result.

## 5. Adding another crop

For each new crop, create a model directory and a taxonomy mapping:

```
public/models/<crop>-v1/model.onnx
public/models/<crop>-v1/labels.json
src/data/taxonomy.ts   # classes, support gates, model metrics
```

The current app builds one live model (`rice-v1`). Adding the second model requires a
per-crop model registry and worker session selection before that crop can be marked live. Do not
flip a crop to `live`, and do not reuse the rice model, until that plumbing and the promotion
gate above exist. Unsupported crops remain manual-labelled and exportable, which is the honest
state.

## 6. Reproducibility notes

- Fixed seed 42 for split and training.
- The exact source dataset, counts, excluded classes, split counts, seed and dHash threshold are
  written into `labels.json` / `audit.json`.
- The ONNX manifest includes input config, label order, metrics, parity diff and export date.
- The app exports its model version and thresholds in every journal manifest, so a published
  folder can be audited later.

## 7. Run log

### 2026-12-13 — rice-v2 on the public 18-folder dataset (negative)

- Kaggle Tesla T4, 11 epochs (best at 8), 13,106 train / 3,381 val / 4,925 test after a
  conservative group-aware audit: 27,860 decoded, 1,294 exact duplicates collapsed, 5,154
  near-duplicate label-conflict images dropped.
- Held-out **79.07% accuracy / 76.31% macro-F1**; external 150-image set **97.3%** (146/150);
  ONNX parity 1.7e-6.
- Failed promotion: macro-F1 below 0.9473, five verified classes below 0.85 F1, external below
  98.0%. `rice-v1` remains live.
- Evidence: [`experiments/rice-v2/`](experiments/rice-v2/README.md).

The run is reproducible with the Kaggle notebook. The benchmark step initially failed on a
Hugging Face 429; `download_benchmark.py` now retries with exponential backoff and reuses a
complete cached manifest, which is also what the CI workflow caches.
