# 划线解锁神图 — 产品规格文档 v1.6.0

## 版本信息

| 字段 | 值 |
|---|---|
| **VERSION** | v1.6.0 |
| **Bundle ID** | com.linereveal.game |
| **MARKETING_VERSION** | 1.1.0 |
| **Build** | 15 |
| **基于** | v1.5.2 |
| **日期** | 2026-04-30 |
| **状态** | ✅ 开发中 |
| **Git Commit** | (待提交) |

---

## 变更摘要

| 类型 | 内容 |
|---|---|
| 🐛 Bug 修复 | 生命系统减命逻辑（gameEndedRef 重置 + session retry 机制） |
| 🎨 道具图标 | 每种道具砖块显示对应 Canvas 图标（Canvas 绘图，非 emoji） |
| ✨ 新道具 | **Fireball（穿墙火球）**、**Laser（激光列消除）**、**MultiBall（多球）** |
| 🧪 测试 | `tests/auto-test-v1.6.0.html`（覆盖新道具 + 生命系统） |

---

## 一、Bug 修复：生命系统

### 1.1 问题描述

v1.5.2 中 Pinball 模式生命系统存在两个问题：

1. **stale closure**：`onBallLost` 中 `engineLives` 被闭包捕获为初始值 5，后续不减命
2. **gameEndedRef 未重置**：第一次失败后 `gameEndedRef.current = true`，retry 新建引擎时未重置，导致后续球落被忽略

### 1.2 修复方案

#### 修复 1：livesRef 模式

```typescript
// PinballGame.tsx
const livesRef = useRef(engineLives);
useEffect(() => { livesRef.current = engineLives; }, [engineLives]);

// onBallLost 改用 livesRef.current
livesRef.current = livesRef.current - 1;
setEngineLives(livesRef.current);
```

#### 修复 2：session retry 机制

**设计理念**：3 球全失时，有两种情况：
- **还有命**：显示 "Session Failed" 覆盖层，不触发完整 Game Over，消耗 1 条命，可立即重试
- **无命**：触发完整 Game Over（useGame `endGame(false, ...)`），显示 "Try Again" 返回主菜单

**生命流程**：
```
初始：5 条命
第1次3球全失 → 4条命 → Session Failed（可retry）
第2次3球全失 → 3条命 → Session Failed（可retry）
第3次3球全失 → 2条命 → Session Failed（可retry）
第4次3球全失 → 1条命 → Session Failed（可retry）
第5次3球全失 → 0条命 → GAME OVER → Try Again
```

**UI**：
- Session Failed 覆盖层：居中显示剩余生命（桃心图标）+ "OUT OF BALLS" 文案 + "继续挑战" 按钮 + "返回选关" 链接
- GAME OVER 覆盖层（原有）："GAME OVER" + "Try Again" 按钮

**关键代码**：
```typescript
// startEngine 开头必须重置
gameEndedRef.current = false;
setSessionFailed(false);
setGameOver(null);

// onBallLost
if (livesRef.current <= 0) {
    // 生命耗尽 → Game Over
    gameEndedRef.current = true;
    endGame(false, ...);
} else {
    // 还有命 → Session Failed
    setSessionFailed(true);
}
```

---

## 二、道具图标系统

### 2.1 设计原则

- **Canvas 绘图**：所有图标使用 Canvas 2D API 绘制，无外部依赖
- **暗黑背景适配**：图标在高亮度背景上清晰可见
- **统一尺寸**：图标占砖块尺寸的 32%（`iconSize = size * 0.32`）

### 2.2 图标规范

