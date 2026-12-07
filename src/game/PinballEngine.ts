/**
 * PinballEngine.ts — v1.5.1
 * Pinball Reveal 弹球物理引擎
 *
 * v1.5.1 Bugfix:
 * - 砖块改为不透明（rgba 0.85-0.9）
 * - 背景图片保持原始比例（letterbox）
 *
 * 决策记录（2026-04-25）：
 * - Q2: 多球同时存在时，等全部球落底才扣1球
 * - Q4: 独立球数系统，不消耗桃心命数
 */

import { generateBrickLayout, calcRevealedPercent, type BrickDef, type BrickType } from './BrickLayout';
import { audioManager } from './AudioManager';
import { ImpactStyle } from '@capacitor/haptics';
import { pinballDesign, BALL_KINDS, type PinballDesign, type EnemyKind, type BallKind } from './pinballDesign';
import { BigSpirit, SmallSpirit, type Spirit, type SpiritTheme } from './entities';
import { maskFor } from './engine';

/** v1.2 会动的敌人（hj 12-07）：有血量，被球打中掉血；不同敌人对球有不同影响 */
export interface Enemy {
    id: number; kind: EnemyKind; x: number; y: number; vx: number; vy: number; r: number;
    hp: number; maxHp: number; flash: number; frozen: number; sprite: Spirit; t: number; summonT: number;
}
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; }

// ─── 类型定义 ───────────────────────────────────────────

export interface Point {
    x: number;
    y: number;
}

export interface Ball {
    id: string;
    pos: Point;
    velocity: Point;  // px/s
    radius: number;   // 默认 8
    trail: Point[];   // 光痕（最近 12 帧）
    active: boolean;
    tier: number;     // v1.2: 1..4，同级相撞自动合成更高级
    mergeCooldown: number; // v1.2: 出生后短暂不可合成（秒）
    steelHits?: number;    // v1.2: 最近撞钢板次数（卡住检测，每秒衰减）
}

/** v1.2 浮动文字（大切割 / 合成 / 裂变提示） */
export interface FloatText {
    x: number; y: number; text: string; color: string; life: number; size: number;
}

export interface Paddle {
    x: number;      // 挡板中心 x
    width: number;  // 当前宽度（受道具影响）
    height: number; // 固定高度
    y: number;      // 固定在 canvasH - 80
}

export type PowerUpType = 'multi_ball' | 'wide_paddle' | 'slow_motion' | 'laser_beam' | 'ball_saver';

export interface ActivePowerUp {
    type: PowerUpType;
    remainingMs: number;  // 剩余时间（ms），-1 = 永久/单次
}

export interface FloatingSpirit {
    id: string;
    x: number;
    y: number;
    vx: number;
    vy: number;
    type: 'butterfly' | 'scorpion' | 'spider';
    alive: boolean;
    radius: number;
    animTick: number;
}

export interface CollisionEvent {
    type: 'brick' | 'paddle' | 'wall' | 'spirit';
    brickId?: string;
    brickType?: BrickType;
    spiritId?: string;
}

export interface PinballEngineConfig {
    canvasW: number;
    canvasH: number;
    levelId: number;
    bgImageSrc: string;
    initialBalls: number;   // 初始球数（通常3）
    timeLimit: number;      // 秒
    unlockThreshold: number; // 0~1
    perfectThreshold: number;
    initialSpeed?: number;  // px/s，默认 400
    spiritGuardRatio?: number;
    onBallLost?: () => void;        // 所有球落底时通知
    onGameWon?: (percent: number, timeElapsed: number) => void;
    onGameLost?: () => void;
    onRevealUpdate?: (percent: number) => void;
    onSpiritReleased?: (spirit: FloatingSpirit) => void;
    design?: PinballDesign;   // v1.2: 关卡形状 + 敌人
    ballKind?: BallKind;      // v1.2: 玩家选的球
    theme?: SpiritTheme;      // v1.2: 敌人造型跟图片主题走
}

// ─── 常量 ───────────────────────────────────────────────

const BALL_RADIUS = 8;
const PADDLE_HEIGHT = 14;
const MAX_TRAIL_LEN = 12;
const INITIAL_SPEED = 400;          // px/s
const SPEED_SCALE_PER_CHAPTER = 1.08;
const MAX_DEFLECT_ANGLE = 30;       // 挡板偏斜最大角度
const SLOW_MOTION_FACTOR = 0.6;
const WIDE_PADDLE_FACTOR = 1.5;
const BALL_SAVER_HEIGHT = 16;
// v1.2 裂变 / 合成（借鉴 BALL x PIT 的「球越弹越多」连锁感，全部自动，无需玩家选择）
const MAX_BALLS = 40;
const MAX_TIER = 4;
const SPLIT_CHANCE_BRICK = 0.07;   // 普通砖碎裂时分裂概率
const SPLIT_CHANCE_PADDLE = 0.25;  // 挡板接球时分裂概率
const TIER_COLORS = ['#FDE68A', '#FDE68A', '#67E8F9', '#F472B6', '#FB923C']; // index = tier

// ─── PinballEngine ───────────────────────────────────────

export class PinballEngine {
    private config: PinballEngineConfig;
    private canvasW: number;
    private canvasH: number;

    // 游戏状态
    private running = false;
    private animId = 0;
    private lastFrameTime = 0;
    private timeElapsed = 0;    // 秒
    private paused = false;

    // 弹球系统（Q2：多球等全部落底才扣）
    private balls: Ball[] = [];
    private ballsRemaining: number;    // 当前剩余发球数（不含场上球）
    private ballIdCounter = 0;

    // 挡板
    private paddle: Paddle;
    private basePaddleWidth: number;

    // 砖块
    private bricks: BrickDef[] = [];
    private brickW = 0;   // 单个砖块像素宽
    private brickH = 0;   // 单个砖块像素高
    private gridW = 20;
    private gridH = 30;
    private brickAreaH = 0;  // 砖块区域高度

    // 精灵
    private spirits: FloatingSpirit[] = [];
    private spiritIdCounter = 0;

    // 道具
    private activePowerUps: ActivePowerUp[] = [];
    private ballSaverActive = false;

    // 背景图
    private bgImage: HTMLImageElement | null = null;
    private bgImageLoaded = false;
    private offscreenCanvas: HTMLCanvasElement | null = null;

    // 渲染 Canvas
    private canvasRef: React.RefObject<HTMLCanvasElement | null> | null = null;
    private ctx: CanvasRenderingContext2D | null = null;

    // 解锁进度
    private revealedPercent = 0;

    // 游戏结束标志
    private gameEnded = false;

    // 回调
    private onBallLost?: () => void;
    private onGameWon?: (percent: number, timeElapsed: number) => void;
    private onGameLost?: () => void;
    private onRevealUpdate?: (percent: number) => void;
    private onSpiritReleased?: (spirit: FloatingSpirit) => void;

    // v1.2 统计与特效
    public peakBalls = 1;
    public autopilot = false;
    public splitCount = 0;
    public mergeCount = 0;
    public floatTexts: FloatText[] = [];
    private brickGrid: (BrickDef | undefined)[] = [];
    private imgCrop = { sx: 0, sy: 0, sw: 1, sh: 1 };

    // v1.2 performance: cached layers instead of redrawing everything every frame
    private bgLayer: HTMLCanvasElement | null = null;          // blurred, darkened background (drawn once)
    private brickLayer: HTMLCanvasElement | null = null;       // bricks + revealed image pieces (only changed cells redrawn)
    private brickSnap: Int16Array | null = null;               // per brick: -1 revealed, else hp (to find changed cells)
    private brickSnapFor: BrickDef[] | null = null;
    private ballSprites = new Map<string, HTMLCanvasElement>(); // per tier+radius: glowing ball
    private trailDot: HTMLCanvasElement | null = null;
    private revealDirty = false;                               // recount revealed % once per frame, not per hit

    // v1.2 关卡设计 / 敌人 / 球种 / 打击感
    public design: PinballDesign;
    public ballKind: BallKind;
    private theme: SpiritTheme;
    public enemies: Enemy[] = [];
    private enemyId = 0;
    private parts: Particle[] = [];
    private bolts: { pts: Point[]; life: number }[] = [];
    private shakeT = 0;
    private enemyHintT = -99;
    private comboN = 0;
    private comboT = 0;
    public kills = 0;

    constructor(config: PinballEngineConfig) {
        this.config = config;
        this.canvasW = config.canvasW;
        this.canvasH = config.canvasH;
        this.ballsRemaining = config.initialBalls;
        this.design = config.design ?? pinballDesign(config.levelId);
        this.ballKind = config.ballKind ?? 'normal';
        this.theme = config.theme ?? 'Christmas';

        this.onBallLost = config.onBallLost;
        this.onGameWon = config.onGameWon;
        this.onGameLost = config.onGameLost;
        this.onRevealUpdate = config.onRevealUpdate;
        this.onSpiritReleased = config.onSpiritReleased;

        // 初始化挡板
        this.basePaddleWidth = Math.floor(this.canvasW * 0.22);
        this.paddle = {
            x: this.canvasW / 2,
            width: this.basePaddleWidth,
            height: PADDLE_HEIGHT,
            y: this.canvasH - 80,
        };

        // 砖块区域占上方 70% 高度（v1.2：图片按 cover 裁切，不再拉伸）
        this.brickAreaH = Math.floor(this.canvasH * 0.70);
        this.brickW = Math.floor(this.canvasW / this.gridW);
        this.brickH = Math.floor(this.brickAreaH / this.gridH);
        audioManager.preloadPinballSFX();
    }

