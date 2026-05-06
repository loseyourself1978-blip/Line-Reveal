/**
 * PinballEngine.ts — v2.2.0
 *
 * 重大更新（v2.2.0）：
 * 1. 砖块缩小至 30% + 正方形（COLS=20，动态ROWS=12-20）
 * 2. 底部空间随难度变化：Level 1=8砖高 → Level 30=2砖高
 * 3. 道具概率随关卡变化：初期10% → 后期3%
 * 4. 砖块类型概率曲线完善：Tough/Explosive 随难度递增
 * 5. 修复 lives 系统：gameEndedRef 重置 + retry 不扣命
 */

import type { RefObject } from 'react';

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export type BrickType = 'standard' | 'tough' | 'explosive' | 'bonus';
export type PowerUpType = 'multi_ball' | 'wide_paddle' | 'slow_motion' | 'fireball';

export interface Brick {
    col: number;
    row: number;
    x: number;   // pixel left edge
    y: number;   // pixel top edge
    w: number;   // pixel width
    h: number;   // pixel height
    type: BrickType;
    hp: number;
    maxHp: number;
    revealed: boolean;
    powerUp?: PowerUpType;
    hitFlash: number;  // 0..1
}

interface Ball {
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
    active: boolean;
    isFireball: boolean;
    trail: Array<{ x: number; y: number }>;
}

interface FallingPowerUp {
    type: PowerUpType;
    x: number;
    y: number;
    vy: number;
    active: boolean;
    expiresAt: number;
}

// 烟花粒子
interface FireworkParticle {
    x: number;
    y: number;
    vx: number;
    vy: number;
    color: string;
    alpha: number;
    size: number;
    life: number;
}

// ─────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────

const COLS = 20;          // 固定列数
const GAP = 2;            // 砖块间隙
const BALL_R = 9;
const BALL_SPEED = 380;   // px/s
const PADDLE_H = 14;
const PADDLE_W_RATIO = 0.22;
const PADDLE_Y_OFFSET = 60; // 挡板距底部固定距离
const MAX_DT = 1 / 30;
const TRAIL_LEN = 10;
const POWERUP_VY = 140;   // px/s 下落速度
const POWERUP_TTL = 9000;

// 砖块配色：v2.1.0 半透明白色系
const BRICK_STYLE: Record<BrickType, { top: string; mid: string; bot: string; border: string }> = {
    standard: { top: 'rgba(255,255,255,0.92)', mid: 'rgba(240,240,240,0.88)', bot: 'rgba(220,220,220,0.82)', border: 'rgba(200,200,200,0.9)' },
    tough:    { top: 'rgba(200,220,255,0.92)', mid: 'rgba(180,200,240,0.88)', bot: 'rgba(160,180,220,0.82)', border: 'rgba(100,140,200,0.9)' },
    explosive:{ top: 'rgba(255,180,180,0.92)', mid: 'rgba(240,160,160,0.88)', bot: 'rgba(220,140,140,0.82)', border: 'rgba(200,100,100,0.9)' },
    bonus:    { top: 'rgba(255,230,150,0.92)', mid: 'rgba(240,210,130,0.88)', bot: 'rgba(220,190,110,0.82)', border: 'rgba(200,170,80,0.9)' },
};

// ─────────────────────────────────────────────
// Helper: 动态参数计算
// ─────────────────────────────────────────────

/**
 * 根据关卡难度计算 ROWS（行数）
 * Level 1-5: 12行, Level 6-15: 14行, Level 16-23: 16行, Level 24-30: 18行
 */
function calcRows(levelId: number): number {
    if (levelId <= 5) return 12;
    if (levelId <= 15) return 14;
    if (levelId <= 23) return 16;
    return 18;
}

/**
 * 根据关卡难度计算底部空间（砖块高度的倍数）
 * Level 1: 8倍, Level 30: 2倍，线性插值
 */
function calcBottomMarginBricks(levelId: number): number {
    const t = Math.min((levelId - 1) / 29, 1); // 0..1
    return 8 - t * 6; // 8 → 2
}

/**
 * 根据关卡难度计算道具掉落概率
 * Level 1: 10%, Level 30: 3%
 */
function calcPowerUpChance(levelId: number): number {
    const t = Math.min((levelId - 1) / 29, 1);
    return 0.10 - t * 0.07; // 0.10 → 0.03
}

/**
 * 根据关卡难度计算 Tough 砖块概率
 * Level 1: 5%, Level 30: 30%
 */
function calcToughChance(levelId: number): number {
    const t = Math.min((levelId - 1) / 29, 1);
    return 0.05 + t * 0.25; // 0.05 → 0.30
}

/**
 * 根据关卡难度计算 Explosive 砖块概率
 * Level 1-3: 0%, Level 30: 12%
 */
