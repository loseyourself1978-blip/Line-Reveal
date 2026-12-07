// Records 3 vertical promo clips with Playwright against `npx vite preview --port 4173`.
// Run: NODE_PATH=$(npm root -g) node scripts/record-promo-clips.cjs ; then trim/scale with ffmpeg (start at tOv, end at tEnd in /tmp/clips/runs.json).
const { chromium } = require('playwright');
const W=540,H=960;
const overlay=(hook)=>`(() => {
  const s=document.createElement('div'); s.id='ovl';
  s.innerHTML='<div style="position:fixed;left:0;right:0;top:120px;text-align:center;z-index:99999;pointer-events:none;font:900 34px system-ui;color:#fff;-webkit-text-stroke:2px #7c3aed;text-shadow:0 3px 0 #7c3aed">${hook}</div><div style="position:fixed;right:14px;bottom:14px;z-index:99999;pointer-events:none;background:linear-gradient(90deg,#f472b6,#8b5cf6);color:#fff;font:900 20px system-ui;padding:10px 18px;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,.25)">LINE REVEAL</div>';
  document.body.appendChild(s);})()`;
async function pinball(b, img, name, hook){
  const ctx=await b.newContext({viewport:{width:W,height:H},recordVideo:{dir:'/tmp/clips/raw_'+name,size:{width:W,height:H}}});
  const p=await ctx.newPage(); const T0=Date.now();
  await p.goto('http://localhost:4173/?clipbg='+encodeURIComponent(img)); await p.waitForTimeout(800);
  await p.getByText('PLAY PINBALL REVEAL').click(); await p.waitForTimeout(500);
  await p.getByText('EASY',{exact:true}).first().click();
  const t0=Date.now();
  await p.waitForFunction(()=>!!window.__pinball,null,{timeout:10000});
  await p.evaluate(()=>{window.__pinball.autopilot=true});
  await p.evaluate(overlay(hook)); const tOv=(Date.now()-T0)/1000;
  await p.waitForFunction(()=>window.__pinball.isGameEnded,null,{timeout:120000});
  const end=(Date.now()-t0)/1000; const tGameEnd=(Date.now()-T0)/1000; await p.waitForTimeout(2600);
  console.log(name,'ended at',end.toFixed(1),'peak',await p.evaluate(()=>window.__pinball.peakBalls));
  const v=p.video(); const tEnd=(Date.now()-T0)/1000; await ctx.close(); return {path:await v.path(), tOv, tEnd:tGameEnd+1.9};
}
async function classic(b, img, name, hook){
  const ctx=await b.newContext({viewport:{width:W,height:H},recordVideo:{dir:'/tmp/clips/raw_'+name,size:{width:W,height:H}}});
  const p=await ctx.newPage(); const T0=Date.now();
  await p.goto('http://localhost:4173/?clipbg='+encodeURIComponent(img)); await p.waitForTimeout(800);
  await p.getByText('PLAY LINE REVEAL').click(); await p.waitForTimeout(500);
  await p.locator('text=Chapter 1').first().click(); await p.waitForTimeout(500);
  await p.getByText('1',{exact:true}).first().click();
  await p.waitForFunction(()=>!!window.__classic,null,{timeout:10000}); await p.waitForTimeout(1200);
  await p.evaluate(overlay(hook)); const tOv=(Date.now()-T0)/1000;
  await p.evaluate(()=>{const e=window.__classic; e.spirits.forEach((s,i)=>{ if(s.radius>30){s.position={x:110,y:820}; s.velocity={x:5,y:-3};} else {s.position={x:470-i*60,y:430+i*25}; s.velocity={x:0,y:0};} });});
  const go=async(pts)=>{ for(const [x,y] of pts){ await p.evaluate(([x,y])=>{window.__classic.targetInputPos={x,y}},[x,y]); for(let k=0;k<40;k++){const d=await p.evaluate(([x,y])=>{const e=window.__classic;return Math.hypot(e.playerPos.x-x,e.playerPos.y-y)},[x,y]); if(d<6)break; await p.waitForTimeout(60);} } await p.evaluate(()=>window.__classic.handleRelease()); await p.waitForTimeout(500); console.log(await p.evaluate(()=>{const e=window.__classic;return JSON.stringify({cum:e.cumulativeUnlockedPercent.toFixed(2),lives:e.lives,pos:e.playerPos,poly:e.activePolygon.length})})); };
  await go([[548,330],[330,330],[330,-8]]);          // cut top-right corner
  await go([[330,-8],[330,140],[-8,140]]);            // top band
  await go([[548,600],[260,600],[260,968]]);        // bottom-right
  await go([[-8,560],[230,560],[230,968]]);          // trap boss bottom-left
  console.log(name, await p.evaluate(()=>JSON.stringify({cum:window.__classic.cumulativeUnlockedPercent,boss:window.__classic.bossTrapped})));
  await p.waitForTimeout(3200);
  const v=p.video(); const tEnd=(Date.now()-T0)/1000; await ctx.close(); return {path:await v.path(), tOv, tEnd};
}
(async()=>{
  const b=await chromium.launch();
  const A='/assets/手机小游戏借鉴与设计 (8).png', B='/assets/手机小游戏借鉴与设计 (26).png', C='/assets/手机小游戏借鉴与设计 (55).png';
  const r1=await pinball(b,A,'pinball1','Who is under the mosaic? 👀');
  const r2=await classic(b,B,'classic1','Trap the slime boss… 😳');
  const r3=await pinball(b,C,'pinball2','1 ball → 40 balls 🤯');
  require('fs').writeFileSync('/tmp/clips/runs.json',JSON.stringify({pinball1:r1,classic1:r2,pinball2:r3}));console.log('ok');
  await b.close();
})();
