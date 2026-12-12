"""Train an EfficientNet-B0 leaf classifier and export a browser-ready ONNX file.

Input is the output of ``prepare_dataset.py``. The script is deliberately boring and
reproducible: ImageNet-pretrained backbone, group-aware train/val/test manifest, macro-F1 model
selection, per-class report, ONNX parity check and a JSON model manifest for the app.

Usage:
    python training/train_classifier.py --data training/data/rice --out training/runs/rice
    python training/train_classifier.py --data ... --epochs 12 --batch 64
    python training/train_classifier.py --data ... --smoke          # CPU sanity run

Kaggle GPU example:
    python training/prepare_dataset.py \
      --data "/kaggle/input/rice-leaf-disease-an-images-dataset/Rice Disease" \
      --out /kaggle/working/data/rice --exclude "Leaf Smut"
    python training/train_classifier.py \
      --data /kaggle/working/data/rice --out /kaggle/working/runs/rice \
      --label-order public/models/rice-v1/labels.json
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import random
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from PIL import Image, ImageOps
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_recall_fscore_support,
)
from torch.utils.data import DataLoader, Dataset
from torchvision import transforms
from tqdm import tqdm

IMAGENET_MEAN = [0.485, 0.456, 0.406]
IMAGENET_STD = [0.229, 0.224, 0.225]


def seed_everything(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)
    torch.backends.cudnn.benchmark = True


def train_transform(size: int) -> transforms.Compose:
    return transforms.Compose(
        [
            transforms.RandomResizedCrop(size, scale=(0.55, 1.0), ratio=(0.7, 1.4)),
            transforms.RandomHorizontalFlip(),
            transforms.RandomVerticalFlip(),
            transforms.RandomApply([transforms.RandomRotation(18)], p=0.4),
            transforms.ColorJitter(brightness=0.28, contrast=0.28, saturation=0.22, hue=0.04),
            transforms.ToTensor(),
            transforms.Normalize(IMAGENET_MEAN, IMAGENET_STD),
            transforms.RandomErasing(p=0.15, scale=(0.02, 0.12), value="random"),
        ]
    )


def eval_transform(size: int) -> transforms.Compose:
    resize = int(round(size * 256 / 224))
    return transforms.Compose(
        [
            transforms.Resize(resize, interpolation=transforms.InterpolationMode.BICUBIC),
            transforms.CenterCrop(size),
            transforms.ToTensor(),
            transforms.Normalize(IMAGENET_MEAN, IMAGENET_STD),
        ]
    )


class ManifestDataset(Dataset):
    def __init__(self, rows: list[dict], root: Path, labels: list[str], transform) -> None:
        self.rows = rows
        self.root = root
        self.labels = labels
        self.index = {label: i for i, label in enumerate(labels)}
        self.transform = transform

    def __len__(self) -> int:
        return len(self.rows)

    def __getitem__(self, index: int) -> tuple[torch.Tensor, int]:
        row = self.rows[index]
        relative = row.get("cache") or ""
        path = self.root / relative if relative else Path(row["path"])
        with Image.open(path) as opened:
            image = ImageOps.exif_transpose(opened).convert("RGB")
        return self.transform(image), self.index[row["class"]]


def read_manifest(path: Path) -> list[dict]:
    with path.open("r", encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def make_loader(dataset: ManifestDataset, batch: int, workers: int, shuffle: bool) -> DataLoader:
    return DataLoader(
        dataset,
        batch_size=batch,
        shuffle=shuffle,
        num_workers=workers,
        pin_memory=torch.cuda.is_available(),
        persistent_workers=workers > 0,
        drop_last=False,
    )


@torch.no_grad()
def evaluate(model: nn.Module, loader: DataLoader, device: torch.device, n_classes: int) -> dict:
    model.eval()
    truth: list[int] = []
    preds: list[int] = []
    losses: list[float] = []
    criterion = nn.CrossEntropyLoss()
    for images, targets in loader:
        images = images.to(device, non_blocking=True)
        targets = targets.to(device, non_blocking=True)
        logits = model(images)
        losses.append(float(criterion(logits, targets)) * len(targets))
        preds.extend(logits.argmax(dim=1).cpu().tolist())
        truth.extend(targets.cpu().tolist())
    if not truth:
        return {"loss": float("nan"), "accuracy": 0.0, "macro_f1": 0.0, "n": 0}
    labels = list(range(n_classes))
    return {
        "loss": sum(losses) / len(truth),
        "accuracy": float(accuracy_score(truth, preds)),
        "macro_f1": float(f1_score(truth, preds, labels=labels, average="macro", zero_division=0)),
        "n": len(truth),
        "truth": truth,
        "preds": preds,
    }


def per_class_report(truth: list[int], preds: list[int], labels: list[str]) -> dict:
    indices = list(range(len(labels)))
    precision, recall, f1, support = precision_recall_fscore_support(
        truth, preds, labels=indices, zero_division=0
    )
    cm = confusion_matrix(truth, preds, labels=indices)
    report = {}
    for i, label in enumerate(labels):
        report[label] = {
            "precision": float(precision[i]),
            "recall": float(recall[i]),
            "f1": float(f1[i]),
            "support": int(support[i]),
            "true_index": i,
        }
    pairs = []
    for i, label in enumerate(labels):
        for j, other in enumerate(labels):
            if i != j and cm[i, j] > 0:
                pairs.append({"truth": label, "pred": other, "count": int(cm[i, j])})
    pairs.sort(key=lambda item: -item["count"])
    return {"classes": report, "confusions": pairs[:30], "matrix": cm.tolist()}


def export_onnx(model: nn.Module, out: Path, size: int, labels: list[str], device: torch.device) -> dict:
    import onnx
    import onnxruntime as ort

    model.eval().cpu()
    dummy = torch.randn(1, 3, size, size)
    onnx_path = out / "model.onnx"
    torch.onnx.export(
        model,
        dummy,
        str(onnx_path),
        input_names=["images"],
        output_names=["logits"],
        dynamic_axes={"images": {0: "batch"}, "logits": {0: "batch"}},
        opset_version=17,
        do_constant_folding=True,
        dynamo=False,
    )
    onnx_model = onnx.load(str(onnx_path))
    onnx.checker.check_model(onnx_model)
    session = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    with torch.no_grad():
        torch_out = model(dummy).numpy()
    ort_out = session.run(None, {"images": dummy.numpy()})[0]
    max_diff = float(np.abs(torch_out - ort_out).max())
    if max_diff >= 1e-3:
        raise RuntimeError(f"ONNX parity failed: max abs diff {max_diff}")
    return {
        "maxAbsDiff": max_diff,
        "sizeBytes": onnx_path.stat().st_size,
        "sessionInputs": [item.name for item in session.get_inputs()],
        "sessionOutputs": [item.name for item in session.get_outputs()],
        "labels": labels,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--model", default="efficientnet_b0")
    parser.add_argument("--epochs", type=int, default=12)
    parser.add_argument("--batch", type=int, default=64)
    parser.add_argument("--size", type=int, default=224)
    parser.add_argument("--lr", type=float, default=3e-4)
    parser.add_argument("--weight-decay", type=float, default=0.05)
    parser.add_argument("--label-smoothing", type=float, default=0.1)
    parser.add_argument("--workers", type=int, default=min(8, max(0, (os.cpu_count() or 4) - 1)))
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--patience", type=int, default=4)
    parser.add_argument("--label-order", type=Path, default=None)
    parser.add_argument("--model-id", default="rice-v2")
    parser.add_argument("--model-name", default="LeafOpen Rice v2")
    parser.add_argument("--version", default="2.0.0")
    parser.add_argument("--source", default="Kaggle: alamshihab075/rice-leaf-disease-an-images-dataset")
    parser.add_argument("--no-pretrained", action="store_true")
    parser.add_argument("--smoke", action="store_true", help="1 epoch, 4 images/class, no pretrained")
    parser.add_argument("--max-steps", type=int, default=0)
    args = parser.parse_args()

    if args.smoke:
        args.epochs = 1
        args.no_pretrained = True
        args.workers = 0
        args.batch = min(args.batch, 8)

    seed_everything(args.seed)
    args.out.mkdir(parents=True, exist_ok=True)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"device: {device}")

    manifest = read_manifest(args.data / "manifest.csv")
    labels_info = json.loads((args.data / "labels.json").read_text(encoding="utf-8"))
    labels = list(labels_info["labels"])
    if args.label_order:
        order = json.loads(args.label_order.read_text(encoding="utf-8"))
        order = list(order["labels"] if isinstance(order, dict) else order)
        missing = sorted(set(labels) - set(order))
        extra = sorted(set(order) - set(labels))
        if missing or extra:
            raise SystemExit(f"label order mismatch; missing={missing} extra={extra}")
        labels = order
    else:
        labels = sorted(labels)
    label_to_index = {label: i for i, label in enumerate(labels)}

    # Rename manifest classes into the requested export order.
    for row in manifest:
        if row["class"] not in label_to_index:
            raise SystemExit(f"unknown class in manifest: {row['class']}")
        row["class_index"] = str(label_to_index[row["class"]])

    if args.smoke:
        counts: dict[str, int] = {}
        trimmed = []
        for row in manifest:
            if row["split"] != "train":
                continue
            count = counts.get(row["class"], 0)
            if count < 4:
                trimmed.append(row)
                counts[row["class"]] = count + 1
        manifest = trimmed
        print(f"smoke manifest: {len(manifest)} training rows, {len(labels)} classes")

    rows = {split: [row for row in manifest if row["split"] == split] for split in ("train", "val", "test")}
    if not rows["train"]:
        raise SystemExit("training split is empty")
    if not rows["val"]:
        rows["val"] = rows["train"][: max(1, len(rows["train"]) // 10)]
    if not rows["test"]:
        rows["test"] = rows["val"]

    train_ds = ManifestDataset(rows["train"], args.data, labels, train_transform(args.size))
    val_ds = ManifestDataset(rows["val"], args.data, labels, eval_transform(args.size))
    test_ds = ManifestDataset(rows["test"], args.data, labels, eval_transform(args.size))
    train_loader = make_loader(train_ds, args.batch, args.workers, True)
    val_loader = make_loader(val_ds, args.batch, args.workers, False)
    test_loader = make_loader(test_ds, args.batch, args.workers, False)
    print(f"split: train={len(train_ds)} val={len(val_ds)} test={len(test_ds)} classes={len(labels)}")

    import timm

    model = timm.create_model(args.model, pretrained=not args.no_pretrained, num_classes=len(labels))
    model.to(device)
    params_m = sum(p.numel() for p in model.parameters()) / 1e6
    print(f"model: {args.model} ({params_m:.2f}M params)")

    criterion = nn.CrossEntropyLoss(label_smoothing=args.label_smoothing)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=args.weight_decay)
    steps_per_epoch = max(1, len(train_loader))
    scheduler = torch.optim.lr_scheduler.OneCycleLR(
        optimizer, max_lr=args.lr, epochs=args.epochs, steps_per_epoch=steps_per_epoch, pct_start=0.25
    )
    scaler = torch.amp.GradScaler("cuda", enabled=device.type == "cuda")
    amp_dtype = torch.float16

    best_f1 = -1.0
    best_path = args.out / "best.pt"
    history = []
    stale = 0
    for epoch in range(1, args.epochs + 1):
        model.train()
        started = time.time()
        running = 0.0
        seen = 0
        progress = tqdm(train_loader, desc=f"epoch {epoch}/{args.epochs}", unit="batch")
        for step, (images, targets) in enumerate(progress, 1):
            images = images.to(device, non_blocking=True)
            targets = targets.to(device, non_blocking=True)
            optimizer.zero_grad(set_to_none=True)
            with torch.amp.autocast("cuda", dtype=amp_dtype, enabled=device.type == "cuda"):
                logits = model(images)
                loss = criterion(logits, targets)
            scaler.scale(loss).backward()
            scaler.unscale_(optimizer)
            torch.nn.utils.clip_grad_norm_(model.parameters(), 5.0)
            scaler.step(optimizer)
            scaler.update()
            scheduler.step()
            running += float(loss.detach()) * len(targets)
            seen += len(targets)
            if step % 20 == 0:
                progress.set_postfix(loss=f"{running / max(1, seen):.3f}")
            if args.max_steps and step >= args.max_steps:
                break

        train_loss = running / max(1, seen)
        val = evaluate(model, val_loader, device, len(labels))
        entry = {
            "epoch": epoch,
            "train_loss": train_loss,
            "val_loss": val["loss"],
            "val_accuracy": val["accuracy"],
            "val_macro_f1": val["macro_f1"],
            "seconds": round(time.time() - started, 1),
            "lr": scheduler.get_last_lr()[0],
        }
        history.append(entry)
        print(json.dumps(entry))
        if val["macro_f1"] > best_f1:
            best_f1 = val["macro_f1"]
            stale = 0
            torch.save(
                {
                    "model": args.model,
                    "labels": labels,
                    "state_dict": model.state_dict(),
                    "epoch": epoch,
                    "val_macro_f1": best_f1,
                },
                best_path,
            )
        else:
            stale += 1
            if stale >= args.patience:
                print(f"early stop after {epoch} epochs (patience {args.patience})")
                break

    checkpoint = torch.load(best_path, map_location=device, weights_only=False)
    model.load_state_dict(checkpoint["state_dict"])
    test = evaluate(model, test_loader, device, len(labels))
    report = per_class_report(test["truth"], test["preds"], labels)
    print(f"test accuracy {test['accuracy']:.4f} macro-F1 {test['macro_f1']:.4f} n={test['n']}")

    output_model = args.out / "export"
    output_model.mkdir(parents=True, exist_ok=True)
    parity = export_onnx(model, output_model, args.size, labels, device)
    metrics = {
        "accuracy": test["accuracy"],
        "macroF1": test["macro_f1"],
        "testImages": test["n"],
        "bestValMacroF1": best_f1,
        "bestEpoch": checkpoint["epoch"],
        "epochs": len(history),
        "perClass": report["classes"],
        "confusions": report["confusions"],
        "confusionMatrix": report["matrix"],
        "history": history,
        "split": {k: len(v) for k, v in rows.items()},
        "classCounts": labels_info.get("classes", {}),
        "seed": args.seed,
        "device": str(device),
    }
    input_info = {
        "shape": [1, 3, args.size, args.size],
        "layout": "NCHW",
        "resizeShortSide": int(round(args.size * 256 / 224)),
        "centerCrop": args.size,
        "interpolation": "bicubic",
        "mean": IMAGENET_MEAN,
        "std": IMAGENET_STD,
    }
    manifest_payload = {
        "id": args.model_id,
        "name": args.model_name,
        "version": args.version,
        "architecture": args.model,
        "parametersM": round(params_m, 3),
        "input": input_info,
        "labels": labels,
        "source": {
            "model": args.source,
            "role": "LeafOpen-trained checkpoint",
            "exported": time.strftime("%Y-%m-%d"),
        },
        "metrics": metrics,
        "parity": parity,
    }
    (output_model / "labels.json").write_text(json.dumps(manifest_payload, indent=2) + "\n", encoding="utf-8")
    (args.out / "metrics.json").write_text(json.dumps(manifest_payload, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {output_model / 'model.onnx'} ({parity['sizeBytes'] / 1e6:.2f} MB)")
    print(f"wrote {output_model / 'labels.json'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
