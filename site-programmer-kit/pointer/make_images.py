# Две синтетические картинки одного кадра: «до» (фактурный камень) и «после» (тот же камень + цветы).
import random
from PIL import Image, ImageDraw, ImageFilter

W, H = 1600, 900
rnd = random.Random(7)

def noise(scale, amp):
    small = Image.new('L', (W // scale + 2, H // scale + 2))
    small.putdata([rnd.randint(0, 255) for _ in range(small.width * small.height)])
    big = small.resize((W + scale * 2, H + scale * 2), Image.BICUBIC).crop((scale, scale, W + scale, H + scale))
    return big.point(lambda v: int((v - 128) * amp + 128))

# фон «до»: холодный градиент + шум нескольких масштабов + трещины
base = Image.new('RGB', (W, H))
px = base.load()
for y in range(H):
    for x in range(W):
        t = (x / W) * 0.6 + (y / H) * 0.4
        px[x, y] = (int(60 + 40 * t), int(68 + 42 * t), int(82 + 50 * t))
n = Image.blend(noise(64, 0.9), noise(8, 0.6), 0.45)
n = Image.blend(n, noise(2, 0.5), 0.3)
tex = Image.merge('RGB', (n, n, n))
before = Image.blend(base, tex, 0.35)
d = ImageDraw.Draw(before)
for _ in range(26):  # трещины
    x, y = rnd.randint(0, W), rnd.randint(0, H)
    pts = [(x, y)]
    for _ in range(8):
        x += rnd.randint(-70, 70); y += rnd.randint(-40, 40); pts.append((x, y))
    d.line(pts, fill=(34, 38, 48), width=rnd.randint(2, 4))
before = before.filter(ImageFilter.GaussianBlur(0.6))

# «после»: тот же кадр + цветы (яркие, насыщенные), плотно по сетке
after = before.copy()
d = ImageDraw.Draw(after)
colors = [(255, 70, 140), (255, 160, 30), (250, 225, 40), (40, 210, 200), (170, 90, 255), (255, 95, 60)]
step = 130
for gy in range(-1, H // step + 2):
    for gx in range(-1, W // step + 2):
        cx = gx * step + rnd.randint(-30, 30) + (step // 2 if gy % 2 else 0)
        cy = gy * step + rnd.randint(-30, 30)
        r = rnd.randint(52, 70)
        c = colors[rnd.randrange(len(colors))]
        for k in range(6):  # лепестки
            import math
            a = k * math.pi / 3 + rnd.random() * 0.3
            ex, ey = cx + math.cos(a) * r * 0.55, cy + math.sin(a) * r * 0.55
            d.ellipse([ex - r * 0.5, ey - r * 0.5, ex + r * 0.5, ey + r * 0.5], fill=c)
        d.ellipse([cx - r * 0.3, cy - r * 0.3, cx + r * 0.3, cy + r * 0.3], fill=(255, 240, 190))

before.save('img/before.webp', 'WEBP', quality=80, method=6)
after.save('img/after.webp', 'WEBP', quality=80, method=6)
print('ok', before.size)
