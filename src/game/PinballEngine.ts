/**
 * PinballEngine.ts — v2.0.0
 * Pinball Reveal Mode Engine — Complete Rewrite
 * 2026-05-03
 *
 * Design goals:
 * 1. No per-frame Math.random() for brick colors (use deterministic color)
 * 2. Canvas sized correctly before brick generation
 * 3. No emoji on iOS canvas (pure shapes only)
 * 4. Reliable ball loss detection (launch flag approach)
 * 5. Clean clip path for revealed background
 */

import type { RefObject } from 'react';
import { audioManager } from './AudioManager';

// ─────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────

const BALL_RADIUS = 8;
const PADDLE_HEIGHT = 14;
const GRID_COLS = 12;
const GRID_ROWS = 16;
const BRICK_AREA_RATIO = 0.62; // top 62% of canvas is brick area
const MAX_BALLS = 5;
const TRAIL_LEN = 10;
const POWERUP_DURATION = 7000; // ms
const HAPTIC_MIN_INTERVAL = 100; // ms

// Brick color palette (deterministic, no per-frame random)
const BRICK_PALETTE: Record<string, string> = {
    standard:     '#1e293b',
    tough:        '#1e3a5f',
    spirit_guard: '#7c2d12',
    explosive:    '#7f1d1d',
    bonus:        '#78350f',
    shield:       '#374151',
};

const BRICK_BORDER: Record<string, string> = {
    standard:     '#334155',
    tough:        '#2563eb',
    spirit_guard: '#ea580c',
    explosive:    '#ef4444',
    bonus:        '#f59e0b',
    shield:       '#6b7280',
};

// ─────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────

export type BrickType = 'standard' | 'tough' | 'spirit_guard' | 'explosive' | 'bonus' | 'shield';
export type PowerUpType = 'wide_paddle' | 'multi_ball' | 'slow_motion' | 'fireball';

export interface Brick {
    id: number;
    col: number;
    row: number;
    type: BrickType;
    hp: number;
    maxHp: number;
    revealed: boolean;
    // Pre-computed pixel coords
    px: number;
    py: number;
    pw: number;
    ph: number;
    // Deterministic color (set once at generation)
    color: string;
    border: string;
}

interface Ball {
    x: number;
    y: number;
    vx: number;
    vy: number;
    active: boolean;
    isFireball: boolean;
    trail: number[]; // flat [x0,y0,x1,y1,...] max TRAIL_LEN*2
}

interface PowerUp {
    type: PowerUpType;
    expiresAt: number;
}

interface FallingPowerUp {
    type: PowerUpType;
    x: number;
    y: number;
}

export interface PinballConfig {
    bgImage: string;
    levelId: number;
    initialBalls?: number;
    baseSpeed?: number;
    unlockThreshold?: number;
    onWon?: () => void;
    onLost?: () => void;
}

// ─────────────────────────────────────────────────────────────
// ENGINE
// ─────────────────────────────────────────────────────────────

export class PinballEngine {
    private canvasRef: RefObject<HTMLCanvasElement | null>;
    private ctx: CanvasRenderingContext2D | null = null;
    private bgImage: HTMLImageElement | null = null;

    // Canvas dimensions (set on init, before anything else)
    private W = 390;
    private H = 844;

    // Grid dimensions
    private brickW = 0;
    private brickH = 0;
    private brickAreaH = 0; // H * BRICK_AREA_RATIO

    // Game objects
    public bricks: Brick[] = [];
    private balls: Ball[] = [];
    private activePowerUps: PowerUp[] = [];
    private fallingPowerUps: FallingPowerUp[] = [];

    // Paddle
    private paddleX = 0;
    private paddleY = 0;
    private paddleW = 0;
    private paddleBaseW = 0;
    private targetPaddleX: number | null = null;

    // State
    public isWon = false;
    public isLost = false;
    public timeElapsed = 0;
    public ballsRemaining = 3;
    private _revealedCount = 0;
    private _totalBricks = 0;
    private _launchPending = true; // ball waiting for tap
    private _won = false;

    // Config
    private baseSpeed = 420;
    private unlockThreshold = 0.70;
    private initialBalls = 3;
    private onWon: (() => void) | null = null;
    private onLost: (() => void) | null = null;

