# 版本迭代历史

> 所有改动必须记录于此，代码和文档版本一一对应。

---

## v1.8.0 — 2026-05-06

**版本号**: MARKETING_VERSION: 1.1.0 / BUILD: 22
**Git commit**: (待提交)
**基于**: v1.7.0

**变更摘要**
- 🐛 返回按钮 touch 冲突修复（PinballGame.tsx 重构）
- ✨ 砖块缩小 30% + 正方形（COLS=20，动态 ROWS=12-18）
- ✨ 底部空间随难度变化（Lv1=8砖高 → Lv30=2砖高）
- ✨ 道具概率曲线（Lv1=10% → Lv30=3%）
- ✨ Tough/Explosive 概率随难度递增
- ✅ 生命系统 5 颗心（与其他模式一致）
- ✅ 每关背景图不同

### 详细变更

1. **PinballGame.tsx — 返回按钮修复（v1.11.4）**
   - 重构布局：canvas/按钮完全分离，gameTouchArea 转发游戏触摸
   - canvas 设为 `pointer-events: none`，返回按钮独立处理 touch 事件
   - `stopPropagation()` 阻止事件冒泡

2. **PinballEngine.ts — 砖块缩小 + 动态行数（v2.2.0）**
   - `COLS = 20`（固定），`ROWS = 动态(12-18)`
   - 砖块尺寸：`Math.floor(Math.min(baseW, baseH) * 0.3)` ≈ 17×17px 正方形
   - 总砖块数：240-360 块（原来 120 块）

3. **PinballEngine.ts — 底部空间动态化**
   - `calcBottomMarginBricks(levelId)`：8 → 2 线性插值
   - 挡板固定在 `H - 60px`，底部空间由砖块数量动态决定

4. **PinballEngine.ts — 道具/砖块概率曲线**
   - `calcPowerUpChance(levelId)`: 10% → 3%
   - `calcToughChance(levelId)`: 5% → 30%
   - `calcExplosiveChance(levelId)`: 0 → 12%（Lv1-3=0）

**修改文件**
- `src/components/PinballGame.tsx`: v1.11.4
- `src/game/PinballEngine.ts`: v2.2.0
- `docs/PROD_SPEC_v1.8.0.md`: 新增

**构建**
- Vite build ✅ (332.79KB JS) | cap sync ios ✅

---

## v1.7.0 — 2026-04-30

**版本号**: MARKETING_VERSION: 1.1.0 / BUILD: 18
**Git commit**: (待提交)
**基于**: v1.6.4

**背景**
道具拾取后游戏仍然缓慢卡顿近乎停滞。v1.6.4 的 timer 去重修复了逻辑泄漏，但每帧仍存在大量重复计算开销。

### 性能重构（消除每帧 O(n) 开销）

1. **砖块像素坐标预计算（Int32Array）**
   - 初始化时预计算 `brickPixelX`、`brickPixelY`、`brickPixelRight`、`brickPixelBottom`
   - 消除每帧 `_drawBricks`、`_checkBrickCollisions` 中 600×2 次 `gridX * brickW` 乘法
   - 使用 `Int32Array` 替代 `number[]`，内存紧凑、访问快

2. **砖块碰撞检测空间分区（4×6 Grid）**
   - 将画布划分为 4 列 × 6 行 = 24 个网格单元
   - 每帧球碰撞只检测同网格内的砖块候选（约 600/24 = 25 个，**减少 96% 砖块检测量**）
   - `_checkBrickCollisionsSpatial()` 替代原 `_checkBrickCollisions()`

3. **精灵脉冲预计算**
   - `spirit.pulsePhase` 每帧更新一次：`0.7 + 0.3 * Math.sin(animTick * 6)`
   - `_drawSpirits()` 直接使用 `spirit.pulsePhase`，避免每精灵每帧调用 `Math.sin`