    /** 绑定 Canvas 并加载背景图 */
    init(canvasRef: React.RefObject<HTMLCanvasElement | null>) {
        this.canvasRef = canvasRef;
        const canvas = canvasRef.current;
        if (!canvas) return;
        this.ctx = canvas.getContext('2d');

        // 加载背景图，完成后生成砖块布局
        // v1.2（hj 12-07）：砖块按人物遮罩着色——灰底 + 黑色人物剪影，形状一眼看清
        const maskSrc = maskFor(this.config.bgImageSrc);
        if (maskSrc) {
            const m = new Image();
            m.onload = () => { this.maskImage = m; this._colorBricksFromMask(); };
            m.src = maskSrc;
        }
        this.bgImage = new Image();
        this.bgImage.onload = () => {
            console.log('[PinballEngine] ✅ bgImage loaded:', this.config.bgImageSrc);
            this.bgImageLoaded = true;
            this.offscreenCanvas = document.createElement('canvas');
            this.offscreenCanvas.width = this.bgImage!.width;
            this.offscreenCanvas.height = this.bgImage!.height;
            const offCtx = this.offscreenCanvas.getContext('2d', { willReadFrequently: true })!;
            offCtx.drawImage(this.bgImage!, 0, 0);
            this._computeCrop();
            const c = this.imgCrop;
            const imageData = offCtx.getImageData(c.sx, c.sy, c.sw, c.sh);
            this._generateBricks(imageData);
            this._indexBricks();
            this._colorBricksFromMask();
        };
        this.bgImage.onerror = (e) => {
            console.error('[PinballEngine] ❌ bgImage failed to load:', this.config.bgImageSrc, e);
            // 即使图片加载失败，也生成默认空白布局（避免黑屏）
            this._generateBricksFromColor();
        };
        console.log('[PinballEngine] Loading bgImage:', this.config.bgImageSrc);
        this.bgImage.src = this.config.bgImageSrc;
    }

    private _generateBricks(imageData: ImageData) {
        const { levelId } = this.config;
        const spiritGuardRatio = this.config.spiritGuardRatio ?? (levelId < 6 ? 0 : 0.10);
        this.bricks = generateBrickLayout(imageData, {
            levelId,
            fullCover: true,
            gridW: this.gridW,
            gridH: this.gridH,
            spiritGuardRatio,         // Q1: 1-5关=0，6+关=比例
            shieldEnabled: levelId >= 6,  // Q3
            toughEnabled: levelId >= 6,
            explosiveRatio: 0.08,
            bonusRatio: 0.05,
        });
    }

    /** 图片加载失败时：生成默认彩色砖块布局 */
    private _generateBricksFromColor() {
        console.log('[PinballEngine] Using fallback brick generation');
        const { levelId } = this.config;
        this.bricks = [];
        for (let gy = 0; gy < this.gridH; gy++) {
            for (let gx = 0; gx < this.gridW; gx++) {
                // 跳过底部 2 行（留出发球区）
                if (gy >= this.gridH - 2) continue;
                // 随机生成少量空砖块
                if (Math.random() < 0.05) continue;
                const isSpiritGuard = levelId >= 6 && Math.random() < 0.08;
                const isExplosive = Math.random() < 0.05;
                const isTough = levelId >= 6 && Math.random() < 0.15;
                const isShield = levelId >= 6 && Math.random() < 0.03;
                const isBonus = Math.random() < 0.04;
                this.bricks.push({
                    id: `b_${gx}_${gy}`,
                    gridX: gx,
                    gridY: gy,
                    type: isShield ? 'shield' : isExplosive ? 'explosive' : isBonus ? 'bonus' : isSpiritGuard ? 'spirit_guard' : isTough ? 'tough' : 'standard',
                    hp: isTough ? 2 : 1,
                    revealed: false,
                    spiritReleased: false,
                });
            }
        }
        console.log('[PinballEngine] Fallback bricks generated:', this.bricks.length);
        this._indexBricks();
    }

    /** v1.2: 图片按砖块区域宽高比居中裁切（cover），揭开的图不变形 */
    private _computeCrop() {
        if (!this.bgImage) return;
        const iw = this.bgImage.width, ih = this.bgImage.height;
        const areaRatio = (this.brickW * this.gridW) / (this.brickH * this.gridH);
        if (iw / ih > areaRatio) {
            const sw = ih * areaRatio;
            this.imgCrop = { sx: (iw - sw) / 2, sy: 0, sw, sh: ih };
        } else {
            const sh = iw / areaRatio;
            // 人物脸通常在上部：偏上裁切
            this.imgCrop = { sx: 0, sy: (ih - sh) * 0.25, sw: iw, sh };
        }
    }

    private maskImage: HTMLImageElement | null = null;

    /** 每格按遮罩覆盖率着色：人物 = 深色，背景 = 浅灰（图和遮罩都到了才做） */
    private _colorBricksFromMask() {
        if (!this.maskImage || !this.bgImage || !this.bricks.length) return;
        const m = this.maskImage, k = m.width / this.bgImage.width, c = this.imgCrop;
        const cv = document.createElement('canvas'); cv.width = this.gridW; cv.height = this.gridH;
        const g = cv.getContext('2d', { willReadFrequently: true })!;
        g.imageSmoothingQuality = 'high';
        g.drawImage(m, c.sx * k, c.sy * k, c.sw * k, c.sh * k, 0, 0, this.gridW, this.gridH);
        const d = g.getImageData(0, 0, this.gridW, this.gridH).data;
        for (const b of this.bricks) {
            const v = d[(b.gridY * this.gridW + b.gridX) * 4] / 255; // 0 背景 … 1 人物
            const l = Math.round(205 - v * 170 + ((b.gridX + b.gridY) % 2) * 6); // 轻微棋盘纹，看得出是一块块砖
            b.color = `rgb(${l},${l + 2},${l + 8})`;
        }
        this.brickSnapFor = null; // 重画砖块层
    }

    private _indexBricks() {
        this._applyDesign();
        this.brickGrid = new Array(this.gridW * this.gridH);
        for (const b of this.bricks) this.brickGrid[b.gridY * this.gridW + b.gridX] = b;
    }

    /** 开始游戏循环 */
    start() {
        if (this.running) return;
        console.log('[PinballEngine] start() called, bricks:', this.bricks.length, 'bgImageLoaded:', this.bgImageLoaded);
        this.running = true;
        this._launchBall();
        this.lastFrameTime = performance.now();
        this.animId = requestAnimationFrame(this._loop.bind(this));
    }

    stop() {
        this.running = false;
        cancelAnimationFrame(this.animId);
    }

    destroy() {
        this.stop();
        this.bgImage = null;
        this.offscreenCanvas = null;
        this.ctx = null;
    }

    // ─── 挡板控制 ────────────────────────────────────────

    movePaddle(x: number) {
        const hw = this.paddle.width / 2;
        this.paddle.x = Math.max(hw, Math.min(this.canvasW - hw, x));
    }

    // ─── 道具激活 ────────────────────────────────────────

    activatePowerUp(type: PowerUpType) {
        switch (type) {
            case 'multi_ball':
                this._spawnExtraBalls(2);
                break;
            case 'wide_paddle':
                this.paddle.width = this.basePaddleWidth * WIDE_PADDLE_FACTOR;
                this.activePowerUps.push({ type, remainingMs: 8000 });
                break;
            case 'slow_motion':
                this.activePowerUps.push({ type, remainingMs: 5000 });
                break;
            case 'ball_saver':
                this.ballSaverActive = true;
                this.activePowerUps.push({ type, remainingMs: -1 });
                break;
            case 'laser_beam':
                this._fireLaser();
                break;
        }
    }

    private _spawnExtraBalls(count: number) {
        for (let i = 0; i < count; i++) {
            const angle = (-80 + i * 20) * Math.PI / 180; // -80°, -60°
            const spd = this._currentSpeed();
            this._addBall(this.paddle.x + (i - 1) * 20, this.paddle.y - BALL_RADIUS - 2,
                Math.cos(angle) * spd, Math.sin(angle) * spd, 1);
        }
    }

    // ─── v1.2 裂变 / 合成 ────────────────────────────────

    private _addBall(x: number, y: number, vx: number, vy: number, tier: number): Ball | null {
        if (this.balls.filter(b => b.active).length >= MAX_BALLS) return null;
        const ball: Ball = {
            id: `ball_${this.ballIdCounter++}`,
            pos: { x, y },
            velocity: { x: vx, y: vy },
            radius: BALL_RADIUS + (tier - 1) * 3,
            trail: [],
            active: true,
            tier,
            mergeCooldown: 0.6,
        };
        this.balls.push(ball);
        this.peakBalls = Math.max(this.peakBalls, this.balls.filter(b => b.active).length);
        return ball;
    }

    /** 一个球分裂成两个：原球偏转 -angle，新球偏转 +angle */
    private _splitBall(ball: Ball) {
        const angle = (18 + Math.random() * 14) * Math.PI / 180;
        const vx = ball.velocity.x, vy = ball.velocity.y;
        const c = Math.cos(angle), s = Math.sin(angle);
        const nb = this._addBall(ball.pos.x, ball.pos.y, vx * c - vy * s, vx * s + vy * c, ball.tier);
        if (!nb) return;
        ball.velocity.x = vx * c + vy * s;
        ball.velocity.y = -vx * s + vy * c;
        ball.mergeCooldown = 0.6;
        this.splitCount++;
        audioManager.pinballTone('split');
    }

