"""Download a small labelled rice-leaf benchmark set from the HF datasets server.

This is an *external* sanity/benchmark set (Project-AgML rice leaf classification,
6 classes). It is not the training set of the bootstrap checkpoint, so it gives a
useful field-like check of the ONNX export and preprocessing.

The Hugging Face datasets server rate-limits shared CI IPs, so every request is
retried with exponential backoff and pages are fetched slowly. An already-complete
``labels.json`` short-circuits the download, which makes the GitHub Actions cache
useful.
"""

from __future__ import annotations

import argparse
import io
import json
import pathlib
import random
import time
from collections import Counter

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
RETRY_STATUS = {429, 500, 502, 503, 504}
SESSION = requests.Session()
SESSION.headers.update({"User-Agent": "leafopen-benchmark/1.0"})


def get(url: str, *, params: dict | None = None, timeout: int = 60) -> requests.Response:
    """GET with retries for HF rate limits and transient upstream failures."""
    delay = 2.0
    last: Exception | None = None
    for attempt in range(6):
        try:
            response = SESSION.get(url, params=params, timeout=timeout)
            if response.status_code in RETRY_STATUS:
                retry_after = response.headers.get("Retry-After")
                wait = float(retry_after) if retry_after and retry_after.isdigit() else delay
                print(f"HTTP {response.status_code}; retrying in {wait:.1f}s (attempt {attempt + 1}/6)")
                time.sleep(wait + random.uniform(0, 0.5))
                delay = min(delay * 2, 30.0)
                continue
            response.raise_for_status()
            return response
        except (requests.ConnectionError, requests.Timeout) as error:
            last = error
            print(f"{type(error).__name__}; retrying in {delay:.1f}s (attempt {attempt + 1}/6)")
            time.sleep(delay + random.uniform(0, 0.5))
            delay = min(delay * 2, 30.0)
    raise RuntimeError(f"request failed after retries: {url}") from last


def fetch_rows(offset: int, length: int) -> list[dict]:
    return get(
        API,
        params={
            "dataset": DATASET,
            "config": "default",
            "split": "train",
            "offset": offset,
            "length": length,
        },
    ).json()["rows"]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--per-class", type=int, default=30)
    parser.add_argument("--out", type=pathlib.Path, default=pathlib.Path("benchmark/external-rice"))
    parser.add_argument("--max-scan", type=int, default=4000)
    parser.add_argument("--delay", type=float, default=0.25, help="pause between image downloads")
    parser.add_argument("--force", action="store_true", help="ignore a complete cached manifest")
    args = parser.parse_args()

    args.out.mkdir(parents=True, exist_ok=True)
    manifest_path = args.out / "labels.json"
    if manifest_path.exists() and not args.force:
        try:
            cached = json.loads(manifest_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            cached = []
        cached_counts = Counter(item["label"] for item in cached)
        if all(cached_counts[label] >= args.per_class for label in CLASSES.values()):
            print("benchmark already complete:", dict(cached_counts))
            print("reusing", manifest_path)
            return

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
            folder = args.out / label.replace(" ", "_")
            folder.mkdir(parents=True, exist_ok=True)
            path = folder / f"{row['row_idx']:05d}.jpg"
            if not path.exists() or path.stat().st_size == 0:
                src = row["row"]["image"]["src"]
                image = Image.open(io.BytesIO(get(src).content)).convert("RGB")
                image.save(path, quality=92)
                time.sleep(args.delay)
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
        time.sleep(0.75)

    if not all(counts[label] >= args.per_class for label in CLASSES.values()):
        raise SystemExit(f"incomplete benchmark: {counts}")
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print("counts:", counts)
    print("wrote", args.out)


if __name__ == "__main__":
    main()
