// v1.2 store raw captures (overhaul): node scripts/capture-shots-v12.cjs <outDir> [ipad]
// Needs `npx vite --port 4318` running. Writes <outDir>/<locale>_<1..5>.png
const { chromium } = require('playwright-core');
const OUT = process.argv[2] || '/tmp/shots';
const IPAD = process.argv[3] === 'ipad';
const LOCALES = { 'en-US': 'en-US', ja: 'ja-JP', ko: 'ko-KR', 'zh-Hant': 'zh-TW' };
const exe = process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
require('fs').mkdirSync(OUT, { recursive: true });

async function classicCut(page, id, after) {
  await page.evaluate(id => window.__lr.unlockLevel(id), id); await page.waitForTimeout(300);
  await page.evaluate(id => { window.__lr.setPlayMode('classic'); window.__lr.startGame(id); }, id);
  await page.waitForTimeout(1500);
  await page.evaluate(() => { const e = window.__classic; e.freezeT = 99; });
  const info = await page.evaluate(() => { const e = window.__classic; return { hz: e.hazards.map(h => ({ k: h.kind, y: h.y, h: h.h || 0 })), boss: e.bigSpirit.position, H: innerHeight, W: innerWidth }; });
  // 一刀切掉 Boss 另一侧、且不碰机关的大块
  let best = null;
  for (let y = Math.round(info.H * 0.25); y < info.H * 0.8; y += 6) {
    if (info.hz.some(h => h.k === 'steel' ? y > h.y - 10 && y < h.y + h.h + 10 : Math.abs(h.y - y) < 28)) continue;
    if (Math.abs(info.boss.y - y) < 60) continue;
    const score = Math.abs(y - info.H * 0.55);
    if (!best || score < best.score) best = { y, score };
  }
  if (best) {
    await page.mouse.move(1, best.y); await page.mouse.down();
    for (let x = 1; x <= info.W - 1; x += 8) { await page.mouse.move(x, best.y); await page.waitForTimeout(16); }
    await page.mouse.move(info.W, best.y); await page.waitForTimeout(300); await page.mouse.up();
  }
  await page.evaluate(() => { window.__classic.freezeT = 0; });
  await page.waitForTimeout(after);
}

(async () => {
  const browser = await chromium.launch({ executablePath: exe });
  for (const [loc, bl] of Object.entries(LOCALES)) {
    const ctx = await browser.newContext(IPAD ? { viewport: { width: 1032, height: 1376 }, deviceScaleFactor: 2, locale: bl } : { viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, locale: bl });
    const page = await ctx.newPage();
    const fresh = async () => { await page.goto('http://localhost:4318/'); await page.waitForTimeout(1300); };
    // 1 圈地：圣诞雪人 Boss + 钢板炸弹，切开一块露出真彩
    await fresh(); await classicCut(page, 8, 1200);
    await page.screenshot({ path: `${OUT}/${loc}_1.png` });
    // 2 圈地：萌宠大胖猫关，机关更多
    await fresh(); await classicCut(page, 30, 1500);
    await page.screenshot({ path: `${OUT}/${loc}_2.png` });
    // 3 弹球：钢铁城堡 + 敌人 + 一堆球
    await fresh();
    await page.evaluate(() => { localStorage.setItem('lr_pinball_ball', 'fire'); localStorage.setItem('lr_pinball_cleared', '30'); window.__lr.setPlayMode('pinball'); window.__lr.startPinballGame(6); });
    await page.waitForTimeout(4200);
    await page.evaluate(() => { window.__pinball.autopilot = true; window.__pinball.config.unlockThreshold = 2; });
    await page.waitForTimeout(3000);
    await page.evaluate(() => { const e = window.__pinball; for (let i = 0; i < 26; i++) { const a = (-150 + Math.random() * 120) * Math.PI / 180; e._addBall(60 + Math.random() * (innerWidth - 120), innerHeight * (0.5 + Math.random() * 0.2), Math.cos(a) * 420, Math.sin(a) * 420, 1 + (i % 3)); } });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${OUT}/${loc}_3.png` });
    // 4 选球 + 关卡形状
    await fresh();
    await page.evaluate(() => localStorage.setItem('lr_pinball_cleared', '15'));
    await fresh();
    await page.locator('button').nth(1).click();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${OUT}/${loc}_4.png` });
    // 5 圈地过关：整张图揭开 + 彩带
    await fresh();
    await page.evaluate(() => window.__lr.unlockLevel(12)); await page.waitForTimeout(300);
    await page.evaluate(() => { window.__lr.setPlayMode('classic'); window.__lr.startGame(12); });
    await page.waitForTimeout(1500);
    await page.evaluate(() => { window.__classic.cumulativeUnlockedPercent = 1; });
    await page.waitForTimeout(2300);
    await page.screenshot({ path: `${OUT}/${loc}_5.png` });
    await ctx.close();
    console.log('done', loc);
  }
  await browser.close();
})();