4. **掉落道具路径坐标缓存**
   - `FallingPowerUp` 新增 `pathSize`、`pathX`、`pathY` 字段
   - `_update()` 中更新，`_drawFallingPowerUps()` 直接使用，消除每帧 3 次 `arc()` 路径计算

5. **挡板边界值缓存**
   - `_paddleHalfW`、`_paddleTop`、`_paddleBottom` 缓存
   - 挡板宽度变化时调用 `_updatePaddleCache()` 同步更新
   - `_checkPaddleCollision`、`_checkPaddlePowerUpCollision` 直接使用缓存值

6. **道具计时器优化（expiresAt 时间戳）**
   - `remainingMs: number` → `expiresAt: number`
   - 每帧检查 `now >= expiresAt` 替代 `remainingMs -= dt * 1000`
   - 消除每次减法运算

7. **渲染循环 for-loop 替换 forEach**
   - `_drawBricks`、`_update` 热路径全部用 `for (let i = 0)` 替代 `.forEach()`
   - 避免 forEach 的函数调用开销

8. **Canvas 渲染优化**
   - `_drawPowerUpIcon` 统一使用 `0, 6.283185` 替代 `0, Math.PI * 2`（避免乘法）
   - `_drawBricks` 批量设置 `textBaseline = 'middle'`（减少状态切换）

**修改文件**
- `src/game/PinballEngine.ts`: 全面重构，v1.7.0

**自动化测试**
- `tests/test-v1.6.4.cjs`: 更新至 90 项，v1.7.0 新特性全部覆盖

**构建**
- Vite build ✅ (~353KB JS) | cap sync ios ✅ | xcodebuild ✅ BUILD SUCCEEDED

---

## v1.6.4 — 2026-04-30

**版本号**: MARKETING_VERSION: 1.1.0 / BUILD: 17
**Git commit**: (待提交)
**基于**: v1.6.3

**背景**
道具拾取越多游戏越慢直至停滞。根因：道具叠加导致 timer 累积、ball.trail 泄漏、fireball setTimeout 冲突、多球无上限。

### 性能修复

1. **道具叠加防护**
   - 同类型道具激活时，先清除旧 timer（如 wide_paddle 重复拾取只保留最新的 8 秒）
   - `activatePowerUp()` 中每个 case 都添加 `filter(p => p.type === 'xxx')` 去重
   - fireball 特殊处理：保存 `_fireballTimer`，重复激活时 `clearTimeout` 旧 timer

2. **ball.trail 内存泄漏修复**
   - 球落底时：`ball.trail = []`，避免大量 Point 对象累积

3. **多球上限 MAX_BALLS=6**
   - `multi_ball` 激活时检查场上活跃球数，超过上限则忽略

4. **respawnBall 重置道具系统**
   - retry 时清除 `activePowerUps`、`fallingPowerUps`，重置挡板宽度，清除 fireball timer

### 新增功能：难度曲线 + 负面道具

5. **新增负面道具类型**
   - `short_paddle`：挡板宽度 × 0.65，持续 8 秒，红色向下箭头标识
   - `speed_up`：球速 × 1.35，持续 10 秒，橙色闪电标识

6. **难度曲线**
   - **高级关（Lv 16-23）**：`shortPaddleRatio=3%`，`speedUpRatio=3%`，30% 概率出负面道具
   - **专家关（Lv 24-30）**：`shortPaddleRatio=4%`，`speedUpRatio=4%`，40% 概率出负面道具
   - 正面道具（bonus/fireball/laser/multiball）比例在高级/专家关降低

7. **BrickLayout 新增负面砖块类型**
   - `BrickType` 新增 `'short_paddle'`、`'speed_up'`
   - `BrickLayoutConfig` 新增 `shortPaddleRatio`、`speedUpRatio`
   - 砖块边框：short_paddle 红色，speed_up 橙色（警告色）

8. **砖块 HP 难度调整**
   - 专家关 tough 砖块 HP=3（原高级关就已是 3）