| 砖块类型 | 图标名称 | 视觉描述 | 颜色 |
|---|---|---|---|
| `spirit_guard` | 蝴蝶精灵 | 两只椭圆翅膀 + 中心发光圆点 | 橙色 `#fb923c`，发光 |
| `explosive` | 爆炸星形 | 8 角星形 + 中心亮点 | 红色 `#f87171`，发光 |
| `shield` | 六边形盾牌 | 6 边形 + 横线装饰 | 钢灰色 `#94a3b8`，微发光 |
| `bonus` | 菱形宝石 | 菱形 + 左上高光面 | 金色 `#facc15`，强发光 |
| `fireball` | 火焰图标 | 贝塞尔曲线火焰形状 + 内焰 | 橙红渐变，强发光 |
| `laser` | 闪电光束 | 垂直线 + 上下箭头 | 青色 `#38bdf8`，强发光 |
| `multiball` | 三球图标 | 3 个重叠圆球 + 高光 | 青蓝色 `#a5dcff`，微发光 |
| `tough` | HP 数字 | 砖块中心显示 HP 值（2 或 3） | 蓝色 `#93c5fd` |

### 2.3 实现位置

`PinballEngine._drawPowerUpIcon(ctx, type, cx, cy, size)`

在 `_drawBricks` 步骤：
1. 绘制砖块底色
2. 绘制边框
3. Tough 砖块：绘制 HP 数字
4. **绘制道具图标**（`_drawPowerUpIcon`）

---

## 三、新道具详细设计

### 3.1 道具总览

| 道具名 | 触发来源 | 触发率 | 持续时间 | 效果描述 |
|---|---|---|---|---|
| MultiBall | Bonus 砖块掉落 | ~4% | 即时 | 生成 2 个额外球（从挡板不同角度发射） |
| WidePaddle | Bonus 砖块掉落 | ~4% | 8 秒 | 挡板宽度 ×1.5 |
| SlowMotion | Bonus 砖块掉落 | ~4% | 5 秒 | 球速降至 60% |
| FireBall | Bonus 砖块掉落 或 Fireball 砖块消除 | 掉落3% / 砖块3% | 5 秒 | 所有球变为火球，穿透砖块不反弹 |
| LaserBeam | Laser 砖块消除（专属） | 砖块3% | 即时 | 消除挡板对应列全部非 Shield 砖块 + 显示激光视觉 |
| BallSaver | 特殊机制 | - | 单次 | 护网挡球一次 |

### 3.2 Fireball（穿墙火球）

**视觉**：
- 火球：橙色大范围径向渐变 + 白色核心
- 光痕：橙色（而非普通黄色）
- 周围发光：shadowBlur = 20

**物理机制**：
- 碰撞检测：`overlapX < overlapY` 反弹逻辑被跳过
- 穿透：火球碰到砖块 → 砖块被消除（`revealed = true`）+ 球继续前进
- 链式穿透：单帧最多允许 20 次穿透（`maxHitsPerFrame = 20`）
- 不受 Shield 阻挡（Shield 不可消除，碰撞直接穿过）

**激活时机**：
1. 消除 Fireball 砖块：当前球变为火球 + 所有球激活
2. 拾取 Bonus 掉落 Fireball 道具：所有场上球激活

**到期处理**：
- `activePowerUps` 中 fireball 条目到期后，`_update` 中检测到 `p.type === 'fireball'` → 遍历所有球设置 `ball.isFireball = false`

### 3.3 LaserBeam（激光列消除）

**视觉**：
- 垂直光束：从挡板 x 位置向上延伸
- 渐变：顶部青白色（`rgba(56,189,248,0.9)`）→ 底部透明
- 持续 20 帧（约 0.33 秒）

**消除机制**：
- 计算消除列：`col = Math.round(paddle.x / brickW)`
- 消除该列所有非 Shield 砖块（`type !== 'shield' && !revealed`）
- 更新解锁百分比，检查通关

**触发时机**：
- 消除 Laser 砖块时自动触发（无需道具拾取）

### 3.4 MultiBall（多球）

**视觉**：
- 新球：从挡板位置以不同角度发射
- 发射角度：`(-70°, -45°)`（两个球分别）

**数量**：
- 砖块掉落道具：+2 球
- MultiBall 砖块消除：+2 球

**物理**：
- 多球共享挡板控制
- 每球独立碰撞检测
- 所有球全落底 → 触发 `onBallLost`（Q2 决策：多球同时存在时，等全部球落底才扣）

---

## 四、道具砖块布局配置

### 4.1 v1.6.0 砖块生成参数

`BrickLayoutConfig` 新增字段：

