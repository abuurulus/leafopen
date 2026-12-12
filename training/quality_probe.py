from PIL import Image
import numpy as np, glob

for f in sorted(glob.glob('benchmark/external-rice/*/*.jpg'))[:12]:
    im = Image.open(f).convert('RGB')
    w, h = im.size
    s = min(1, 384 / max(w, h))
    im2 = im.resize((max(32, round(w * s)), max(32, round(h * s))), Image.BICUBIC)
    a = np.asarray(im2, dtype=np.float32)
    l = 0.2126 * a[:, :, 0] + 0.7152 * a[:, :, 1] + 0.0722 * a[:, :, 2]
    mean = l.mean()
    lap = l[1:-1, 1:-1] * -4 + l[:-2, 1:-1] + l[2:, 1:-1] + l[1:-1, :-2] + l[1:-1, 2:]
    green = ((2 * a[:, :, 1] - a[:, :, 0] - a[:, :, 2]) > 18).mean()
    print(f.split('\\')[-1], im.size, 'mean', round(float(mean), 1), 'std', round(float(l.std()), 1),
          'blur', round(float(lap.var()), 1), 'green', round(float(green), 3))