**修改文件**
- `src/game/PinballEngine.ts`: 性能修复、负面道具、难度曲线
- `src/game/BrickLayout.ts`: 负面砖块类型支持
- `src/components/PinballGame.tsx`: 版本注释
- `src/data/pinball-levels.ts`: 版本注释

**新增测试**
- `tests/test-v1.6.4.cjs`: 55 项自动化测试全部通过

**构建**
- Vite build ✅ (~351KB JS) | cap sync ios ✅ | xcodebuild ✅ BUILD SUCCEEDED

---

## v1.6.3 — 2026-04-30

**版本号**: MARKETING_VERSION: 1.1.0 / BUILD: 17
**Git commit**: (待提交)
**基于**: v1.6.2

**背景**
Pinball 模式多球/火球同时激活时仍然卡顿近乎停滞。根因：Canvas 2D `ctx.shadowBlur` 在大量绘制时极其昂贵，且部分图标使用了复杂 bezier 曲线。

**性能优化（深度）**

1. **`_drawPowerUpIcon` 全面优化**
   - 问题：每帧遍历 600 块砖，每块都调用 `shadowBlur` + 复杂路径绘制
   - 修复：移除所有 `shadowBlur`，简化所有图标：
     - `spirit_guard` 蝴蝶形(ellipse) → 简单圆形叠加
     - `explosive` 8角星(16点 bezier) → 双重圆形
     - `shield` 六边形 → 圆形 + 横线
     - `bonus` 菱形(bezier) → 圆形 + 高光圆
     - `fireball` bezier火焰 → 3层圆形叠加
     - `laser` 折线+箭头 → 垂直线 + 圆点
     - `multiball` 带高光小球 → 3个简单小圆

2. **`_drawSpirits` 移除 shadowBlur**
   - 问题：每个精灵每帧 shadowBlur 开销
   - 修复：改用透明度叠加实现发光效果

3. **`_drawPaddle` 移除 shadowBlur + createLinearGradient**
   - 修复：移除每帧 gradient 创建，改用分段 `fillRect` 绘制色带

4. **`_drawLaserBeam` 移除 shadowBlur + createLinearGradient**
   - 修复：改用多层半透明线条叠加实现发光效果

5. **Ball Saver 移除 createLinearGradient**
   - 修复：改用 3 段 `fillRect`

6. **`_drawFallingPowerUps` 移除外层 glow arc**
   - 修复：移除背景发光圆，直接绘制道具主体

7. **`_drawFallingPowerUpIcon` emoji → 纯形状**
   - 问题：emoji 文字渲染在 Canvas 2D 中昂贵
   - 修复：全部改为 Canvas 2D 几何形状（无 `fillText`）

**修改文件**
- `src/game/PinballEngine.ts`: 全部性能优化，版本头更新为 v1.6.3
- `src/components/PinballGame.tsx`: 版本注释更新为 v1.6.3

**测试**
- 新增 `tests/test-v1.6.3.cjs`: 33 项自动化测试全部通过
  - 性能验证：shadowBlur/ellipse/bezier/createLinearGradient/emoji 移除
  - 功能验证：掉落道具系统完整，fireball/laser/multiball 正确触发

**构建**
- Vite build ✅ (~347KB JS) | cap sync ios ✅ | xcodebuild ✅ BUILD SUCCEEDED

---

## v1.6.2 — 2026-04-30

**版本号**: MARKETING_VERSION: 1.1.0 / BUILD: 17
**Git commit**: (待提交)
**基于**: v1.6.0/v1.6.1

**背景**
修复 Pinball 模式性能问题 + 新增道具掉落与拾取机制。

**性能优化**
1. **火球渲染简化** (`src/game/PinballEngine.ts`)
   - 问题: 每帧 createRadialGradient + shadowBlur=20 导致 iOS 上帧率崩溃
   - 修复: 移除 createRadialGradient，改用简单圆形叠加（3层：外层橙红、中层橙黄、核心白）
   - 移除火球 shadowBlur，改为纯色圆形叠加
   - 移除普通球的 RadialGradient，改用简单高光点