```typescript
interface BrickLayoutConfig {
    fireballRatio?: number;  // 火球砖块比例（默认 0.03）
    laserRatio?: number;     // 激光砖块比例（默认 0.03）
    multiballRatio?: number; // 多球砖块比例（默认 0.03）
}
```

### 4.2 Pinball 关卡生成调用

```typescript
this.bricks = generateBrickLayout(imageData, {
    levelId,
    gridW: this.gridW,
    gridH: this.gridH,
    spiritGuardRatio,
    shieldEnabled: levelId >= 6,
    toughEnabled: levelId >= 6,
    explosiveRatio: 0.06,    // 降低（原 0.08）
    bonusRatio: 0.04,        // 降低（原 0.05）
    fireballRatio: 0.03,    // 新增
    laserRatio: 0.03,       // 新增
    multiballRatio: 0.03,   // 新增
});
```

### 4.3 分配优先级

砖块类型分配顺序（决定优先级）：
1. spirit_guard（最高优先级）
2. explosive
3. bonus
4. tough
5. fireball
6. laser
7. multiball
8. standard

---

## 五、技术实现摘要

### 5.1 文件修改清单

| 文件 | 修改内容 |
|---|---|
| `src/components/PinballGame.tsx` | sessionFailed 状态、livesRef 修复、重试覆盖层、道具 HUD |
| `src/game/PinballEngine.ts` | 新道具类型、图标绘制、碰撞物理、激光视觉 |
| `src/game/BrickLayout.ts` | 新 BrickType、generateBrickLayout 支持新类型 |
| `docs/PROD_SPEC_v1.6.0.md` | 本文档 |
| `VERSION_HISTORY.md` | v1.6.0 变更记录 |

### 5.2 BrickType 枚举

```typescript
export type BrickType =
    | 'standard' | 'tough' | 'spirit_guard'
    | 'explosive' | 'shield' | 'bonus'
    | 'fireball' | 'laser' | 'multiball'  // v1.6.0 新增
    | 'empty';
```

### 5.3 PowerUpType 枚举

```typescript
export type PowerUpType =
    | 'multi_ball' | 'wide_paddle' | 'slow_motion'
    | 'laser_beam' | 'ball_saver'
    | 'fireball';  // v1.6.0 新增
```

### 5.4 Ball 接口扩展

```typescript
export interface Ball {
    id: string;
    pos: Point;
    velocity: Point;
    radius: number;
    trail: Point[];
    active: boolean;
    isFireball?: boolean;  // v1.6.0: 火球标记
}
```

---

## 六、道具参数表

| 道具 | 触发率 | 持续时间 | 是否消耗球 | 视觉效果 |
|---|---|---|---|---|
| MultiBall | 砖块 3% / 掉落 4% | 即时 | 否 | 球数 +2，发射角 -70°/-45° |
| WidePaddle | 掉落 4% | 8000ms | 否 | 宽度 ×1.5，蓝色 HUD 标签 |
| SlowMotion | 掉落 4% | 5000ms | 否 | 球速 ×0.6，紫色 HUD 标签 |
| FireBall | 掉落 3% / 砖块 3% | 5000ms | 否 | 橙色发光大球 + 橙色光痕 |
| LaserBeam | 砖块 3% | 即时 | 否 | 青色垂直光束（20帧），消除整列 |
| BallSaver | 触发 100% | 单次 | 否 | 底部金色护网弹回球一次 |
| SpiritRelease | 砖块 8-10% | 即时 | 否 | 精灵实体飞行，击中偏转球方向 |

---

## 七、已知限制与设计决策

1. **Fireball 不消除 Shield**：Shield 设计为不可破坏，火球碰到 Shield 时直接穿过
2. **多球扣命时机**：Q2 决策 — 等所有球落底才扣 1 球，不逐球扣减
3. **道具无叠加刷新**：同类型道具拾取后重置计时器（不叠加时长）
4. **Session Retry 不刷新砖块**：retry 时砖块保持当前状态（已消除的不会恢复）

---

*文档版本：v1.6.0 | 最后更新：2026-04-30*
