"""Evaluate an exported ONNX classifier on the external labelled benchmark set."""

from __future__ import annotations

import argparse
import json
import pathlib

import numpy as np
import onnxruntime as ort
from PIL import Image
from torchvision import transforms

ROOT = pathlib.Path(__file__).resolve().parents[1]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--model",
        type=pathlib.Path,
        default=ROOT / "public" / "models" / "rice-v1" / "model.onnx",
    )
    parser.add_argument(
        "--labels",
        type=pathlib.Path,
        default=ROOT / "public" / "models" / "rice-v1" / "labels.json",
    )
    parser.add_argument("--bench", type=pathlib.Path, default=ROOT / "benchmark" / "external-rice")
    parser.add_argument(
        "--out",
        type=pathlib.Path,
        default=ROOT / "training" / "external_benchmark.json",
    )
    args = parser.parse_args()

    meta = json.loads(args.labels.read_text(encoding="utf-8"))
    labels = meta["labels"] if isinstance(meta, dict) else meta
    manifest = json.loads((args.bench / "labels.json").read_text(encoding="utf-8"))
    session = ort.InferenceSession(str(args.model), providers=["CPUExecutionProvider"])
    input_name = session.get_inputs()[0].name

    tf = transforms.Compose(
        [
            transforms.Resize(256, interpolation=transforms.InterpolationMode.BICUBIC),
            transforms.CenterCrop(224),
            transforms.ToTensor(),
            transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
        ]
    )

    results = []
    for item in manifest:
        image = Image.open(args.bench / item["file"]).convert("RGB")
        tensor = tf(image).unsqueeze(0).numpy()
        logits = session.run(None, {input_name: tensor})[0][0]
        probs = np.exp(logits - logits.max())
        probs /= probs.sum()
        pred = int(probs.argmax())
        results.append(
            {
                "file": item["file"],
                "truth": item["label"],
                "pred": labels[pred],
                "confidence": float(probs[pred]),
                "top3": [
                    {"label": labels[i], "confidence": float(probs[i])}
                    for i in np.argsort(probs)[::-1][:3]
                ],
            }
        )

    correct = sum(1 for r in results if r["truth"] == r["pred"])
    print(f"accuracy {correct}/{len(results)} = {correct / len(results):.3f}")
    by_class: dict[str, dict[str, int]] = {}
    for r in results:
        entry = by_class.setdefault(r["truth"], {"total": 0, "correct": 0})
        entry["total"] += 1
        if r["truth"] == r["pred"]:
            entry["correct"] += 1
    for label, entry in sorted(by_class.items()):
        print(
            f"  {label:20s} {entry['correct']:2d}/{entry['total']:2d} = "
            f"{entry['correct'] / entry['total']:.2f}"
        )

    pairs: dict[str, int] = {}
    for r in results:
        if r["truth"] != r["pred"]:
            key = f"{r['truth']} -> {r['pred']}"
            pairs[key] = pairs.get(key, 0) + 1
    print("confusions:")
    for key, count in sorted(pairs.items(), key=lambda kv: -kv[1]):
        print(f"  {key}: {count}")

    out = {
        "dataset": "Project-AgML/rice_leaf_disease_classification (external set, 6 classes)",
        "model": str(args.model),
        "images": len(results),
        "accuracy": correct / len(results),
        "byClass": by_class,
        "confusions": pairs,
        "results": results,
    }
    args.out.write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(f"wrote {args.out}")


if __name__ == "__main__":
    main()
