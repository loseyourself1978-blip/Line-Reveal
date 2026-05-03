/**
 * PinballEngine.ts — v3.0.0 (PRD 重写版)
 * Pinball Reveal Mode Engine
 * 
 * 严格按照 PRD v1.5.0 验收标准重写：
 * 1. Sobel 边缘检测生成独特砖块形状（调用 BrickLayout.ts）
 * 2. 半透明白色砖块 + 背景纹理透出
 * 3. Spirit Guard → SmallSpirit 释放 + 弹球偏转 ±20°
 * 4. BrickLayout.ts 集成
 */

import type { RefObject } from 'react';
import { audioManager } from './AudioManager';
import { generateBrickLayout, calcRevealedPercent, type BrickDef } from './BrickLayout';

// ─────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────

const BALL_RADIUS = 8;
const PADDLE_HEIGHT = 14;
const MAX_BALLS = 5;
const TRAIL_LEN = 12;
const POWERUP_DURATION = 7000; // ms
const HAPTIC_MIN_INTERVAL = 100; // ms

// Spirit deflection ±20° in radians
const SPIRIT_DEFLECT_MAX = (20 * Math.PI) / 180;

// ─────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────

export type BrickType = 'standard' | 'tough' | 'spirit_guard' | 'explosive' | 'shield' | 'bonus' | 'empty';
export type PowerUpType = 'wide_paddle' | 'multi_ball' | 'slow_motion' | 'fireball';
export type SpiritType = 'butterfly' | 'scorpion' | 'spider';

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

// SmallSpirit entity for Spirit Guard mechanic
interface SmallSpirit {
    x: number;
    y: number;
    vx: number;
    vy: number;
    type: SpiritType;
    radius: number; // collision radius
    pulsePhase: number; // for visual animation
    active: boolean;
}

export interface PinballConfig {
    bgImage: string;
    levelId: number;
    initialBalls?: number;
    baseSpeed?: number;
    unlockThreshold?: number;
    onWon?: () => void;
    onLost?: () => void;
    // Sobel ImageData for brick layout generation
    sobelImageData?: ImageData;
}

// ─────────────────────────────────────────────────────────────
// ENGINE
// ─────────────────────────────────────────────────────────────

export class PinballEngine {
    private canvasRef: RefObject<HTMLCanvasElement | null>;
    private ctx: CanvasRenderingContext2D | null = null;
    private bgImage: HTMLImageElement | null = null;

    // Canvas dimensions
    private W = 390;
    private H = 844;

    // Brick area (top 62% of canvas for bricks, rest for paddle/gameplay)
    private brickAreaH = 0;
    private brickGridW = 20; // PRD decision Q5: 20 columns
    private brickGridH = 30;  // PRD decision Q5: 30 rows
    private cellW = 0; // pixel width per grid cell
    private cellH = 0; // pixel height per grid cell

    // Game objects
    public bricks: BrickDef[] = [];
    private balls: Ball[] = [];
    private activePowerUps: PowerUp[] = [];
    private fallingPowerUps: FallingPowerUp[] = [];
    private smallSpirits: SmallSpirit[] = [];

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
    private _launchPending = true;
    private _won = false;
    private _slowMotionActive = false;

    // Config
    private baseSpeed = 420;
    private unlockThreshold = 0.70;
    private initialBalls = 3;
    private levelId = 1;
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

    // Pre-computed revealed bitmap canvas (incremental render optimization)
    private revealedCanvas: HTMLCanvasElement | null = null;
    private revealedCtx: CanvasRenderingContext2D | null = null;

    // Sobel ImageData for brick layout
    private sobelImageData: ImageData | null = null;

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
        this.smallSpirits = [];
        this.isWon = false;
        this.isLost = false;
        this._won = false;
        this.timeElapsed = 0;
        this._revealedCount = 0;
        this._totalBricks = 0;
        this._launchPending = true;
        this._slowMotionActive = false;

        // 4. Config
        this.levelId = config.levelId;
        this.baseSpeed = config.baseSpeed ?? 420;
        this.unlockThreshold = config.unlockThreshold ?? 0.70;
        this.initialBalls = config.initialBalls ?? 3;
        this.ballsRemaining = this.initialBalls;
        this.onWon = config.onWon ?? null;
        this.onLost = config.onLost ?? null;
        this.sobelImageData = config.sobelImageData ?? null;

