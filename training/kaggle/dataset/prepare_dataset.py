"""Audit a crop/leaf image tree and write a leakage-resistant split manifest.

Expected input layout:

    <data>/<Class Name>/<image files>

The script:

1. decodes every image (EXIF-aware) and drops corrupt / tiny files,
2. collapses exact byte duplicates by SHA-256,
3. detects near-duplicate augmentations with a 64-bit dHash and union-find,
4. drops near-duplicate clusters whose members disagree on the label,
5. builds a group-aware 70/15/15 split so no source leaf lands in two splits,
6. writes a resized JPEG cache (short side 256) for fast training,
7. writes ``manifest.csv``, ``labels.json`` and ``audit.json``.

Usage:
    python training/prepare_dataset.py --data "/path/to/Rice Disease" --out training/data/rice
    python training/prepare_dataset.py --data ... --out ... --exclude "Leaf Smut" --no-cache
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import random
import re
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}
MIN_SIDE = 96
CACHE_SHORT_SIDE = 256


@dataclass
class Record:
    path: str
    label: str
    sha256: str
    dhash: str
    width: int
    height: int


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def dhash64(image: Image.Image) -> int:
    gray = image.convert("L").resize((9, 8), Image.Resampling.LANCZOS)
    pixels = np.asarray(gray, dtype=np.int16)
    bits = (pixels[:, 1:] > pixels[:, :-1]).flatten()
    value = 0
    for bit in bits:
        value = (value << 1) | int(bit)
    return value


def hamming(a: int, b: int) -> int:
    return (a ^ b).bit_count()


def band_keys(value: int) -> list[tuple[int, int]]:
    """Eight 8-bit bands. If Hamming distance < 8, at least one band matches."""
    return [((value >> (8 * i)) & 0xFF, i) for i in range(8)]


def group_from_stem(stem: str) -> str | None:
    """Strip a trailing augmentation index from names like ``BLAST1_074``."""
    match = re.match(r"^([A-Za-z][A-Za-z0-9]{2,}?)[-_](\d{1,4})$", stem)
    if not match:
        return None
    prefix = match.group(1).upper()
    if prefix in {"IMG", "DSC", "DS", "PXL", "PHOTO", "IMAGE", "SIGN"}:
        return None
    return prefix


def process_one(args: tuple[Path, str, Path | None]) -> Record | str:
    path, label, cache_dir = args
    try:
        with Image.open(path) as opened:
            image = ImageOps.exif_transpose(opened).convert("RGB")
            width, height = image.size
            if min(width, height) < MIN_SIDE:
                return f"small:{path}:{width}x{height}"
            digest = dhash64(image)
            if cache_dir is not None:
                cache_dir.mkdir(parents=True, exist_ok=True)
                target = cache_dir / f"{file_sha256(path)}.jpg"
                if not target.exists():
                    resized = image.copy()
                    resized.thumbnail((CACHE_SHORT_SIDE, CACHE_SHORT_SIDE), Image.Resampling.LANCZOS)
                    resized.save(target, quality=92, optimize=True)
        return Record(
            path=str(path),
            label=label,
            sha256=file_sha256(path),
            dhash=f"{digest:016x}",
            width=width,
            height=height,
        )
    except Exception as error:  # noqa: BLE001 - report the concrete failure
        return f"bad:{path}:{error}"


class UnionFind:
    def __init__(self, n: int) -> None:
        self.parent = list(range(n))
        self.rank = [0] * n

    def find(self, x: int) -> int:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra == rb:
            return
        if self.rank[ra] < self.rank[rb]:
            ra, rb = rb, ra
        self.parent[rb] = ra
        if self.rank[ra] == self.rank[rb]:
            self.rank[ra] += 1


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--exclude", action="append", default=[])
    parser.add_argument("--near-dup-distance", type=int, default=5)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 4) - 1))
    parser.add_argument("--no-cache", action="store_true")
    parser.add_argument("--max-per-class", type=int, default=0, help="smoke-test cap")
    args = parser.parse_args()

    if not args.data.is_dir():
        print(f"data directory not found: {args.data}", file=sys.stderr)
        return 2

    excluded = {name.strip().lower() for name in args.exclude}
    class_dirs = [
        d for d in sorted(args.data.iterdir()) if d.is_dir() and d.name.lower() not in excluded
    ]
    if not class_dirs:
        print("no class directories found", file=sys.stderr)
        return 2

    args.out.mkdir(parents=True, exist_ok=True)
    cache_root = None if args.no_cache else args.out / "cache"

    jobs: list[tuple[Path, str, Path | None]] = []
    for class_dir in class_dirs:
        files = sorted(p for p in class_dir.rglob("*") if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS)
        if args.max_per_class:
            files = files[: args.max_per_class]
        for path in files:
            jobs.append((path, class_dir.name, cache_root))
        print(f"{class_dir.name}: {len(files)} files")

    records: list[Record] = []
    failures: list[str] = []
    print(f"decoding {len(jobs)} images with {args.workers} workers...")
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        futures = [pool.submit(process_one, job) for job in jobs]
        for index, future in enumerate(as_completed(futures), 1):
            result = future.result()
            if isinstance(result, Record):
                records.append(result)
            else:
                failures.append(result)
            if index % 1000 == 0:
                print(f"  {index}/{len(jobs)}")

    # Exact duplicates by SHA-256. Conflicting labels are dropped entirely.
    by_sha: dict[str, list[Record]] = defaultdict(list)
    for record in records:
        by_sha[record.sha256].append(record)
    exact_duplicates = sum(len(group) - 1 for group in by_sha.values())
    unique: list[Record] = []
    sha_conflicts = 0
    for group in by_sha.values():
        labels = {item.label for item in group}
        if len(labels) > 1:
            sha_conflicts += 1
            continue
        unique.append(sorted(group, key=lambda item: item.path)[0])
    unique.sort(key=lambda item: item.path)

    # Near-duplicate union-find.
    uf = UnionFind(len(unique))
    by_band: dict[tuple[int, int], list[int]] = defaultdict(list)
    for index, record in enumerate(unique):
        value = int(record.dhash, 16)
        for key in band_keys(value):
            by_band[key].append(index)
    compared = 0
    for bucket in by_band.values():
        if len(bucket) < 2:
            continue
        for i_pos in range(len(bucket)):
            i = bucket[i_pos]
            for j in bucket[i_pos + 1 :]:
                compared += 1
                if hamming(int(unique[i].dhash, 16), int(unique[j].dhash, 16)) <= args.near_dup_distance:
                    uf.union(i, j)

    # Filename prefixes are a second signal for augmentation families.
    by_prefix: dict[str, list[int]] = defaultdict(list)
    for index, record in enumerate(unique):
        prefix = group_from_stem(Path(record.path).stem)
        if prefix:
            by_prefix[prefix].append(index)
    for bucket in by_prefix.values():
        for index in bucket[1:]:
            uf.union(bucket[0], index)

    # Build clusters. If a cluster disagrees on the label, drop minority members.
    clusters: dict[int, list[int]] = defaultdict(list)
    for index in range(len(unique)):
        clusters[uf.find(index)].append(index)

    kept: list[Record] = []
    near_conflicts_dropped = 0
    conflict_clusters = 0
    group_of: dict[str, int] = {}
    for cluster_id, indices in clusters.items():
        labels = Counter(unique[i].label for i in indices)
        if len(labels) > 1:
            conflict_clusters += 1
            top_label, top_count = labels.most_common(1)[0]
            if list(labels.values()).count(top_count) > 1:
                near_conflicts_dropped += len(indices)
                continue
            for i in indices:
                if unique[i].label == top_label:
                    kept.append(unique[i])
                    group_of[unique[i].sha256] = cluster_id
                else:
                    near_conflicts_dropped += 1
        else:
            for i in indices:
                kept.append(unique[i])
                group_of[unique[i].sha256] = cluster_id

    kept.sort(key=lambda item: (item.label, item.path))
    labels = sorted({r.label for r in kept})
    if not labels:
        print("no usable images", file=sys.stderr)
        return 2

    rng = random.Random(args.seed)
    groups_by_label: dict[str, dict[int, list[Record]]] = defaultdict(lambda: defaultdict(list))
    for record in kept:
        groups_by_label[record.label][group_of[record.sha256]].append(record)

    split_of_group: dict[int, str] = {}
    for label, groups in groups_by_label.items():
        group_ids = list(groups.keys())
        rng.shuffle(group_ids)
        n = len(group_ids)
        if n >= 5:
            n_test = max(1, round(n * 0.15))
            n_val = max(1, round(n * 0.15))
        elif n >= 3:
            n_test = n_val = 1
        elif n == 2:
            n_test = 1
            n_val = 0
        else:
            n_test = n_val = 0
        for position, group_id in enumerate(group_ids):
            if position < n_test:
                split_of_group[group_id] = "test"
            elif position < n_test + n_val:
                split_of_group[group_id] = "val"
            else:
                split_of_group[group_id] = "train"
        if n < 3:
            print(f"warning: {label} has only {n} group(s); held-out metrics will be weak")

    out_rows = []
    split_counts = Counter()
    for record in kept:
        split = split_of_group[group_of[record.sha256]]
        cache_path = ""
        if cache_root is not None:
            cached = cache_root / f"{record.sha256}.jpg"
            if cached.exists():
                cache_path = str(cached.relative_to(args.out)).replace("\\", "/")
        out_rows.append(
            {
                "path": record.path,
                "class": record.label,
                "split": split,
                "group": group_of[record.sha256],
                "sha256": record.sha256,
                "dhash": record.dhash,
                "width": record.width,
                "height": record.height,
                "cache": cache_path,
            }
        )
        split_counts[split] += 1

    manifest_path = args.out / "manifest.csv"
    with manifest_path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(out_rows[0].keys()))
        writer.writeheader()
        writer.writerows(out_rows)

    class_counts = Counter(r["class"] for r in out_rows)
    split_class_counts: dict[str, dict[str, int]] = {}
    for split in ("train", "val", "test"):
        split_class_counts[split] = dict(Counter(r["class"] for r in out_rows if r["split"] == split))

    labels_payload = {
        "labels": labels,
        "source": str(args.data),
        "classes": {label: class_counts[label] for label in labels},
        "split": split_class_counts,
        "splits": dict(split_counts),
        "seed": args.seed,
        "near_duplicate_distance": args.near_dup_distance,
        "excluded_classes": sorted(args.exclude),
    }
    (args.out / "labels.json").write_text(json.dumps(labels_payload, indent=2) + "\n", encoding="utf-8")

    audit = {
        "input": str(args.data),
        "decoded": len(records),
        "decode_failures": len(failures),
        "failure_samples": failures[:20],
        "exact_duplicate_files_collapsed": exact_duplicates,
        "sha_label_conflicts_dropped": sha_conflicts,
        "near_duplicate_groups": len(clusters),
        "near_conflict_clusters": conflict_clusters,
        "near_conflict_images_dropped": near_conflicts_dropped,
        "candidate_comparisons": compared,
        "usable_images": len(kept),
        "class_counts": dict(class_counts),
        "split_counts": dict(split_counts),
        "excluded_classes": sorted(args.exclude),
        "cache_short_side": None if args.no_cache else CACHE_SHORT_SIDE,
    }
    (args.out / "audit.json").write_text(json.dumps(audit, indent=2) + "\n", encoding="utf-8")

    print(json.dumps(audit, indent=2))
    print(f"wrote {manifest_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