2. **光痕渲染优化** (`_drawBallTrail`)
   - 移除 trail 的 shadowBlur（每个节点每帧都调用，极昂贵）
   - 火球 trail 减少节点数（6节点 vs 12节点）
   - 稀疏采样减少绘制节点

**新增功能**
3. **道具掉落与拾取机制** (`PinballEngine.ts`)
   - 新增 `FallingPowerUp` 接口：x, y, vy, type, radius, alive, maxLifeMs, ageMs
   - 新增 `fallingPowerUps` 数组管理所有掉落道具
   - 消除特殊砖块（fireball/laser/multiball/bonus）时生成掉落道具
   - 道具以 120-180 px/s 速度下落
   - 玩家需用挡板接住道具才生效
   - 道具最大存活时间 8 秒，超时消失
   - 道具绘制：圆角矩形背景 + 发光效果 + 简化图标

4. **道具激活逻辑修改**
   - `activatePowerUp('fireball')`: 所有场上球变为火球，持续 5 秒
   - `activatePowerUp('laser_beam')`: 消除挡板位置整列砖块
   - `activatePowerUp('multi_ball')`: 生成 2 个额外球
   - `activatePowerUp('wide_paddle')`: 挡板宽度 1.5x，持续 8 秒
   - `activatePowerUp('slow_motion')`: 慢动作 0.6x，持续 5 秒

**修改文件**
- `src/game/PinballEngine.ts`: 性能优化 + 掉落道具系统 + 新接口
- `src/components/PinballGame.tsx`: 版本注释更新

**测试**
- 新增 `tests/test-v1.6.2.cjs`: 16 项自动化测试全部通过

---

## v1.6.0 — 2026-04-30

**版本号**: MARKETING_VERSION: 1.1.0 / BUILD: 15
**Git commit**: (待提交)
**基于**: v1.5.2

**背景**
修复生命系统 + 新增道具图标 + 3 种新道具类型。

**Bugfix**
1. **生命系统减命逻辑** (`src/components/PinballGame.tsx`)
   - 问题 1: stale closure 导致 livesRef 始终为初始值 5
     → 修复: `livesRef = useRef(engineLives)` + `useEffect` 同步
   - 问题 2: `gameEndedRef.current = true` 在 retry 时未重置
     → 修复: `startEngine()` 开头重置 `gameEndedRef.current = false`
   - 逻辑: 每次 3 球全失扣 1 命；有命时显示 Session Failed 覆盖层；无命时触发 Game Over

**新增**
2. **道具图标系统** (`src/game/PinballEngine.ts`, `_drawPowerUpIcon`)
   - 所有道具砖块绘制 Canvas 2D 图标（非 emoji）
   - 7 种图标: 蝴蝶(spirit_guard) / 爆炸星形(explosive) / 六边形盾牌 / 菱形宝石(bonus) / 火焰(fireball) / 闪电光束(laser) / 三球(multiball)
   - Tough 砖块保留 HP 数字显示

3. **新砖块类型 + 道具** (`src/game/BrickLayout.ts`, `PinballEngine.ts`)
   - `fireball`: 砖块消除 → 当前球变为火球，穿透砖块不反弹，持续 5 秒
   - `laser`: 砖块消除 → 消除整列非 Shield 砖块 + 显示激光视觉（20帧）
   - `multiball`: 砖块消除 → 生成 2 个额外球
   - 新增 BrickType: 'fireball' | 'laser' | 'multiball'
   - generateBrickLayout 新增 fireballRatio/laserRatio/multiballRatio 参数

4. **Session Retry 覆盖层** (`src/components/PinballGame.tsx`)
   - 3 球全失但还有命时，显示居中覆盖层
   - 内容: 桃心图标 + "OUT OF BALLS" + 剩余命数 + "继续挑战" 按钮 + "返回选关" 链接
   - "继续挑战" 调用 `engine.respawnBall()` 重新发球（不清除砖块）

