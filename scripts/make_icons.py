"""Generate the LeafOpen PWA icon set from a vector-style leaf mark."""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

FOREST = (14, 42, 30, 255)
LIME = (205, 243, 109, 255)
SS = 4  # supersampling factor


def bezier(p0, p1, p2, p3, steps=120):
    points = []
    for i in range(steps + 1):
        t = i / steps
        u = 1 - t
        x = u**3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t**3 * p3[0]
        y = u**3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t**3 * p3[1]
        points.append((x, y))
    return points


def leaf_points(size: float, leaf_scale: float) -> list[tuple[float, float]]:
    cx = size / 2
    cy = size / 2
    s = size * leaf_scale / 2

    def pt(x: float, y: float) -> tuple[float, float]:
        return (cx + x * s, cy + y * s)

    tip = (0.0, -1.0)
    base = (0.0, 0.94)
    left = bezier(tip, (-0.72, -0.52), (-0.78, 0.38), base, 150)
    right = bezier(base, (0.78, 0.38), (0.72, -0.52), tip, 150)
    return [pt(*p) for p in left + right]


def render(size: int, *, rounded: bool, maskable: bool) -> Image.Image:
    big = size * SS
    image = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    if rounded:
        radius = int(big * 0.225)
        draw.rounded_rectangle((0, 0, big, big), radius=radius, fill=FOREST)
    else:
        draw.rectangle((0, 0, big, big), fill=FOREST)

    scale = 0.52 if maskable else 0.62
    points = leaf_points(big, scale)
    draw.polygon(points, fill=LIME)

    # Central vein, tapering from the base to the tip.
    cx = big / 2
    s = big * scale / 2
    top = big / 2 - 0.92 * s
    bottom = big / 2 + 0.86 * s
    draw.line([(cx, bottom), (cx, top)], fill=FOREST, width=max(2, int(big * 0.012)))

    # Two side veins for a botanical feel.
    for offset, start_y, end_x, end_y in (
        (-1, 0.18, -0.3, -0.12),
        (1, 0.18, 0.3, -0.12),
        (-1, 0.48, -0.22, 0.24),
        (1, 0.48, 0.22, 0.24),
    ):
        sx = cx
        sy = big / 2 + start_y * s
        ex = cx + offset * abs(end_x) * s
        ey = big / 2 + end_y * s
        draw.line([(sx, sy), (ex, ey)], fill=FOREST, width=max(1, int(big * 0.0075)))

    return image.resize((size, size), Image.LANCZOS)


def main() -> None:
    render(192, rounded=True, maskable=False).save(OUT / "icon-192.png")
    render(512, rounded=True, maskable=False).save(OUT / "icon-512.png")
    render(512, rounded=False, maskable=True).save(OUT / "icon-maskable-512.png")
    render(180, rounded=False, maskable=False).save(OUT / "apple-touch-icon.png")
    render(32, rounded=True, maskable=False).save(ROOT / "public" / "favicon-32.png")
    render(64, rounded=True, maskable=False).save(ROOT / "public" / "favicon-64.png")

    # A 1200x630 social preview with generous margins.
    card = Image.new("RGB", (1200, 630), (14, 42, 30))
    mark = render(360, rounded=False, maskable=False)
    card.paste(mark, (110, 135), mark)
    d = ImageDraw.Draw(card)
    d.rectangle((0, 616, 1200, 630), fill=(205, 243, 109))
    card.save(ROOT / "public" / "social-card.png")

    print("wrote icons to", OUT)


if __name__ == "__main__":
    main()
