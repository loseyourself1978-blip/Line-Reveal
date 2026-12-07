# Compose 1290x2796 store screenshots from /tmp/shots/<loc>_<n>.png
import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter
OUT=sys.argv[1] if len(sys.argv)>1 else '/tmp/store'
IPAD=len(sys.argv)>2 and sys.argv[2]=='ipad'  # python3 compose-shots.py /tmp/store_ipad ipad  (raw from /tmp/shots_ipad)
RAW='/tmp/shots_ipad' if IPAD else '/tmp/shots'
CAP={
 'en-US':["Draw lines,\nclear the fog","Reveal the\nwhole picture!","Balls split\nup to ×40!","Collect 32\ncute artworks","Two ways\nto play"],
 'ja':["線を引いて\n霧を晴らそう","イラストを\nまるごと解放！","ボールが\n40個に分裂！","かわいいイラスト\n32枚を集めよう","2つの遊び方で\nたっぷり遊べる"],
 'ko':["선을 그어\n안개를 걷어요","숨은 그림을\n모두 공개!","공이 40개로\n분열!","귀여운 그림\n32장 수집","두 가지\n플레이 모드"],
 'zh-Hant':["畫線圈地\n驅散迷霧","整張插畫\n全部揭開！","彈珠分裂\n最多40顆！","收集32張\n可愛插畫","兩種玩法\n一次滿足"],
}
FI={'ja':0,'ko':1,'zh-Hant':3,'en-US':0}
import os; os.makedirs(OUT,exist_ok=True)
W,H=(2064,2752) if IPAD else (1290,2796)
def bg():
    top=(255,228,240); mid=(237,226,255); bot=(220,240,255)
    im=Image.new('RGB',(W,H)); d=ImageDraw.Draw(im)
    for y in range(H):
        t=y/H; a,b,u=(top,mid,t*2) if t<.5 else (mid,bot,(t-.5)*2)
        d.line([(0,y),(W,y)],fill=tuple(int(a[i]+(b[i]-a[i])*u) for i in range(3)))
    return im
BG=bg()
for loc,caps in CAP.items():
    f=ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',118,index=FI[loc])
    for n in range(1,6):
        im=BG.copy(); d=ImageDraw.Draw(im)
        d.multiline_text((W//2,300 if IPAD else 400),caps[n-1].replace(chr(10),' ') if IPAD else caps[n-1],font=f,fill=(124,58,237),anchor='mm',align='center',spacing=24,stroke_width=10,stroke_fill='white')
        g=Image.open(f'{RAW}/{loc}_{n}.png').convert('RGB')
        if IPAD: gh=H-560-60; gw=int(g.width*gh/g.height)
        else: gw=1110; gh=int(g.height*gw/g.width)
        g=g.resize((gw,gh),Image.LANCZOS)
        x=(W-gw)//2; y=H-gh-50
        sh=Image.new('L',(W,H),0); ImageDraw.Draw(sh).rounded_rectangle([x,y+20,x+gw,y+gh+20],60,fill=110); sh=sh.filter(ImageFilter.GaussianBlur(30))
        im.paste((150,110,220),(0,0),sh)
        m=Image.new('L',(gw,gh),0); ImageDraw.Draw(m).rounded_rectangle([0,0,gw,gh],60,fill=255)
        im.paste(g,(x,y),m); ImageDraw.Draw(im).rounded_rectangle([x,y,x+gw,y+gh],60,outline='white',width=12)
        im.save(f'{OUT}/{loc}_{n}.png')
print('ok')
