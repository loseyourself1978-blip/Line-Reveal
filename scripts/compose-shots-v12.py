# v1.2 overhaul store screenshots (macOS fonts), same style as compose-shots.py
# python3 scripts/compose-shots-v12.py <rawDir> <outDir> [ipad]   raw: <loc>_<1..5>.png from capture-shots-v12.cjs
import sys, os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
RAW, OUT = sys.argv[1], sys.argv[2]
IPAD = len(sys.argv) > 3 and sys.argv[3] == 'ipad'
CAP = {
 'en-US': ["Draw lines,\ntrap the boss", "Steel walls,\nbombs & items", "Smash bricks,\nbeat the enemies", "Unlock 5\npower balls", "Reveal 32\ncute artworks"],
 'ja': ["線で囲んで\nボスを追いつめろ", "鋼板・爆弾・\nアイテムが登場", "ブロックを壊して\n敵をたおせ", "5種類の\nパワーボール", "かわいいイラスト\n32枚を集めよう"],
 'ko': ["선으로 가둬\n보스를 잡아라", "강철판·폭탄·\n아이템 등장", "벽돌을 깨고\n적을 물리쳐라", "파워 볼\n5종 해금", "귀여운 그림\n32장 수집"],
 'zh-Hant': ["畫線圈地\n困住大魔王", "鋼板・炸彈\n道具機關", "打磚塊\n擊倒怪物", "解鎖 5 種\n超能彈珠", "收集 32 張\n可愛插畫"],
}
JA = '/System/Library/Fonts/ヒラギノ角ゴシック W8.ttc'
KO = ('/System/Library/Fonts/AppleSDGothicNeo.ttc', 16)
PF = [p for p in [os.popen("find /System/Library/AssetsV2 -iname 'PingFang.ttc' 2>/dev/null").read().split('\n')[0]] if p]
def font(loc, size):
    if loc == 'ko': return ImageFont.truetype(KO[0], size, index=KO[1])
    if loc == 'zh-Hant' and PF: return ImageFont.truetype(PF[0], size, index=10)
    return ImageFont.truetype(JA, size)
os.makedirs(OUT, exist_ok=True)
W, H = (2064, 2752) if IPAD else (1290, 2796)
def bg():
    top = (255, 228, 240); mid = (237, 226, 255); bot = (220, 240, 255)
    im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / H; a, b, u = (top, mid, t * 2) if t < .5 else (mid, bot, (t - .5) * 2)
        d.line([(0, y), (W, y)], fill=tuple(int(a[i] + (b[i] - a[i]) * u) for i in range(3)))
    return im
BG = bg()
for loc, caps in CAP.items():
    f = font(loc, 118)
    for n in range(1, 6):
        im = BG.copy(); d = ImageDraw.Draw(im)
        d.multiline_text((W // 2, 300 if IPAD else 400), caps[n - 1].replace('\n', ' ') if IPAD else caps[n - 1], font=f, fill=(124, 58, 237), anchor='mm', align='center', spacing=24, stroke_width=10, stroke_fill='white')
        g = Image.open(f'{RAW}/{loc}_{n}.png').convert('RGB')
        if IPAD: gh = H - 560 - 60; gw = int(g.width * gh / g.height)
        else: gh = H - 640 - 50; gw = int(g.width * gh / g.height)
        g = g.resize((gw, gh), Image.LANCZOS)
        x = (W - gw) // 2; y = H - gh - 50
        sh = Image.new('L', (W, H), 0); ImageDraw.Draw(sh).rounded_rectangle([x, y + 20, x + gw, y + gh + 20], 60, fill=110); sh = sh.filter(ImageFilter.GaussianBlur(30))
        im.paste((150, 110, 220), (0, 0), sh)
        m = Image.new('L', (gw, gh), 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, gw, gh], 60, fill=255)
        im.paste(g, (x, y), m); ImageDraw.Draw(im).rounded_rectangle([x, y, x + gw, y + gh], 60, outline='white', width=12)
        im.convert('RGB').save(f'{OUT}/{loc}_{n}.jpg', quality=92)
print('ok')
