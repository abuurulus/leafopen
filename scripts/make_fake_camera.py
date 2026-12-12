"""Build a Y4M fake-camera clip from a real rice-leaf photo for E2E tests."""

from __future__ import annotations

import pathlib

from PIL import Image, ImageEnhance

ROOT = pathlib.Path(__file__).resolve().parents[1]
SOURCE = ROOT / "benchmark" / "external-rice" / "Leaf_Blast" / "00001.jpg"
OUT = ROOT / "artifacts" / "fake-camera.y4m"
OUT.parent.mkdir(parents=True, exist_ok=True)

WIDTH, HEIGHT = 1280, 720


def rgb_to_yuv420(image: Image.Image) -> bytes:
    image = image.convert("RGB")
    ycbcr = image.convert("YCbCr")
    y, cb, cr = ycbcr.split()
    cb = cb.resize((WIDTH // 2, HEIGHT // 2), Image.BILINEAR)
    cr = cr.resize((WIDTH // 2, HEIGHT // 2), Image.BILINEAR)
    return y.tobytes() + cb.tobytes() + cr.tobytes()


def main() -> None:
    base = Image.open(SOURCE).convert("RGB")
    # Center-crop to 16:9, then resize.
    target_ratio = WIDTH / HEIGHT
    w, h = base.size
    if w / h > target_ratio:
        new_w = int(h * target_ratio)
        left = (w - new_w) // 2
        base = base.crop((left, 0, left + new_w, h))
    else:
        new_h = int(w / target_ratio)
        top = (h - new_h) // 2
        base = base.crop((0, top, w, top + new_h))
    base = base.resize((WIDTH, HEIGHT), Image.LANCZOS)

    frames = []
    for i in range(30):
        # Gentle zoom/pan so the video is not a frozen image.
        scale = 1.0 + 0.015 * (i % 10) / 9
        zoom_w, zoom_h = int(WIDTH / scale), int(HEIGHT / scale)
        left = (WIDTH - zoom_w) // 2
        top = (HEIGHT - zoom_h) // 2
        frame = base.crop((left, top, left + zoom_w, top + zoom_h)).resize(
            (WIDTH, HEIGHT), Image.BICUBIC
        )
        frame = ImageEnhance.Brightness(frame).enhance(0.98 + 0.04 * ((i % 5) / 4))
        frames.append(rgb_to_yuv420(frame))

    with OUT.open("wb") as handle:
        handle.write(f"YUV4MPEG2 W{WIDTH} H{HEIGHT} F30:1 Ip A1:1 C420jpeg\n".encode())
        for frame in frames:
            handle.write(b"FRAME\n")
            handle.write(frame)
    print(f"wrote {OUT} ({OUT.stat().st_size / 1_048_576:.1f} MB)")


if __name__ == "__main__":
    main()
