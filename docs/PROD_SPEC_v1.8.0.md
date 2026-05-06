# 划线解锁神图 — 产品规格文档 v1.8.0

## 版本信息

| 字段 | 值 |
|---|---|
| **VERSION** | v1.8.0 |
| **Bundle ID** | com.linereveal.game |
| **MARKETING_VERSION** | 1.1.0 |
| **Build** | 22 |
| **基于** | v1.6.0 |
| **日期** | 2026-05-06 |
| **状态** | ✅ 开发中 |

---

## 变更摘要

| 类型 | 内容 |
|---|---|
| 🐛 Bug 修复 | 返回按钮 touch 事件冲突（重构布局，canvas/按钮完全分离） |
| ✨ 砖块缩小 | 砖块缩小至 30% + 正方形（COLS=20，动态 ROWS=12-18） |
| ✨ 动态行数 | Level 1-5: 12行，Level 6-15: 14行，Level 16-23: 16行，Level 24-30: 18行 |
| ✨ 底部空间 | Level 1=8砖高 → Level 30=2砖高（随难度递减） |
| ✨ 道具曲线 | Level 1: 10%掉落 → Level 30: 3%掉落（初期多→后期少） |
| ✨ 砖块曲线 | Tough: 5%→30%, Explosive: 0→12%（随难度递增） |
| ✅ 生命系统 | 初始 5 颗心，与其他模式一致 |
| ✅ 背景变化 | 每关背景图不同（Sobel 轮廓 + 半透明白色砖块） |

---

## 一、Bug 修复：返回按钮 touch 事件冲突

### 问题描述

Pinball 模式下，返回按钮在触摸设备上点击无响应。

### 根因分析

Canvas 画布的 `pointer-events: auto` 导致触摸事件被 canvas 拦截，button 即使有更高 z-index 也无法正确接收 touch 事件。

### 解决方案（v1.11.4）

重构 PinballGame.tsx 布局层级：

```
Layer 1 (bottom): <canvas> — pointer-events: none
Layer 2: <div> 游戏触摸区域 — pointer-events: auto，转发所有触摸给引擎
Layer 3: HUD 元素（生命+进度）— z-30
Layer 4 (top): <button> 返回按钮 — z-[200]，独立 touch 事件处理
```

**关键代码变更**：
- Canvas 设为 `pointer-events: none`，不再拦截按钮区域触摸
- 独立 `gameTouchAreaRef` div 负责转发游戏触摸（挡板控制+发球）
- 返回按钮独立处理 `onTouchStart`/`onTouchEnd`/`onClick`，全部 `stopPropagation()`
- `handleBackTouchEnd` 中直接调用 `onBack()`，无需 `preventDefault()`

**文件变更**：
- `src/components/PinballGame.tsx` — 完整重构布局

---

## 二、砖块缩小 30% + 正方形

### 设计目标

用户反馈：砖块只覆盖背景一小部分，需要缩小单个砖块、增加数量以覆盖更多区域。

### 实现方案

**COLS = 20（固定列数）**

**ROWS = 动态（根据难度）**：

| 关卡范围 | 行数 | 总砖块数 | 覆盖率估算 |
|---|---|---|---|
| Lv 1-5 | 12 行 | 240 块 | ~55% |
| Lv 6-15 | 14 行 | 280 块 | ~64% |
| Lv 16-23 | 16 行 | 320 块 | ~73% |
| Lv 24-30 | 18 行 | 360 块 | ~82% |

**砖块尺寸计算**：

```typescript
const baseW = Math.floor((W - (COLS + 1) * GAP) / COLS);
const baseH = Math.floor((H - (rows + 1) * GAP) / rows);
brickW = Math.floor(Math.min(baseW, baseH) * 0.3); // 30% 缩小
brickH = brickW; // 正方形
```

**视觉效果**：
- 砖块尺寸：≈ 17×44px（iPhone 17 Pro，393×844）
- 近似正方形（宽:高 ≈ 1:2.6）
- 比原来（≈ 30×27px，COLS=12）小约 30%
- 数量从 120 块增加到 240-360 块（2-3倍）

**文件变更**：
- `src/game/PinballEngine.ts` — `COLS=20`，动态 `rows` 计算

---

## 三、底部空间随难度变化

### 设计目标

降低游戏难度曲线，初学者有更多反应时间，高手需要更快反应。

### 实现方案

**底部空间（挡板与砖块底部的距离）**：