    /** 同级球相撞 → 合成一个更大更强的球（自动发生） */
    private _mergeBalls() {
        const act = this.balls.filter(b => b.active && b.tier < MAX_TIER && b.mergeCooldown <= 0);
        for (let i = 0; i < act.length; i++) {
            const a = act[i];
            if (!a.active) continue;
            for (let j = i + 1; j < act.length; j++) {
                const b = act[j];
                if (!b.active || b.tier !== a.tier) continue;
                const dx = a.pos.x - b.pos.x, dy = a.pos.y - b.pos.y;
                const rr = a.radius + b.radius;
                if (dx * dx + dy * dy > rr * rr) continue;
                // 合成：a 升级，b 消失
                b.active = false;
                a.tier += 1;
                a.radius = BALL_RADIUS + (a.tier - 1) * 3;
                a.pos.x = (a.pos.x + b.pos.x) / 2;
                a.pos.y = (a.pos.y + b.pos.y) / 2;
                const spd = this._currentSpeed();
                let mvx = a.velocity.x + b.velocity.x, mvy = a.velocity.y + b.velocity.y;
                if (mvy > -50) mvy = -Math.abs(mvy) - 200; // 合成后往上飞，避免直接掉落
                const m = Math.hypot(mvx, mvy) || 1;
                a.velocity.x = mvx / m * spd; a.velocity.y = mvy / m * spd;
                a.mergeCooldown = 0.8;
                this.mergeCount++;
                const label = a.tier === MAX_TIER ? 'MEGA!' : `LV${a.tier}`;
                this.floatTexts.push({ x: a.pos.x, y: a.pos.y - 16, text: label, color: TIER_COLORS[a.tier], life: 1, size: 18 + a.tier * 3 });
                audioManager.pinballTone('merge', a.tier);
                this._tryHaptic(ImpactStyle.Medium);
                break;
            }
        }
    }

    private _fireLaser() {
        // 激光：消除挡板 x 位置整列砖块
        const col = Math.round(this.paddle.x / this.brickW);
        this.bricks.forEach(b => {
            if (b.gridX === col && b.type !== 'shield' && !b.revealed) {
                b.revealed = true;
            }
        });
        this._updateRevealedPercent();
    }

    // ─── 主循环 ──────────────────────────────────────────

    private _loop(now: number) {
        if (!this.running) return;
        const dt = Math.min((now - this.lastFrameTime) / 1000, 0.05); // cap at 50ms
        this.lastFrameTime = now;

        if (!this.paused) {
            if (this.sweepT >= 0) this._updateSweep(dt);
            else this._update(dt);
            this._draw();
        }

        this.animId = requestAnimationFrame(this._loop.bind(this));
    }

    private _update(dt: number) {
        // 时间统计
        this.timeElapsed += dt;

        // 检查时间限制
        if (this.timeElapsed >= this.config.timeLimit && !this.gameEnded) {
            this._triggerLost();
            return;
        }

        // 慢动作缩放
        const slowMo = this.activePowerUps.some(p => p.type === 'slow_motion');
        const effectiveDt = slowMo ? dt * SLOW_MOTION_FACTOR : dt;

        // 更新道具计时
        this.activePowerUps = this.activePowerUps.filter(p => {
            if (p.remainingMs < 0) return true; // 永久型
            p.remainingMs -= dt * 1000;
            if (p.remainingMs <= 0) {
                // 道具到期处理
                if (p.type === 'wide_paddle') {
                    this.paddle.width = this.basePaddleWidth;
                }
                return false;
            }
            return true;
        });

        // 更新精灵
        this.spirits.forEach(s => {
            if (!s.alive) return;
            s.x += s.vx * effectiveDt;
            s.y += s.vy * effectiveDt;
            s.animTick += dt;
            // 精灵在砖块区域内弹射
            if (s.x - s.radius < 0) { s.x = s.radius; s.vx = Math.abs(s.vx); }
            if (s.x + s.radius > this.canvasW) { s.x = this.canvasW - s.radius; s.vx = -Math.abs(s.vx); }
            if (s.y - s.radius < 0) { s.y = s.radius; s.vy = Math.abs(s.vy); }
            if (s.y + s.radius > this.brickAreaH) { s.y = this.brickAreaH; s.vy = -Math.abs(s.vy); }
        });

        // v1.2 自动挡板（录制宣传视频用；正式游戏不开启）
        if (this.autopilot) {
            let target: Ball | null = null;
            for (const b of this.balls) {
                if (!b.active || b.velocity.y <= 0) continue;
                if (!target || b.pos.y > target.pos.y) target = b;
            }
            if (target) {
                const want = target.pos.x + (Math.random() - 0.5) * this.paddle.width * 0.6;
                const step = 1400 * dt;
                this.movePaddle(this.paddle.x + Math.max(-step, Math.min(step, want - this.paddle.x)));
            }
        }

        // v1.2 浮动文字
        this.floatTexts = this.floatTexts.filter(t => { t.life -= dt; t.y -= 30 * dt; return t.life > 0; });
        this._updateEnemies(effectiveDt);
        this._updateFx(dt);

        // 更新弹球
        this.balls.forEach(ball => {
            if (!ball.active) return;
            if (ball.mergeCooldown > 0) ball.mergeCooldown -= dt;
            // 记录轨迹
            ball.trail.push({ x: ball.pos.x, y: ball.pos.y });
            if (ball.trail.length > MAX_TRAIL_LEN) ball.trail.shift();

            if (ball.steelHits) ball.steelHits = Math.max(0, ball.steelHits - dt * 8);
            // v1.2 fix: 分步移动（每步不超过半个半径），快球 / 大球不会穿进钢板里
            const travel = Math.hypot(ball.velocity.x, ball.velocity.y) * effectiveDt;
            const steps = Math.min(8, Math.max(1, Math.ceil(travel / (ball.radius * 0.5))));
            for (let st = 0; st < steps; st++) {
            ball.pos.x += ball.velocity.x * effectiveDt / steps;
            ball.pos.y += ball.velocity.y * effectiveDt / steps;

            // 边界反弹（上/左/右）
            if (ball.pos.x - ball.radius < 0) {
                ball.pos.x = ball.radius;
                ball.velocity.x = Math.abs(ball.velocity.x);
            }
            if (ball.pos.x + ball.radius > this.canvasW) {
                ball.pos.x = this.canvasW - ball.radius;
                ball.velocity.x = -Math.abs(ball.velocity.x);
            }
            if (ball.pos.y - ball.radius < 0) {
                ball.pos.y = ball.radius;
                ball.velocity.y = Math.abs(ball.velocity.y);
            }

            // 检测砖块碰撞
            this._checkBrickCollisions(ball);
            }

            // 检测精灵 / 敌人碰撞
            this._checkSpiritCollisions(ball);
            this._checkEnemyCollisions(ball);

            // 检测挡板碰撞
            this._checkPaddleCollision(ball);

            // 底部死亡线（Ball Saver 保护）
            if (ball.pos.y + ball.radius > this.canvasH) {
                if (this.ballSaverActive) {
                    // 护网弹回
                    ball.pos.y = this.canvasH - ball.radius;
                    ball.velocity.y = -Math.abs(ball.velocity.y);
                    this.ballSaverActive = false;
                    this.activePowerUps = this.activePowerUps.filter(p => p.type !== 'ball_saver');
                } else {
                    ball.active = false;
                    this._tryHaptic(ImpactStyle.Heavy);
                    audioManager.pinballTone('lost');
                }
            }
        });

        this._mergeBalls();

        // v1.2 perf: revealed % and the win check once per frame
        if (this.revealDirty) {
            this.revealDirty = false;
            this._updateRevealedPercent();
        }
        // v1.2 过关：揭开到目标 + 敌人全部打光
        if (this.revealedPercent >= this.config.unlockThreshold && !this.gameEnded) {
            if (this.enemies.length === 0) { this._triggerWon(); return; }
            if (this.timeElapsed - this.enemyHintT > 4) {
                this.enemyHintT = this.timeElapsed;
                this.floatTexts.push({ x: this.canvasW / 2, y: this.brickAreaH * 0.5, text: 'DEFEAT ALL ENEMIES!', color: '#FCA5A5', life: 1.8, size: 24 });
            }
        }
        // 清理已失效的球，避免数组无限增长
        if (this.balls.length > MAX_BALLS * 2) this.balls = this.balls.filter(b => b.active);

        // Q2: 等全部活跃球都落底才扣1球
        const activeBalls = this.balls.filter(b => b.active);
        if (activeBalls.length === 0 && this.balls.length > 0) {
            this.balls = [];
            this.ballsRemaining -= 1;
            this.onBallLost?.();

            if (this.ballsRemaining > 0) {
                // 还有球，延迟发球
                setTimeout(() => {
                    if (this.running && !this.gameEnded) {
                        this._launchBall();
                    }
                }, 800);
            } else {
                // 无球可用 → 失败
                this._triggerLost();
            }
        }
    }

    // ─── 碰撞检测 ────────────────────────────────────────