function calcExplosiveChance(levelId: number): number {
    if (levelId <= 3) return 0;
    const t = Math.min((levelId - 4) / 26, 1);
    return t * 0.12; // 0 → 0.12
}

// ─────────────────────────────────────────────
// PinballEngine
// ─────────────────────────────────────────────

export class PinballEngine {
    private canvasRef: RefObject<HTMLCanvasElement | null>;
    private ctx: CanvasRenderingContext2D | null = null;

    private bgImage: HTMLImageElement | null = null;
    private contourCanvas: HTMLCanvasElement | null = null;

    private isRunning = false;
    private rafId = 0;
    private lastTs = 0;
    private _loadTimeout = 0;

    private W = 0;
    private H = 0;
    private brickW = 0;
    private brickH = 0;

    // v2.2.0: 动态行数和底部空间
    private rows = 12;
    private bottomMargin = 120; // px，动态计算

    bricks: Brick[] = [];
    private balls: Ball[] = [];
    private fallingPowerUps: FallingPowerUp[] = [];

    private paddleX = 0;
    private paddleW = 0;
    private paddleY = 0;
    private paddleFlash = 0;

    // power-up timers
    private widePaddleUntil = 0;
    private slowMoUntil = 0;
    private fireballUntil = 0;

    lives = 5;
    private unlockThreshold = 0.7;
    private revealedCount = 0;
    private totalBricks = 0;
    get revealPercent() { return this.totalBricks > 0 ? this.revealedCount / this.totalBricks : 0; }

    private isWon = false;
    private launchPending = true;
    private wonCallbackFired = false;

    // v2.1.0: 通关动画
    private winAnimPhase: 'idle' | 'exploding' | 'revealing' | 'done' = 'idle';
    private winAnimTimer = 0;
    private fireworks: FireworkParticle[] = [];
    private showTapHint = false;
    private tapHintAlpha = 0;

    private onLivesZero: (() => void) | null = null;
    private onWonClick: (() => void) | null = null;

    // ─── init ────────────────────────────────

    constructor(ref: RefObject<HTMLCanvasElement | null>) {
        this.canvasRef = ref;
    }

    init(config: {
        levelId: number;
        bgImage: string;
        unlockThreshold?: number;
        includeSpirits?: boolean;
        includeShields?: boolean;
        onLivesZero?: () => void;
        onWonClick?: () => void;
    }) {
        const canvas = this.canvasRef.current;
        if (!canvas) return;

        this.ctx = canvas.getContext('2d');
        if (!this.ctx) return;

        this.stop();

        // v2.2.0: 重置所有游戏状态
        this.lives = 5;
        this.isWon = false;
        this.wonCallbackFired = false;
        this.launchPending = true;
        this.revealedCount = 0;
        this.unlockThreshold = config.unlockThreshold ?? 0.7;
        this.onLivesZero = config.onLivesZero ?? null;
        this.onWonClick = config.onWonClick ?? null;
        this.fallingPowerUps = [];
        this.widePaddleUntil = 0;
        this.slowMoUntil = 0;
        this.fireballUntil = 0;
        this.winAnimPhase = 'idle';
        this.winAnimTimer = 0;
        this.fireworks = [];
        this.showTapHint = false;

        // v2.2.0: 计算动态参数
        const levelId = config.levelId;
        this.rows = calcRows(levelId);

        this.resize();

        // Load background image
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            clearTimeout(this._loadTimeout);
            this.bgImage = img;
            this.buildContourCanvas();
            this.buildBricks(levelId);
            this.resetBall();
            this.lastTs = performance.now();
            this.start();
        };
        img.onerror = () => {
            clearTimeout(this._loadTimeout);
            this.bgImage = null;
            this.buildBricks(levelId);
            this.resetBall();
            this.lastTs = performance.now();
            this.start();
        };
        img.src = new URL(config.bgImage, window.location.origin).href;

        this._loadTimeout = window.setTimeout(() => {
            if (!this.isRunning) {
                this.bgImage = null;
                this.buildBricks(config.levelId);
                this.resetBall();
                this.lastTs = performance.now();
                this.start();
            }
        }, 5000);