5. **火球视觉效果** (`PinballEngine.ts`)
   - 火球: 橙红径向渐变 + shadowBlur=20 + 白色核心
   - 火球光痕: 橙色（`rgba(255,120,0,alpha)`）替代普通黄色
   - 激光视觉: 青色垂直渐变光束（`_laserBeamActive` 计数器驱动）

**修改文件**
- `src/components/PinballGame.tsx`: livesRef 修复 + sessionFailed 状态 + 重试覆盖层
- `src/game/PinballEngine.ts`: 新道具类型 + 图标绘制 + 碰撞物理 + 激光视觉
- `src/game/BrickLayout.ts`: 新 BrickType + generateBrickLayout 新参数
- `docs/PROD_SPEC_v1.6.0.md`: 完整产品需求文档
- `VERSION_HISTORY.md`: 本条目

**构建命令**
```bash
npx vite build && npx cap sync ios
```

---

## v1.5.2 — 2026-04-30

**版本号**: MARKETING_VERSION: 1.1.0 / BUILD: 14
**Git commit**: 07879d7
**基于**: v1.5.1

**Bugfix**
1. **Pinball stale closure** (`PinballGame.tsx`)
   - `livesRef` 修复减命逻辑（每次球落只减 1 命）

2. **LivesDisplay 右上角** (`PinballGame.tsx`)
   - Pinball HUD 与其他模式对齐

3. **砖块暗黑不透明** (`PinballEngine.ts`)
   - `#1a1a2e` 等 6 种暗色，完全遮住背景

4. **Sobel 边缘覆盖层** (`PinballEngine.ts`, `engine.ts`)
   - Pinball edgeCanvas + Classic blurredBgCanvas screen 混合
   - 暗色中显示背景图轮廓线

---

## v1.5.1 — 2026-04-29

**版本号**: MARKETING_VERSION: 1.1.0 / BUILD: 14
**Git commit**: (待提交)
**基于**: v1.5.0

**背景**
修复 Pinball Reveal 模式的 3 个视觉和交互 bug。

**Bugfix**
1. **砖块不透明** (`src/game/PinballEngine.ts`)
   - 所有砖块 fillStyle 从 0.18-0.35 透明度提升到 0.85-0.9
   - 紫色 standard / 蓝色 tough / 橙色 spirit_guard / 红色 explosive / 灰色 shield / 金色 bonus
   - 边框颜色同步加深，提升可视性

2. **背景图片比例** (`src/game/PinballEngine.ts`)
   - 从 `drawImage(5参数)` 改为 9 参数版本
   - 实现 letterbox 黑边模式，保持原始宽高比
   - 图片宽高比 > 画布：左右黑边
   - 图片宽高比 < 画布：上下黑边

3. **生命系统集成** (`src/components/PinballGame.tsx`)
   - 接入全局 `engineLives` 系统（与其他模式一致）
   - 右上角显示 `LivesDisplay` 组件
   - 球耗尽时减少全局生命
   - 生命耗尽时触发 `endGame(false)`
   - 通关时增加生命（上限 5 命）

**修改文件**
- `src/game/PinballEngine.ts`: 砖块透明度 + 背景比例
- `src/components/PinballGame.tsx`: 生命系统集成
- `PROCESS.md`: 新增标准化工作流程文档

**构建命令**
```bash
npx vite build && npx cap sync ios
```

---

## v1.5.0 — 2026-04-25

**版本号**: MARKETING_VERSION: 1.1.0 / BUILD: 13
**Git commit**: ae6b896
**基于**: v1.4.2 / PROD_SPEC_v1.5.0.md

**背景**
新增 Pinball Reveal（弹球解锁）模式，完整的街机弹球+艺术解锁体验。

**决策记录（Q1-Q5）**
- Q1: 精灵守护者在教学关（1-5关）**完全不出现**（spiritGuardRatio=0）
- Q2: 多球全部落底才扣1球（减少挫败感）
- Q3: Shield 砖块从**第6关**开始出现
- Q4: **独立球数系统**，不消耗桃心命数
- Q5: 砖块布局分辨率 **20×30**（细节更丰富）

