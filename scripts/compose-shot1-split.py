# New first store screenshot: left = grey + dark silhouette, right = full colour, glowing cut line between.
# python3 scripts/compose-shot1-split.py <outDir> [artNo]   (Linux: fonts-noto-cjk)
import sys, os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
OUT = sys.argv[1]; ART = int(sys.argv[2]) if len(sys.argv) > 2 else 27
F = '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'; IDX = {'en-US': 0, 'ja': 0, 'ko': 1, 'zh-Hant': 3}
CAP = {'en-US': ["Draw a line", "Reveal her!"], 'ja': ["線を引いて", "イラストを解放！"], 'ko': ["선을 그어", "그림을 찾아요!"], 'zh-Hant': ["畫一條線", "揭開她的插畫！"]}
W, H = 1290, 2796
art = Image.open(f'public/assets/art/{ART:02d}.jpg').convert('RGB')
s = max(W / art.width, H / art.height); art = art.resize((int(art.width * s) + 1, int(art.height * s) + 1), Image.LANCZOS)
ox, oy = (art.width - W) // 2, (art.height - H) // 2; col = art.crop((ox, oy, ox + W, oy + H))
mask = Image.open(f'public/assets/art/mask/{ART:02d}.png').convert('L').resize(art.size, Image.LANCZOS).crop((ox, oy, ox + W, oy + H))
grey = Image.new('RGB', (W, H)); d = ImageDraw.Draw(grey)
for y in range(H):
    t = y / H; d.line([(0, y), (W, y)], fill=(int(206 - 30 * t), int(212 - 30 * t), int(222 - 28 * t)))
grey.paste((38, 44, 58), (0, 0), mask)
# diagonal split: left/top = silhouette, right/bottom = colour
split = Image.new('L', (W, H), 0); x0, x1 = int(W * .14), int(W * .84)
ImageDraw.Draw(split).polygon([(x0, 0), (W, 0), (W, H), (x1, H)], fill=255)
base = Image.composite(col, grey, split)
glow = Image.new('RGBA', (W, H), (0, 0, 0, 0)); g = ImageDraw.Draw(glow)
g.line([(x0, 0), (x1, H)], fill=(255, 221, 87, 255), width=46); glow = glow.filter(ImageFilter.GaussianBlur(26))
base = Image.alpha_composite(base.convert('RGBA'), glow); g = ImageDraw.Draw(base)
g.line([(x0, 0), (x1, H)], fill=(255, 255, 255, 255), width=14)
# cursor dot on the line
cy = int(H * .47); cx = int(x0 + (x1 - x0) * cy / H)
g.ellipse([cx - 44, cy - 44, cx + 44, cy + 44], fill=(255, 221, 87, 255), outline='white', width=10)
os.makedirs(OUT, exist_ok=True)
for loc, (a, b) in CAP.items():
    im = base.copy(); d = ImageDraw.Draw(im)
    band = Image.new('RGBA', (W, 620), (0, 0, 0, 0)); bd = ImageDraw.Draw(band)
    for y in range(620): bd.line([(0, y), (W, y)], fill=(255, 255, 255, int(235 * (y / 620) ** 1.3)))
    im.alpha_composite(band, (0, H - 620))
    for i, (t, colr) in enumerate([(a, (124, 58, 237)), (b, (219, 39, 119))]):
        size = 150
        while True:
            f = ImageFont.truetype(F, size, index=IDX[loc])
            if d.textlength(t, font=f) < W - 120: break
            size -= 4
        d.text((W // 2, H - 420 + i * 185), t, font=f, fill=colr, anchor='mm', stroke_width=12, stroke_fill='white')
    im.convert('RGB').save(f'{OUT}/{loc}_1.jpg', quality=92)
print('ok')