        window.addEventListener('resize', () => this.resize());
    }

    // ─── resize ─────────────────────────────

    private resize() {
        const canvas = this.canvasRef.current;
        if (!canvas || !this.ctx) return;

        const rect = canvas.getBoundingClientRect();
        this.W = Math.round(rect.width);
        this.H = Math.round(rect.height);
        if (this.W === 0 || this.H === 0) return;

        canvas.width = this.W;
        canvas.height = this.H;

        // v2.2.0: 计算正方形砖块尺寸（取宽高最小值的30%）
        const baseW = Math.floor((this.W - (COLS + 1) * GAP) / COLS);
        const baseH = Math.floor((this.H - (this.rows + 1) * GAP) / this.rows);
        // 取较小值，确保正方形（接近30%缩小）
        this.brickW = Math.floor(Math.min(baseW, baseH) * 0.3);
        this.brickH = this.brickW; // 正方形

        // 重新计算底部空间（挡板位置 = H - PADDLE_Y_OFFSET）
        const paddleTop = this.H - PADDLE_Y_OFFSET;
        const brickAreaBottom = (this.rows + 1) * GAP + this.rows * this.brickH;
        this.bottomMargin = paddleTop - brickAreaBottom;
        if (this.bottomMargin < 10) this.bottomMargin = 10;

        // Update brick pixel coords
        for (const b of this.bricks) {
            b.x = GAP + b.col * (this.brickW + GAP);
            b.y = GAP + b.row * (this.brickH + GAP);
            b.w = this.brickW;
            b.h = this.brickH;
        }

        // Paddle
        this.paddleY = this.H - PADDLE_Y_OFFSET;
        if (this.paddleX === 0) this.paddleX = this.W / 2;
        this.paddleW = (this.W * PADDLE_W_RATIO) / 2;
    }

    // ─── brick generation ───────────────────

    private buildBricks(levelId: number) {
        this.bricks = [];
        const rng = (seed: number) => {
            let s = seed;
            return () => {
                s = (s * 1664525 + 1013904223) & 0xffffffff;
                return (s >>> 0) / 0xffffffff;
            };
        };
        const rand = rng(levelId * 31337);

        // v2.2.0: 使用动态概率曲线
        const powerUpChance = calcPowerUpChance(levelId);
        const toughChance = calcToughChance(levelId);
        const explosiveChance = calcExplosiveChance(levelId);

        for (let row = 0; row < this.rows; row++) {
            for (let col = 0; col < COLS; col++) {
                const r = rand();
                let type: BrickType = 'standard';
                let hp = 1;
                let powerUp: PowerUpType | undefined;

                // v2.2.0: 动态概率曲线
                if (r < explosiveChance) {
                    type = 'explosive';
                } else if (r < explosiveChance + toughChance) {
                    type = 'tough';
                    hp = levelId > 8 ? 3 : 2;
                } else if (r < explosiveChance + toughChance + powerUpChance) {
                    type = 'bonus';
                    const pu: PowerUpType[] = ['multi_ball', 'wide_paddle', 'slow_motion', 'fireball'];
                    powerUp = pu[Math.floor(rand() * pu.length)];
                }

                const brick: Brick = {
                    col,
                    row,
                    x: GAP + col * (this.brickW + GAP),
                    y: GAP + row * (this.brickH + GAP),
                    w: this.brickW,
                    h: this.brickH,
                    type,
                    hp,
                    maxHp: hp,
                    revealed: false,
                    powerUp,
                    hitFlash: 0,
                };
                this.bricks.push(brick);
            }
        }

        this.totalBricks = this.bricks.length;
        this.revealedCount = 0;
    }

    // ─── Sobel contour canvas ───────────────

    private buildContourCanvas() {
        if (!this.bgImage || this.W === 0 || this.H === 0) return;

        const cc = document.createElement('canvas');
        cc.width = this.W;
        cc.height = this.H;
        const cctx = cc.getContext('2d', { willReadFrequently: true })!;

        const scale = Math.max(this.W / this.bgImage.width, this.H / this.bgImage.height);
        const iw = this.bgImage.width * scale;
        const ih = this.bgImage.height * scale;
        const ix = (this.W - iw) / 2;
        const iy = (this.H - ih) / 2;
        cctx.drawImage(this.bgImage, ix, iy, iw, ih);
        const imgData = cctx.getImageData(0, 0, this.W, this.H);

        const edges = this.sobel(imgData);

        const ec = document.createElement('canvas');
        ec.width = this.W;
        ec.height = this.H;
        const ectx = ec.getContext('2d')!;
        const edgeImg = ectx.createImageData(this.W, this.H);
        const thresh = 40;
        for (let i = 0; i < edges.length; i++) {
            const v = edges[i] > thresh ? Math.min(255, (edges[i] - thresh) * 2) : 0;
            edgeImg.data[i * 4] = 255;
            edgeImg.data[i * 4 + 1] = 255;
            edgeImg.data[i * 4 + 2] = 255;
            edgeImg.data[i * 4 + 3] = v;
        }
        ectx.putImageData(edgeImg, 0, 0);

        this.contourCanvas = ec;
    }

    private sobel(imgData: ImageData): Float32Array {
        const { width, height, data } = imgData;
        const gray = new Float32Array(width * height);
        for (let i = 0; i < gray.length; i++) {
            gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
        }
        const out = new Float32Array(width * height);
        for (let y = 1; y < height - 1; y++) {
            for (let x = 1; x < width - 1; x++) {
                const idx = (py: number, px: number) => py * width + px;
                const gx = -gray[idx(y-1,x-1)] + gray[idx(y-1,x+1)]
                          - 2*gray[idx(y,x-1)]  + 2*gray[idx(y,x+1)]
                          - gray[idx(y+1,x-1)]  + gray[idx(y+1,x+1)];
                const gy = -gray[idx(y-1,x-1)] - 2*gray[idx(y-1,x)] - gray[idx(y-1,x+1)]
                          + gray[idx(y+1,x-1)] + 2*gray[idx(y+1,x)] + gray[idx(y+1,x+1)];
                out[y * width + x] = Math.sqrt(gx*gx + gy*gy);
            }
        }
        return out;
    }

    // ─── ball ────────────────────────────────

    private resetBall() {
        const ball: Ball = {
            x: this.paddleX > 0 ? this.paddleX : this.W / 2,
            y: this.paddleY - BALL_R - 2,
            vx: 0,
            vy: 0,
            r: BALL_R,
            active: false,
            isFireball: false,
            trail: [],
        };
        this.balls = [ball];
        this.launchPending = true;
    }

    private launchBall() {
        const ball = this.balls.find(b => !b.active);
        if (!ball) return;
        ball.active = true;
        ball.x = this.paddleX;
        ball.y = this.paddleY - BALL_R - 2;
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * 0.4;
        ball.vx = Math.cos(angle) * BALL_SPEED;
        ball.vy = Math.sin(angle) * BALL_SPEED;
        ball.trail = [];
        this.launchPending = false;
    }

    // ─── main loop ───────────────────────────

    start() {
        if (this.isRunning) return;
        this.isRunning = true;
        this.rafId = requestAnimationFrame((ts) => this.loop(ts));
    }

    stop() {
        this.isRunning = false;
        cancelAnimationFrame(this.rafId);
        clearTimeout(this._loadTimeout);
    }

    private loop(ts: number) {
        if (!this.isRunning) return;
        const dt = Math.min((ts - this.lastTs) / 1000, MAX_DT);
        this.lastTs = ts;
        this.update(dt, ts);
        this.render(ts);
        this.rafId = requestAnimationFrame((t) => this.loop(t));
    }

    // ─── update ──────────────────────────────

    private update(dt: number, now: number) {
        if (this.winAnimPhase !== 'idle' && this.winAnimPhase !== 'done') {
            this.updateWinAnimation(dt, now);
            return;
        }

        const slow = now < this.slowMoUntil ? 0.5 : 1;
        const speed = dt * slow;

        for (const ball of this.balls) {
            if (!ball.active) continue;
            ball.isFireball = now < this.fireballUntil;

            ball.trail.unshift({ x: ball.x, y: ball.y });
            if (ball.trail.length > TRAIL_LEN) ball.trail.pop();

            ball.x += ball.vx * speed;
            ball.y += ball.vy * speed;

            // walls
            if (ball.x - ball.r < 0) { ball.x = ball.r; ball.vx = Math.abs(ball.vx); }
            if (ball.x + ball.r > this.W) { ball.x = this.W - ball.r; ball.vx = -Math.abs(ball.vx); }
            if (ball.y - ball.r < 0) { ball.y = ball.r; ball.vy = Math.abs(ball.vy); }

            // ball fell
            if (ball.y - ball.r > this.H) {
                ball.active = false;
                ball.trail = [];
                this.onBallLost();
                continue;
            }

            // paddle collision
            const pw = this.paddleW * (now < this.widePaddleUntil ? 1.5 : 1);
            const pl = this.paddleX - pw;
            const pr = this.paddleX + pw;
            const pt = this.paddleY - PADDLE_H / 2;
            const pb = this.paddleY + PADDLE_H / 2;

            if (ball.x > pl && ball.x < pr && ball.y + ball.r > pt && ball.y - ball.r < pb && ball.vy > 0) {
                ball.y = pt - ball.r;
                const offset = (ball.x - this.paddleX) / pw;
                const angle = -Math.PI / 2 + offset * (Math.PI / 3);
                const spd = Math.hypot(ball.vx, ball.vy);
                ball.vx = Math.cos(angle) * spd;
                ball.vy = Math.sin(angle) * spd;
                this.paddleFlash = 0.12;
            }

            this.checkBrickCollisions(ball);
        }

        // falling power-ups
        for (const pu of this.fallingPowerUps) {
            if (!pu.active) continue;
            pu.y += pu.vy * dt;
            if (now > pu.expiresAt || pu.y > this.H + 30) {
                pu.active = false;
                continue;
            }
            const pw = this.paddleW * (now < this.widePaddleUntil ? 1.5 : 1);
            if (pu.x > this.paddleX - pw && pu.x < this.paddleX + pw &&
                pu.y + 12 > this.paddleY - PADDLE_H / 2 && pu.y - 12 < this.paddleY + PADDLE_H / 2) {
                pu.active = false;
                this.activatePowerUp(pu.type, now);
            }
        }
        this.fallingPowerUps = this.fallingPowerUps.filter(p => p.active);

        // flash
        if (this.paddleFlash > 0) this.paddleFlash = Math.max(0, this.paddleFlash - dt);
        for (const b of this.bricks) {
            if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt * 8);
        }

        // reposition idle ball
        if (this.launchPending) {
            const idleBall = this.balls.find(b => !b.active);
            if (idleBall) {
                idleBall.x = this.paddleX;
                idleBall.y = this.paddleY - BALL_R - 2;
            }
        }
    }

    // ─── circle-AABB collision ───────────────

    private checkBrickCollisions(ball: Ball) {
        for (const brick of this.bricks) {
            if (brick.revealed) continue;

            const cx = Math.max(brick.x, Math.min(ball.x, brick.x + brick.w));
            const cy = Math.max(brick.y, Math.min(ball.y, brick.y + brick.h));
            const dx = ball.x - cx;
            const dy = ball.y - cy;
            const dist2 = dx * dx + dy * dy;

            if (dist2 >= ball.r * ball.r) continue;

            brick.hitFlash = 1;
            this.hitBrick(brick);

            if (!ball.isFireball) {
                const dist = Math.sqrt(dist2) || 1;
                const nx = dx / dist;
                const ny = dy / dist;

                const pen = ball.r - dist;
                ball.x += nx * pen;
                ball.y += ny * pen;

                const overlapX = Math.min(ball.x - brick.x, brick.x + brick.w - ball.x);
                const overlapY = Math.min(ball.y - brick.y, brick.y + brick.h - ball.y);

                if (overlapX < overlapY) {
                    ball.vx *= -1;
                } else {
                    ball.vy *= -1;
                }
            }

            break;
        }
    }

    private hitBrick(brick: Brick) {
        brick.hp--;
        if (brick.hp <= 0) {
            brick.revealed = true;
            this.revealedCount++;

            if (brick.powerUp) {
                this.fallingPowerUps.push({
                    type: brick.powerUp,
                    x: brick.x + brick.w / 2,
                    y: brick.y + brick.h / 2,
                    vy: POWERUP_VY,
                    active: true,
                    expiresAt: performance.now() + POWERUP_TTL,
                });
            }

            if (brick.type === 'explosive') {
                for (const nb of this.bricks) {
                    if (nb.revealed) continue;
                    if (Math.abs(nb.col - brick.col) <= 1 && Math.abs(nb.row - brick.row) <= 1 && nb !== brick) {
                        nb.revealed = true;
                        nb.hitFlash = 0.8;
                        this.revealedCount++;
                    }
                }
            }

            if (this.revealedCount / this.totalBricks >= this.unlockThreshold) {
                this.triggerWin();
            }
        }
    }

    private activatePowerUp(type: PowerUpType, now: number) {
        switch (type) {
            case 'multi_ball':
                for (let i = 0; i < 2 && this.balls.length < 4; i++) {
                    const src = this.balls.find(b => b.active);
                    if (!src) break;
                    const angle = Math.atan2(src.vy, src.vx) + (i === 0 ? 0.4 : -0.4);
                    const spd = Math.hypot(src.vx, src.vy);
                    this.balls.push({
                        x: src.x, y: src.y,
                        vx: Math.cos(angle) * spd, vy: Math.sin(angle) * spd,
                        r: BALL_R, active: true,
                        isFireball: false, trail: [],
                    });
                }
                break;
            case 'wide_paddle':
                this.widePaddleUntil = now + 8000;
                break;
            case 'slow_motion':
                this.slowMoUntil = now + 5000;
                break;
            case 'fireball':
                this.fireballUntil = now + 5000;
                for (const b of this.balls) { if (b.active) b.isFireball = true; }
                break;
        }
    }

    private onBallLost() {
        const anyActive = this.balls.some(b => b.active);
        if (anyActive) return;

        if (this.balls.length > 1) {
            this.balls = [this.balls[0]];
        }

        this.lives--;
        if (this.lives <= 0) {
            this.lives = 0;
            this.stop();
            this.onLivesZero?.();
        } else {
            this.resetBall();
        }
    }

    private triggerWin() {
        if (this.isWon) return;
        this.isWon = true;
        this.wonCallbackFired = false;
        this.winAnimPhase = 'exploding';
        this.winAnimTimer = 0;
        this.showTapHint = false;
    }

    private updateWinAnimation(dt: number, now: number) {
        this.winAnimTimer += dt;

        if (this.winAnimPhase === 'exploding') {
            if (this.winAnimTimer < 1.5 && Math.random() < 0.3) {
                this.launchFirework();
            }
            this.updateFireworks(dt);

            if (this.winAnimTimer / 1.5 >= 1) {
                this.winAnimPhase = 'revealing';
                this.winAnimTimer = 0;
                for (const b of this.bricks) {
                    if (!b.revealed) { b.revealed = true; this.revealedCount++; }
                }
            }
        } else if (this.winAnimPhase === 'revealing') {
            this.updateFireworks(dt);

            if (this.winAnimTimer >= 0.5 && !this.showTapHint) {
                this.showTapHint = true;
            }

            if (this.winAnimTimer >= 1) {
                this.winAnimPhase = 'done';
                this.fireworks = [];
            }
        }
    }

    private launchFirework() {
        const colors = ['#ff6b6b', '#ffd93d', '#6bcb77', '#4d96ff', '#ff6bd6', '#fff'];
        for (let i = 0; i < 30; i++) {
            const angle = (Math.PI * 2 * i) / 30 + Math.random() * 0.2;
            const speed = 150 + Math.random() * 200;
            this.fireworks.push({
                x: this.W / 2 + (Math.random() - 0.5) * this.W * 0.6,
                y: this.H / 3 + (Math.random() - 0.5) * this.H * 0.3,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                color: colors[Math.floor(Math.random() * colors.length)],
                alpha: 1,
                size: 3 + Math.random() * 4,
                life: 0.8 + Math.random() * 0.4,
            });
        }
    }

    private updateFireworks(dt: number) {
        for (const p of this.fireworks) {
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vy += 200 * dt;
            p.life -= dt;
            p.alpha = Math.max(0, p.life / 1.2);
        }
        this.fireworks = this.fireworks.filter(p => p.life > 0);
    }

    // ─── render ──────────────────────────────

    private render(now: number) {
        if (!this.ctx || !this.canvasRef.current) return;
        const ctx = this.ctx;
        const W = this.W, H = this.H;

        ctx.clearRect(0, 0, W, H);

        // Background
        if (this.bgImage && this.bgImage.complete) {
            const scale = Math.max(W / this.bgImage.width, H / this.bgImage.height);
            const iw = this.bgImage.width * scale;
            const ih = this.bgImage.height * scale;
            const ix = (W - iw) / 2;
            const iy = (H - ih) / 2;
            ctx.save();
            ctx.globalAlpha = 0.35;
            ctx.drawImage(this.bgImage, ix, iy, iw, ih);
            ctx.restore();
        } else {
            ctx.fillStyle = '#111';
            ctx.fillRect(0, 0, W, H);
        }

        // Sobel contour
        if (this.contourCanvas) {
            ctx.save();
            ctx.globalAlpha = 0.5;
            ctx.drawImage(this.contourCanvas, 0, 0);
            ctx.restore();
        }

        this.drawBricks(ctx, now);
        this.drawRevealed(ctx);
        this.drawFallingPowerUps(ctx);
        this.drawBalls(ctx, now);
        this.drawPaddle(ctx, now);
        this.drawHUD(ctx, W, H);
        this.drawFireworks(ctx);

        if (this.showTapHint) {
            this.tapHintAlpha = 0.6 + Math.sin(now * 0.005) * 0.4;
            ctx.save();
            ctx.fillStyle = `rgba(0,0,0,${this.tapHintAlpha * 0.5})`;
            ctx.fillRect(0, 0, W, H);
            ctx.fillStyle = `rgba(255,255,255,${this.tapHintAlpha})`;
            ctx.font = 'bold 24px -apple-system, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('TAP TO CONTINUE', W / 2, H / 2);
            ctx.restore();
        }

        if (this.launchPending && !this.isWon) {
            ctx.save();
            ctx.fillStyle = 'rgba(255,255,255,0.85)';
            ctx.font = 'bold 16px -apple-system, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('TAP TO LAUNCH', W / 2, this.paddleY + 30);
            ctx.restore();
        }
    }

    private drawFireworks(ctx: CanvasRenderingContext2D) {
        for (const p of this.fireworks) {
            ctx.save();
            ctx.globalAlpha = p.alpha;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }
    }

    // ─── draw bricks ─────────────────────────

    private drawBricks(ctx: CanvasRenderingContext2D, now: number) {
        for (const brick of this.bricks) {
            if (brick.revealed) continue;

            if (this.winAnimPhase === 'exploding') {
                const brickProgress = (brick.col + brick.row * COLS) / (COLS * this.rows);
                const animProgress = this.winAnimTimer / 1.5;
                if (animProgress > brickProgress * 1.2) continue;
            }

            const { x, y, w, h, type, hp, hitFlash } = brick;
            const st = BRICK_STYLE[type];

            ctx.save();

            if (hitFlash > 0) {
                ctx.globalAlpha = 0.7 + hitFlash * 0.3;
            } else {
                ctx.globalAlpha = 1;
            }

            const grad = ctx.createLinearGradient(x, y, x, y + h);
            grad.addColorStop(0, st.top);
            grad.addColorStop(0.35, st.mid);
            grad.addColorStop(1, st.bot);
            ctx.fillStyle = grad;

            // 圆角矩形（兼容 iOS）
            const r = Math.min(3, w * 0.15, h * 0.15);
            ctx.beginPath();
            ctx.roundRect(x, y, w, h, r);
            ctx.fill();

            // 顶边高光
            ctx.fillStyle = 'rgba(255,255,255,0.5)';
            ctx.fillRect(x + 2, y + 1, w - 4, 2);

            // 底边阴影
            ctx.fillStyle = 'rgba(0,0,0,0.15)';
            ctx.fillRect(x + 2, y + h - 3, w - 4, 2);

            // 边框
            ctx.strokeStyle = st.border;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, r);
            ctx.stroke();

            // HP pips for tough
            if (type === 'tough' && hp > 1) {
                for (let i = 0; i < hp; i++) {
                    ctx.fillStyle = 'rgba(80,130,220,0.9)';
                    ctx.fillRect(x + 3 + i * 6, y + h - 6, 4, 3);
                }
            }

            // Power-up icon
            if (brick.powerUp) {
                this.drawPowerUpIcon(ctx, brick.powerUp, x + w / 2, y + h / 2, Math.min(w, h) * 0.28);
            }

            // Explosive cracks
            if (type === 'explosive') {
                ctx.strokeStyle = 'rgba(200,60,60,0.8)';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(x + w * 0.35, y + h * 0.2);
                ctx.lineTo(x + w * 0.55, y + h * 0.5);
                ctx.lineTo(x + w * 0.7, y + h * 0.3);
                ctx.moveTo(x + w * 0.55, y + h * 0.5);
                ctx.lineTo(x + w * 0.45, y + h * 0.8);
                ctx.stroke();
            }

            ctx.restore();
        }
    }

    private drawPowerUpIcon(ctx: CanvasRenderingContext2D, type: PowerUpType, cx: number, cy: number, r: number) {
        ctx.save();
        ctx.globalAlpha = 0.9;
        switch (type) {
            case 'multi_ball':
                ctx.fillStyle = '#7ef';
                for (let i = -1; i <= 1; i++) {
                    ctx.beginPath();
                    ctx.arc(cx + i * r * 0.8, cy, r * 0.4, 0, Math.PI * 2);
                    ctx.fill();
                }
                break;
            case 'wide_paddle':
                ctx.fillStyle = '#ffd';
                ctx.fillRect(cx - r * 1.2, cy - r * 0.25, r * 2.4, r * 0.5);
                break;
            case 'slow_motion':
                ctx.strokeStyle = '#f9a';
                ctx.lineWidth = r * 0.3;
                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, Math.PI * 2);
                ctx.stroke();
                ctx.fillStyle = '#f9a';
                ctx.font = `bold ${r * 1.2}px sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('S', cx, cy);
                break;
            case 'fireball':
                ctx.fillStyle = '#f93';
                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#ff6';
                ctx.beginPath();
                ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
                ctx.fill();
                break;
        }
        ctx.restore();
    }

    // ─── draw revealed zones ─────────────────

    private drawRevealed(ctx: CanvasRenderingContext2D) {
        if (!this.bgImage || !this.bgImage.complete) return;

        const scale = Math.max(this.W / this.bgImage.width, this.H / this.bgImage.height);
        const iw = this.bgImage.width * scale;
        const ih = this.bgImage.height * scale;
        const ix = (this.W - iw) / 2;
        const iy = (this.H - ih) / 2;

        for (const brick of this.bricks) {
            if (!brick.revealed) continue;
            ctx.save();
            ctx.beginPath();
            ctx.rect(brick.x, brick.y, brick.w + GAP, brick.h + GAP);
            ctx.clip();
            ctx.drawImage(this.bgImage, ix, iy, iw, ih);
            ctx.restore();
        }
    }

    // ─── draw balls ──────────────────────────

    private drawBalls(ctx: CanvasRenderingContext2D, now: number) {
        for (const ball of this.balls) {
            if (!ball.active) continue;

            for (let i = 0; i < ball.trail.length; i++) {
                const alpha = (1 - i / ball.trail.length) * 0.35;
                const r = ball.r * (1 - i / ball.trail.length * 0.6);
                ctx.save();
                ctx.globalAlpha = alpha;
                ctx.fillStyle = ball.isFireball ? '#f83' : '#7cf';
                ctx.beginPath();
                ctx.arc(ball.trail[i].x, ball.trail[i].y, r, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }

            const grad = ctx.createRadialGradient(
                ball.x - ball.r * 0.3, ball.y - ball.r * 0.3, ball.r * 0.1,
                ball.x, ball.y, ball.r
            );
            if (ball.isFireball) {
                grad.addColorStop(0, '#fff');
                grad.addColorStop(0.4, '#f93');
                grad.addColorStop(1, '#c31');
            } else {
                grad.addColorStop(0, '#fff');
                grad.addColorStop(0.4, '#9cf');
                grad.addColorStop(1, '#36a');
            }
            ctx.beginPath();
            ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
            ctx.fillStyle = grad;
            ctx.fill();
        }

        if (this.launchPending) {
            const idle = this.balls.find(b => !b.active);
            if (idle) {
                ctx.fillStyle = '#9cf';
                ctx.beginPath();
                ctx.arc(idle.x, idle.y, idle.r, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    // ─── draw paddle ─────────────────────────

    private drawPaddle(ctx: CanvasRenderingContext2D, now: number) {
        const pw = this.paddleW * (now < this.widePaddleUntil ? 1.5 : 1);
        const px = this.paddleX - pw;
        const py = this.paddleY - PADDLE_H / 2;
        const pWidth = pw * 2;

        ctx.save();

        const grad = ctx.createLinearGradient(px, py, px, py + PADDLE_H);
        if (this.paddleFlash > 0) {
            grad.addColorStop(0, '#fff');
            grad.addColorStop(1, '#aef');
        } else if (now < this.widePaddleUntil) {
            grad.addColorStop(0, '#ffd');
            grad.addColorStop(1, '#c8a');
        } else {
            grad.addColorStop(0, '#9cf');
            grad.addColorStop(1, '#36a');
        }

        const radius = PADDLE_H / 2;
        ctx.beginPath();
        ctx.moveTo(px + radius, py);
        ctx.lineTo(px + pWidth - radius, py);
        ctx.arc(px + pWidth - radius, py + radius, radius, -Math.PI / 2, Math.PI / 2);
        ctx.lineTo(px + radius, py + PADDLE_H);
        ctx.arc(px + radius, py + radius, radius, Math.PI / 2, -Math.PI / 2);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.fillStyle = 'rgba(255,255,255,0.3)';
        ctx.fillRect(px + radius, py + 1, pWidth - radius * 2, 3);

        ctx.restore();
    }

    // ─── draw falling power-ups ──────────────

    private drawFallingPowerUps(ctx: CanvasRenderingContext2D) {
        for (const pu of this.fallingPowerUps) {
            if (!pu.active) continue;
            const r = 13;
            ctx.save();
            ctx.shadowColor = '#7ef';
            ctx.shadowBlur = 8;
            ctx.fillStyle = 'rgba(30,40,60,0.85)';
            ctx.beginPath();
            ctx.arc(pu.x, pu.y, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            this.drawPowerUpIcon(ctx, pu.type, pu.x, pu.y, r * 0.6);
        }
    }

    // ─── HUD ─────────────────────────────────

    private drawHUD(ctx: CanvasRenderingContext2D, W: number, H: number) {
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(W - 170, 6, 162, 72);
        ctx.fillStyle = '#fff';
        ctx.font = '11px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`Bricks: ${this.bricks.length}`, W - 162, 22);
        ctx.fillText(`Rows: ${this.rows} Cols: ${COLS}`, W - 162, 36);
        ctx.fillText(`Size: ${this.brickW}x${this.brickH}`, W - 162, 50);
        ctx.fillText(`Margin: ${Math.round(this.bottomMargin)}px`, W - 162, 64);
        ctx.restore();
    }

    // ─── input ───────────────────────────────

    handleTouch(x: number) {
        if (this.isWon && this.showTapHint) return;

        const pw = this.paddleW * (performance.now() < this.widePaddleUntil ? 1.5 : 1);
        this.paddleX = Math.max(pw, Math.min(this.W - pw, x));
    }

    handleTap() {
        if (this.showTapHint && this.winAnimPhase !== 'idle' && !this.wonCallbackFired) {
            console.log('[PinballEngine] Calling onWonClick!');
            this.wonCallbackFired = true;
            this.onWonClick?.();
            return;
        }
        if (this.launchPending && !this.isWon) {
            this.launchBall();
        }
    }
}
