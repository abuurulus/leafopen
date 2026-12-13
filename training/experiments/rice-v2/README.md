# Rice v2 experiment — 2026-12-13 (failed promotion)

**Decision: do not ship.** `rice-v1` (the Apache-2.0 bootstrap) remains the live model. The v2
checkpoint is kept locally for audit, not committed and not served.

## What was run

- Kaggle Tesla T4, PyTorch 2.11 / CUDA 13, Python 3.13.
- Source: `alamshihab075/rice-leaf-disease-an-images-dataset` (18 folders, 10.6 GB).
- `Leaf Smut` excluded before the audit (known label corruption).
- Group-aware split after SHA-256 dedupe and dHash ≤ 5 near-duplicate clustering.
- EfficientNet-B0, ImageNet pretrained, 224 px, 12 epoch budget, early stopped after epoch 11;
  best validation macro-F1 at epoch 8.
- Seed 42, AdamW, OneCycle, label smoothing 0.1, batch 64.

## Dataset audit

| Item | Count |
| --- | ---: |
| Decoded files | 27,860 |
| Rejected as too small | 3 |
| Exact duplicates collapsed | 1,294 |
| Near-duplicate label conflicts dropped | 5,154 (221 clusters) |
| Usable images | 21,412 |
| Train / val / test | 13,106 / 3,381 / 4,925 |

The group-aware split is intentionally conservative. It removed 19% of decoded files because
augmented copies carried contradictory labels. That makes the held-out number lower than a
random split, and it is the number we report.

## Results

| Evaluation | Result |
| --- | --- |
| Held-out (group-aware, n = 4,925) | **79.07%** accuracy, **76.31%** macro-F1 |
| External 150-image set (same set as v1) | **97.3%** (146/150) |
| PyTorch↔ONNX parity | 1.7 × 10⁻⁶ max abs diff |

Per-class F1 is in `metrics.json`. Five classes that are *verified* for v1 fell below 0.85:
Bacterial Blight 0.723, Brown Spot 0.819, Leaf Blast 0.600, Narrow Brown Spot 0.472, Sheath
Blight 0.727. The dominant confusion is Brown Spot → Leaf Blast (394 test images).

## Promotion gate

| Gate | Required | v2 | Result |
| --- | --- | --- | --- |
| Held-out macro-F1 | ≥ 0.9473 | 0.7631 | fail |
| Verified-class F1 | ≥ 0.85 each | 5 below | fail |
| External accuracy | ≥ 98.0% | 97.3% | fail |
| ONNX parity | < 1e-3 | 1.7e-6 | pass |

The bootstrap stays live. The external score being within one image of v1 (146 vs 147 of 150)
does **not** justify shipping a checkpoint with a much weaker held-out report.

## Files

- `metrics.json` — full held-out report, per-class table, confusion matrix, history.
- `external_benchmark.json` — 146/150 details.
- `dataset-audit.json` — decode/dedupe/split counts.

The 16.1 MB ONNX file and 16.4 MB checkpoint are deliberately excluded from git (same policy as
`training/runs/`). Recreate them with the notebook and `training/train_classifier.py`.