    // Loop
    private isRunning = false;
    private animId = 0;
    private lastT = 0;
    private _boundLoop: (t: number) => void;

    // Haptic throttle
    private _lastHapticT = 0;

    // Pre-computed blurred background
    private blurBg: HTMLCanvasElement | null = null;

    constructor(canvasRef: RefObject<HTMLCanvasElement | null>) {
        this.canvasRef = canvasRef;
        this._boundLoop = this._loop.bind(this);
    }

    // ── PUBLIC: init ──────────────────────────────────────────

    init(config: PinballConfig) {
        const canvas = this.canvasRef.current;
        if (!canvas) return;

        // 1. Size the canvas correctly FIRST
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
            canvas.width = Math.floor(rect.width * window.devicePixelRatio);
            canvas.height = Math.floor(rect.height * window.devicePixelRatio);
        } else {
            canvas.width = 390;
            canvas.height = 844;
        }

        this.W = canvas.width;
        this.H = canvas.height;

        this.ctx = canvas.getContext('2d');
        if (!this.ctx) return;

        // 2. Stop any previous run
        this.stop();

        // 3. Reset state
        this.bricks = [];
        this.balls = [];
        this.activePowerUps = [];
        this.fallingPowerUps = [];
        this.isWon = false;
        this.isLost = false;
        this._won = false;
        this.timeElapsed = 0;
        this._revealedCount = 0;
        this._totalBricks = 0;
        this._launchPending = true;

        // 4. Config
        this.baseSpeed = config.baseSpeed ?? 420;
        this.unlockThreshold = config.unlockThreshold ?? 0.70;
        this.initialBalls = config.initialBalls ?? 3;
        this.ballsRemaining = this.initialBalls;
        this.onWon = config.onWon ?? null;
        this.onLost = config.onLost ?? null;

        // 5. Layout
        this.brickAreaH = Math.floor(this.H * BRICK_AREA_RATIO);
        this.brickW = this.W / GRID_COLS;
        this.brickH = this.brickAreaH / GRID_ROWS;

        // 6. Paddle
        this.paddleBaseW = this.W * 0.24;
        this.paddleW = this.paddleBaseW;
        this.paddleX = this.W / 2;
        this.paddleY = this.H - Math.floor(this.H * 0.10);

        // 7. Generate bricks
        this._generateBricks(config.levelId);

        // 8. Spawn initial ball on paddle (waiting for launch)
        this._spawnBall(false);

        // 9. Input
        canvas.addEventListener('pointermove', this._onPointerMove, { passive: true });
        canvas.addEventListener('pointerdown', this._onPointerDown);

        // 10. Load background then start
        this.bgImage = new Image();
        this.bgImage.crossOrigin = 'anonymous';
        this.bgImage.onload = () => {
            this._buildBlurBg();
            this._render();
        };
        this.bgImage.onerror = () => {
            this._render();
        };
        this.bgImage.src = config.bgImage;