    private _checkBrickCollisions(ball: Ball) {
        // 计算砖块区域的偏移（砖块从顶部开始）
        const offsetY = 0;
        if (ball.pos.y - ball.radius > this.brickH * this.gridH) return;

        // v1.2: 只检查球附近的格子（60 个球同屏也不卡）
        const gx0 = Math.max(0, Math.floor((ball.pos.x - ball.radius) / this.brickW));
        const gx1 = Math.min(this.gridW - 1, Math.floor((ball.pos.x + ball.radius) / this.brickW));
        const gy0 = Math.max(0, Math.floor((ball.pos.y - ball.radius) / this.brickH));
        const gy1 = Math.min(this.gridH - 1, Math.floor((ball.pos.y + ball.radius) / this.brickH));
        const nearby: BrickDef[] = [];
        for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
            const b = this.brickGrid[gy * this.gridW + gx];
            if (b) nearby.push(b);
        }

        for (const brick of nearby) {
            if (brick.revealed || brick.type === 'empty') continue;

            // 砖块像素范围
            const bx = brick.gridX * this.brickW;
            const by = offsetY + brick.gridY * this.brickH;
            const bRight = bx + this.brickW;
            const bBottom = by + this.brickH;

            // AABB 圆形碰撞
            const nearX = Math.max(bx, Math.min(bRight, ball.pos.x));
            const nearY = Math.max(by, Math.min(bBottom, ball.pos.y));
            const dx = ball.pos.x - nearX;
            const dy = ball.pos.y - nearY;
            const distSq = dx * dx + dy * dy;

            if (distSq >= ball.radius * ball.radius) continue;

            // v1.2: LV3+ 的球穿透非护盾砖（一路碾过去），LV4 每击还会爆炸
            if ((ball.tier >= 3 || this.ballKind === 'pierce') && brick.type !== 'shield') {
                this._hitBrick(brick, ball);
                if (!brick.revealed) { brick.hp = 0; this._hitBrick(brick, ball); }
                continue;
            }

            // v1.2 fix（hj 12-07：大球卡在钢板上不停闪）：沿最近点法线推出去，只在朝砖运动时反弹。
            // 旧代码无论方向都把速度取反、推出距离也算错，大球同时压着两块钢板时会来回翻转卡住。
            let nx: number, ny: number, pen: number;
            const dist = Math.sqrt(distSq);
            if (dist > 0.0001) { nx = dx / dist; ny = dy / dist; pen = ball.radius - dist; }
            else {
                const l = ball.pos.x - bx, r = bRight - ball.pos.x, t = ball.pos.y - by, b = bBottom - ball.pos.y;
                const m = Math.min(l, r, t, b);
                if (m === l) { nx = -1; ny = 0; } else if (m === r) { nx = 1; ny = 0; } else if (m === t) { nx = 0; ny = -1; } else { nx = 0; ny = 1; }
                pen = m + ball.radius;
            }
            ball.pos.x += nx * (pen + 0.5);
            ball.pos.y += ny * (pen + 0.5);
            const vn = ball.velocity.x * nx + ball.velocity.y * ny;
            if (vn < 0) { ball.velocity.x -= 2 * vn * nx; ball.velocity.y -= 2 * vn * ny; }
            // 防止贴着钢板来回水平/竖直弹：速度太贴近水平时加一点竖直分量
            const sp = Math.hypot(ball.velocity.x, ball.velocity.y) || 1;
            if (Math.abs(ball.velocity.y) < sp * 0.18) {
                ball.velocity.y = (ball.velocity.y >= 0 ? 1 : -1) * sp * 0.18;
                const k = Math.sqrt(Math.max(0, sp * sp - ball.velocity.y * ball.velocity.y));
                ball.velocity.x = (ball.velocity.x >= 0 ? 1 : -1) * k;
            }
            if (brick.type === 'shield') {
                ball.steelHits = (ball.steelHits ?? 0) + 1;
                if (ball.steelHits > 12) {
                    // 卡住检测：短时间内撞钢板太多次 → 换个随机向上的角度弹开
                    const a = (-150 + Math.random() * 120) * Math.PI / 180;
                    ball.velocity.x = Math.cos(a) * sp; ball.velocity.y = Math.sin(a) * sp;
                    ball.steelHits = 0;
                }
            }

            // 砖块受击
            this._hitBrick(brick, ball);
            break; // 每帧只处理一个砖块碰撞（防止穿透连锁）
        }
    }

    private _hitBrick(brick: BrickDef, ball: Ball) {
        if (brick.type === 'shield') return; // Shield 不可消除

        brick.hp -= 1;
        // v1.2: 每种球碎砖的声音不同：LV1 清脆、LV2 圆润、LV3 闷响穿透、LV4 爆炸
        if (brick.type !== 'explosive') {
            if (ball.tier >= 4) audioManager.pinballTone('boom');
            else if (ball.tier === 3) audioManager.pinballTone('thud');
            else audioManager.pinballTone('pop', ball.tier);
        }

        if (brick.hp <= 0) {
            brick.revealed = true;

            if (brick.type === 'spirit_guard' && !brick.spiritReleased) {
                brick.spiritReleased = true;
                this._releaseSpirit(brick.gridX * this.brickW + this.brickW / 2,
                    brick.gridY * this.brickH + this.brickH / 2);
                this._tryHaptic(ImpactStyle.Medium);
                audioManager.playPinballSFX('spirit_release');
            } else if (brick.type === 'explosive') {
                this._explodeBrick(brick);
                this._tryHaptic(ImpactStyle.Heavy);
                audioManager.pinballTone('boom');
            } else if (brick.type === 'bonus') {
                this._dropPowerUp(brick);
                audioManager.playPinballSFX('bonus');
            }

            // v1.2: 裂变（金砖必定分裂，普通砖按概率），LV4 碎砖带爆炸
            if (brick.type === 'bonus' || Math.random() < SPLIT_CHANCE_BRICK) {
                this._splitBall(ball);
            }
            if (ball.tier >= MAX_TIER && brick.type !== 'explosive') {
                this._explodeBrick(brick);
            }
            // v1.2 球种能力
            if (this.ballKind === 'fire' && brick.type !== 'explosive' && Math.random() < 0.3) {
                this._explodeBrick(brick);
                this._burst((brick.gridX + 0.5) * this.brickW, (brick.gridY + 0.5) * this.brickH, '#FB923C', 8, 160);
            } else if (this.ballKind === 'thunder' && Math.random() < 0.25) {
                this._chainLightning(brick);
            }
            // 碎砖小碎片 + 连击
            if (this.parts.length < 300) this._burst((brick.gridX + 0.5) * this.brickW, (brick.gridY + 0.5) * this.brickH, brick.color ?? '#C4B5FD', 3, 120);
            this.comboN = this.comboT > 0 ? this.comboN + 1 : 1; this.comboT = 0.7;
            if (this.comboN === 15 || this.comboN === 30 || this.comboN === 60 || this.comboN === 100) {
                this.floatTexts.push({ x: this.canvasW / 2, y: this.brickAreaH * 0.75, text: `COMBO ×${this.comboN}!`, color: '#F472B6', life: 1.1, size: 22 + Math.min(18, this.comboN / 5) });
                this.shakeT = Math.max(this.shakeT, 0.15);
            }

            // v1.2 perf: counted once per frame in _update (was a full recount + React update per hit)
            this.revealDirty = true;
        }
    }

    private _explodeBrick(center: BrickDef) {
        // 爆炸：消除 8 邻格
        const neighbors = [-1, 0, 1];
        for (const dy of neighbors) {
            for (const dx of neighbors) {
                if (dx === 0 && dy === 0) continue;
                const nx = center.gridX + dx;
                const ny = center.gridY + dy;
                if (nx < 0 || ny < 0 || nx >= this.gridW || ny >= this.gridH) continue;
                const nb = this.brickGrid[ny * this.gridW + nx];
                const neighbor = nb && !nb.revealed && nb.type !== 'shield' && nb.type !== 'empty' ? nb : undefined;
                if (neighbor) {
                    neighbor.hp = 0;
                    neighbor.revealed = true;
                }
            }
        }
        this.revealDirty = true;
    }

    private _dropPowerUp(brick: BrickDef) {
        // 随机掉落道具（不含 laser_beam 和 ball_saver 由其他机制触发）
        const types: PowerUpType[] = ['multi_ball', 'wide_paddle', 'slow_motion'];
        const t = types[Math.floor(Math.random() * types.length)];
        this.activatePowerUp(t);
    }

    private _checkSpiritCollisions(ball: Ball) {
        for (const spirit of this.spirits) {
            if (!spirit.alive) continue;
            const dx = ball.pos.x - spirit.x;
            const dy = ball.pos.y - spirit.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < ball.radius + spirit.radius) {
                // 精灵偏转球方向 ±20°
                const spiritAngle = Math.atan2(spirit.vy, spirit.vx);
                const deflect = (Math.random() * 40 - 20) * Math.PI / 180; // ±20°
                const ballAngle = Math.atan2(ball.velocity.y, ball.velocity.x);
                const speed = Math.sqrt(ball.velocity.x ** 2 + ball.velocity.y ** 2);
                const newAngle = ballAngle + deflect + spiritAngle * 0.3;
                ball.velocity.x = Math.cos(newAngle) * speed;
                ball.velocity.y = Math.sin(newAngle) * speed;

                // 击中精灵 → 精灵消失，激活慢动作
                spirit.alive = false;
                this.activatePowerUp('slow_motion');
                audioManager.playPinballSFX('spirit_hit');
            }
        }
    }

    private _checkPaddleCollision(ball: Ball) {
        const pw = this.paddle.width / 2;
        const px = this.paddle.x;
        const py = this.paddle.y;

        // 球是否在挡板范围内（从上方接触）
        if (
            ball.velocity.y > 0 &&
            ball.pos.y + ball.radius >= py - this.paddle.height / 2 &&
            ball.pos.y - ball.radius <= py + this.paddle.height / 2 &&
            ball.pos.x >= px - pw - ball.radius &&
            ball.pos.x <= px + pw + ball.radius
        ) {
            // 偏斜角度：偏离挡板中心越远，偏斜越大
            const hitOffset = (ball.pos.x - px) / pw; // -1~1
            const deflect = hitOffset * MAX_DEFLECT_ANGLE * Math.PI / 180;
            const speed = Math.sqrt(ball.velocity.x ** 2 + ball.velocity.y ** 2);

            ball.pos.y = py - this.paddle.height / 2 - ball.radius;
            ball.velocity.x = Math.sin(deflect) * speed;
            ball.velocity.y = -Math.cos(deflect) * speed;

            // v1.2: 接球时有概率一分为二
            if (Math.random() < SPLIT_CHANCE_PADDLE) this._splitBall(ball);

            // 挡板闪光触发（通过标志位，由 React 组件检测）
            this._paddleFlashTick = 5;
            this._tryHaptic(ImpactStyle.Light);
            audioManager.pinballTone('ding');
        }
    }

    public _paddleFlashTick = 0; // React 组件轮询此值实现挡板闪光

    // ─── 精灵 ─────────────────────────────────────────────

    private _releaseSpirit(x: number, y: number) {
        const types: FloatingSpirit['type'][] = ['butterfly', 'scorpion', 'spider'];
        const type = types[Math.floor(Math.random() * types.length)];
        const spd = 80 + Math.random() * 60;
        const angle = Math.random() * Math.PI * 2;
        const spirit: FloatingSpirit = {
            id: `spirit_${this.spiritIdCounter++}`,
            x, y,
            vx: Math.cos(angle) * spd,
            vy: Math.sin(angle) * spd,
            type,
            alive: true,
            radius: 14,
            animTick: 0,
        };
        this.spirits.push(spirit);
        this.onSpiritReleased?.(spirit);
    }

    // ─── v1.2 关卡形状 + 敌人 ─────────────────────────────

    /** 套用关卡形状：设计图里的格子变成钢板（打不坏）；旧的「精灵砖」改成普通砖（敌人改由设计决定） */
    private _applyDesign() {
        if (this.enemies.length || !this.bricks.length) return;
        for (const b of this.bricks) {
            if (this.design.steel.has(b.gridY * this.gridW + b.gridX)) { b.type = 'shield'; b.hp = Infinity; }
            else if (b.type === 'spirit_guard' || b.type === 'shield') { b.type = 'standard'; b.hp = 1; }
        }
        const areaW = this.canvasW, areaH = this.brickAreaH;
        this.design.enemies.forEach((kind, i) => {
            if (kind === 'boss') this._spawnEnemy('boss', areaW / 2, areaH * 0.28);
            else {
                const n = this.design.enemies.length;
                const x = areaW * (0.15 + 0.7 * ((i + 0.5) / n)), y = areaH * (0.2 + 0.45 * ((i * 37) % 10) / 10);
                this._spawnEnemy(kind, x, y);
            }
        });
        if (this.design.hint || this.design.name) {
            this.floatTexts.push({ x: this.canvasW / 2, y: this.brickAreaH * 0.55, text: this.design.name.toUpperCase(), color: '#FFFFFF', life: 2.2, size: 30 });
            if (this.design.hint) this.floatTexts.push({ x: this.canvasW / 2, y: this.brickAreaH * 0.55 + 34, text: this.design.hint, color: '#FDE68A', life: 2.4, size: 20 });
        }
    }

    private _spawnEnemy(kind: EnemyKind, x: number, y: number) {
        const lvl = this.config.levelId;
        const boss = kind === 'boss';
        const hp = boss ? 24 + lvl * 2 : kind === 'guard' ? 6 + Math.floor(lvl / 6) : kind === 'slime' ? 3 + Math.floor(lvl / 8) : 4 + Math.floor(lvl / 7);
        const spd = boss ? 55 + lvl * 1.5 : 45 + lvl * 2.2;
        const a = Math.random() * Math.PI * 2;
        const type = kind === 'shrink' ? 'butterfly' : kind === 'speed' ? 'scorpion' : kind === 'guard' ? 'spider' : 'basic';
        const sprite: Spirit = boss ? new BigSpirit(x, y, this.theme, 0) : new SmallSpirit(x, y, type, this.theme);
        this.enemies.push({
            id: this.enemyId++, kind, x, y, vx: boss ? spd : Math.cos(a) * spd, vy: boss ? 0 : Math.sin(a) * spd * 0.6,
            r: boss ? 34 : 17, hp, maxHp: hp, flash: 0, frozen: 0, sprite, t: Math.random() * 6, summonT: 5,
        });
    }

    private _updateEnemies(dt: number) {
        const bottom = this.brickAreaH * 0.92;
        for (const e of this.enemies) {
            e.t += dt; if (e.flash > 0) e.flash -= dt;
            if (e.frozen > 0) { e.frozen -= dt; continue; }
            e.x += e.vx * dt; e.y += e.vy * dt;
            if (e.kind === 'boss') {
                e.y = this.brickAreaH * 0.28 + Math.sin(e.t * 0.9) * this.brickAreaH * 0.08;
                e.summonT -= dt;
                if (e.summonT <= 0) {
                    e.summonT = Math.max(4, 8 - this.config.levelId * 0.1);
                    if (this.enemies.length < 7) {
                        this._spawnEnemy('slime', e.x - 30, e.y + 30); this._spawnEnemy('slime', e.x + 30, e.y + 30);
                        this._burst(e.x, e.y + 20, '#FDBA74', 16, 160);
                        this.floatTexts.push({ x: e.x, y: e.y - e.r - 14, text: 'MINIONS!', color: '#FDBA74', life: 1, size: 20 });
                    }
                }
            }
            if (e.x < e.r) { e.x = e.r; e.vx = Math.abs(e.vx); }
            if (e.x > this.canvasW - e.r) { e.x = this.canvasW - e.r; e.vx = -Math.abs(e.vx); }
            if (e.y < e.r + 96) { e.y = e.r + 96; e.vy = Math.abs(e.vy); }
            if (e.y > bottom - e.r) { e.y = bottom - e.r; e.vy = -Math.abs(e.vy); }
        }
    }

    private _checkEnemyCollisions(ball: Ball) {
        for (const e of this.enemies) {
            if (e.hp <= 0) continue;
            const dx = ball.pos.x - e.x, dy = ball.pos.y - e.y;
            const d = Math.hypot(dx, dy), rr = ball.radius + e.r;
            if (d >= rr) continue;
            const nx = d > 0 ? dx / d : 0, ny = d > 0 ? dy / d : -1;
            // 推出 + 反射
            ball.pos.x = e.x + nx * (rr + 1); ball.pos.y = e.y + ny * (rr + 1);
            const vn = ball.velocity.x * nx + ball.velocity.y * ny;
            if (vn < 0) { ball.velocity.x -= 2 * vn * nx; ball.velocity.y -= 2 * vn * ny; }
            // 盾牌兵：从下面打上来会被原路挡回去（LV3+ 和彗星球能破盾）
            if (e.kind === 'guard' && ny > 0.35 && ball.tier < 3 && this.ballKind !== 'pierce') {
                ball.velocity.y = Math.abs(ball.velocity.y) + 60;
                this.floatTexts.push({ x: e.x, y: e.y - e.r - 10, text: 'BLOCKED!', color: '#93C5FD', life: 0.7, size: 18 });
                this._burst(ball.pos.x, ball.pos.y, '#93C5FD', 6, 120);
                audioManager.pinballTone('ding');
                return;
            }
            const dmg = ball.tier + (this.ballKind === 'fire' || this.ballKind === 'pierce' ? 1 : 0);
            e.hp -= dmg; e.flash = 0.12;
            if (this.ballKind === 'ice') e.frozen = 2.2;
            this.floatTexts.push({ x: e.x + (Math.random() - 0.5) * 20, y: e.y - e.r, text: `-${dmg}`, color: '#FFFFFF', life: 0.6, size: 16 + dmg * 3 });
            this._burst(ball.pos.x, ball.pos.y, '#FFFFFF', 5, 140);
            if (e.hp <= 0) { this._killEnemy(e); }
            else if (e.kind === 'shrink' && ball.tier > 1) {
                ball.tier -= 1; ball.radius = BALL_RADIUS + (ball.tier - 1) * 3;
                this.floatTexts.push({ x: e.x, y: e.y + e.r + 18, text: 'SHRINK!', color: '#F0ABFC', life: 0.8, size: 18 });
            } else if (e.kind === 'shrink') {
                ball.radius = Math.max(5, BALL_RADIUS - 3);
                this.floatTexts.push({ x: e.x, y: e.y + e.r + 18, text: 'SHRINK!', color: '#F0ABFC', life: 0.8, size: 18 });
            } else if (e.kind === 'speed') {
                const sp = Math.hypot(ball.velocity.x, ball.velocity.y), cap = this._currentSpeed() * 1.8;
                const k = Math.min(cap, sp * 1.3) / (sp || 1);
                ball.velocity.x *= k; ball.velocity.y *= k;
                this.floatTexts.push({ x: e.x, y: e.y + e.r + 18, text: 'SPEED UP!', color: '#FDBA74', life: 0.8, size: 18 });
            }
            audioManager.pinballTone(ball.tier >= 3 ? 'thud' : 'pop', ball.tier);
            this._tryHaptic(ImpactStyle.Light);
            return;
        }
    }

    private _killEnemy(e: Enemy) {
        const boss = e.kind === 'boss';
        this.kills++;
        this._burst(e.x, e.y, e.sprite.color, boss ? 70 : 28, boss ? 420 : 260);
        this._burst(e.x, e.y, '#FDE68A', boss ? 40 : 12, boss ? 360 : 200);
        this.shakeT = Math.max(this.shakeT, boss ? 0.6 : 0.22);
        this.floatTexts.push({ x: e.x, y: e.y, text: boss ? 'BOSS DOWN!' : 'KO!', color: boss ? '#FB923C' : '#FDE68A', life: boss ? 1.8 : 1, size: boss ? 40 : 26 });
        audioManager.pinballTone('boom');
        this._tryHaptic(boss ? ImpactStyle.Heavy : ImpactStyle.Medium);
        // 被打倒的敌人身下的砖一起碎掉（奖励）
        const gx = Math.floor(e.x / this.brickW), gy = Math.floor(e.y / this.brickH), rad = boss ? 3 : 1;
        for (let y = gy - rad; y <= gy + rad; y++) for (let x = gx - rad; x <= gx + rad; x++) {
            const b = x >= 0 && y >= 0 && x < this.gridW && y < this.gridH ? this.brickGrid[y * this.gridW + x] : undefined;
            if (b && !b.revealed && b.type !== 'shield') { b.revealed = true; b.hp = 0; }
        }
        this.revealDirty = true;
        this.enemies = this.enemies.filter(o => o !== e);
        if (this.enemies.length === 0) this.floatTexts.push({ x: this.canvasW / 2, y: this.brickAreaH * 0.45, text: 'ALL CLEAR!', color: '#86EFAC', life: 1.4, size: 34 });
    }

    private _burst(x: number, y: number, color: string, n: number, sp: number) {
        if (this.parts.length > 500) n = Math.min(n, 6);
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, v = sp * (0.3 + Math.random() * 0.7);
            const life = 0.4 + Math.random() * 0.5;
            this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life, max: life, size: 2 + Math.random() * 4, color });
        }
    }

    /** 闪电球：从碎掉的砖跳到附近 3 块砖 */
    private _chainLightning(from: BrickDef) {
        const cands: BrickDef[] = [];
        for (let y = from.gridY - 4; y <= from.gridY + 4; y++) for (let x = from.gridX - 4; x <= from.gridX + 4; x++) {
            const b = x >= 0 && y >= 0 && x < this.gridW && y < this.gridH ? this.brickGrid[y * this.gridW + x] : undefined;
            if (b && !b.revealed && b.type !== 'shield') cands.push(b);
        }
        const pts: Point[] = [{ x: (from.gridX + 0.5) * this.brickW, y: (from.gridY + 0.5) * this.brickH }];
        for (let i = 0; i < 3 && cands.length; i++) {
            const b = cands.splice(Math.floor(Math.random() * cands.length), 1)[0];
            b.revealed = true; b.hp = 0;
            pts.push({ x: (b.gridX + 0.5) * this.brickW, y: (b.gridY + 0.5) * this.brickH });
        }
        if (pts.length > 1) this.bolts.push({ pts, life: 0.18 });
        this.revealDirty = true;
    }

    // ─── 发球 ─────────────────────────────────────────────

    private _launchBall() {
        const speed = this._currentSpeed();
        // 发球角度：-70°（向左上方）
        const angle = -70 * Math.PI / 180;
        this._addBall(this.paddle.x, this.paddle.y - BALL_RADIUS - this.paddle.height / 2 - 2,
            Math.cos(angle) * speed, Math.sin(angle) * speed, 1);
    }

    private _currentSpeed(): number {
        const { levelId, initialSpeed } = this.config;
        const base = initialSpeed ?? INITIAL_SPEED;
        const chapter = Math.floor((levelId - 1) / 5); // 每5关一章
        return base * Math.pow(SPEED_SCALE_PER_CHAPTER, chapter);
    }

    private _updateFx(dt: number) {
        for (const p of this.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt; p.life -= dt; }
        this.parts = this.parts.filter(p => p.life > 0);
        this.bolts = this.bolts.filter(b => (b.life -= dt) > 0);
        if (this.shakeT > 0) this.shakeT -= dt;
        if (this.comboT > 0) this.comboT -= dt;
    }

    private _drawFx(ctx: CanvasRenderingContext2D) {
        for (const p of this.parts) {
            ctx.globalAlpha = Math.min(1, p.life / p.max * 1.6);
            ctx.fillStyle = p.color;
            ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        }
        ctx.globalAlpha = 1;
        for (const b of this.bolts) {
            ctx.save();
            ctx.strokeStyle = '#EDE9FE'; ctx.shadowColor = '#A78BFA'; ctx.shadowBlur = 12; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(b.pts[0].x, b.pts[0].y);
            for (let i = 1; i < b.pts.length; i++) {
                const a = b.pts[i - 1], c = b.pts[i];
                ctx.lineTo((a.x + c.x) / 2 + (Math.random() - 0.5) * 14, (a.y + c.y) / 2 + (Math.random() - 0.5) * 14);
                ctx.lineTo(c.x, c.y);
            }
            ctx.stroke(); ctx.restore();
        }
    }

    private _drawEnemies(ctx: CanvasRenderingContext2D) {
        for (const e of this.enemies) {
            const sp = e.sprite;
            sp.position.x = e.x; sp.position.y = e.y; sp.animState = e.t * 3;
            ctx.save();
            // 能力光环：缩小 = 粉紫，加速 = 橙色速度线，盾牌 = 蓝色盾
            if (e.kind === 'shrink') {
                ctx.strokeStyle = 'rgba(240,171,252,0.8)'; ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
                ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 6 + Math.sin(e.t * 5) * 2, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
            } else if (e.kind === 'speed') {
                ctx.strokeStyle = 'rgba(251,146,60,0.9)'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
                const dir = e.vx >= 0 ? -1 : 1;
                for (const dy of [-7, 0, 7]) { ctx.beginPath(); ctx.moveTo(e.x + dir * (e.r + 3), e.y + dy); ctx.lineTo(e.x + dir * (e.r + 14 + Math.random() * 4), e.y + dy); ctx.stroke(); }
            }
            sp.draw(ctx);
            if (e.kind === 'guard') {
                ctx.fillStyle = 'rgba(96,165,250,0.85)'; ctx.strokeStyle = '#DBEAFE'; ctx.lineWidth = 2;
                ctx.beginPath(); ctx.arc(e.x, e.y + 4, e.r + 7, 0.15 * Math.PI, 0.85 * Math.PI); ctx.arc(e.x, e.y + 4, e.r + 1, 0.85 * Math.PI, 0.15 * Math.PI, true); ctx.closePath(); ctx.fill(); ctx.stroke();
            }
            if (e.frozen > 0) { ctx.fillStyle = 'rgba(186,230,253,0.55)'; ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 3, 0, Math.PI * 2); ctx.fill(); }
            if (e.flash > 0) { ctx.globalAlpha = e.flash / 0.12; ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
            // 血条
            const bw = e.kind === 'boss' ? 80 : 30, by = e.y - e.r - (e.kind === 'boss' ? 26 : 12);
            ctx.fillStyle = 'rgba(15,23,42,0.7)'; ctx.fillRect(e.x - bw / 2 - 1, by - 1, bw + 2, 6);
            ctx.fillStyle = e.hp / e.maxHp > 0.5 ? '#4ADE80' : e.hp / e.maxHp > 0.25 ? '#FACC15' : '#F87171';
            ctx.fillRect(e.x - bw / 2, by, bw * Math.max(0, e.hp / e.maxHp), 4);
            ctx.restore();
        }
    }

    // ─── 胜负触发 ────────────────────────────────────────

    private _triggerWon() {
        // v1.2: 达标后不立刻结束，剩余马赛克从中心向外一波碎掉，整张图完整露出（最爽的一刻）
        this.gameEnded = true;
        this.sweepT = 0;
        const won = this.revealedPercent;
        audioManager.playPinballSFX('win');
        this._tryHaptic(ImpactStyle.Heavy);
        this.floatTexts.push({ x: this.canvasW / 2, y: this.brickAreaH / 2, text: 'STAGE CLEAR!', color: '#FDE68A', life: 1.8, size: 40 });
        const confetti = ['#F472B6', '#FDE68A', '#67E8F9', '#A78BFA', '#86EFAC', '#FFFFFF'];
        for (let i = 0; i < 140; i++) {
            const x = Math.random() * this.canvasW, life = 1.2 + Math.random() * 0.9;
            this.parts.push({ x, y: -10 - Math.random() * 60, vx: (Math.random() - 0.5) * 120, vy: 120 + Math.random() * 260, life, max: life, size: 4 + Math.random() * 5, color: confetti[i % confetti.length] });
        }
        this.shakeT = 0.3;
        this.sweepDone = () => {
            this.running = false;
            this.onGameWon?.(won, this.timeElapsed);
        };
    }

    private sweepT = -1;
    private sweepDone: (() => void) | null = null;
    private static readonly SWEEP_SEC = 1.4;

    private _updateSweep(dt: number) {
        this.sweepT += dt;
        const cx = this.gridW / 2, cy = this.gridH * 0.35;
        const maxR = Math.hypot(this.gridW, this.gridH);
        const r = (this.sweepT / PinballEngine.SWEEP_SEC) * maxR;
        for (const b of this.bricks) {
            if (b.revealed || b.type === 'empty') continue;
            if (Math.hypot(b.gridX - cx, (b.gridY - cy) * 0.8) <= r) b.revealed = true;
        }
        this.balls.forEach(b => { b.pos.x += b.velocity.x * dt; b.pos.y += b.velocity.y * dt; });
        this.floatTexts = this.floatTexts.filter(t => { t.life -= dt; t.y -= 30 * dt; return t.life > 0; });
        this._updateFx(dt);
        if (this.sweepT >= PinballEngine.SWEEP_SEC + 0.6 && this.sweepDone) {
            const done = this.sweepDone; this.sweepDone = null; done();
        }
    }

    private _triggerLost() {
        if (this.gameEnded) return;
        this.gameEnded = true;
        this.running = false;
        audioManager.playPinballSFX('lose');
        this.onGameLost?.();
    }

    // ─── 解锁进度 ────────────────────────────────────────

    private _updateRevealedPercent() {
        const prev = this.revealedPercent;
        this.revealedPercent = calcRevealedPercent(this.bricks);
        if (this.revealedPercent !== prev) {
            this.onRevealUpdate?.(this.revealedPercent);
        }
    }

    // ─── 渲染 ─────────────────────────────────────────────

    private _draw() {
        const ctx = this.ctx;
        if (!ctx) return;

        const W = this.canvasW;
        const H = this.canvasH;

        // 清空
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);
        if (this.shakeT > 0) { const k = Math.min(10, this.shakeT * 28); ctx.setTransform(1, 0, 0, 1, (Math.random() - 0.5) * k, (Math.random() - 0.5) * k); }

        // 背景图（全画面模糊版）— v1.2 perf: blurred once into bgLayer, then one drawImage per frame
        if (this.bgImageLoaded && this.bgImage) {
            if (!this.bgLayer) this.bgLayer = this._renderBgLayer();
            ctx.drawImage(this.bgLayer, 0, 0);
        }

        this._drawFrameTail(ctx, W, H);
    }

    private _renderBgLayer(): HTMLCanvasElement {
        const W = this.canvasW, H = this.canvasH;
        const layer = document.createElement('canvas');
        layer.width = W; layer.height = H;
        const ctx = layer.getContext('2d')!;
        if (this.bgImage) {
            ctx.save();
            ctx.filter = 'blur(4px) brightness(0.35)';

            // 计算 letterbox：保持原始宽高比
            const imgW = this.bgImage.width;
            const imgH = this.bgImage.height;
            const canvasRatio = W / H;
            const imgRatio = imgW / imgH;

            let drawW: number, drawH: number, drawX: number, drawY: number;

            if (imgRatio > canvasRatio) {
                // 图片更宽，按宽度填充，两侧黑边
                drawW = W;
                drawH = W / imgRatio;
                drawX = 0;
                drawY = (H - drawH) / 2;
            } else {
                // 图片更高，按高度填充，上下黑边
                drawH = H;
                drawW = H * imgRatio;
                drawX = (W - drawW) / 2;
                drawY = 0;
            }

            // 先画黑边背景
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, W, H);

            // 画图片（9参数版本：src sx,sy,sW,sH → dst dx,dy,dW,dH）
            ctx.drawImage(this.bgImage, 0, 0, imgW, imgH, drawX, drawY, drawW, drawH);
            ctx.filter = 'none';
            ctx.restore();
        }
        return layer;
    }

    private _drawFrameTail(ctx: CanvasRenderingContext2D, W: number, H: number) {
        // 绘制砖块
        this._drawBricks(ctx);

        // 绘制 Ball Saver 护网
        if (this.ballSaverActive) {
            ctx.save();
            const grad = ctx.createLinearGradient(0, H - BALL_SAVER_HEIGHT, W, H - BALL_SAVER_HEIGHT);
            grad.addColorStop(0, 'rgba(251,191,36,0)');
            grad.addColorStop(0.5, 'rgba(251,191,36,0.7)');
            grad.addColorStop(1, 'rgba(251,191,36,0)');
            ctx.fillStyle = grad;
            ctx.fillRect(0, H - BALL_SAVER_HEIGHT, W, BALL_SAVER_HEIGHT);
            ctx.restore();
        }

        // 绘制精灵 / 敌人
        this._drawSpirits(ctx);
        this._drawEnemies(ctx);

        // 绘制弹球（含光痕）
        // v1.2 perf: with many balls, draw every 2nd/3rd trail point
        const live = this.balls.filter(b => b.active);
        const trailStep = live.length > 20 ? 3 : live.length > 8 ? 2 : 1;
        for (const ball of live) this._drawBallTrail(ctx, ball, trailStep);
        for (const ball of live) this._drawBall(ctx, ball);

        // 绘制挡板
        this._drawPaddle(ctx);
        this._drawFx(ctx);

        // v1.2 浮动文字 + 同屏球数
        ctx.save();
        ctx.textAlign = 'center';
        for (const t of this.floatTexts) {
            ctx.globalAlpha = Math.min(1, t.life * 1.5);
            ctx.font = `900 ${t.size}px system-ui`;
            ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.6)';
            ctx.strokeText(t.text, t.x, t.y);
            ctx.fillStyle = t.color; ctx.fillText(t.text, t.x, t.y);
        }
        ctx.globalAlpha = 1;
        const n = this.balls.filter(b => b.active).length;
        if (n > 1) {
            ctx.font = `900 ${Math.min(34, 16 + n * 0.5)}px system-ui`;
            ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.5)';
            ctx.strokeText(`×${n}`, W - 40, H - 110);
            ctx.fillStyle = '#FDE68A'; ctx.fillText(`×${n}`, W - 40, H - 110);
        }
        ctx.restore();
    }

    private _drawBricks(ctx: CanvasRenderingContext2D) {
        // v1.2 perf: bricks live in a cached layer; only cells whose state changed are repainted
        this._syncBrickLayer();
        if (this.brickLayer) ctx.drawImage(this.brickLayer, 0, 0);
    }

    private _syncBrickLayer() {
        const n = this.bricks.length;
        if (n === 0) return;
        if (!this.brickLayer) {
            this.brickLayer = document.createElement('canvas');
            this.brickLayer.width = this.canvasW;
            this.brickLayer.height = this.canvasH;
        }
        const lctx = this.brickLayer.getContext('2d');
        if (!lctx) return;
        const full = this.brickSnapFor !== this.bricks || !this.brickSnap || this.brickSnap.length !== n;
        if (full) {
            this.brickSnap = new Int16Array(n);
            this.brickSnapFor = this.bricks;
            lctx.clearRect(0, 0, this.canvasW, this.canvasH);
        }
        const snap = this.brickSnap!;
        for (let i = 0; i < n; i++) {
            const b = this.bricks[i];
            const st = b.revealed ? -1 : b.hp;
            if (!full && snap[i] === st) continue;
            snap[i] = st;
            if (!full) lctx.clearRect(b.gridX * this.brickW, b.gridY * this.brickH, this.brickW, this.brickH);
            this._paintBrickCell(lctx, b);
        }
    }

    private _paintBrickCell(ctx: CanvasRenderingContext2D, brick: BrickDef) {
        if (brick.revealed) {
            // 已消除的砖块：显示底图片段
            if (this.bgImageLoaded && this.bgImage && this.offscreenCanvas) {
                const c = this.imgCrop;
                const srcW = c.sw / this.gridW;
                const srcH = c.sh / this.gridH;
                const srcX = c.sx + brick.gridX * srcW;
                const srcY = c.sy + brick.gridY * srcH;
                ctx.drawImage(
                    this.offscreenCanvas,
                    srcX, srcY, srcW, srcH,
                    brick.gridX * this.brickW, brick.gridY * this.brickH,
                    this.brickW, this.brickH
                );
            }
            return;
        }

        const x = brick.gridX * this.brickW;
        const y = brick.gridY * this.brickH;
        const w = this.brickW - 1;
        const h = this.brickH - 1;

        ctx.save();
        // v1.2 钢板：拉丝金属 + 铆钉，一看就知道打不坏
        if (brick.type === 'shield') {
            const g = ctx.createLinearGradient(x, y, x + w, y + h);
            g.addColorStop(0, '#BFDBFE'); g.addColorStop(0.5, '#3B82F6'); g.addColorStop(1, '#1E3A8A');
            ctx.fillStyle = g; ctx.fillRect(x, y, w + 1, h + 1);
            ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.5; ctx.strokeRect(x + 0.75, y + 0.75, w - 0.5, h - 0.5);
            ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(x + 1, y + 1, w - 1, 1.5);
            ctx.fillStyle = '#DBEAFE';
            ctx.beginPath(); ctx.arc(x + 3.5, y + 3.5, 1.3, 0, Math.PI * 2); ctx.arc(x + w - 3, y + h - 3, 1.3, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
            return;
        }
        // v1.2 马赛克砖：用该格平均色，带立体倒角；特殊砖叠加颜色描边和光晕
        if (brick.color) {
            ctx.fillStyle = brick.color;
            ctx.fillRect(x, y, w + 1, h + 1);
            ctx.fillStyle = 'rgba(255,255,255,0.22)';
            ctx.fillRect(x, y, w + 1, 2);
            ctx.fillRect(x, y, 2, h + 1);
            ctx.fillStyle = 'rgba(0,0,0,0.18)';
            ctx.fillRect(x, y + h - 1, w + 1, 2);
            ctx.fillRect(x + w - 1, y, 2, h + 1);
            if (brick.type !== 'standard') {
                const glow = this._brickBorderColor(brick.type);
                ctx.shadowColor = glow; ctx.shadowBlur = 8;
                ctx.strokeStyle = glow; ctx.lineWidth = 2.5;
                ctx.strokeRect(x + 1.5, y + 1.5, w - 2, h - 2);
                if (brick.type === 'bonus') {
                    ctx.fillStyle = 'rgba(250,204,21,0.55)';
                    ctx.fillRect(x + 2, y + 2, w - 3, h - 3);
                }
            }
            if (brick.type === 'tough' && brick.hp > 1) {
                ctx.shadowBlur = 0;
                ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(15,23,42,0.8)';
                ctx.font = `bold ${Math.min(w, h) * 0.55}px system-ui`;
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.strokeText(String(brick.hp), x + w / 2, y + h / 2);
                ctx.fillStyle = '#FDE68A';
                ctx.font = `bold ${Math.min(w, h) * 0.55}px system-ui`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(String(brick.hp), x + w / 2, y + h / 2);
            }
            ctx.restore();
            return;
        }
        // 砖块底色（不透明，遮住背景）
        switch (brick.type) {
            case 'standard':
                ctx.fillStyle = 'rgba(139,92,246,0.85)'; // 紫色半透明但不透背景
                break;
            case 'tough':
                ctx.fillStyle = 'rgba(59,130,246,0.9)'; // 蓝色高亮
                break;
            case 'spirit_guard':
                ctx.fillStyle = 'rgba(251,146,60,0.9)'; // 橙色
                ctx.shadowColor = '#FB923C';
                ctx.shadowBlur = 8;
                break;
            case 'explosive':
                ctx.fillStyle = 'rgba(239,68,68,0.9)'; // 红色
                break;
            case 'bonus':
                ctx.fillStyle = 'rgba(250,204,21,0.9)'; // 金色
                ctx.shadowColor = '#FACC15';
                ctx.shadowBlur = 6;
                break;
        }
        ctx.fillRect(x, y, w, h);

        // 边框
        ctx.strokeStyle = this._brickBorderColor(brick.type);
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

        // Tough 砖块显示 HP 数字
        if (brick.type === 'tough' && brick.hp > 1) {
            ctx.fillStyle = '#93C5FD';
            ctx.font = `bold ${Math.min(w, h) * 0.55}px system-ui`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(brick.hp), x + w / 2, y + h / 2);
        }

        ctx.restore();

    }

    private _brickBorderColor(type: BrickType): string {
        switch (type) {
            case 'standard': return 'rgba(167,139,250,0.6)';
            case 'tough': return '#F59E0B'; // 琥珀色：和蓝色钢板区分开
            case 'spirit_guard': return '#FDBA74';
            case 'explosive': return '#FCA5A5';
            case 'shield': return '#CBD5E1';
            case 'bonus': return '#FDE047';
            default: return 'rgba(255,255,255,0.3)';
        }
    }

    private _drawBallTrail(ctx: CanvasRenderingContext2D, ball: Ball, step: number) {
        // v1.2 perf: one pre-drawn soft dot scaled per point (no per-point colour strings or paths)
        const n = ball.trail.length;
        if (n < 2) return;
        if (!this.trailDot) {
            const d = document.createElement('canvas'); d.width = d.height = 32;
            const c = d.getContext('2d')!;
            c.fillStyle = 'rgb(255,255,180)';
            c.beginPath(); c.arc(16, 16, 15.5, 0, Math.PI * 2); c.fill();
            this.trailDot = d;
        }
        for (let i = n - 1; i >= 1; i -= step) {
            const k = i / n;
            const r = ball.radius * k * 0.8;
            if (r < 0.5) continue;
            ctx.globalAlpha = k * 0.6;
            ctx.drawImage(this.trailDot, ball.trail[i].x - r, ball.trail[i].y - r, r * 2, r * 2);
        }
        ctx.globalAlpha = 1;
    }

    private _ballSprite(tier: number, radius: number): HTMLCanvasElement {
        const key = this.ballKind + tier + '_' + radius;
        let sp = this.ballSprites.get(key);
        if (sp) return sp;
        const blur = 8 + tier * 4;
        const pad = Math.ceil(blur * 1.5);
        const size = Math.ceil((radius + pad) * 2);
        sp = document.createElement('canvas'); sp.width = sp.height = size;
        const c = sp.getContext('2d')!;
        const cx = size / 2, cy = size / 2;
        const kindCol = BALL_KINDS.find(k => k.kind === this.ballKind)?.color ?? '#FDE68A';
        const col = tier <= 1 ? kindCol : TIER_COLORS[tier] ?? '#FDE68A';
        const grad = c.createRadialGradient(cx - radius * 0.3, cy - radius * 0.3, 1, cx, cy, radius);
        grad.addColorStop(0, '#FFFFFF');
        grad.addColorStop(1, col);
        c.beginPath();
        c.arc(cx, cy, radius, 0, Math.PI * 2);
        c.fillStyle = grad;
        c.shadowColor = col;
        c.shadowBlur = blur;
        c.fill();
        this.ballSprites.set(key, sp);
        return sp;
    }

    private _drawBall(ctx: CanvasRenderingContext2D, ball: Ball) {
        // v1.2 perf: glow + gradient drawn once per tier into a sprite
        const sp = this._ballSprite(ball.tier, ball.radius);
        ctx.drawImage(sp, ball.pos.x - sp.width / 2, ball.pos.y - sp.height / 2);
    }

    private _drawPaddle(ctx: CanvasRenderingContext2D) {
        const flash = this._paddleFlashTick > 0;
        if (this._paddleFlashTick > 0) this._paddleFlashTick--;

        const x = this.paddle.x - this.paddle.width / 2;
        const y = this.paddle.y - this.paddle.height / 2;
        const w = this.paddle.width;
        const h = this.paddle.height;
        const r = h / 2;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.arcTo(x + w, y, x + w, y + r, r);
        ctx.lineTo(x + w, y + h - r);
        ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
        ctx.lineTo(x + r, y + h);
        ctx.arcTo(x, y + h, x, y + h - r, r);
        ctx.lineTo(x, y + r);
        ctx.arcTo(x, y, x + r, y, r);
        ctx.closePath();

        if (flash) {
            ctx.fillStyle = '#FFFFFF';
            ctx.shadowColor = '#FFFFFF';
            ctx.shadowBlur = 20;
        } else {
            const grad = ctx.createLinearGradient(x, y, x, y + h);
            grad.addColorStop(0, '#FBBF24');
            grad.addColorStop(1, '#F59E0B');
            ctx.fillStyle = grad;
            ctx.shadowColor = 'rgba(251,191,36,0.5)';
            ctx.shadowBlur = 8;
        }
        ctx.fill();

        // 精灵存在时：挡板两侧金色护盾
        const hasSpirits = this.spirits.some(s => s.alive);
        if (hasSpirits) {
            ctx.strokeStyle = '#FCD34D';
            ctx.lineWidth = 2;
            ctx.stroke();
        }

        ctx.restore();
    }

    private _drawSpirits(ctx: CanvasRenderingContext2D) {
        for (const spirit of this.spirits) {
            if (!spirit.alive) continue;
            const pulse = 0.7 + 0.3 * Math.sin(spirit.animTick * 6);
            ctx.save();
            ctx.beginPath();
            ctx.arc(spirit.x, spirit.y, spirit.radius * pulse, 0, Math.PI * 2);
            const colorMap = {
                butterfly: '#F9A8D4',
                scorpion: '#86EFAC',
                spider: '#C4B5FD',
            };
            ctx.fillStyle = colorMap[spirit.type] + '99';
            ctx.shadowColor = colorMap[spirit.type];
            ctx.shadowBlur = 10;
            ctx.fill();
            ctx.restore();
        }
    }

    // ─── Haptic ──────────────────────────────────────────

    private _tryHaptic(style: ImpactStyle) {
        // v1.2 perf: native bridge call, rate-limited (many balls = many hits per frame)
        audioManager.hapticThrottled(style);
    }

    // ─── 公开 Getters ────────────────────────────────────

    get currentBallsOnField() { return this.balls.filter(b => b.active).length; }
    get currentBallsRemaining() { return this.ballsRemaining; }
    get currentTimeElapsed() { return this.timeElapsed; }
    get currentRevealedPercent() { return this.revealedPercent; }
    get isGameEnded() { return this.gameEnded; }
    get timeLimit() { return this.config.timeLimit; }
    get activePowerUpList() { return [...this.activePowerUps]; }
    get liveSpirits() { return this.spirits.filter(s => s.alive); }
    get enemiesLeft() { return this.enemies.length; }
    get isRunning() { return this.running; }
    get allBricks() { return this.bricks; }
    get brickCellSize() { return { w: this.brickW, h: this.brickH }; }
}