        // 5. Calculate brick area dimensions
        this.brickAreaH = Math.floor(this.H * 0.62);
        this.cellW = this.W / this.brickGridW;
        this.cellH = this.brickAreaH / this.brickGridH;

        // 6. Setup revealed bitmap canvas (for incremental reveal)
        this._setupRevealedCanvas();

        // 7. Paddle
        this.paddleBaseW = this.W * 0.24;
        this.paddleW = this.paddleBaseW;
        this.paddleX = this.W / 2;
        this.paddleY = this.H - Math.floor(this.H * 0.10);

        // 8. Generate bricks using Sobel (or fallback)
        this._generateBricks();

        // 9. Spawn initial ball on paddle (waiting for launch)
        this._spawnBall(false);

        // 10. Input
        canvas.addEventListener('pointermove', this._onPointerMove, { passive: true });
        canvas.addEventListener('pointerdown', this._onPointerDown);

        // 11. Load background then start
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

        // 12. Start game loop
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

    // ── REVEALED BITMAP CANVAS ────────────────────────────────

    private _setupRevealedCanvas() {
        this.revealedCanvas = document.createElement('canvas');
        this.revealedCanvas.width = this.W;
        this.revealedCanvas.height = this.H;
        this.revealedCtx = this.revealedCanvas.getContext('2d');
    }

    // ── BACKGROUND ────────────────────────────────────────────

    private _buildBlurBg() {
        if (!this.bgImage) return;
        const W = this.W, H = this.H;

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

        // Darken overlay (so bricks stand out)
        oc.fillStyle = 'rgba(0,0,0,0.70)';
        oc.fillRect(0, 0, W, H);

        this.blurBg = out;
    }

    // ── BRICK GENERATION (Sobel-based) ────────────────────────

    private _generateBricks() {
        // Level-based config (per PRD table 1.6)
        const levelId = this.levelId;
        const isTutorial = levelId <= 5;
        const isAdvanced = levelId >= 6 && levelId <= 15;
        const isExpert = levelId >= 16 && levelId <= 23;
        const isMaster = levelId >= 24;

        // Spirit Guard: 1-5关 = 0%, 6-15关 = 8-12%, 16-23关 = 12-18%, 24+关 = 15-22%
        let spiritGuardRatio = 0;
        if (isAdvanced) spiritGuardRatio = 0.08 + (levelId - 6) * 0.004;
        else if (isExpert) spiritGuardRatio = 0.12 + (levelId - 16) * 0.006;
        else if (isMaster) spiritGuardRatio = 0.15 + (levelId - 24) * 0.007;

        // Shield/Tough: 6关以上
        const shieldEnabled = !isTutorial;
        const toughEnabled = !isTutorial;

        // Explosive/Bonus ratio (10%~15% internal)
        const explosiveRatio = 0.10 + (levelId % 5) * 0.01;
        const bonusRatio = 0.05 + (levelId % 3) * 0.01;

        if (this.sobelImageData) {
            // Use BrickLayout.ts Sobel-based generation
            this.bricks = generateBrickLayout(this.sobelImageData, {
                levelId,
                gridW: this.brickGridW,
                gridH: this.brickGridH,
                spiritGuardRatio,
                shieldEnabled,
                toughEnabled,
                explosiveRatio,
                bonusRatio,
            });
        } else {
            // Fallback: simple grid (should not happen if sobelImageData provided)
            this._generateFallbackBricks();
        }

        // Count non-shield, non-empty bricks for progress
        const validBricks = this.bricks.filter(b => b.type !== 'shield' && b.type !== 'empty');
        this._totalBricks = validBricks.length;
        this._revealedCount = 0;
    }

