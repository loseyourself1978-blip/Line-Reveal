import subprocess, glob
from PIL import Image, ImageDraw, ImageFont
F='/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'; IDX={'en':0,'ja':0,'ko':1,'zh':3}
CAP={'en':['Draw a line, reveal the picture','Break bricks with 40 balls','Trap the boss to win!'],
 'ja':['線を引いてイラストを解放','最大40個のボールでブロック崩し','ボスを閉じ込めたら即勝利！'],
 'ko':['선을 그어 그림을 찾아요','공 40개로 벽돌깨기','보스를 가두면 즉시 승리!'],
 'zh':['畫線圈地　揭開插畫','40 顆彈珠一起打磚塊','困住 Boss 直接過關！']}
W,H=886,1920; VH=1575; BAND=(H-VH)//2
raw=lambda n: glob.glob(f'/tmp/pv/raw_{n}/*.webm')[0]
SEG=[(raw('trap_pets'),3.6,7.0),(raw('pin_fortress'),7.5,7.8),(raw('trap_xmas'),9.0,7.5)]
for lg in CAP:
  parts=[]
  for i,(src,ss,d) in enumerate(SEG):
    im=Image.new('RGBA',(W,H),(0,0,0,0)); dr=ImageDraw.Draw(im)
    dr.rectangle([0,0,W,BAND],fill=(253,231,243,255)); dr.rectangle([0,H-BAND,W,H],fill=(237,233,254,255))
    t=CAP[lg][i]; s=64
    while True:
      f=ImageFont.truetype(F,s,index=IDX[lg]); w=dr.textlength(t,font=f)
      if w<W-60: break
      s-=2
    dr.text(((W-w)/2,BAND/2),t,font=f,fill=(124,58,237),anchor='lm' if False else None) if False else dr.text((W/2,BAND/2),t,font=f,fill=(124,58,237),anchor='mm')
    f2=ImageFont.truetype(F,46,index=0); dr.text((W/2,H-BAND/2),'LINE REVEAL',font=f2,fill=(219,39,119),anchor='mm')
    ov=f'/tmp/pv/ov_{lg}{i}.png'; im.save(ov)
    o=f'/tmp/pv/seg_{lg}{i}.mp4'
    subprocess.run(['ffmpeg','-v','error','-y','-ss',str(ss),'-t',str(d),'-i',src,'-i',ov,'-filter_complex',
      f'[0:v]fps=30,scale={W}:{VH}:flags=lanczos,pad={W}:{H}:0:{BAND}:white[b];[b][1:v]overlay=0:0,format=yuv420p[v]',
      '-map','[v]','-c:v','libx264','-crf','18','-r','30',o],check=True)
    parts.append(o)
  lst=f'/tmp/pv/l_{lg}.txt'; open(lst,'w').write(''.join(f"file '{p}'\n" for p in parts))
  subprocess.run(['ffmpeg','-v','error','-y','-f','concat','-safe','0','-i',lst,'-c','copy',f'/tmp/pv/v_{lg}.mp4'],check=True)
  A='/home/user/line-reveal/public/assets'; T=22.3
  subprocess.run(['ffmpeg','-v','error','-y','-i',f'/tmp/pv/v_{lg}.mp4','-stream_loop','-1','-i',f'{A}/bgm_light.mp3','-i',f'{A}/sfx_victory.mp3','-i',f'{A}/sfx_victory.mp3','-i',f'{A}/sfx_victory.mp3',
    '-filter_complex',f'[1:a]atrim=0:{T},volume=0.6,afade=t=out:st={T-0.8}:d=0.8[m];[2:a]adelay=2900|2900,volume=0.7[a1];[3:a]adelay=13500|13500,volume=0.7[a2];[4:a]adelay=18900|18900,volume=0.7[a3];[m][a1][a2][a3]amix=inputs=4:normalize=0,alimiter=limit=0.95,aformat=sample_rates=44100:channel_layouts=stereo[a]',
    '-map','0:v','-map','[a]','-c:v','copy','-c:a','aac','-b:a','256k','-t',str(T),'-movflags','+faststart',f'/tmp/pv/out/preview_{lg}.mp4'],check=True)
print('ok')