**新增文件**
- `src/game/PinballEngine.ts` — 弹球物理引擎（Ball/Paddle/Brick/Spirit）
- `src/game/BrickLayout.ts` — Sobel 轮廓砖块布局生成器（20×30）
- `src/components/PinballGame.tsx` — Pinball Reveal React 主组件
- `src/data/pinball-levels.ts` — 30关 + 挑战关动态配置
- `tests/auto-test-v1.5.0.html` — 52个自动化测试用例
- `patches/0001-feat-v1.5.0-Pinball-Reveal-mode.patch` — 完整 diff

**修改文件**
- `src/hooks/useGame.tsx`: PlayMode 类型添加 `'pinball'`，endGame 添加 pinball 分支
- `src/App.tsx`: **Bugfix** — 新增 `import { PinballGame }` 和 `playMode === 'pinball'` 渲染分支（此前缺失导致 pinball 模式 fallback 到 Classic）
- `src/components/WelcomeScreen.tsx`: 新增 Pinball Reveal 模式卡片（橙色+NEW标识）
- `src/game/AudioManager.ts`: 新增 `playPinballSFX()` + `playPinballBGM()`
- `docs/PROD_SPEC_v1.5.0.md`: 状态改为"开发中"，决策 Q1-Q5 已写入文档
- `docs/APPLE_STORE_COMPLIANCE.md`: 年龄评级从 17+ 更新为 9+
- `docs/APP_STORE_PREP.md`: 版本更新为 v1.5.0，应用描述增加 Pinball 模式说明

**构建**
- `npx vite build` ✅ 303.62 KB
- `npx cap sync ios` ✅
- `xcodebuild DEBUG` ✅ BUILD SUCCEEDED
- `git push origin main` ✅ ae6b896

**回滚方法**
```bash
git revert ae6b896
# 或还原至 v1.4.2 tag
git checkout v1.4.2
```

---



**版本号**: MARKETING_VERSION: 1.0.1 / BUILD: 12 → 13

**背景**
v1.2.7 重构不彻底，App.tsx 的 won/lost 状态 GameCanvas 未卸载导致白屏，且测试用例不够严格。

**根因**
1. `App.tsx` won/lost 状态仍在走 `return (...<GameCanvas /><ResultScreen />)` 的主分支
2. `ResultScreen` 是 overlay 叠在 GameCanvas 上面，Canvas 一直跑着 → 白屏
3. engine.ts 有残留 `this.lives`/`this.initialLives` 字段与 canvas LIVES 文字
4. `handleRelease` 调 `cancelDraw()` 而非 `abortDraw()` → 手指抬起也扣命

**改动**
- `src/App.tsx`：won/lost 状态在 dancing 之前拦截，直接 `return <ResultScreen />`，GameCanvas 完全卸载
- `src/game/engine.ts`：确认无 `this.lives`/`this.initialLives`，`abortDraw`/`cancelDraw` 语义分离
- `src/game/GameCanvas.tsx`：`triggerEndGame` + `gameEndedRef` + `wonFiredRef` 三重防护
- `src/hooks/usePersistence.ts`：完整命系统（LivesData + livesRef 防闭包）
- `src/hooks/useGame.tsx`：注入命系统，移除自动章节跳转 setTimeout
- `src/components/LivesDisplay.tsx`：新增，右上角 SVG 桃心
- `src/components/HUD.tsx`：右上角挂载 LivesDisplay（right-4）

**构建**
- `npm run build` ✅ 336KB
- `npx cap sync ios` ✅
- Bundle hash: `index-_Q1u7_KS.js`（335.99KB）

**自动化测试**
- 27/27 自动测试通过（源码级验证）
- 9 项手动测试（需模拟器）