    private _generateFallbackBricks() {
        // Fallback simple grid (used when sobelImageData not available)
        let id = 0;
        for (let row = 0; row < this.brickGridH; row++) {
            for (let col = 0; col < this.brickGridW; col++) {
                const seed = (this.levelId * 31 + row * 97 + col * 17) & 0xffff;
                const rand = (seed % 1000) / 1000;

                let type: BrickType = 'standard';
                let hp = 1;

                // Simple probability distribution
                if (rand < 0.04) type = 'spirit_guard';
                else if (rand < 0.08) type = 'explosive';
                else if (rand < 0.12) type = 'bonus';
                else if (rand < 0.22) {
                    type = 'tough';
                    hp = this.levelId >= 16 ? 3 : 2;
                }

                this.bricks.push({
                    id: `brick_${id++}`,
                    gridX: col,
                    gridY: row,
                    type,
                    hp,
                    revealed: false,
                    spiritReleased: false,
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

    // ── SMALL SPIRIT MANAGEMENT (PRD 1.3) ─────────────────────

    private _spawnSmallSpirit(x: number, y: number) {
        const types: SpiritType[] = ['butterfly', 'scorpion', 'spider'];
        const type = types[Math.floor(Math.random() * types.length)];

        // Random direction
        const angle = Math.random() * Math.PI * 2;
        const speed = 80 + Math.random() * 60; // px/s

        this.smallSpirits.push({
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            type,
            radius: 12,
            pulsePhase: 0,
            active: true,
        });

        this._haptic('medium');
        try { audioManager.playSpiritSFX?.(); } catch {}
    }

    private _updateSpirits(dt: number) {
        for (const spirit of this.smallSpirits) {
            if (!spirit.active) continue;

            // Move
            spirit.x += spirit.vx * dt;
            spirit.y += spirit.vy * dt;

            // Pulse animation
            spirit.pulsePhase += dt * 8;

            // Bounce off walls (brick area only)
            const margin = 10;
            if (spirit.x < margin) { spirit.x = margin; spirit.vx = Math.abs(spirit.vx); }
            if (spirit.x > this.W - margin) { spirit.x = this.W - margin; spirit.vx = -Math.abs(spirit.vx); }
            if (spirit.y < margin) { spirit.y = margin; spirit.vy = Math.abs(spirit.vy); }
            if (spirit.y > this.brickAreaH - margin) { spirit.y = this.brickAreaH - margin; spirit.vy = -Math.abs(spirit.vy); }

            // Bounce off unrevealed bricks (simple)
            for (const brick of this.bricks) {
                if (brick.revealed) continue;

                const px = brick.gridX * this.cellW;
                const py = brick.gridY * this.cellH;
                const pw = this.cellW;
                const ph = this.cellH;

                // Simple AABB spirit collision
                if (spirit.x + spirit.radius > px && spirit.x - spirit.radius < px + pw &&
                    spirit.y + spirit.radius > py && spirit.y - spirit.radius < py + ph) {

                    // Determine bounce direction
                    const cx = px + pw / 2;
                    const cy = py + ph / 2;
                    if (Math.abs(spirit.x - cx) / pw > Math.abs(spirit.y - cy) / ph) {
                        spirit.vx *= -1;
                    } else {
                        spirit.vy *= -1;
                    }
                }
            }

            // Check ball collision (PRD: Spirit Guard → ball deflect ±20°)
            for (const ball of this.balls) {
                if (!ball.active) continue;

                const dx = ball.x - spirit.x;
                const dy = ball.y - spirit.y;
                const dist = Math.sqrt(dx * dx + dy * dy);

                if (dist < BALL_RADIUS + spirit.radius) {
                    // Deflect ball by ±20°
                    const deflect = (Math.random() - 0.5) * 2 * SPIRIT_DEFLECT_MAX;
                    const currentAngle = Math.atan2(ball.vy, ball.vx);
                    const newAngle = currentAngle + deflect;
                    const speed = Math.hypot(ball.vx, ball.vy);
                    ball.vx = Math.cos(newAngle) * speed;
                    ball.vy = Math.sin(newAngle) * speed;

                    // Separate ball from spirit
                    const overlap = (BALL_RADIUS + spirit.radius) - dist;
                    if (overlap > 0) {
                        const norm = dist || 1;
                        ball.x += (dx / norm) * overlap;
                        ball.y += (dy / norm) * overlap;
                    }

                    this._haptic('medium');

                    // PRD: Second hit on spirit → spirit disappears + 2s slow motion
                    spirit.active = false;
                    this._applyPowerUp('slow_motion');
                    try { audioManager.playSpiritSFX?.(); } catch {}
                    break;
                }
            }
        }

        // Remove inactive spirits
        this.smallSpirits = this.smallSpirits.filter(s => s.active);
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
        let factor = this._slowMotionActive ? 0.6 : 1;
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
                this._slowMotionActive = true;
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
                if (p.type === 'slow_motion') this._slowMotionActive = false;
                if (p.type === 'fireball') {
                    for (const ball of this.balls) ball.isFireball = false;
                }
                this.activePowerUps.splice(i, 1);
            }
        }
    }

    // ── BRICK HIT ─────────────────────────────────────────────

    private _hitBrick(brick: BrickDef) {
        brick.hp--;
        if (brick.hp > 0) return;

        brick.revealed = true;
        this._revealedCount++;

        // Update revealed bitmap canvas (incremental)
        this._updateRevealedBitmap(brick);

        // Special effects per brick type
        if (brick.type === 'explosive') {
            // PRD: 8-neighbor explosion
            this._explodeBrick(brick);
            this._haptic('heavy');
            try { audioManager.playExplosionSFX?.(); } catch {}
        } else if (brick.type === 'bonus') {
            // Drop random power-up
            const types: PowerUpType[] = ['wide_paddle', 'multi_ball', 'slow_motion', 'fireball'];
            const px = brick.gridX * this.cellW + this.cellW / 2;
            const py = brick.gridY * this.cellH + this.cellH;
            this.fallingPowerUps.push({
                type: types[Math.floor(Math.random() * types.length)],
                x: px,
                y: py,
            });
        } else if (brick.type === 'spirit_guard') {
            // PRD 1.3: Release SmallSpirit
            const px = brick.gridX * this.cellW + this.cellW / 2;
            const py = brick.gridY * this.cellH + this.cellH / 2;
            this._spawnSmallSpirit(px, py);
        }

        // Win check
        if (!this._won && this._revealedCount / this._totalBricks >= this.unlockThreshold) {
            this._won = true;
            this._doWin();
        }
    }

    private _explodeBrick(brick: BrickDef) {
        const col = brick.gridX;
        const row = brick.gridY;

        // 8 neighbors (all adjacent cells)
        for (const nb of this.bricks) {
            if (nb.revealed) continue;
            if (Math.abs(nb.gridX - col) <= 1 && Math.abs(nb.gridY - row) <= 1 && nb !== brick) {
                nb.revealed = true;
                this._revealedCount++;
                this._updateRevealedBitmap(nb);
            }
        }
    }

    private _updateRevealedBitmap(brick: BrickDef) {
        if (!this.revealedCtx) return;

        const px = brick.gridX * this.cellW;
        const py = brick.gridY * this.cellH;
        const pw = this.cellW;
        const ph = this.cellH;

        // Draw on revealed bitmap (for efficient re-render)
        this.revealedCtx.fillStyle = '#fff'; // mark as revealed
        this.revealedCtx.fillRect(px, py, pw, ph);
    }

    private _doWin() {
        if (this.isWon) return;
        this.isWon = true;
        // Reveal all bricks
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

    // ── HAPTIC ───────────────────────────────────────────────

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

        // Spirit update (PRD 1.3)
        this._updateSpirits(dt);

        // Power-up tick
        this._tickPowerUps();

        // Falling power-ups tick
        for (const fp of this.fallingPowerUps) {
            fp.y += 160 * dt;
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
                    // Respawn ball on paddle
                    this.activePowerUps = [];
                    this.paddleW = this.paddleBaseW;
                    this._slowMotionActive = false;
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

                const px = brick.gridX * this.cellW;
                const py = brick.gridY * this.cellH;
                const pw = this.cellW;
                const ph = this.cellH;

                // Closest point on brick to ball center
                const cx = Math.max(px, Math.min(ball.x, px + pw));
                const cy = Math.max(py, Math.min(ball.y, py + ph));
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

        // 2. Draw revealed background (from revealed bitmap)
        if (this.revealedCanvas && this.bgImage && this.bgImage.complete && this.bgImage.naturalWidth > 0) {
            // Clip to revealed cells only
            const scale = Math.min(W / this.bgImage.naturalWidth, H / this.bgImage.naturalHeight);
            const iw = this.bgImage.naturalWidth * scale;
            const ih = this.bgImage.naturalHeight * scale;
            const ox = (W - iw) / 2;
            const oy = (H - ih) / 2;

            ctx.save();
            ctx.beginPath();
            for (const b of this.bricks) {
                if (b.revealed) {
                    const px = b.gridX * this.cellW;
                    const py = b.gridY * this.cellH;
                    ctx.rect(px, py, this.cellW, this.cellH);
                }
            }
            ctx.clip();
            ctx.drawImage(this.bgImage, ox, oy, iw, ih);
            ctx.restore();
        }

        // 3. Bricks (semi-transparent white per PRD)
        this._renderBricks(ctx);

        // 4. Small Spirits (PRD 1.3)
        this._renderSpirits(ctx);

        // 5. Falling power-ups
        this._renderFallingPowerUps(ctx);

        // 6. Paddle
        this._renderPaddle(ctx);

        // 7. Balls
        this._renderBalls(ctx);

        // 8. HUD overlay (progress, balls remaining)
        this._renderHUD(ctx);
    }

    private _renderBricks(ctx: CanvasRenderingContext2D) {
        for (const b of this.bricks) {
            if (b.revealed) continue;

            const px = b.gridX * this.cellW;
            const py = b.gridY * this.cellH;
            const pw = this.cellW;
            const ph = this.cellH;

            // PRD: Semi-transparent white brick with background texture
            // Use semi-transparent white overlay (brick area is already dark)
            ctx.fillStyle = 'rgba(255,255,255,0.85)'; // 85% opaque white
            ctx.fillRect(px + 1, py + 1, pw - 2, ph - 2);

            // Type-specific visual indicators (subtle borders)
            switch (b.type) {
                case 'tough':
                    // Blue border for tough bricks
                    ctx.strokeStyle = 'rgba(96,165,250,0.8)';
                    ctx.lineWidth = 2;
                    ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
                    // HP bar
                    if (b.hp > 1) {
                        const barW = (pw - 6) * (b.hp / (this.levelId >= 16 ? 3 : 2));
                        ctx.fillStyle = 'rgba(96,165,250,0.9)';
                        ctx.fillRect(px + 3, py + ph - 5, barW, 3);
                    }
                    break;

                case 'spirit_guard':
                    // Orange glow + diamond icon
                    ctx.strokeStyle = 'rgba(251,146,60,0.9)';
                    ctx.lineWidth = 2;
                    ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
                    // Diamond icon
                    ctx.fillStyle = 'rgba(251,146,60,0.9)';
                    const cx = px + pw / 2, cy = py + ph / 2, s = Math.min(pw, ph) * 0.25;
                    ctx.beginPath();
                    ctx.moveTo(cx, cy - s);
                    ctx.lineTo(cx + s, cy);
                    ctx.lineTo(cx, cy + s);
                    ctx.lineTo(cx - s, cy);
                    ctx.closePath();
                    ctx.fill();
                    break;

                case 'explosive':
                    // Red border + X icon
                    ctx.strokeStyle = 'rgba(239,68,68,0.8)';
                    ctx.lineWidth = 2;
                    ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
                    // X icon
                    ctx.strokeStyle = 'rgba(252,165,165,0.9)';
                    ctx.lineWidth = 1.5;
                    const ex = px + pw / 2, ey = py + ph / 2, es = Math.min(pw, ph) * 0.2;
                    ctx.beginPath();
                    ctx.moveTo(ex - es, ey - es); ctx.lineTo(ex + es, ey + es);
                    ctx.moveTo(ex + es, ey - es); ctx.lineTo(ex - es, ey + es);
                    ctx.stroke();
                    break;

                case 'bonus':
                    // Gold border + star
                    ctx.strokeStyle = 'rgba(252,211,77,0.9)';
                    ctx.lineWidth = 2;
                    ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
                    // Gold circle
                    ctx.fillStyle = 'rgba(252,211,77,0.9)';
                    ctx.beginPath();
                    ctx.arc(px + pw / 2, py + ph / 2, Math.min(pw, ph) * 0.2, 0, 6.2832);
                    ctx.fill();
                    break;

                case 'shield':
                    // Silver metallic border (shield is permanent)
                    ctx.fillStyle = 'rgba(156,163,175,0.6)';
                    ctx.fillRect(px + 1, py + 1, pw - 2, ph - 2);
                    ctx.strokeStyle = 'rgba(229,231,235,0.9)';
                    ctx.lineWidth = 2;
                    ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
                    break;

                default:
                    // Standard: just semi-transparent white
                    // No special indicator needed
                    break;
            }
        }
    }

    private _renderSpirits(ctx: CanvasRenderingContext2D) {
        for (const spirit of this.smallSpirits) {
            if (!spirit.active) continue;

            const { x, y, type, radius, pulsePhase } = spirit;
            const pulse = 1 + Math.sin(pulsePhase) * 0.15;
            const r = radius * pulse;

            // Glow
            ctx.globalAlpha = 0.3;
            ctx.fillStyle = type === 'butterfly' ? '#c084fc' : type === 'scorpion' ? '#fb7185' : '#818cf8';
            ctx.beginPath();
            ctx.arc(x, y, r + 6, 0, 6.2832);
            ctx.fill();

            // Body
            ctx.globalAlpha = 1;
            ctx.fillStyle = type === 'butterfly' ? '#a855f7' : type === 'scorpion' ? '#e11d48' : '#6366f1';
            ctx.beginPath();
            ctx.arc(x, y, r, 0, 6.2832);
            ctx.fill();

            // Type-specific shape
            ctx.fillStyle = '#fff';
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 1.5;

            if (type === 'butterfly') {
                // Two wings
                ctx.beginPath();
                ctx.ellipse(x - r * 0.5, y, r * 0.5, r * 0.3, -0.3, 0, 6.2832);
                ctx.fill();
                ctx.beginPath();
                ctx.ellipse(x + r * 0.5, y, r * 0.5, r * 0.3, 0.3, 0, 6.2832);
                ctx.fill();
            } else if (type === 'scorpion') {
                // Tail
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x + r * 0.8, y - r * 0.8);
                ctx.stroke();
            } else {
                // Spider: 4 legs each side
                for (let i = -1; i <= 1; i += 2) {
                    for (let j = 0; j < 4; j++) {
                        const angle = (j - 1.5) * 0.4;
                        ctx.beginPath();
                        ctx.moveTo(x, y);
                        ctx.lineTo(x + i * r * 1.2 * Math.cos(angle), y + r * Math.sin(angle));
                        ctx.stroke();
                    }
                }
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

            // Circle
            ctx.fillStyle = c;
            ctx.beginPath();
            ctx.arc(fp.x, fp.y, r, 0, 6.2832);
            ctx.fill();

            // Icon inside
            ctx.fillStyle = '#fff';
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 1.5;
            switch (fp.type) {
                case 'wide_paddle':
                    ctx.fillRect(fp.x - 6, fp.y - 2, 12, 4);
                    break;
                case 'multi_ball':
                    for (let k = -1; k <= 1; k++) {
                        ctx.beginPath();
                        ctx.arc(fp.x + k * 4, fp.y, 2, 0, 6.2832);
                        ctx.fill();
                    }
                    break;
                case 'slow_motion':
                    ctx.beginPath();
                    ctx.moveTo(fp.x, fp.y - 5);
                    ctx.lineTo(fp.x, fp.y + 5);
                    ctx.stroke();
                    break;
                case 'fireball':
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

    private _renderHUD(ctx: CanvasRenderingContext2D) {
        // Progress percentage
        const percent = this.getRevealedPercent();
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.font = 'bold 16px system-ui';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(`${Math.round(percent * 100)}%`, 12, 12);

        // Balls remaining
        ctx.textAlign = 'right';
        ctx.fillText(`⚪ ${this.ballsRemaining}`, this.W - 12, 12);
    }

    // ── PUBLIC API ───────────────────────────────────────────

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