        // 11. Start game loop
        this.lastT = performance.now();
        this._render();
        this.isRunning = true;
        requestAnimationFrame(this._boundLoop);
    }

    stop() {
        this.isRunning = false;
        cancelAnimationFrame(this.animId);

        const canvas = this.canvasRef.current;
        if (canvas) {
            canvas.removeEventListener('pointermove', this._onPointerMove);
            canvas.removeEventListener('pointerdown', this._onPointerDown);
        }
    }

    // ── BACKGROUND ────────────────────────────────────────────

    private _buildBlurBg() {
        if (!this.bgImage) return;
        const W = this.W, H = this.H;

        // Downscale to 1/4, then draw upscaled for blur effect
        const small = document.createElement('canvas');
        small.width = Math.floor(W / 4);
        small.height = Math.floor(H / 4);
        const sc = small.getContext('2d')!;
        sc.drawImage(this.bgImage, 0, 0, small.width, small.height);

        const out = document.createElement('canvas');
        out.width = W;
        out.height = H;
        const oc = out.getContext('2d')!;

        // Draw bg letterboxed
        const scale = Math.min(W / this.bgImage.width, H / this.bgImage.height);
        const iw = this.bgImage.width * scale;
        const ih = this.bgImage.height * scale;
        const ox = (W - iw) / 2;
        const oy = (H - ih) / 2;
        oc.drawImage(this.bgImage, ox, oy, iw, ih);

        // Darken overlay
        oc.fillStyle = 'rgba(0,0,0,0.70)';
        oc.fillRect(0, 0, W, H);

        this.blurBg = out;
    }

    // ── BRICK GENERATION ──────────────────────────────────────

    private _generateBricks(levelId: number) {
        const isAdv = levelId >= 8;
        const isExp = levelId >= 16;

        // Per-brick type probability (cumulative)
        const p_spirit = isExp ? 0.10 : (isAdv ? 0.07 : 0.04);
        const p_expl   = p_spirit + (isAdv ? 0.07 : 0.04);
        const p_bonus  = p_expl   + (isExp ? 0.04 : 0.07);
        const p_tough  = p_bonus  + (isAdv ? 0.15 : 0.05);
        // rest = standard

        let id = 0;
        for (let row = 0; row < GRID_ROWS; row++) {
            for (let col = 0; col < GRID_COLS; col++) {
                // Use a stable pseudo-random per cell (not per-frame)
                const seed = (levelId * 31 + row * 97 + col * 17) & 0xffff;
                const rand = (seed % 1000) / 1000;

                let type: BrickType = 'standard';
                let hp = 1;

                if (rand < p_spirit) {
                    type = 'spirit_guard';
                } else if (rand < p_expl) {
                    type = 'explosive';
                } else if (rand < p_bonus) {
                    type = 'bonus';
                } else if (rand < p_tough) {
                    type = 'tough';
                    hp = isExp ? 3 : 2;
                }

                const px = col * this.brickW;
                const py = row * this.brickH;

                this.bricks.push({
                    id: id++,
                    col,
                    row,
                    type,
                    hp,
                    maxHp: hp,
                    revealed: false,
                    px,
                    py,
                    pw: this.brickW,
                    ph: this.brickH,
                    color: BRICK_PALETTE[type] ?? '#1e293b',
                    border: BRICK_BORDER[type] ?? '#334155',
                });
                this._totalBricks++;
            }
        }
    }

    // ── BALL MANAGEMENT ───────────────────────────────────────

    private _spawnBall(active: boolean) {
        const vx = active ? ((Math.random() - 0.5) * 0.6 * this.baseSpeed) : 0;
        const vy = active ? -this.baseSpeed : 0;
        this.balls.push({
            x: this.paddleX,
            y: this.paddleY - BALL_RADIUS - PADDLE_HEIGHT / 2,
            vx,
            vy,
            active,
            isFireball: false,
            trail: [],
        });
    }

    // ── INPUT ─────────────────────────────────────────────────

    private _onPointerMove = (e: PointerEvent) => {
        const canvas = this.canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        this.targetPaddleX = (e.clientX - rect.left) * scaleX;
    };

    private _onPointerDown = () => {
        // Launch pending ball
        for (const ball of this.balls) {
            if (!ball.active) {
                ball.active = true;
                const angle = -Math.PI / 2 + (Math.random() - 0.5) * 0.5;
                const spd = this._getSpeed();
                ball.vx = Math.cos(angle) * spd;
                ball.vy = Math.sin(angle) * spd;
                this._launchPending = false;
                this._haptic('light');
            }
        }

        // Collect falling power-ups near paddle
        for (let i = this.fallingPowerUps.length - 1; i >= 0; i--) {
            const fp = this.fallingPowerUps[i];
            const halfPW = this.paddleW / 2;
            if (
                fp.x >= this.paddleX - halfPW - 20 &&
                fp.x <= this.paddleX + halfPW + 20 &&
                fp.y >= this.paddleY - 40 &&
                fp.y <= this.paddleY + 20
            ) {
                this._applyPowerUp(fp.type);
                this.fallingPowerUps.splice(i, 1);
            }
        }
    };

    // ── POWER-UPS ─────────────────────────────────────────────

    private _getSpeed(): number {
        let factor = 1;
        for (const p of this.activePowerUps) {
            if (p.type === 'slow_motion') factor *= 0.6;
        }
        return this.baseSpeed * factor;
    }

    private _applyPowerUp(type: PowerUpType) {
        const now = performance.now();
        const exists = this.activePowerUps.some(p => p.type === type);
        if (exists) return;

        switch (type) {
            case 'wide_paddle':
                this.paddleW = this.paddleBaseW * 1.5;
                this.activePowerUps.push({ type, expiresAt: now + POWERUP_DURATION });
                break;
            case 'slow_motion':
                this.activePowerUps.push({ type, expiresAt: now + 5000 });
                break;
            case 'multi_ball': {
                const active = this.balls.filter(b => b.active);
                if (active.length < MAX_BALLS) {
                    for (let i = 0; i < Math.min(2, MAX_BALLS - active.length); i++) {
                        const spd = this._getSpeed();
                        const ang = Math.random() * Math.PI - Math.PI;
                        this.balls.push({
                            x: this.W / 2,
                            y: this.H / 2,
                            vx: Math.cos(ang) * spd,
                            vy: Math.sin(ang) * spd,
                            active: true,
                            isFireball: false,
                            trail: [],
                        });
                    }
                }
                break;
            }
            case 'fireball':
                for (const ball of this.balls) {
                    if (ball.active) ball.isFireball = true;
                }
                this.activePowerUps.push({ type, expiresAt: now + 5000 });
                break;
        }
    }

    private _tickPowerUps() {
        const now = performance.now();
        for (let i = this.activePowerUps.length - 1; i >= 0; i--) {
            const p = this.activePowerUps[i];
            if (now >= p.expiresAt) {
                if (p.type === 'wide_paddle') this.paddleW = this.paddleBaseW;
                if (p.type === 'fireball') {
                    for (const ball of this.balls) ball.isFireball = false;
                }
                this.activePowerUps.splice(i, 1);
            }
        }
    }

    // ── BRICK HIT ─────────────────────────────────────────────

    private _hitBrick(b: Brick) {
        b.hp--;
        if (b.hp > 0) return;

        b.revealed = true;
        this._revealedCount++;

        // Special effects
        if (b.type === 'explosive') {
            // Destroy neighbors
            for (const nb of this.bricks) {
                if (!nb.revealed && Math.abs(nb.col - b.col) <= 1 && Math.abs(nb.row - b.row) <= 1 && nb !== b) {
                    nb.revealed = true;
                    this._revealedCount++;
                }
            }
            this._haptic('heavy');
        } else if (b.type === 'bonus') {
            // Drop random power-up
            const types: PowerUpType[] = ['wide_paddle', 'multi_ball', 'slow_motion', 'fireball'];
            this.fallingPowerUps.push({
                type: types[Math.floor(Math.random() * types.length)],
                x: b.px + b.pw / 2,
                y: b.py + b.ph,
            });
        }

        // Win check
        if (!this._won && this._revealedCount / this._totalBricks >= this.unlockThreshold) {
            this._won = true;
            this._doWin();
        }
    }

    private _doWin() {
        if (this.isWon) return;
        this.isWon = true;
        // Reveal all bricks for visual clarity
        for (const b of this.bricks) b.revealed = true;
        this._revealedCount = this._totalBricks;
        this.stop();
        try { audioManager.playVictorySFX(); } catch {}
        setTimeout(() => { if (this.onWon) this.onWon(); }, 800);
    }

    private _doLose() {
        if (this.isLost) return;
        this.isLost = true;
        this.stop();
        try { audioManager.triggerHaptic(); } catch {}
        if (this.onLost) this.onLost();
    }

    // ── HAPTIC ────────────────────────────────────────────────

    private _haptic(type: 'light' | 'medium' | 'heavy') {
        const now = performance.now();
        if (now - this._lastHapticT < HAPTIC_MIN_INTERVAL) return;
        this._lastHapticT = now;
        try {
            if (type === 'light') audioManager.triggerLightHaptic?.();
            else audioManager.triggerHaptic?.();
        } catch {}
    }

    // ── GAME LOOP ─────────────────────────────────────────────

    private _loop(t: number) {
        if (!this.isRunning) return;
        const dt = Math.min((t - this.lastT) / 1000, 0.05);
        this.lastT = t;
        this._update(dt);
        this._render();
        this.animId = requestAnimationFrame(this._boundLoop);
    }

    private _update(dt: number) {
        if (this.isWon || this.isLost) return;

        this.timeElapsed += dt;

        // Paddle movement
        if (this.targetPaddleX !== null) {
            const half = this.paddleW / 2;
            this.paddleX = Math.max(half, Math.min(this.W - half, this.targetPaddleX));
        }

        // Balls
        for (const ball of this.balls) {
            if (!ball.active) {
                // Sit on paddle
                ball.x = this.paddleX;
                ball.y = this.paddleY - BALL_RADIUS - PADDLE_HEIGHT / 2;
                continue;
            }

            // Trail
            ball.trail.push(ball.x, ball.y);
            if (ball.trail.length > TRAIL_LEN * 2) ball.trail.splice(0, 2);

            // Move
            const spd = Math.hypot(ball.vx, ball.vy);
            if (spd > 0) {
                const target = this._getSpeed();
                const scale = target / spd;
                ball.vx *= scale;
                ball.vy *= scale;
            }
            ball.x += ball.vx * dt;
            ball.y += ball.vy * dt;

            // Wall bounces
            if (ball.x - BALL_RADIUS <= 0) {
                ball.x = BALL_RADIUS;
                ball.vx = Math.abs(ball.vx);
                this._haptic('light');
            }
            if (ball.x + BALL_RADIUS >= this.W) {
                ball.x = this.W - BALL_RADIUS;
                ball.vx = -Math.abs(ball.vx);
                this._haptic('light');
            }
            if (ball.y - BALL_RADIUS <= 0) {
                ball.y = BALL_RADIUS;
                ball.vy = Math.abs(ball.vy);
                this._haptic('light');
            }

            // Bottom: lose ball
            if (ball.y - BALL_RADIUS > this.H) {
                ball.active = false;
                ball.trail = [];
            }
        }

        // Paddle collision
        this._checkPaddleCollision();

        // Brick collision
        this._checkBrickCollisions();

        // Power-up tick
        this._tickPowerUps();

        // Falling power-ups tick
        for (const fp of this.fallingPowerUps) {
            fp.y += 160 * dt; // fall speed px/s
        }
        // Remove fallen past screen
        for (let i = this.fallingPowerUps.length - 1; i >= 0; i--) {
            if (this.fallingPowerUps[i].y > this.H + 30) this.fallingPowerUps.splice(i, 1);
        }
        // Check paddle pick-up
        const halfPW = this.paddleW / 2;
        for (let i = this.fallingPowerUps.length - 1; i >= 0; i--) {
            const fp = this.fallingPowerUps[i];
            const pyTop = this.paddleY - PADDLE_HEIGHT / 2;
            const pyBot = this.paddleY + PADDLE_HEIGHT / 2;
            if (fp.y + 12 >= pyTop && fp.y - 12 <= pyBot &&
                fp.x >= this.paddleX - halfPW && fp.x <= this.paddleX + halfPW) {
                this._applyPowerUp(fp.type);
                this.fallingPowerUps.splice(i, 1);
            }
        }

        // Ball loss check (only after balls have been launched)
        if (!this._launchPending) {
            const anyActive = this.balls.some(b => b.active);
            if (!anyActive) {
                this.balls = [];
                this.ballsRemaining--;
                if (this.ballsRemaining <= 0) {
                    this._doLose();
                } else {
                    // Respawn ball on paddle waiting for launch
                    this.activePowerUps = [];
                    this.paddleW = this.paddleBaseW;
                    this._launchPending = true;
                    this._spawnBall(false);
                }
            }
        }
    }

    private _checkPaddleCollision() {
        const half = this.paddleW / 2;
        const pTop = this.paddleY - PADDLE_HEIGHT / 2;
        const pBot = this.paddleY + PADDLE_HEIGHT / 2;

        for (const ball of this.balls) {
            if (!ball.active || ball.vy <= 0) continue;

            if (ball.x + BALL_RADIUS >= this.paddleX - half &&
                ball.x - BALL_RADIUS <= this.paddleX + half &&
                ball.y + BALL_RADIUS >= pTop &&
                ball.y - BALL_RADIUS <= pBot) {

                ball.y = pTop - BALL_RADIUS;
                const offset = (ball.x - this.paddleX) / half; // -1..1
                const angle = -Math.PI / 2 + offset * (Math.PI / 5);
                const spd = this._getSpeed();
                ball.vx = Math.cos(angle) * spd;
                ball.vy = Math.sin(angle) * spd;
                this._haptic('light');
            }
        }
    }

    private _checkBrickCollisions() {
        for (const ball of this.balls) {
            if (!ball.active) continue;

            for (const brick of this.bricks) {
                if (brick.revealed) continue;

                const bx = brick.px, by = brick.py;
                const br = bx + brick.pw, bb = by + brick.ph;

                // Closest point on brick to ball center
                const cx = Math.max(bx, Math.min(ball.x, br));
                const cy = Math.max(by, Math.min(ball.y, bb));
                const dx = ball.x - cx;
                const dy = ball.y - cy;

                if (dx * dx + dy * dy < BALL_RADIUS * BALL_RADIUS) {
                    this._hitBrick(brick);

                    if (!ball.isFireball) {
                        // Reflect direction
                        if (Math.abs(dx) >= Math.abs(dy)) {
                            ball.vx *= -1;
                        } else {
                            ball.vy *= -1;
                        }
                        // Separate ball from brick
                        const overlap = BALL_RADIUS - Math.hypot(dx, dy);
                        if (overlap > 0) {
                            const norm = Math.hypot(dx, dy) || 1;
                            ball.x += (dx / norm) * overlap;
                            ball.y += (dy / norm) * overlap;
                        }
                    }

                    this._haptic('medium');
                    break; // one brick per ball per frame
                }
            }
        }
    }

    // ── RENDERING ─────────────────────────────────────────────

    private _render() {
        const canvas = this.canvasRef.current;
        const ctx = this.ctx;
        if (!canvas || !ctx) return;

        const W = this.W, H = this.H;

        // Clear
        ctx.clearRect(0, 0, W, H);

        // 1. Background (blurred dark overlay)
        if (this.blurBg) {
            ctx.drawImage(this.blurBg, 0, 0);
        } else {
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, W, H);
        }

        // 2. Revealed tiles — show original image through revealed bricks
        if (this.bgImage && this.bgImage.complete && this.bgImage.naturalWidth > 0) {
            const scale = Math.min(W / this.bgImage.naturalWidth, H / this.bgImage.naturalHeight);
            const iw = this.bgImage.naturalWidth * scale;
            const ih = this.bgImage.naturalHeight * scale;
            const ox = (W - iw) / 2;
            const oy = (H - ih) / 2;

            ctx.save();
            ctx.beginPath();
            for (const b of this.bricks) {
                if (b.revealed) {
                    ctx.rect(b.px, b.py, b.pw, b.ph);
                }
            }
            ctx.clip();
            ctx.drawImage(this.bgImage, ox, oy, iw, ih);
            ctx.restore();
        }

        // 3. Bricks
        this._renderBricks(ctx);

        // 4. Falling power-ups
        this._renderFallingPowerUps(ctx);

        // 5. Paddle
        this._renderPaddle(ctx);

        // 6. Balls
        this._renderBalls(ctx);
    }

    private _renderBricks(ctx: CanvasRenderingContext2D) {
        for (const b of this.bricks) {
            if (b.revealed) continue;

            const { px, py, pw, ph } = b;

            ctx.fillStyle = b.color;
            ctx.fillRect(px + 1, py + 1, pw - 2, ph - 2);

            ctx.strokeStyle = b.border;
            ctx.lineWidth = 1;
            ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);

            // HP bar for tough bricks
            if (b.type === 'tough' && b.hp > 1) {
                const barW = (pw - 6) * (b.hp / b.maxHp);
                ctx.fillStyle = '#60a5fa';
                ctx.fillRect(px + 3, py + ph - 5, barW, 3);
            }

            // Small indicator for special bricks (no emoji, pure shapes)
            if (b.type === 'explosive') {
                // Red X
                ctx.strokeStyle = '#fca5a5';
                ctx.lineWidth = 1.5;
                const cx = px + pw / 2, cy = py + ph / 2, s = 4;
                ctx.beginPath();
                ctx.moveTo(cx - s, cy - s); ctx.lineTo(cx + s, cy + s);
                ctx.moveTo(cx + s, cy - s); ctx.lineTo(cx - s, cy + s);
                ctx.stroke();
            } else if (b.type === 'bonus') {
                // Gold star (5 small dots in circle)
                ctx.fillStyle = '#fcd34d';
                const cx = px + pw / 2, cy = py + ph / 2, r = 4;
                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, 6.2832);
                ctx.fill();
            } else if (b.type === 'spirit_guard') {
                // Orange diamond
                ctx.fillStyle = '#fb923c';
                const cx = px + pw / 2, cy = py + ph / 2, s = 4;
                ctx.beginPath();
                ctx.moveTo(cx, cy - s);
                ctx.lineTo(cx + s, cy);
                ctx.lineTo(cx, cy + s);
                ctx.lineTo(cx - s, cy);
                ctx.closePath();
                ctx.fill();
            }
        }
    }

    private _renderPaddle(ctx: CanvasRenderingContext2D) {
        const half = this.paddleW / 2;
        const top = this.paddleY - PADDLE_HEIGHT / 2;
        const x = this.paddleX - half;

        ctx.fillStyle = '#eab308';
        ctx.fillRect(x, top, this.paddleW, PADDLE_HEIGHT);

        // Shine
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.fillRect(x, top, this.paddleW, PADDLE_HEIGHT / 3);
    }

    private _renderBalls(ctx: CanvasRenderingContext2D) {
        for (const ball of this.balls) {
            // Trail
            if (ball.active && ball.trail.length >= 4) {
                ctx.strokeStyle = ball.isFireball ? 'rgba(255,100,30,0.35)' : 'rgba(234,179,8,0.35)';
                ctx.lineWidth = 4;
                ctx.beginPath();
                ctx.moveTo(ball.trail[0], ball.trail[1]);
                for (let i = 2; i < ball.trail.length; i += 2) {
                    ctx.lineTo(ball.trail[i], ball.trail[i + 1]);
                }
                ctx.stroke();
            }

            // Ball body
            ctx.beginPath();
            ctx.arc(ball.x, ball.y, BALL_RADIUS, 0, 6.2832);
            ctx.fillStyle = ball.isFireball ? '#f97316' : '#eab308';
            ctx.fill();
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 2;
            ctx.stroke();
        }
    }

    private _renderFallingPowerUps(ctx: CanvasRenderingContext2D) {
        const colors: Record<PowerUpType, string> = {
            wide_paddle: '#fbbf24',
            multi_ball: '#a78bfa',
            slow_motion: '#7dd3fc',
            fireball: '#f97316',
        };

        for (const fp of this.fallingPowerUps) {
            const c = colors[fp.type] ?? '#fff';
            const r = 10;

            // Glow halo
            ctx.globalAlpha = 0.3;
            ctx.fillStyle = c;
            ctx.beginPath();
            ctx.arc(fp.x, fp.y, r + 5, 0, 6.2832);
            ctx.fill();
            ctx.globalAlpha = 1;

            // Circle icon
            ctx.fillStyle = c;
            ctx.beginPath();
            ctx.arc(fp.x, fp.y, r, 0, 6.2832);
            ctx.fill();

            // Small shape inside
            ctx.fillStyle = '#fff';
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 1.5;
            switch (fp.type) {
                case 'wide_paddle': {
                    const hw = 6;
                    ctx.fillRect(fp.x - hw, fp.y - 2, hw * 2, 4);
                    break;
                }
                case 'multi_ball': {
                    for (let k = -1; k <= 1; k++) {
                        ctx.beginPath();
                        ctx.arc(fp.x + k * 4, fp.y, 2, 0, 6.2832);
                        ctx.fill();
                    }
                    break;
                }
                case 'slow_motion': {
                    ctx.beginPath();
                    ctx.moveTo(fp.x, fp.y - 5);
                    ctx.lineTo(fp.x, fp.y + 5);
                    ctx.stroke();
                    break;
                }
                case 'fireball': {
                    ctx.beginPath();
                    ctx.moveTo(fp.x, fp.y - 5);
                    ctx.lineTo(fp.x + 4, fp.y + 3);
                    ctx.lineTo(fp.x - 4, fp.y + 3);
                    ctx.closePath();
                    ctx.fill();
                    break;
                }
            }
        }
    }

    // ── PUBLIC API ────────────────────────────────────────────

    getRevealedPercent(): number {
        if (this._totalBricks === 0) return 0;
        return this._revealedCount / this._totalBricks;
    }

    get remainingBalls(): number {
        return this.ballsRemaining;
    }

    get hasActivePowerUps(): boolean {
        return this.activePowerUps.length > 0;
    }

    getActivePowerUpTypes(): string[] {
        return this.activePowerUps.map(p => p.type);
    }
}
