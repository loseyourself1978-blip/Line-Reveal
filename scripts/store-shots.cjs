// Raw store screenshots per locale: NODE_PATH=$(npm root -g) node scripts/store-shots.cjs  (needs vite preview on 4173)
const { chromium } = require('playwright');
const fs=require('fs');
const W=+(process.env.SHOT_W||540),H=+(process.env.SHOT_H||960), OUT=process.env.SHOT_OUT||'/tmp/shots';
const SX=W/540, SY=H/960; // scripted cut coordinates are written for 540x960
const LOCS={'en-US':'en-US','ja':'ja-JP','ko':'ko-KR','zh-Hant':'zh-TW'};
const art=n=>`/assets/art/${String(n).padStart(2,'0')}.jpg`;
const save={revealedImages:[1,2,5,7,9,10,12,13,15,21,22,27,31].map(art),unlockedLevels:[1,2,3,4,5,6,7,8,9,10,11,12,13],levelStars:{1:3,2:3,3:2,4:3,5:3,6:2,7:3}};
async function page(b,loc,img){const ctx=await b.newContext({viewport:{width:W,height:H},deviceScaleFactor:2,locale:loc});
 await ctx.addInitScript(s=>{localStorage.setItem('line_reveal_save_v1',s)},JSON.stringify(save));
 const p=await ctx.newPage(); await p.goto('http://localhost:4173/'+(img?'?clipbg='+encodeURIComponent(img):'')); await p.waitForTimeout(1200); return [ctx,p];}
const playClassic=async p=>{await p.locator('button').filter({hasText:/Play|プレイ|플레이|開始/}).first().click();await p.waitForTimeout(600);
 await p.locator('h2').first().click();await p.waitForTimeout(600);await p.getByText('1',{exact:true}).first().click();
 await p.waitForFunction(()=>!!window.__classic,null,{timeout:10000});await p.waitForTimeout(1200);
 await p.evaluate(([SX,SY])=>{const e=window.__classic; e.spirits.forEach((s,i)=>{ if(s.radius>30){s.position={x:110*SX,y:820*SY}; s.velocity={x:5,y:-3};} else {s.position={x:(470-i*45)*SX,y:(430+i*25)*SY}; s.velocity={x:0,y:0};} });},[SX,SY]);};
const go=async(p,pts0)=>{const pts=pts0.map(([x,y])=>[x*SX,y*SY]);for(const [x,y] of pts){await p.evaluate(([x,y])=>{window.__classic.targetInputPos={x,y}},[x,y]);for(let k=0;k<40;k++){const d=await p.evaluate(([x,y])=>{const e=window.__classic;return Math.hypot(e.playerPos.x-x,e.playerPos.y-y)},[x,y]);if(d<6)break;await p.waitForTimeout(60);}}await p.evaluate(()=>window.__classic.handleRelease());};
(async()=>{fs.mkdirSync(OUT,{recursive:true});const b=await chromium.launch();
for(const [code,loc] of Object.entries(LOCS)){
 // 1 classic mid-cut (art 09)
 let [c,p]=await page(b,loc,art(9)); await playClassic(p);
 await go(p,[[548,330],[330,330],[330,-8]]); await p.waitForTimeout(500);
 await go(p,[[330,-8],[330,140],[-8,140]]); await p.waitForTimeout(500);
 await p.evaluate(([a,b])=>{window.__classic.targetInputPos={x:a,y:b}},[240*SX,380*SY]); await p.waitForTimeout(1100);
 await p.screenshot({path:`${OUT}/${code}_1.png`});
 await go(p,[[240,380],[-8,380]]); await p.waitForTimeout(500);
 await go(p,[[548,600],[260,600],[260,968]]); await p.waitForTimeout(1200);
 await p.screenshot({path:`${OUT}/${code}_2.png`}); await c.close();
 // 3 pinball many balls (art 31)
 [c,p]=await page(b,loc,art(31));
 await p.locator('button').filter({hasText:/Play|プレイ|플레이|開始/}).nth(1).click();await p.waitForTimeout(600);
 await p.locator('button').filter({hasText:/EASY|かんたん|쉬움|簡單|简单/}).first().click();
 await p.waitForFunction(()=>!!window.__pinball,null,{timeout:10000}); await p.evaluate(()=>{window.__pinball.autopilot=true});
 await p.waitForFunction(()=>window.__pinball.balls.length>=30||window.__pinball.isGameEnded,null,{timeout:90000});
 await p.screenshot({path:`${OUT}/${code}_3.png`}); await c.close();
 // 4 gallery, 5 home
 [c,p]=await page(b,loc); await p.screenshot({path:`${OUT}/${code}_5.png`});
 await p.locator('nav button, button').filter({hasText:/GALLERY|Gallery|ギャラリー|갤러리|圖鑑|图鉴/}).last().click(); await p.waitForTimeout(1500);
 await p.screenshot({path:`${OUT}/${code}_4.png`}); await c.close(); console.log('done',code);
}
await b.close();})();
