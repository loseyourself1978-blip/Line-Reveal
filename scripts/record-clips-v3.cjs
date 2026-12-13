// v1.2 overhaul promo clips. Needs `npx vite --port 4318` (dev build exposes window.__lr).
// NODE_PATH=$(npm root -g) node scripts/record-clips-v3.cjs  → /tmp/clips5/runs.json + raw webm
const { chromium } = require('playwright');
const W = 540, H = 960, URL = 'http://localhost:4318/';
const fs = require('fs'); fs.mkdirSync('/tmp/clips5', { recursive: true });
const overlay = (hook) => `(() => {
  const s=document.createElement('div');
  s.innerHTML='<div style="position:fixed;left:0;right:0;top:118px;text-align:center;z-index:99999;pointer-events:none;font:900 32px system-ui;color:#fff;-webkit-text-stroke:2px #7c3aed;text-shadow:0 3px 0 #7c3aed;padding:0 16px">${hook}</div><div style="position:fixed;right:14px;bottom:14px;z-index:99999;pointer-events:none;background:linear-gradient(90deg,#f472b6,#8b5cf6);color:#fff;font:900 20px system-ui;padding:10px 18px;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,.25)">LINE REVEAL</div>';
  document.body.appendChild(s);})()`;
async function open(b, name) {
  const ctx = await b.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: '/tmp/clips5/raw_' + name, size: { width: W, height: H } } });
  const p = await ctx.newPage(); p.on('pageerror', e => console.log('ERR', name, e.message));
  const T0 = Date.now(); await p.goto(URL); await p.waitForTimeout(1300);
  return { ctx, p, T0 };
}
const finish = async (o, tOv) => { const tEnd = (Date.now() - o.T0) / 1000; const v = o.p.video(); await o.ctx.close(); return { path: await v.path(), tOv, tEnd }; };

async function trap(b, name, level, hook) {
  const o = await open(b, name); const p = o.p;
  await p.evaluate(l => { window.__lr.unlockLevel(l); }, level); await p.waitForTimeout(200);
  await p.evaluate(l => { window.__lr.setPlayMode('classic'); window.__lr.startGame(l); }, level); await p.waitForTimeout(1300);
  await p.evaluate(overlay(hook)); const tOv = (Date.now() - o.T0) / 1000;
  await p.waitForTimeout(1600); // show the silhouette + boss moving
  const info = await p.evaluate(() => { const e = window.__classic; e.freezeT = 99; if (e.hazards) e.hazards = e.hazards.filter(h => h.kind !== 'bomb'); return { b: { ...e.bigSpirit.position } }; });
  const B = info.b;
  const drag = async (pts) => { await p.mouse.move(pts[0][0], pts[0][1]); await p.mouse.down(); for (let i = 1; i < pts.length; i++) { const [a0, b0] = pts[i - 1], [a1, b1] = pts[i]; const n = Math.ceil(Math.hypot(a1 - a0, b1 - b0) / 9); for (let k = 1; k <= n; k++) { await p.mouse.move(a0 + (a1 - a0) * k / n, b0 + (b1 - b0) * k / n); await p.waitForTimeout(16); } } await p.waitForTimeout(200); await p.mouse.up(); await p.waitForTimeout(700); };
  const top = B.y < H / 2;
  // first cut: remove the big side away from the boss
  const y1 = top ? B.y + 110 : B.y - 110;
  await drag([[1, y1], [W - 1, y1]]);
  const right = B.x > W / 2, ya = top ? B.y - 70 : B.y + 70, yb = top ? y1 + 2 : y1 - 2;
  await drag(right ? [[W - 1, ya], [B.x - 70, ya], [B.x - 70, yb]] : [[1, ya], [B.x + 70, ya], [B.x + 70, yb]]);
  const r = await p.evaluate(() => ({ cum: window.__classic.cumulativeUnlockedPercent, trap: window.__classic.bossTrapped }));
  console.log(name, JSON.stringify(r));
  await p.evaluate(()=>{const d=document.createElement('div');d.innerHTML='<div style="position:fixed;left:0;right:0;bottom:90px;text-align:center;z-index:99999;pointer-events:none;font:900 30px system-ui;color:#fff;-webkit-text-stroke:2px #db2777;text-shadow:0 3px 0 #db2777">Search: Line Reveal 🔍</div>';document.body.appendChild(d);});
  await p.waitForTimeout(2600);
  return finish(o, tOv);
}

async function pinball(b, name, level, ball, extra, hook, runMs) {
  const o = await open(b, name); const p = o.p;
  await p.evaluate(([l, ball]) => { localStorage.setItem('lr_pinball_ball', ball); localStorage.setItem('lr_pinball_cleared', '30'); window.__lr.setPlayMode('pinball'); window.__lr.startPinballGame(l); }, [level, ball]);
  await p.waitForTimeout(3500);
  await p.evaluate(() => { window.__pinball.autopilot = true; });
  await p.evaluate(overlay(hook)); const tOv = (Date.now() - o.T0) / 1000;
  await p.waitForTimeout(2500);
  if (extra) await p.evaluate(n => { const e = window.__pinball; for (let i = 0; i < n; i++) { const a = (-150 + Math.random() * 120) * Math.PI / 180; e._addBall(60 + Math.random() * (innerWidth - 120), innerHeight * (0.55 + Math.random() * 0.15), Math.cos(a) * 420, Math.sin(a) * 420, 1); } }, extra);
  await p.waitForTimeout(runMs);
  // finish: clear the rest so the reveal sweep plays
  await p.evaluate(() => { const e = window.__pinball; e.enemies = []; e.config.unlockThreshold = 0.01; });
  await p.waitForTimeout(3200);
  console.log(name, await p.evaluate(() => JSON.stringify({ peak: window.__pinball.peakBalls, ended: window.__pinball.isGameEnded })));
  return finish(o, tOv);
}

(async () => {
  const b = await chromium.launch(); const runs = {};
  runs.a = await trap(b, 'a', 22, 'One cut. Whole picture. 🤯');
  runs.b = await trap(b, 'b', 12, 'One cut. Whole picture. 🤯');
  fs.writeFileSync('/tmp/clips5/runs.json', JSON.stringify(runs)); console.log('ok'); await b.close();
})();
