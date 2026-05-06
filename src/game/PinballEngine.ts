/**
 * PinballEngine.ts — v2.0.0
 *
 * 完整重写（v2.0.0）：
 * 1. 标准 Breakout 架构：10列×15行 = 150砖块，全屏覆盖
 * 2. 精确圆-矩形碰撞检测（最近点算法）
 * 3. 完整生命系统（3条命，心形UI）
 * 4. 3D砖块外观（渐变+高光+阴影）
 * 5. 砖块间有1px间隙，连续消除时背景图渐进揭示
 * 6. Sobel轮廓叠加层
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
    x: number;   // pixel left edge (with gap)
    y: number;   // pixel top edge (with gap)
    w: number;   // pixel width
    h: number;   // pixel height
    type: BrickType;
    hp: number;
    maxHp: number;
    revealed: boolean;
    powerUp?: PowerUpType;
    // hit flash
    hitFlash: number;  // 0..1, decrement each frame
}

interface Ball {
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
    active: boolean;
    isFireball: boolean;
    // trail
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

// ─────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────

const COLS = 10;
const ROWS = 15;
const GAP = 2;            // px gap between bricks
const BALL_R = 9;
const BALL_SPEED = 360;   // px/s
const PADDLE_H = 14;
const PADDLE_W_RATIO = 0.26;
const MAX_DT = 1 / 30;
const TRAIL_LEN = 10;
const POWERUP_VY = 140;  // px/s falling speed
const POWERUP_TTL = 9000;

// 砖块配色：每种类型有 top/mid/bottom 三色渐变（3D感）
const BRICK_STYLE: Record<BrickType, { top: string; mid: string; bot: string; border: string; text: string }> = {
    standard: { top: '#3a3a3a', mid: '#1e1e1e', bot: '#0a0a0a', border: '#555', text: '#aaa' },
    tough:    { top: '#2a3a5a', mid: '#1a2a4a', bot: '#0a1a2a', border: '#4a7abf', text: '#8ab' },
    explosive:{ top: '#5a2a2a', mid: '#3a1a1a', bot: '#1a0a0a', border: '#bf4a4a', text: '#f88' },
    bonus:    { top: '#4a3a1a', mid: '#2a2010', bot: '#1a1005', border: '#c8920a', text: '#ffd' },
};

// ─────────────────────────────────────────────
// PinballEngine
// ─────────────────────────────────────────────

export class PinballEngine {
    private canvasRef: RefObject<HTMLCanvasElement | null>;
    private ctx: CanvasRenderingContext2D | null = null;

    private bgImage: HTMLImageElement | null = null;
    private contourCanvas: HTMLCanvasElement | null = null;   // Sobel white contour

    private isRunning = false;
    private rafId = 0;
    private lastTs = 0;
    private _loadTimeout = 0;

    private W = 0;  // canvas width
    private H = 0;  // canvas height
    private brickW = 0;
    private brickH = 0;

    bricks: Brick[] = [];
    private balls: Ball[] = [];
    private fallingPowerUps: FallingPowerUp[] = [];

    private paddleX = 0;     // center
    private paddleW = 0;     // half-width stored separately
    private paddleY = 0;
    private paddleFlash = 0;

    // power-up timers
    private widePaddleUntil = 0;
    private slowMoUntil = 0;
    private fireballUntil = 0;

    lives = 3;
    private unlockThreshold = 0.7;
    private revealedCount = 0;
    private totalBricks = 0;
    get revealPercent() { return this.totalBricks > 0 ? this.revealedCount / this.totalBricks : 0; }

    private isWon = false;
    private launchPending = true;   // next tap launches ball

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
        this.lives = 3;
        this.isWon = false;
        this.launchPending = true;
        this.revealedCount = 0;
        this.unlockThreshold = config.unlockThreshold ?? 0.7;
        this.onLivesZero = config.onLivesZero ?? null;
        this.onWonClick = config.onWonClick ?? null;
        this.fallingPowerUps = [];
        this.widePaddleUntil = 0;
        this.slowMoUntil = 0;
        this.fireballUntil = 0;

        this.resize();

        // Load background image
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            clearTimeout(this._loadTimeout);
            this.bgImage = img;
            this.buildContourCanvas();
            this.buildBricks(config.levelId);
            this.resetBall();
            this.lastTs = performance.now();
            this.start();
        };
        img.onerror = () => {
            clearTimeout(this._loadTimeout);
            this.bgImage = null;
            this.buildBricks(config.levelId);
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

        this.brickW = Math.floor((this.W - (COLS + 1) * GAP) / COLS);
        this.brickH = Math.floor((this.H - (ROWS + 1) * GAP) / ROWS);

        // Update brick pixel coords
        for (const b of this.bricks) {
            b.x = GAP + b.col * (this.brickW + GAP);
            b.y = GAP + b.row * (this.brickH + GAP);
            b.w = this.brickW;
            b.h = this.brickH;
        }

        // Paddle
        this.paddleY = this.H - 50;
        if (this.paddleX === 0) this.paddleX = this.W / 2;
        this.paddleW = (this.W * PADDLE_W_RATIO) / 2;
    }

    // ─── brick generation ───────────────────

    private buildBricks(levelId: number) {
        this.bricks = [];
        let id = 0;
        // Use seeded pseudo-random for deterministic layout
        const rng = (seed: number) => {
            let s = seed;
            return () => {
                s = (s * 1664525 + 1013904223) & 0xffffffff;
                return (s >>> 0) / 0xffffffff;
            };
        };
        const rand = rng(levelId * 31337);

        const totalBricksInGrid = COLS * ROWS;
        let count = 0;

        for (let row = 0; row < ROWS; row++) {
            for (let col = 0; col < COLS; col++) {
                const r = rand();
                let type: BrickType = 'standard';
                let hp = 1;
                let powerUp: PowerUpType | undefined;

                // Difficulty curve by level
                const difficulty = Math.min(levelId / 10, 1);
                if (levelId > 5 && r < 0.06 * difficulty + 0.02) {
                    type = 'explosive';
                } else if (levelId > 3 && r < 0.12 * difficulty + 0.05) {
                    type = 'tough';
                    hp = levelId > 8 ? 3 : 2;
                } else if (r < 0.07) {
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
                count++;
            }
        }

        this.totalBricks = count;
        this.revealedCount = 0;
    }

    // ─── Sobel contour canvas ───────────────

    private buildContourCanvas() {
        if (!this.bgImage || this.W === 0 || this.H === 0) return;

        const cc = document.createElement('canvas');
        cc.width = this.W;
        cc.height = this.H;
        const cctx = cc.getContext('2d', { willReadFrequently: true })!;

        // Draw bg image to get pixel data
        const scale = Math.max(this.W / this.bgImage.width, this.H / this.bgImage.height);
        const iw = this.bgImage.width * scale;
        const ih = this.bgImage.height * scale;
        const ix = (this.W - iw) / 2;
        const iy = (this.H - ih) / 2;
        cctx.drawImage(this.bgImage, ix, iy, iw, ih);
        const imgData = cctx.getImageData(0, 0, this.W, this.H);

        // Sobel
        const edges = this.sobel(imgData);

        // Draw contour on transparent canvas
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
        if (this.isWon) return;

        const slow = now < this.slowMoUntil ? 0.5 : 1;
        const speed = dt * slow;

        for (const ball of this.balls) {
            if (!ball.active) continue;
            ball.isFireball = now < this.fireballUntil;

            // update trail
            ball.trail.unshift({ x: ball.x, y: ball.y });
            if (ball.trail.length > TRAIL_LEN) ball.trail.pop();

            ball.x += ball.vx * speed;
            ball.y += ball.vy * speed;

            // walls
            if (ball.x - ball.r < 0) { ball.x = ball.r; ball.vx = Math.abs(ball.vx); }
            if (ball.x + ball.r > this.W) { ball.x = this.W - ball.r; ball.vx = -Math.abs(ball.vx); }
            if (ball.y - ball.r < 0) { ball.y = ball.r; ball.vy = Math.abs(ball.vy); }

            // ball fell below paddle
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
                // angle based on where ball hit paddle
                const offset = (ball.x - this.paddleX) / pw;
                const angle = -Math.PI / 2 + offset * (Math.PI / 3);
                const spd = Math.hypot(ball.vx, ball.vy);
                ball.vx = Math.cos(angle) * spd;
                ball.vy = Math.sin(angle) * spd;
                this.paddleFlash = 0.12;
            }

            // brick collisions
            this.checkBrickCollisions(ball);
        }

        // update falling power-ups
        for (const pu of this.fallingPowerUps) {
            if (!pu.active) continue;
            pu.y += pu.vy * dt;
            if (now > pu.expiresAt || pu.y > this.H + 30) {
                pu.active = false;
                continue;
            }
            // pickup
            const pw = this.paddleW * (now < this.widePaddleUntil ? 1.5 : 1);
            if (pu.x > this.paddleX - pw && pu.x < this.paddleX + pw &&
                pu.y + 12 > this.paddleY - PADDLE_H / 2 && pu.y - 12 < this.paddleY + PADDLE_H / 2) {
                pu.active = false;
                this.activatePowerUp(pu.type, now);
            }
        }
        this.fallingPowerUps = this.fallingPowerUps.filter(p => p.active);

        // update flash
        if (this.paddleFlash > 0) this.paddleFlash = Math.max(0, this.paddleFlash - dt);
        for (const b of this.bricks) {
            if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt * 8);
        }

        // reposition idle ball on paddle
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

            // AABB closest-point algorithm
            const cx = Math.max(brick.x, Math.min(ball.x, brick.x + brick.w));
            const cy = Math.max(brick.y, Math.min(ball.y, brick.y + brick.h));
            const dx = ball.x - cx;
            const dy = ball.y - cy;
            const dist2 = dx * dx + dy * dy;

            if (dist2 >= ball.r * ball.r) continue;

            // Hit!
            brick.hitFlash = 1;
            this.hitBrick(brick);

            // Reflect (fireball passes through)
            if (!ball.isFireball) {
                const dist = Math.sqrt(dist2) || 1;
                const nx = dx / dist;
                const ny = dy / dist;

                // Penetration push-out
                const pen = ball.r - dist;
                ball.x += nx * pen;
                ball.y += ny * pen;

                // Which axis to reflect?
                const overlapX = Math.min(ball.x - brick.x, brick.x + brick.w - ball.x);
                const overlapY = Math.min(ball.y - brick.y, brick.y + brick.h - ball.y);

                if (overlapX < overlapY) {
                    ball.vx *= -1;
                } else {
                    ball.vy *= -1;
                }
            }

            break; // one brick per frame
        }
    }

    private hitBrick(brick: Brick) {
        brick.hp--;
        if (brick.hp <= 0) {
            brick.revealed = true;
            this.revealedCount++;

            // spawn power-up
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

            // explosive: destroy neighbors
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

            // win check
            if (this.revealedCount / this.totalBricks >= this.unlockThreshold) {
                this.triggerWin();
            }
        }
    }

    private activatePowerUp(type: PowerUpType, now: number) {
        switch (type) {
            case 'multi_ball':
                // Add 2 extra balls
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
        if (anyActive) return;  // still have balls flying

        // All balls gone
        if (this.balls.length > 1) {
            // trim extra balls back to 1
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
        this.isWon = true;
        // Reveal all remaining bricks
        for (const b of this.bricks) {
            if (!b.revealed) { b.revealed = true; this.revealedCount++; }
        }
    }

    // ─── render ──────────────────────────────

    private render(now: number) {
        if (!this.ctx || !this.canvasRef.current) return;
        const ctx = this.ctx;
        const W = this.W, H = this.H;

        ctx.clearRect(0, 0, W, H);

        // 1. Background image (dark, 40% opacity — always hinted)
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

        // 2. Sobel contour overlay
        if (this.contourCanvas) {
            ctx.save();
            ctx.globalAlpha = 0.5;
            ctx.drawImage(this.contourCanvas, 0, 0);
            ctx.restore();
        }

        // 3. Draw bricks
        this.drawBricks(ctx, now);

        // 4. Draw revealed zones (full-opacity bg)
        this.drawRevealed(ctx);

        // 5. Falling power-ups
        this.drawFallingPowerUps(ctx, now);

        // 6. Balls
        this.drawBalls(ctx, now);

        // 7. Paddle
        this.drawPaddle(ctx, now);

        // 8. HUD: level %
        this.drawHUD(ctx, W, H);

        // 9. Won overlay
        if (this.isWon) {
            ctx.save();
            ctx.fillStyle = 'rgba(0,0,0,0.55)';
            ctx.fillRect(0, 0, W, H);
            ctx.fillStyle = '#fff';
            ctx.font = 'bold 28px -apple-system, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('TAP TO CONTINUE', W / 2, H / 2);
            ctx.restore();
        }

        // 10. Launch hint
        if (this.launchPending && !this.isWon) {
            ctx.save();
            ctx.fillStyle = 'rgba(255,255,255,0.85)';
            ctx.font = 'bold 16px -apple-system, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('TAP TO LAUNCH', W / 2, this.paddleY + 30);
            ctx.restore();
        }
    }

    // ─── draw bricks ─────────────────────────

    private drawBricks(ctx: CanvasRenderingContext2D, now: number) {
        for (const brick of this.bricks) {
            if (brick.revealed) continue;

            const { x, y, w, h, type, hp, maxHp, hitFlash } = brick;
            const st = BRICK_STYLE[type];

            ctx.save();

            // Hit flash effect (lighten briefly)
            if (hitFlash > 0) {
                ctx.globalAlpha = 0.7 + hitFlash * 0.3;
            }

            // 3D gradient: top light → mid → bottom dark
            const grad = ctx.createLinearGradient(x, y, x, y + h);
            grad.addColorStop(0, st.top);
            grad.addColorStop(0.4, st.mid);
            grad.addColorStop(1, st.bot);
            ctx.fillStyle = grad;
            ctx.fillRect(x, y, w, h);

            // Top bevel (highlight)
            ctx.fillStyle = 'rgba(255,255,255,0.18)';
            ctx.fillRect(x, y, w, 3);

            // Left bevel
            ctx.fillStyle = 'rgba(255,255,255,0.08)';
            ctx.fillRect(x, y, 3, h);

            // Bottom bevel (shadow)
            ctx.fillStyle = 'rgba(0,0,0,0.4)';
            ctx.fillRect(x, y + h - 3, w, 3);

            // Right bevel
            ctx.fillStyle = 'rgba(0,0,0,0.2)';
            ctx.fillRect(x + w - 3, y, 3, h);

            // Border
            ctx.strokeStyle = st.border;
            ctx.lineWidth = 1;
            ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

            // HP pips for tough bricks
            if (type === 'tough' && hp > 1) {
                for (let i = 0; i < hp; i++) {
                    ctx.fillStyle = '#6af';
                    ctx.fillRect(x + 4 + i * 7, y + h - 6, 5, 4);
                }
            }

            // Power-up icon
            if (brick.powerUp) {
                this.drawPowerUpIcon(ctx, brick.powerUp, x + w / 2, y + h / 2, Math.min(w, h) * 0.28);
            }

            // Explosive cracks
            if (type === 'explosive') {
                ctx.strokeStyle = '#ff6655';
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
                // Three dots
                ctx.fillStyle = '#7ef';
                for (let i = -1; i <= 1; i++) {
                    ctx.beginPath();
                    ctx.arc(cx + i * r * 0.8, cy, r * 0.4, 0, Math.PI * 2);
                    ctx.fill();
                }
                break;
            case 'wide_paddle':
                // Horizontal bar
                ctx.fillStyle = '#ffd';
                ctx.fillRect(cx - r * 1.2, cy - r * 0.25, r * 2.4, r * 0.5);
                break;
            case 'slow_motion':
                // Hourglass outline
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
                // Orange circle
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

            // Trail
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

            // Ball body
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

        // Idle ball on paddle (waiting to launch)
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

        // Paddle gradient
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

        // Rounded rect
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

        // Paddle highlight
        ctx.fillStyle = 'rgba(255,255,255,0.3)';
        ctx.fillRect(px + radius, py + 1, pWidth - radius * 2, 3);

        ctx.restore();
    }

    // ─── draw falling power-ups ──────────────

    private drawFallingPowerUps(ctx: CanvasRenderingContext2D, now: number) {
        for (const pu of this.fallingPowerUps) {
            if (!pu.active) continue;
            const r = 13;
            // Background circle
            ctx.save();
            ctx.shadowColor = '#7ef';
            ctx.shadowBlur = 8;
            ctx.fillStyle = 'rgba(30,40,60,0.85)';
            ctx.beginPath();
            ctx.arc(pu.x, pu.y, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            // Icon
            this.drawPowerUpIcon(ctx, pu.type, pu.x, pu.y, r * 0.6);
        }
    }

    // ─── HUD ─────────────────────────────────

    private drawHUD(ctx: CanvasRenderingContext2D, W: number, H: number) {
        // Debug info (top-right)
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(W - 170, 6, 162, 72);
        ctx.fillStyle = '#fff';
        ctx.font = '11px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`Bricks: ${this.bricks.length}`, W - 162, 22);
        ctx.fillText(`Revealed: ${this.revealedCount}/${this.totalBricks}`, W - 162, 36);
        ctx.fillText(`Canvas: ${this.W}x${this.H}`, W - 162, 50);
        ctx.fillText(`Running: ${this.isRunning}`, W - 162, 64);
        ctx.restore();
    }

    // ─── input ───────────────────────────────

    handleTouch(x: number) {
        const pw = this.paddleW * (performance.now() < this.widePaddleUntil ? 1.5 : 1);
        this.paddleX = Math.max(pw, Math.min(this.W - pw, x));
    }

    handleTap() {
        if (this.isWon) {
            this.onWonClick?.();
            return;
        }
        if (this.launchPending) {
            this.launchBall();
        }
    }
}