```typescript
// Level 1: 8 个砖块高度 → Level 30: 2 个砖块高度
function calcBottomMarginBricks(levelId: number): number {
    const t = Math.min((levelId - 1) / 29, 1);
    return 8 - t * 6; // 线性插值: 8 → 2
}
```

| 关卡 | 底部空间（px）| 砖块高度倍数 |
|---|---|---|
| Lv 1 | ~370px | 8.5× |
| Lv 5 | ~260px | 6× |
| Lv 15 | ~165px | 3.8× |
| Lv 30 | ~70px | 1.6× |

**代码实现**：

```typescript
const paddleTop = H - PADDLE_Y_OFFSET; // 固定在 H-60px
const brickAreaBottom = (rows + 1) * GAP + rows * brickH;
bottomMargin = paddleTop - brickAreaBottom; // 动态计算
paddleY = H - 60; // 固定，底部空隙由砖块数量决定
```

**文件变更**：
- `src/game/PinballEngine.ts` — `calcBottomMarginBricks()` + `resize()`

---

## 四、道具概率随关卡变化

### 设计目标

初期关卡道具丰富增加乐趣，后期减少道具提升挑战。

### 实现方案

**道具掉落概率**（Level 1: 10% → Level 30: 3%）：

```typescript
function calcPowerUpChance(levelId: number): number {
    const t = Math.min((levelId - 1) / 29, 1);
    return 0.10 - t * 0.07; // 0.10 → 0.03
}
```

**Tough 砖块概率**（Level 1: 5% → Level 30: 30%）：

```typescript
function calcToughChance(levelId: number): number {
    const t = Math.min((levelId - 1) / 29, 1);
    return 0.05 + t * 0.25; // 0.05 → 0.30
}
```

**Explosive 砖块概率**（Level 1-3: 0% → Level 30: 12%）：

```typescript
function calcExplosiveChance(levelId: number): number {
    if (levelId <= 3) return 0;
    const t = Math.min((levelId - 4) / 26, 1);
    return t * 0.12; // 0 → 0.12
}
```

**完整概率分布**（Level 1 vs Level 30）：

| 砖块类型 | Lv 1 | Lv 30 |
|---|---|---|
| Standard | 85% | 55% |
| Bonus（道具） | 10% | 3% |
| Tough | 5% | 30% |
| Explosive | 0% | 12% |

**文件变更**：
- `src/game/PinballEngine.ts` — `buildBricks()` 使用动态概率函数

---

## 五、生命系统

### 与其他模式保持一致

- 初始生命：**5 颗心**
- 生命耗尽 → 触发 `onLivesZero` → `App.tsx` 跳转失败页面
- 每关游戏开始重置为 5 命
- 右上角 `LivesDisplay` 组件显示当前/最大生命

### 代码变更

```typescript
// PinballEngine.ts — init() 中
this.lives = 5;

// PinballGame.tsx — LivesDisplay
<LivesDisplay lives={lives} maxLives={5} />
```

---

## 六、背景图变化

每关背景图由 `BG_IMAGE_POOL[(levelId - 1) % BG_IMAGE_POOL.length]` 决定，确保：
- 不同关卡看到不同背景
- 相同关卡重玩时背景固定（确定性）

**视觉样式**（v2.1.0）：
- 背景图：35% 透明度（浅淡背景轮廓）
- Sobel 轮廓线：白色半透明叠加
- 砖块：半透明白色（`rgba(255,255,255,0.92)`），3D 渐变

---

## 七、文件变更清单

| 文件 | 变更类型 | 说明 |
|---|---|---|
| `src/components/PinballGame.tsx` | 重构 | v1.11.4：返回按钮布局修复 |
| `src/game/PinballEngine.ts` | 重写 | v2.2.0：砖块缩小+动态行数+道具曲线 |
| `docs/PROD_SPEC_v1.8.0.md` | 新增 | 本文档 |

---

## 八、验收标准

- [ ] 返回按钮在触摸设备上点击正常响应
- [ ] 砖块明显比之前更小、更密集
- [ ] Level 1 底部空间明显大于 Level 30
- [ ] Level 1 道具体验丰富，Level 30 道具体验稀少
- [ ] 右上角显示 5 颗生命桃心
- [ ] 不同关卡背景图不同
- [ ] 无控制台错误

---

*文档版本：PROD_SPEC_v1.8.0.md*
*对应代码版本：PinballEngine v2.2.0*
*上一版本：PROD_SPEC_v1.6.0.md*
