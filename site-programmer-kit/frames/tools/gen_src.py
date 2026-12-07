# Синтетические исходники: пишет сырые RGB-кадры в stdout, ffmpeg кодирует.
# python3 -I gen_src.py scroll  -> 1920x1080, 144 кадра (6 с, 24 fps)
# python3 -I gen_src.py head    -> 720x720, 72 кадра (поворот на 360 градусов)
# В каждом кадре: крупный номер + двоичный код номера (8 бит) блоками,
# опорные белый/чёрный блоки, насыщенные цветовые плашки.
import sys, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont

FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'


def code_grid(d, cx, top, bs, n):
    # ряд 1: [белый][b0][b1][b2][b3][чёрный]; ряд 2: [чёрный][b4][b5][b6][b7][белый]
    x0 = cx - 3 * bs
    rows = [[1, 'b0', 'b1', 'b2', 'b3', 0], [0, 'b4', 'b5', 'b6', 'b7', 1]]
    for r, row in enumerate(rows):
        for c, v in enumerate(row):
            if isinstance(v, str):
                v = (n >> int(v[1])) & 1
            col = (255, 255, 255) if v else (0, 0, 0)
            x, y = x0 + c * bs, top + r * bs
            d.rectangle([x, y, x + bs - 1, y + bs - 1], fill=col)


def scroll_frames():
    W, H, N = 1920, 1080, 144
    rng = np.random.default_rng(7)
    yy = np.linspace(0, 1, H)[:, None]
    sky = (np.array([40, 70, 140]) * (1 - yy) + np.array([240, 170, 120]) * yy)
    base = np.repeat(sky[:, None, :], W, axis=1).reshape(H, W, 3)
    # статичная фактура (как детали реального кадра): шум, растянутый с разных масштабов
    tex = np.zeros((H, W * 2))
    for s, a in ((8, 18), (32, 22), (128, 26)):
        g = rng.random((H // s + 2, (W * 2) // s + 2))
        tex += a * np.kron(g, np.ones((s, s)))[:H, :W * 2]
    tex -= tex.mean()
    xs = np.arange(W * 2)
    hills = []
    for k, (amp, per, h0, col) in enumerate(((90, 700, 0.62, (70, 110, 80)), (70, 430, 0.74, (45, 80, 60)), (50, 260, 0.86, (30, 55, 40)))):
        ridge = (h0 * H + amp * np.sin(2 * math.pi * xs / per) + 0.5 * amp * np.sin(2 * math.pi * xs / (per * 0.37))).astype(int)
        hills.append((ridge, np.array(col), 3 + 4 * k))
    font_big = ImageFont.truetype(FONT, 250)
    font_s = ImageFont.truetype(FONT, 40)
    for n in range(N):
        t = n / 24
        img = base.copy()
        for ridge, col, speed in hills:
            off = (n * speed) % W
            r = ridge[off:off + W]
            mask = (np.arange(H)[:, None] >= r[None, :])
            img = np.where(mask[..., None], col, img)
        img = img + tex[:, (n * 6) % W:(n * 6) % W + W, None]
        img = np.clip(img, 0, 255).astype(np.uint8)
        im = Image.fromarray(img, 'RGB')
        d = ImageDraw.Draw(im)
        # движущаяся фигура
        x = 200 + (1720 - 200) * n / (N - 1)
        y = 560 + 260 * math.sin(2 * math.pi * t / 3)
        d.ellipse([x - 110, y - 110, x + 110, y + 110], fill=(255, 190, 40), outline=(120, 60, 0), width=8)
        # насыщенные плашки: красный, зелёный, синий, жёлтый, «кожа»
        for i, c in enumerate(((255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 220, 0), (225, 170, 130))):
            d.rectangle([720 + i * 96, 120, 720 + i * 96 + 95, 215], fill=c)
        d.text((960, 400), f'{n:03d}', font=font_big, fill=(255, 255, 255), anchor='mm', stroke_width=10, stroke_fill=(0, 0, 0))
        d.text((960, 560), 'FRAME', font=font_s, fill=(255, 255, 255), anchor='mm', stroke_width=3, stroke_fill=(0, 0, 0))
        code_grid(d, 960, 620, 56, n)
        sys.stdout.buffer.write(im.tobytes())


def head_frames():
    S, N = 720, 72
    font_big = ImageFont.truetype(FONT, 90)
    for n in range(N):
        # кадр 0 — затылок, 18 — смотрит влево (на экране), 36 — прямо, 54 — вправо
        a = math.radians(n * 360 / N)
        im = Image.new('RGB', (S, S), (235, 230, 220))
        d = ImageDraw.Draw(im)
        cx, cy, R = S // 2, 300, 190
        box = [cx - R, cy - R * 1.15, cx + R, cy + R * 1.15]
        d.ellipse(box, fill=(225, 170, 130), outline=(90, 60, 40), width=6)
        # face: 0 = смотрит на зрителя, -90 = влево по экрану, +90 = вправо
        face = a - math.pi
        # волосы: полушарие затылка, обрезанное по контуру головы
        bx = cx - R * math.sin(face)
        hr = R * (1 - math.cos(face)) / 2
        hair = Image.new('L', (S, S), 0)
        ImageDraw.Draw(hair).ellipse([bx - hr * 1.3, cy - R * 1.2, bx + hr * 1.3, cy + R * 1.2], fill=255)
        head = Image.new('L', (S, S), 0)
        ImageDraw.Draw(head).ellipse([b + (6 if i < 2 else -6) for i, b in enumerate(box)], fill=255)
        mask = Image.fromarray(np.minimum(np.array(hair), np.array(head)))
        if hr > 2:
            im.paste((60, 40, 30), (0, 0, S, S), mask)
        d = ImageDraw.Draw(im)
        def feat(dx_ang, dy, r, col):
            ang = face + dx_ang
            if math.cos(ang) > 0.05:
                fx = cx + R * 0.95 * math.sin(ang)
                rx = max(2, r * math.cos(ang))
                d.ellipse([fx - rx, cy + dy - r, fx + rx, cy + dy + r], fill=col)
        feat(-0.45, -40, 26, (30, 30, 40))   # глаз
        feat(0.45, -40, 26, (30, 30, 40))    # глаз
        feat(0.0, 40, 22, (180, 90, 70))     # нос
        d.text((cx, 580), f'{n:02d}', font=font_big, fill=(20, 20, 20), anchor='mm')
        code_grid(d, cx, 640, 36, n)
        sys.stdout.buffer.write(im.tobytes())


if __name__ == '__main__':
    {'scroll': scroll_frames, 'head': head_frames}[sys.argv[1]]()