| 测试项 | 状态 | 说明 |
|--------|------|------|
| LV-01~08 | ✅ | 命系统 LivesData 完整 |
| ENG-01~07 | ✅ | engine 无内部命系统，碰撞走 hitCount |
| WS-01~03,05 | ✅ | 白屏防护：App.tsx won/lost 卸载 Canvas |
| UI-01~04 | ✅ | LivesDisplay 右上角 SVG 桃心 |
| PERSIST-02~05 | ✅ | 命系统持久化正确 |
| WS-04 | ⏭ 手动 | 不自动章节跳转 |
| FLOW-01~07 | ⏭ 手动 | 游戏流程（需真机） |

**关键代码变更**
```typescript
// App.tsx 关键修复
if (status === 'won' || status === 'lost') {
  return (
    <div className="w-full h-full relative">
      <ResultScreen />  // GameCanvas 完全卸载，白屏修复
    </div>
  );
}
```

---

## v1.2.7 — 2026-04-16 (回退重构)

**版本号**: BUILD: 11

**背景**
用户报告"动不动就 FAILED"且命显示在左边，要求回退到 b553b5d 彻底重构。

**回退**
```bash
git checkout b553b5d -- src/game/GameCanvas.tsx src/game/engine.ts \
    src/hooks/useGame.tsx src/hooks/usePersistence.ts
```

**重构内容**
- engine.ts：移除内部命系统，新增 hitCount/collisionCooldown
- GameCanvas.tsx：triggerEndGame 三重防护
- usePersistence.ts：完整命系统（LivesData + livesRef）
- LivesDisplay.tsx：右上角 SVG 桃心

**构建**
- `npm run build` ✅ 336KB
- `xcodebuild BUILD SUCCEEDED` ✅

---

## v1.2.1 — 2026-04-13

**版本号**: BUILD: 10

**功能**
完整命系统实现：
- 命数 ≤ 5：显示 5 个 SVG 桃心
- 命耗尽：进入冷却（5/15/30/60/120/240/480 分钟递增）
- 通关奖励 +1 命（最多 20）
- 冷却结束自动恢复 5 命

**冷却机制**
```typescript
const COOLDOWN_DURATIONS = [5, 15, 30, 60, 120, 240, 480]; // 分钟
const idx = Math.min(lives.consecutiveLosses, COOLDOWN_DURATIONS.length - 1);
```

---

## v1.2.0 — 2026-04-13

**版本号**: BUILD: 9

**功能**
- 120s 倒计时 UI（双进度条 + TimeWarning 警告）
- 超时扣 1 命
- Teleport 精灵（Chapter 3-4）
- 帧动画热舞（4 种卡通人物）

---

## v1.1.3 — 2026-04-13

**版本号**: BUILD: 8

**修复**
- Bug1: spendLife() 异步返回值 Bug
- Bug2: 小圈解锁 → MIN_UNLOCK_RATIO=0.05
- Bug3~6: ResultScreen 所有按钮命数检查
- Gallery 上滑触发返回 Home → 增加 Y 轴手势区分

---

## v1.0.1 — 初始版本

**版本号**: MARKETING_VERSION: 1.0.1 / BUILD: 1

**功能**
- 30 关完整关卡（Chapter 1-4）
- Gallery 收藏馆
- 隐私政策弹窗
- 帧动画热舞
- 撤回功能
- localStorage 持久化

---

## 核心文件版本映射

| 文件 | v1.2.8 功能 |
|------|------------|
| `src/App.tsx` | won/lost 卸载 GameCanvas |
| `src/game/engine.ts` | 无内部命，hitCount+collisionCooldown |
| `src/game/GameCanvas.tsx` | triggerEndGame 三重防护 |
| `src/hooks/usePersistence.ts` | 命系统 + livesRef |
| `src/hooks/useGame.tsx` | 注入命系统，无自动跳关 |
| `src/components/LivesDisplay.tsx` | 右上角桃心 |
| `src/components/HUD.tsx` | 挂载 LivesDisplay |
