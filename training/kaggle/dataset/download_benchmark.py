"""Download a small labelled rice-leaf benchmark set from the HF datasets server.

This is an *external* sanity/benchmark set (Project-AgML rice leaf classification,
6 classes). It is not the training set of the bootstrap checkpoint, so it gives a
useful field-like check of the ONNX export and preprocessing.
"""

from __future__ import annotations

import argparse
import io
import json
import pathlib
import time

import requests
from PIL import Image

DATASET = "Project-AgML/rice_leaf_disease_classification"
API = "https://datasets-server.huggingface.co/rows"
CLASSES = {
    0: "Bacterial Blight",
    1: "Brown Spot",
    2: "Healthy",
    3: "Leaf Blast",
    4: "Leaf Scald",
    5: "Sheath Blight",
}


def fetch_rows(offset: int, length: int) -> list[dict]:
    response = requests.get(
        API,
        params={
            "dataset": DATASET,
            "config": "default",
            "split": "train",
            "offset": offset,
            "length": length,
        },
        timeout=60,
    )
    response.raise_for_status()
    return response.json()["rows"]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--per-class", type=int, default=30)
    parser.add_argument("--out", type=pathlib.Path, default=pathlib.Path("benchmark/external-rice"))
    parser.add_argument("--max-scan", type=int, default=4000)
    args = parser.parse_args()

    args.out.mkdir(parents=True, exist_ok=True)
    counts = {label: 0 for label in CLASSES.values()}
    manifest = []
    offset = 0
    while offset < args.max_scan and any(counts[label] < args.per_class for label in CLASSES.values()):
        rows = fetch_rows(offset, 100)
        if not rows:
            break
        for row in rows:
            index = row["row"]["label"]
            label = CLASSES[index]
            if counts[label] >= args.per_class:
                continue
            src = row["row"]["image"]["src"]
            response = requests.get(src, timeout=60)
            response.raise_for_status()
            image = Image.open(io.BytesIO(response.content)).convert("RGB")
            folder = args.out / label.replace(" ", "_")
            folder.mkdir(parents=True, exist_ok=True)
            path = folder / f"{row['row_idx']:05d}.jpg"
            image.save(path, quality=92)
            counts[label] += 1
            manifest.append(
                {
                    "file": str(path.relative_to(args.out)).replace("\\", "/"),
                    "label": label,
                    "row": row["row_idx"],
                }
            )
            print(label, counts[label], path.name)
        offset += len(rows)
        time.sleep(0.2)

    (args.out / "labels.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print("counts:", counts)
    print("wrote", args.out)


if __name__ == "__main__":
    main()
