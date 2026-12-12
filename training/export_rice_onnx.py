"""Export the bootstrap rice EfficientNet-B0 classifier to ONNX for the browser.

This creates the first runnable model in LeafOpen. It is a *bootstrap*: a public
Apache-2.0 model, documented and independently exported here so the app can run
end-to-end while our own Kaggle-trained model is produced. The provenance and
measured metrics are written into the app's model card.

Usage:
    python training/export_rice_onnx.py
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import timm
import torch
from PIL import Image
from torchvision import transforms

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "public" / "models" / "rice-v1"
OUT_DIR.mkdir(parents=True, exist_ok=True)

MODEL_ID = "Huyt/rice-leaf-disease-efficientnet-b0"
LABELS = [
    "Bacterial Blight",
    "Bacterial Streak",
    "Bakanae",
    "Brown Spot",
    "False Smut",
    "Grassy Stunt Virus",
    "Healthy",
    "Hispa",
    "Leaf Blast",
    "Leaf Scald",
    "Narrow Brown Spot",
    "Neck Blast",
    "Ragged Stunt Virus",
    "Sheath Blight",
    "Sheath Rot",
    "Stem Rot",
    "Tungro",
]


def main() -> None:
    print(f"Loading {MODEL_ID} from the Hugging Face hub (cached after first run)...")
    model = timm.create_model(f"hf-hub:{MODEL_ID}", pretrained=True)
    model.eval()

    dummy = torch.randn(1, 3, 224, 224)
    with torch.no_grad():
        torch_out = model(dummy).numpy()

    onnx_path = OUT_DIR / "model.onnx"
    print(f"Exporting ONNX -> {onnx_path}")
    torch.onnx.export(
        model,
        dummy,
        str(onnx_path),
        input_names=["images"],
        output_names=["logits"],
        dynamic_axes={"images": {0: "batch"}, "logits": {0: "batch"}},
        opset_version=17,
        do_constant_folding=True,
    )

    onnx_model = onnx.load(str(onnx_path))
    onnx.checker.check_model(onnx_model)
    print(f"ONNX file size: {onnx_path.stat().st_size / 1e6:.2f} MB")

    session = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    ort_out = session.run(None, {"images": dummy.numpy()})[0]
    max_diff = float(np.abs(torch_out - ort_out).max())
    print(f"PyTorch vs ONNX max abs diff: {max_diff:.6f}")
    assert max_diff < 1e-3, "ONNX export does not match PyTorch output"

    # Timm's canonical eval transform: resize short side to 256, centre crop 224.
    tf = transforms.Compose(
        [
            transforms.Resize(256, interpolation=transforms.InterpolationMode.BICUBIC),
            transforms.CenterCrop(224),
            transforms.ToTensor(),
            transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
        ]
    )

    metrics = json.loads((ROOT / "training" / "rice_bootstrap_metrics.json").read_text()) if (ROOT / "training" / "rice_bootstrap_metrics.json").exists() else {}

    manifest = {
        "id": "rice-v1",
        "name": "LeafOpen Rice Bootstrap v1",
        "version": "1.0.0",
        "architecture": "efficientnet_b0",
        "parametersM": 4.03,
        "input": {
            "shape": [1, 3, 224, 224],
            "layout": "NCHW",
            "resizeShortSide": 256,
            "centerCrop": 224,
            "interpolation": "bicubic",
            "mean": [0.485, 0.456, 0.406],
            "std": [0.229, 0.224, 0.225],
        },
        "labels": LABELS,
        "source": {
            "model": MODEL_ID,
            "license": "Apache-2.0",
            "url": f"https://huggingface.co/{MODEL_ID}",
            "role": "bootstrap model; to be replaced by LeafOpen Kaggle-trained checkpoint",
        },
        "metrics": metrics,
    }
    (OUT_DIR / "labels.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"Wrote {OUT_DIR / 'labels.json'}")

    # Export a small real-image tensor for parity tests in CI if a sample exists.
    sample = ROOT / "training" / "samples" / "rice_sample.jpg"
    if sample.exists():
        img = Image.open(sample).convert("RGB")
        tensor = tf(img).unsqueeze(0)
        with torch.no_grad():
            ref = torch.softmax(model(tensor), dim=1).numpy()
        got = ort.run(None, {"images": tensor.numpy()})[0]
        got = np.exp(got - got.max(axis=1, keepdims=True))
        got = got / got.sum(axis=1, keepdims=True)
        print(f"Sample parity max abs diff: {float(np.abs(ref - got).max()):.6f}")


if __name__ == "__main__":
    main()
