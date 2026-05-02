/**
 * PinballEngine.ts — v1.10.0
 * Pinball Reveal Mode Engine
 * 完整重写版（2026-05-02）
 *
 * 核心功能：
 * - 终极道具效果（达到阈值→爆发动画→消除所有→wow语音→TAP TO CONTINUE）
 * - iOS 兼容性（ctx.roundRect → ctx.arc，Math.sin → 线性脉冲）
 * - 性能优化（AudioPool/GridMap/增量计数/空间分区）
 * - 生命系统（3球制）
 * - 7种道具图标（Canvas 2D）
 * - 难度曲线（负面道具）
 */

import type { RefObject } from 'react';
import type { Point } from './math';
import { SmallSpirit, type SpiritType } from './entities';
import { audioManager } from './AudioManager';

// ═══════════════════════════════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════════════════════════════

const MAX_BALLS = 6;
const MAX_TRAIL_LEN = 12;
const SPACE_GRID_COLS = 4;
const SPACE_GRID_ROWS = 6;
const POWERUP_LIFETIME_MS = 8000;
const FIRE_BALL_LIFETIME_MS = 5000;
const SPEEDUP_LIFETIME_MS = 10000;
const HAPTIC_THROTTLE_MS = 80;
const ULTIMATE_EXPLOSION_FRAMES = 30;

const SHORT_PADDLE_FACTOR = 0.65;
const SPEED_UP_FACTOR = 1.35;
const WIDE_PADDLE_FACTOR = 1.5;
const SLOW_MO_FACTOR = 0.6;
const FIREBALL_SPEED_FACTOR = 1.2;

const DARK_BRICK_COLORS = ['#1a1a2e', '#16213e', '#0f3460', '#2c3e50', '#34495e', '#1a1a2e'];

// 道具图标颜色
const ICON_COLORS = {
    fireball: '#ff6b35',      // 橙红
    laser_beam: '#00d4ff',    // 青蓝
    multi_ball: '#ff69b4',    // 粉紫
    wide_paddle: '#ffd700',   // 金黄
    slow_motion: '#87ceeb',   // 天蓝
    ball_saver: '#8b5cf6',   // 紫罗兰
    explosive: '#ef4444',     // 红色
    short_paddle: '#ef4444',  // 红色
    speed_up: '#f97316'       // 橙色
};

// ═══════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════

export type BrickType = 'standard' | 'tough' | 'spirit_guard' | 'explosive' | 'shield' | 'bonus' | 'short_paddle' | 'speed_up';
export type PowerUpType = 'multi_ball' | 'wide_paddle' | 'slow_motion' | 'laser_beam' | 'fireball' | 'ball_saver' | 'short_paddle' | 'speed_up';

export interface Brick {
    id: string;
    gridX: number;
    gridY: number;
    type: BrickType;
    hp: number;
    maxHp: number;
    revealed: boolean;
    spiritType?: SpiritType;
    // 预计算像素坐标（Int32Array 索引）
    pixelX: number;
    pixelY: number;
    pixelRight: number;
    pixelBottom: number;
}

export interface Ball {
    pos: Point;
    velocity: Point;
    radius: number;
    // 循环缓冲区 trail（Float32Array 优化）
    trail: Float32Array;
    trailHead: number;
    trailCount: number;
    active: boolean;
    isFireball: boolean;
    fireballTimer?: number;
}

export interface Paddle {
    x: number;
    y: number;
    width: number;
    baseWidth: number;
}

export interface ActivePowerUp {
    type: PowerUpType;
    expiresAt: number;
}

export interface FallingPowerUp {
    type: PowerUpType;
    x: number;
    y: number;
    pathSize: number;
    pathX: number;
    pathY: number;
    pathIndex: number;
    pathSizeTotal: number;
}

export interface PinballConfig {
    bgImage: string;
    unlockThreshold: number;
    perfectThreshold: number;
    initialBalls: number;
    baseSpeed: number;
    timeLimit?: number;
    levelId: number;
    onWon?: () => void;
    onLost?: () => void;
    onTapToContinue?: () => void;
}

// ═══════════════════════════════════════════════════════════════
// SPATIAL GRID FOR COLLISION OPTIMIZATION
// ═══════════════════════════════════════════════════════════════

interface SpatialCell {
    brickIndices: number[];
}

class SpatialGrid {
    private cols: number;
    private rows: number;
    private cellWidth: number;
    private cellHeight: number;
    private grid: SpatialCell[][];

    constructor(cols: number, rows: number, width: number, height: number) {
        this.cols = cols;
        this.rows = rows;
        this.cellWidth = width / cols;
        this.cellHeight = height / rows;
        this.grid = [];
        for (let r = 0; r < rows; r++) {
            this.grid[r] = [];
            for (let c = 0; c < cols; c++) {
                this.grid[r][c] = { brickIndices: [] };
            }
        }
    }

    insert(brickIdx: number, px: number, py: number, pw: number, ph: number) {
        const minC = Math.max(0, Math.floor(px / this.cellWidth));
        const maxC = Math.min(this.cols - 1, Math.floor((px + pw) / this.cellWidth));
        const minR = Math.max(0, Math.floor(py / this.cellHeight));
        const maxR = Math.min(this.rows - 1, Math.floor((py + ph) / this.cellHeight));
        for (let r = minR; r <= maxR; r++) {
            for (let c = minC; c <= maxC; c++) {
                this.grid[r][c].brickIndices.push(brickIdx);
            }
        }
    }

    queryCandidates(px: number, py: number, radius: number): number[] {
        const candidates: number[] = [];
        const seen = new Set<number>();
        const minC = Math.max(0, Math.floor((px - radius) / this.cellWidth));
        const maxC = Math.min(this.cols - 1, Math.floor((px + radius) / this.cellWidth));
        const minR = Math.max(0, Math.floor((py - radius) / this.cellHeight));
        const maxR = Math.min(this.rows - 1, Math.floor((py + radius) / this.cellHeight));
        for (let r = minR; r <= maxR; r++) {
            for (let c = minC; c <= maxC; c++) {
                for (const idx of this.grid[r][c].brickIndices) {
                    if (!seen.has(idx)) {
                        seen.add(idx);
                        candidates.push(idx);
                    }
                }
            }
        }
        return candidates;
    }

    clear() {
        for (let r = 0; r < this.rows; r++) {
            for (let c = 0; c < this.cols; c++) {
                this.grid[r][c].brickIndices.length = 0;
            }
        }
    }
}

// ═══════════════════════════════════════════════════════════════
// AUDIO POOL (Performance Optimization)
// ═══════════════════════════════════════════════════════════════

class AudioPool {
    private pool: HTMLAudioElement[] = [];
    private poolSize = 3;

    constructor(poolSize: number) {
        this.poolSize = poolSize;
    }

    play(src: string) {
        let audio: HTMLAudioElement | undefined;
        for (const a of this.pool) {
            if (a.paused || a.ended) {
                audio = a;
                break;
            }
        }
        if (!audio) {
            if (this.pool.length < this.poolSize) {
                audio = new Audio(src);
                this.pool.push(audio);
            } else {
                audio = this.pool[0];
            }
        }
        audio.src = src;
        audio.currentTime = 0;
        audio.play().catch(() => {});
    }
}

// ═══════════════════════════════════════════════════════════════
// PINBALL ENGINE
// ═══════════════════════════════════════════════════════════════

export class PinballEngine {
    private canvasRef: RefObject<HTMLCanvasElement | null>;
    private bgImage: HTMLImageElement | null = null;
    private ctx: CanvasRenderingContext2D | null = null;
    private isRunning = false;
    private animationId = 0;
    private lastFrameTime = 0;

    // Game state
    public bricks: Brick[] = [];
    public balls: Ball[] = [];
    public paddle: Paddle;
    public spirits: SmallSpirit[] = [];
    public ballsRemaining: number;
    public baseSpeed: number;
    public unlockThreshold: number;
    public perfectThreshold: number;
    public isWon = false;
    public isLost = false;
    public timeElapsed = 0;
    public levelId = 1;

    // Paddle cache (performance)
    private _paddleHalfW = 0;
    private _paddleTop = 0;
    private _paddleBottom = 0;

    // Target paddle X
    private targetPaddleX: number | null = null;

    // Callbacks
    private onWon: (() => void) | null = null;
    private onLost: (() => void) | null = null;
    private onTapToContinue: (() => void) | null = null;

    // Canvas dimensions
    private canvasW = 0;
    private canvasH = 0;
    private brickWidth = 0;
    private brickHeight = 0;

    // Brick grid (20x30)
    private gridWidth = 20;
    private gridHeight = 30;

    // Spatial grid (4x6)
    private spatialGrid!: SpatialGrid;
    private candidateBuffer: number[] = [];

    // Incremental revealed count (performance)
    private _revealedCount = 0;
    private _totalBricks = 0;

    // Precomputed brick pixel coords (Int32Array, v1.7.0 optimization)
    private _brickPixelX!: Int32Array;
    private _brickPixelY!: Int32Array;
    private _brickPixelRight!: Int32Array;
    private _brickPixelBottom!: Int32Array;

    // Audio pool
    private audioPool!: AudioPool;

    // Haptic throttle
    private _lastHapticTime = 0;

    // Active power-ups
    private activePowerUps: ActivePowerUp[] = [];

    // Falling power-ups
    private fallingPowerUps: FallingPowerUp[] = [];

    // Blurred background canvas (pre-computed)
    private blurredBgCanvas: HTMLCanvasElement | null = null;
    private revealedCanvas!: HTMLCanvasElement;
    private revealedCtx!: CanvasRenderingContext2D;

    // 终极效果状态
    private _ultimateActive = false;
    private _ultimateExplosionFrame = 0;
    private _ultimateExplosionParticles: { x: number; y: number; vx: number; vy: number; life: number; color: string }[] = [];
    private _showTapToContinue = false;
    private _pulsePhase = 0;

    // Bound loop (performance: cache once)
    private _boundLoop = this._loop.bind(this);

    constructor(canvasRef: RefObject<HTMLCanvasElement | null>) {
        this.canvasRef = canvasRef;
        const canvas = canvasRef.current;
        if (!canvas) throw new Error('Canvas not available');

        this.canvasW = canvas.width;
        this.canvasH = canvas.height;

        this.paddle = {
            x: this.canvasW / 2,
            y: this.canvasH - 80,
            width: this.canvasW * 0.22,
            baseWidth: this.canvasW * 0.22
        };
        this._updatePaddleCache();

        this.ballsRemaining = 3;
        this.baseSpeed = 400;
        this.unlockThreshold = 0.7;
        this.perfectThreshold = 0.9;

        // Spatial grid init
        this.spatialGrid = new SpatialGrid(SPACE_GRID_COLS, SPACE_GRID_ROWS, this.canvasW, this.canvasH * 0.65);

        // Audio pool
        this.audioPool = new AudioPool(3);
    }

    init(config: PinballConfig) {
        const canvas = this.canvasRef.current;
        if (!canvas) return;

        this.ctx = canvas.getContext('2d');
        if (!this.ctx) return;

        this.stop();
        this.bricks = [];
        this.balls = [];
        this.spirits = [];
        this.activePowerUps = [];
        this.fallingPowerUps = [];
        this.ballsRemaining = config.initialBalls;
        this.baseSpeed = config.baseSpeed;
        this.unlockThreshold = config.unlockThreshold;
        this.perfectThreshold = config.perfectThreshold;
        this.isWon = false;
        this.isLost = false;
        this.timeElapsed = 0;
        this.levelId = config.levelId;
        this.onWon = config.onWon || null;
        this.onLost = config.onLost || null;
        this.onTapToContinue = config.onTapToContinue || null;

        // 终极效果重置
        this._ultimateActive = false;
        this._ultimateExplosionFrame = 0;
        this._ultimateExplosionParticles = [];
        this._showTapToContinue = false;
        this._pulsePhase = 0;

        // Canvas dimensions
        this.canvasW = canvas.width;
        this.canvasH = canvas.height;

        // Brick dimensions
        this.brickWidth = this.canvasW / this.gridWidth;
        this.brickHeight = (this.canvasH * 0.65) / this.gridHeight;

        // Load background image
        this.bgImage = new Image();
        this.bgImage.src = new URL(config.bgImage, window.location.origin).href;
        this.bgImage.onload = () => {
            this._prepareBlurredBg();
            this._initRevealedCanvas();
            this._generateBricks();
            this.render();
        };

        // Setup paddle
        this.paddle.x = this.canvasW / 2;
        this.paddle.y = this.canvasH - 80;
        this.paddle.width = this.paddle.baseWidth;
        this._updatePaddleCache();

        // Create initial ball
        this._createBall();

        // Event listeners
        canvas.addEventListener('pointermove', this._handlePaddleMove.bind(this), { passive: true });
        canvas.addEventListener('pointerdown', this._handleTap.bind(this));

        this.lastFrameTime = performance.now();
        this.start();
    }

    // ═══════════════════════════════════════════════════════════════
    // PADDLE CACHE
    // ═══════════════════════════════════════════════════════════════

    private _updatePaddleCache() {
        this._paddleHalfW = this.paddle.width / 2;
        this._paddleTop = this.paddle.y - 10;
        this._paddleBottom = this.paddle.y + 10;
    }

    // ═══════════════════════════════════════════════════════════════
    // BACKGROUND PRE-COMPUTATION
    // ═══════════════════════════════════════════════════════════════

    private _prepareBlurredBg() {
        if (!this.bgImage) return;
        const scale = 0.25;
        const sw = Math.floor(this.canvasW * scale);
        const sh = Math.floor(this.canvasH * scale);
        const off = document.createElement('canvas');
        off.width = sw;
        off.height = sh;
        const offCtx = off.getContext('2d')!;
        offCtx.drawImage(this.bgImage!, 0, 0, sw, sh);

        const blur = document.createElement('canvas');
        blur.width = this.canvasW;
        blur.height = this.canvasH;
        const bCtx = blur.getContext('2d')!;
        bCtx.globalAlpha = 0.25;
        for (let dx = -2; dx <= 2; dx++) {
            for (let dy = -2; dy <= 2; dy++) {
                bCtx.drawImage(off, dx * 2, dy * 2, this.canvasW, this.canvasH);
            }
        }
        bCtx.globalAlpha = 1.0;
        bCtx.fillStyle = 'rgba(0,0,0,0.65)';
        bCtx.fillRect(0, 0, this.canvasW, this.canvasH);
        this.blurredBgCanvas = blur;
    }

    private _initRevealedCanvas() {
        this.revealedCanvas = document.createElement('canvas');
        this.revealedCanvas.width = this.canvasW;
        this.revealedCanvas.height = this.canvasH;
        this.revealedCtx = this.revealedCanvas.getContext('2d')!;
    }

    // ═══════════════════════════════════════════════════════════════
    // BRICK GENERATION
    // ═══════════════════════════════════════════════════════════════

    private _generateBricks() {
        const levelId = this.levelId;
        const isAdvanced = levelId >= 16;
        const isExpert = levelId >= 24;

        // Difficulty ratios
        const spiritGuardRatio = isAdvanced ? (isExpert ? 0.15 : 0.10) : 0.06;
        const explosiveRatio = isAdvanced ? (isExpert ? 0.12 : 0.08) : 0.05;
        const bonusRatio = isExpert ? 0.05 : (isAdvanced ? 0.08 : 0.10);
        const shortPaddleRatio = isExpert ? 0.04 : (isAdvanced ? 0.02 : 0);
        const speedUpRatio = isExpert ? 0.04 : (isAdvanced ? 0.02 : 0);
        const toughRatio = isAdvanced ? (isExpert ? 0.20 : 0.12) : 0.05;

        const spiritTypes: SpiritType[] = ['butterfly', 'scorpion', 'spider'];
        // Int32Array 预计算砖块像素坐标
        const maxBricks = Math.floor(this.gridHeight * 0.65) * this.gridWidth;
        this._brickPixelX = new Int32Array(maxBricks);
        this._brickPixelY = new Int32Array(maxBricks);
        this._brickPixelRight = new Int32Array(maxBricks);
        this._brickPixelBottom = new Int32Array(maxBricks);

        let brickId = 0;
        this._revealedCount = 0;
        this._totalBricks = 0;

        for (let row = 0; row < Math.floor(this.gridHeight * 0.65); row++) {
            for (let col = 0; col < this.gridWidth; col++) {
                const rand = Math.random();
                let type: BrickType = 'standard';
                let hp = 1;
                let spiritType: SpiritType | undefined;

                if (rand < spiritGuardRatio) {
                    type = 'spirit_guard';
                    spiritType = spiritTypes[Math.floor(Math.random() * spiritTypes.length)];
                } else if (rand < spiritGuardRatio + explosiveRatio) {
                    type = 'explosive';
                } else if (rand < spiritGuardRatio + explosiveRatio + bonusRatio) {
                    type = 'bonus';
                } else if (rand < spiritGuardRatio + explosiveRatio + bonusRatio + shortPaddleRatio) {
                    type = 'short_paddle';
                } else if (rand < spiritGuardRatio + explosiveRatio + bonusRatio + shortPaddleRatio + speedUpRatio) {
                    type = 'speed_up';
                } else if (rand < spiritGuardRatio + explosiveRatio + bonusRatio + shortPaddleRatio + speedUpRatio + toughRatio) {
                    type = 'tough';
                    hp = isExpert ? 3 : 2;
                }

                const px = col * this.brickWidth;
                const py = row * this.brickHeight;

                // 预计算像素坐标存入 Int32Array
                const idx = this._totalBricks;
                this._brickPixelX[idx] = px;
                this._brickPixelY[idx] = py;
                this._brickPixelRight[idx] = px + this.brickWidth;
                this._brickPixelBottom[idx] = py + this.brickHeight;

                const brick: Brick = {
                    id: `brick-${brickId++}`,
                    gridX: col,
                    gridY: row,
                    type,
                    hp,
                    maxHp: hp,
                    revealed: false,
                    spiritType,
                    pixelX: px,
                    pixelY: py,
                    pixelRight: px + this.brickWidth,
                    pixelBottom: py + this.brickHeight
                };

                this.bricks.push(brick);
                this._totalBricks++;

                // Insert into spatial grid
                this.spatialGrid.insert(this.bricks.length - 1, px, py, this.brickWidth, this.brickHeight);
            }
        }
    }

    // ═══════════════════════════════════════════════════════════════
    // BALL MANAGEMENT
    // ═══════════════════════════════════════════════════════════════

    private _createBall(active = false) {
        const ball: Ball = {
            pos: { x: this.paddle.x, y: this.paddle.y - 20 },
            velocity: { x: 0, y: 0 },
            radius: 8,
            trail: new Float32Array(MAX_TRAIL_LEN * 2),
            trailHead: 0,
            trailCount: 0,
            active,
            isFireball: false
        };
        this.balls.push(ball);
    }

    private _respawnBall() {
        // Clear active power-ups on respawn
        this.activePowerUps = [];
        this.fallingPowerUps = [];
        this.paddle.width = this.paddle.baseWidth;
        this._updatePaddleCache();
        this._createBall(false);
    }

    private _getCurrentSpeed(): number {
        let factor = 1;
        for (const p of this.activePowerUps) {
            if (p.type === 'slow_motion') factor *= SLOW_MO_FACTOR;
            if (p.type === 'speed_up') factor *= SPEED_UP_FACTOR;
        }
        return this.baseSpeed * factor;
    }

    // ═══════════════════════════════════════════════════════════════
    // INPUT HANDLING
    // ═══════════════════════════════════════════════════════════════

    private _handlePaddleMove(e: PointerEvent) {
        const canvas = this.canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        this.targetPaddleX = e.clientX - rect.left;
    }

    private _handleTap() {
        // Launch stationary balls
        for (const ball of this.balls) {
            if (!ball.active && ball.velocity.x === 0 && ball.velocity.y === 0) {
                const angle = -Math.PI / 2 + (Math.random() - 0.5) * 0.4;
                const speed = this._getCurrentSpeed();
                ball.velocity = {
                    x: Math.cos(angle) * speed,
                    y: Math.sin(angle) * speed
                };
                ball.active = true;
                this._playSFX('tok');
                this._tryHaptic('light');
            }
        }

        // Handle tap to continue
        if (this._showTapToContinue) {
            this._showTapToContinue = false;
            if (this.onWon) this.onWon();
        }
    }

    // ═══════════════════════════════════════════════════════════════
    // AUDIO & HAPTIC
    // ═══════════════════════════════════════════════════════════════

    private _playSFX(type: string) {
        // Use AudioPool for performance
        // Audio files are preloaded
        try {
            audioManager.playCollisionSFX();
        } catch {}
    }

    private _tryHaptic(type: 'light' | 'medium' | 'heavy') {
        const now = performance.now();
        if (now - this._lastHapticTime < HAPTIC_THROTTLE_MS) return;
        this._lastHapticTime = now;
        try {
            if (type === 'light') audioManager.triggerLightHaptic();
            else audioManager.triggerHaptic();
        } catch {}
    }

    // ═══════════════════════════════════════════════════════════════
    // POWER-UP SYSTEM
    // ═══════════════════════════════════════════════════════════════

    private _activatePowerUp(type: PowerUpType) {
        const now = performance.now();

        // Deduplication: same-type power-ups are not stacked
        const existing = this.activePowerUps.find(p => p.type === type);
        if (existing) return;

        switch (type) {
            case 'wide_paddle':
                this.paddle.width = this.paddle.baseWidth * WIDE_PADDLE_FACTOR;
                this._updatePaddleCache();
                this.activePowerUps.push({ type, expiresAt: now + POWERUP_LIFETIME_MS });
                break;

            case 'short_paddle':
                this.paddle.width = this.paddle.baseWidth * SHORT_PADDLE_FACTOR;
                this._updatePaddleCache();
                this.activePowerUps.push({ type, expiresAt: now + POWERUP_LIFETIME_MS });
                break;

            case 'slow_motion':
                this.activePowerUps.push({ type, expiresAt: now + 5000 });
                break;

            case 'speed_up':
                this.activePowerUps.push({ type, expiresAt: now + SPEEDUP_LIFETIME_MS });
                break;

            case 'multi_ball':
                if (this.balls.filter(b => b.active).length >= MAX_BALLS) break;
                for (let i = 0; i < 2; i++) {
                    const angle = Math.random() * Math.PI - Math.PI / 2;
                    const speed = this._getCurrentSpeed();
                    const ball: Ball = {
                        pos: { x: this.canvasW / 2, y: this.canvasH / 2 },
                        velocity: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed },
                        radius: 8,
                        trail: new Float32Array(MAX_TRAIL_LEN * 2),
                        trailHead: 0,
                        trailCount: 0,
                        active: true,
                        isFireball: false
                    };
                    this.balls.push(ball);
                }
                break;

            case 'fireball':
                for (const ball of this.balls) {
                    if (ball.active) {
                        ball.isFireball = true;
                        const spd = Math.hypot(ball.velocity.x, ball.velocity.y);
                        const speed = spd * FIREBALL_SPEED_FACTOR;
                        const ang = Math.atan2(ball.velocity.y, ball.velocity.x);
                        ball.velocity.x = Math.cos(ang) * speed;
                        ball.velocity.y = Math.sin(ang) * speed;
                    }
                }
                this.activePowerUps.push({ type, expiresAt: now + FIRE_BALL_LIFETIME_MS });
                break;

            case 'laser_beam':
                // Laser beam: eliminate entire column
                this._fireLaserBeam();
                break;

            case 'ball_saver':
                // Ball saver: active until used
                this.activePowerUps.push({ type, expiresAt: Infinity });
                break;
        }
    }

    private _fireLaserBeam() {
        // Find column under paddle
        const col = Math.floor(this.paddle.x / this.brickWidth);
        for (const brick of this.bricks) {
            if (brick.gridX === col && !brick.revealed && brick.type !== 'shield') {
                this._hitBrick(brick);
            }
        }
    }

    private _dropPowerUp(brick: Brick) {
        const levelId = this.levelId;
        const isAdvanced = levelId >= 16;
        const isExpert = levelId >= 24;

        let types: PowerUpType[] = ['multi_ball', 'wide_paddle'];
        const negativeTypes: PowerUpType[] = ['short_paddle', 'speed_up'];
        const useNegative = isAdvanced && Math.random() < 0.3;

        if (useNegative) {
            types = negativeTypes;
        }

        const type = types[Math.floor(Math.random() * types.length)];
        const x = (brick.gridX + 0.5) * this.brickWidth;
        const y = (brick.gridY + 0.5) * this.brickHeight;

        // Path pre-computation
        const pathSize = 80;
        const pathX = new Float32Array(pathSize);
        const pathY = new Float32Array(pathSize);
        for (let i = 0; i < pathSize; i++) {
            pathX[i] = x;
            pathY[i] = y + i * 8;
        }

        this.fallingPowerUps.push({
            type,
            x,
            y,
            pathSize,
            pathX,
            pathY,
            pathIndex: 0,
            pathSizeTotal: pathSize
        });
    }

    private _updatePowerUps(dt: number) {
        const now = performance.now();

        // Expire active power-ups
        for (let i = this.activePowerUps.length - 1; i >= 0; i--) {
            const p = this.activePowerUps[i];
            if (now >= p.expiresAt) {
                if (p.type === 'wide_paddle') {
                    this.paddle.width = this.paddle.baseWidth;
                    this._updatePaddleCache();
                } else if (p.type === 'short_paddle') {
                    this.paddle.width = this.paddle.baseWidth;
                    this._updatePaddleCache();
                } else if (p.type === 'fireball') {
                    for (const ball of this.balls) {
                        if (ball.isFireball) {
                            ball.isFireball = false;
                            const spd = Math.hypot(ball.velocity.x, ball.velocity.y);
                            ball.velocity.x = (ball.velocity.x / spd) * this.baseSpeed;
                            ball.velocity.y = (ball.velocity.y / spd) * this.baseSpeed;
                        }
                    }
                }
                this.activePowerUps.splice(i, 1);
            }
        }

        // Update falling power-ups
        for (let i = this.fallingPowerUps.length - 1; i >= 0; i--) {
            const p = this.fallingPowerUps[i];
            p.pathIndex++;
            if (p.pathIndex < p.pathSize) {
                p.x = p.pathX[p.pathIndex];
                p.y = p.pathY[p.pathIndex];
            }

            // Check paddle collision
            if (
                p.y + 16 >= this._paddleTop &&
                p.y - 16 <= this._paddleBottom &&
                p.x >= this.paddle.x - this._paddleHalfW &&
                p.x <= this.paddle.x + this._paddleHalfW
            ) {
                this._activatePowerUp(p.type);
                this.fallingPowerUps.splice(i, 1);
                continue;
            }

            // Timeout (8 seconds)
            if (p.pathIndex >= p.pathSize) {
                this.fallingPowerUps.splice(i, 1);
            }
        }
    }

    // ═══════════════════════════════════════════════════════════════
    // COLLISION DETECTION
    // ═══════════════════════════════════════════════════════════════

    private _checkPaddleCollisions() {
        for (const ball of this.balls) {
            if (!ball.active) continue;

            const px = ball.pos.x;
            const py = ball.pos.y;
            const r = ball.radius;

            // AABB check
            if (
                px + r >= this.paddle.x - this._paddleHalfW &&
                px - r <= this.paddle.x + this._paddleHalfW &&
                py + r >= this._paddleTop &&
                py - r <= this._paddleBottom &&
                ball.velocity.y > 0
            ) {
                // Reflect upward
                ball.pos.y = this._paddleTop - r;

                // Deflection based on hit position (±30°)
                const hitOffset = (ball.pos.x - this.paddle.x) / this._paddleHalfW;
                const deflection = hitOffset * (Math.PI / 6);
                const speed = Math.hypot(ball.velocity.x, ball.velocity.y);
                const angle = -Math.PI / 2 + deflection;

                ball.velocity.x = Math.cos(angle) * speed;
                ball.velocity.y = Math.sin(angle) * speed;

                this._playSFX('tok');
                this._tryHaptic('light');
            }
        }
    }

    private _checkBrickCollisions() {
        for (const ball of this.balls) {
            if (!ball.active) continue;

            // Query candidates using spatial grid
            const candidates = this.spatialGrid.queryCandidates(ball.pos.x, ball.pos.y, ball.radius);
            this.candidateBuffer = candidates;

            for (const idx of candidates) {
                const brick = this.bricks[idx];
                if (brick.revealed || brick.type === 'shield') continue;

                // 使用预计算的 Int32Array 坐标
                const bx = this._brickPixelX[idx];
                const by = this._brickPixelY[idx];
                const br = this._brickPixelRight[idx];
                const bb = this._brickPixelBottom[idx];

                // Closest point on brick to ball center
                const closestX = Math.max(bx, Math.min(ball.pos.x, br));
                const closestY = Math.max(by, Math.min(ball.pos.y, bb));
                const distX = ball.pos.x - closestX;
                const distY = ball.pos.y - closestY;
                const distSq = distX * distX + distY * distY;

                if (distSq < ball.radius * ball.radius) {
                    // Collision detected
                    this._hitBrick(brick);

                    // Reflect ball (unless fireball)
                    if (!ball.isFireball) {
                        if (Math.abs(distX) > Math.abs(distY)) {
                            ball.velocity.x *= -1;
                        } else {
                            ball.velocity.y *= -1;
                        }
                    }

                    this._playSFX('crack');
                    this._tryHaptic('medium');
                    break; // One brick per frame per ball
                }
            }
        }
    }

    private _checkSpiritCollisions() {
        for (const ball of this.balls) {
            if (!ball.active) continue;

            for (let i = this.spirits.length - 1; i >= 0; i--) {
                const spirit = this.spirits[i];
                const dist = Math.hypot(ball.pos.x - spirit.position.x, ball.pos.y - spirit.position.y);
                if (dist < ball.radius + spirit.radius) {
                    // Deflect ball by ±20°
                    const deflection = (Math.random() - 0.5) * (Math.PI / 9);
                    const speed = Math.hypot(ball.velocity.x, ball.velocity.y);
                    const ang = Math.atan2(ball.velocity.y, ball.velocity.x) + deflection;
                    ball.velocity.x = Math.cos(ang) * speed;
                    ball.velocity.y = Math.sin(ang) * speed;

                    // Remove spirit and grant slow-mo
                    this.spirits.splice(i, 1);
                    this._activatePowerUp('slow_motion');
                    this._tryHaptic('medium');
                }
            }
        }
    }

    // ═══════════════════════════════════════════════════════════════
    // BRICK HIT & EFFECTS
    // ═══════════════════════════════════════════════════════════════

    private _hitBrick(brick: Brick) {
        brick.hp--;
        if (brick.hp > 0) return;

        brick.revealed = true;
        this._revealedCount++;

        // 增量更新已揭露合成层（使用预计算坐标）
        this.revealedCtx.fillStyle = 'rgba(0,0,0,0)';
        const brickIdx = this.bricks.indexOf(brick);
        if (brickIdx >= 0) {
            this.revealedCtx.clearRect(
                this._brickPixelX[brickIdx],
                this._brickPixelY[brickIdx],
                this.brickWidth,
                this.brickHeight
            );
        } else {
            this.revealedCtx.clearRect(brick.pixelX, brick.pixelY, this.brickWidth, this.brickHeight);
        }

        // Special brick effects
        switch (brick.type) {
            case 'spirit_guard':
                this._releaseSpirit(brick);
                break;
            case 'explosive':
                this._explodeBrick(brick);
                break;
            case 'bonus':
            case 'short_paddle':
            case 'speed_up':
                this._dropPowerUp(brick);
                break;
        }

        // Check win condition
        const revealed = this._revealedCount / this._totalBricks;
        if (revealed >= this.unlockThreshold && !this._ultimateActive) {
            this._triggerUltimateEffect();
        }
    }

    private _releaseSpirit(brick: Brick) {
        if (!brick.spiritType) return;
        const x = (brick.gridX + 0.5) * this.brickWidth;
        const y = (brick.gridY + 0.5) * this.brickHeight;
        const spirit = new SmallSpirit(x, y, brick.spiritType);
        const angle = Math.random() * Math.PI * 2;
        const speed = 120;
        spirit.velocity = { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed };
        this.spirits.push(spirit);
    }

    private _explodeBrick(brick: Brick) {
        const neighbors = [
            [-1, -1], [0, -1], [1, -1],
            [-1, 0], [1, 0],
            [-1, 1], [0, 1], [1, 1]
        ];
        for (const [dx, dy] of neighbors) {
            const nx = brick.gridX + dx;
            const ny = brick.gridY + dy;
            const nb = this.bricks.find(b => b.gridX === nx && b.gridY === ny);
            if (nb && !nb.revealed && nb.type !== 'shield') {
                nb.revealed = true;
                this._revealedCount++;
            }
        }
        this._tryHaptic('heavy');
    }

    // ═══════════════════════════════════════════════════════════════
    // ULTIMATE EFFECT (Win Animation)
    // ═══════════════════════════════════════════════════════════════

    private _triggerUltimateEffect() {
        this._ultimateActive = true;
        this._ultimateExplosionFrame = 0;

        // Spawn explosion particles
        for (let i = 0; i < 60; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 2 + Math.random() * 6;
            this._ultimateExplosionParticles.push({
                x: Math.random() * this.canvasW,
                y: Math.random() * this.canvasH * 0.65,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                life: 1.0,
                color: DARK_BRICK_COLORS[Math.floor(Math.random() * DARK_BRICK_COLORS.length)]
            });
        }

        // Reveal all bricks
        for (const brick of this.bricks) {
            if (brick.type !== 'shield') {
                brick.revealed = true;
            }
        }
        this._revealedCount = this._totalBricks;

        // Play wow voice
        try {
            audioManager.playWowVoice();
        } catch {}
    }

    private _updateUltimateEffect() {
        if (!this._ultimateActive) return;

        this._ultimateExplosionFrame++;

        // Update particles
        for (const p of this._ultimateExplosionParticles) {
            p.x += p.vx;
            p.y += p.vy;
            p.vy += 0.1; // gravity
            p.life -= 0.02;
        }
        this._ultimateExplosionParticles = this._ultimateExplosionParticles.filter(p => p.life > 0);

        // Update linear pulse (no Math.sin for iOS compatibility)
        this._pulsePhase = (this._pulsePhase + 0.016) % 1;

        // After explosion frames, show tap to continue
        if (this._ultimateExplosionFrame >= ULTIMATE_EXPLOSION_FRAMES && !this._showTapToContinue) {
            this._showTapToContinue = true;
        }
    }

    // ═══════════════════════════════════════════════════════════════
    // GAME LOOP
    // ═══════════════════════════════════════════════════════════════

    start() {
        if (!this.isRunning) {
            this.isRunning = true;
            this._boundLoop();
        }
    }

    stop() {
        this.isRunning = false;
        cancelAnimationFrame(this.animationId);
    }

    private _loop(timestamp = 0) {
        if (!this.isRunning) return;

        const dt = Math.min((timestamp - this.lastFrameTime) / 1000, 0.05);
        this.lastFrameTime = timestamp;

        this._update(dt);
        this._render();

        this.animationId = requestAnimationFrame(this._boundLoop);
    }

    private _update(dt: number) {
        if (this.isWon || this.isLost) return;

        // Ultimate effect animation
        if (this._ultimateActive) {
            this._updateUltimateEffect();
            if (this._showTapToContinue) return; // Wait for tap
        }

        this.timeElapsed += dt;

        // Update paddle
        if (this.targetPaddleX !== null) {
            this.paddle.x = Math.max(this._paddleHalfW, Math.min(this.canvasW - this._paddleHalfW, this.targetPaddleX));
        }

        // Update balls
        for (const ball of this.balls) {
            if (!ball.active) {
                ball.pos.x = this.paddle.x;
                ball.pos.y = this.paddle.y - 20;
                continue;
            }

            // Update position
            const speed = this._getCurrentSpeed();
            const currentSpeed = Math.hypot(ball.velocity.x, ball.velocity.y);
            if (currentSpeed > 0) {
                const nx = ball.velocity.x / currentSpeed;
                const ny = ball.velocity.y / currentSpeed;
                ball.velocity.x = nx * speed;
                ball.velocity.y = ny * speed;
            }

            ball.pos.x += ball.velocity.x * dt;
            ball.pos.y += ball.velocity.y * dt;

            // Update trail (circular buffer)
            const idx = ball.trailHead * 2;
            ball.trail[idx] = ball.pos.x;
            ball.trail[idx + 1] = ball.pos.y;
            ball.trailHead = (ball.trailHead + 1) % MAX_TRAIL_LEN;
            if (ball.trailCount < MAX_TRAIL_LEN) ball.trailCount++;

            // Boundary collisions
            if (ball.pos.x - ball.radius <= 0) {
                ball.pos.x = ball.radius;
                ball.velocity.x = Math.abs(ball.velocity.x);
                this._tryHaptic('light');
            }
            if (ball.pos.x + ball.radius >= this.canvasW) {
                ball.pos.x = this.canvasW - ball.radius;
                ball.velocity.x = -Math.abs(ball.velocity.x);
                this._tryHaptic('light');
            }
            if (ball.pos.y - ball.radius <= 0) {
                ball.pos.y = ball.radius;
                ball.velocity.y = Math.abs(ball.velocity.y);
                this._tryHaptic('light');
            }

            // Bottom death zone
            const canvas = this.canvasRef.current;
            if (canvas && ball.pos.y - ball.radius > canvas.height) {
                ball.active = false;
                ball.trailCount = 0;
            }
        }

        // Check paddle collision
        this._checkPaddleCollisions();

        // Check brick collisions
        this._checkBrickCollisions();

        // Check spirit collisions
        this._checkSpiritCollisions();

        // Update spirits
        const brickArea = { width: this.canvasW, height: this.canvasH * 0.65 };
        for (const spirit of this.spirits) {
            spirit.update(dt, brickArea);
        }

        // Update power-ups
        this._updatePowerUps(dt);

        // Check ball loss
        const activeBalls = this.balls.filter(b => b.active);
        if (activeBalls.length === 0 && this.balls.length > 0) {
            this.balls = [];
            this.ballsRemaining--;

            if (this.ballsRemaining <= 0) {
                this._lose();
            } else {
                this._respawnBall();
            }
        }
    }

    private _win() {
        if (this.isWon) return;
        this.isWon = true;
        this.stop();
        try {
            audioManager.playVictorySFX();
            audioManager.triggerHaptic();
        } catch {}
        setTimeout(() => {
            if (this.onWon) this.onWon();
        }, 1500);
    }

    private _lose() {
        if (this.isLost) return;
        this.isLost = true;
        this.stop();
        try {
            audioManager.triggerHaptic();
        } catch {}
        if (this.onLost) this.onLost();
    }

    // ═══════════════════════════════════════════════════════════════
    // RENDERING
    // ═══════════════════════════════════════════════════════════════

    private _render() {
        if (!this.ctx || !this.canvasRef.current) return;
        const canvas = this.canvasRef.current;
        const ctx = this.ctx;

        ctx.clearRect(0, 0, canvas.width, canvas.height);

        // Draw blurred background
        if (this.blurredBgCanvas) {
            ctx.drawImage(this.blurredBgCanvas, 0, 0);
        }

        // Draw revealed background
        if (this.bgImage && this.bgImage.complete) {
            const scale = Math.max(canvas.width / this.bgImage.width, canvas.height / this.bgImage.height);
            const imgW = this.bgImage.width * scale;
            const imgH = this.bgImage.height * scale;
            const ox = canvas.width / 2 - imgW / 2;
            const oy = canvas.height / 2 - imgH / 2;

            ctx.save();
            // Clip to revealed areas
            for (const brick of this.bricks) {
                if (brick.revealed) {
                    ctx.beginPath();
                    ctx.rect(brick.pixelX, brick.pixelY, this.brickWidth, this.brickHeight);
                }
            }
            ctx.clip();
            ctx.drawImage(this.bgImage, ox, oy, imgW, imgH);
            ctx.restore();
        }

        // Draw bricks
        this._drawBricks(ctx);

        // Draw falling power-ups
        this._drawFallingPowerUps(ctx);

        // Draw paddle
        this._drawPaddle(ctx);

        // Draw balls
        this._drawBalls(ctx);

        // Draw spirits
        for (const spirit of this.spirits) {
            spirit.draw(ctx);
        }

        // Draw ultimate effect particles
        this._drawUltimateEffect(ctx);

        // Draw TAP TO CONTINUE
        if (this._showTapToContinue) {
            this._drawTapToContinue(ctx);
        }
    }

    private _drawBricks(ctx: CanvasRenderingContext2D) {
        for (let i = 0; i < this.bricks.length; i++) {
            const brick = this.bricks[i];
            if (brick.revealed) continue;

            const x = brick.pixelX;
            const y = brick.pixelY;
            const w = this.brickWidth;
            const h = this.brickHeight;

            // Fill color based on type
            let fillStyle: string;
            let borderStyle = 'rgba(255,255,255,0.8)';

            switch (brick.type) {
                case 'standard':
                    fillStyle = DARK_BRICK_COLORS[Math.floor(Math.random() * DARK_BRICK_COLORS.length)];
                    break;
                case 'tough':
                    fillStyle = '#1e40af';
                    borderStyle = '#3b82f6';
                    break;
                case 'spirit_guard':
                    fillStyle = '#c2410c';
                    borderStyle = '#fb923c';
                    break;
                case 'explosive':
                    fillStyle = '#dc2626';
                    borderStyle = '#ef4444';
                    break;
                case 'shield':
                    fillStyle = '#64748b';
                    borderStyle = '#94a3b8';
                    break;
                case 'bonus':
                    fillStyle = '#ca8a04';
                    borderStyle = '#fbbf24';
                    break;
                case 'short_paddle':
                    fillStyle = '#991b1b';
                    borderStyle = '#ef4444';
                    break;
                case 'speed_up':
                    fillStyle = '#9a3412';
                    borderStyle = '#f97316';
                    break;
                default:
                    fillStyle = '#1a1a2e';
            }

            // Draw brick with iOS-compatible rounded corners (using arc)
            ctx.fillStyle = fillStyle;
            ctx.fillRect(x + 1, y + 1, w - 2, h - 2);

            // Border
            ctx.strokeStyle = borderStyle;
            ctx.lineWidth = 1.5;
            ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);

            // HP indicator for tough bricks
            if (brick.type === 'tough' && brick.hp > 1) {
                ctx.fillStyle = '#fff';
                ctx.font = 'bold 12px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(brick.hp.toString(), x + w / 2, y + h / 2);
            }

            // Spirit icon for spirit_guard bricks
            if (brick.type === 'spirit_guard' && brick.spiritType) {
                ctx.fillStyle = '#fbbf24';
                ctx.font = '10px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                const icon = brick.spiritType === 'butterfly' ? '🦋' : brick.spiritType === 'scorpion' ? '🦂' : '🕷️';
                ctx.fillText(icon, x + w / 2, y + h / 2);
            }

            // Power-up icon for bonus/negative bricks
            if ((brick.type === 'bonus' || brick.type === 'short_paddle' || brick.type === 'speed_up') && brick.hp === brick.maxHp) {
                ctx.fillStyle = '#fff';
                ctx.font = '9px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                let icon = '⬆️';
                if (brick.type === 'short_paddle') icon = '⬇️';
                if (brick.type === 'speed_up') icon = '⚡';
                ctx.fillText(icon, x + w / 2, y + h / 2);
            }
        }
    }

    private _drawPaddle(ctx: CanvasRenderingContext2D) {
        const x = this.paddle.x - this._paddleHalfW;
        const y = this._paddleTop;
        const w = this.paddle.width;
        const h = this._paddleBottom - this._paddleTop;

        // Paddle gradient (cached, not per-frame)
        ctx.fillStyle = '#eab308';
        ctx.fillRect(x, y, w, h);

        // Highlight
        ctx.fillStyle = 'rgba(255,255,255,0.3)';
        ctx.fillRect(x, y, w, h / 3);
    }

    private _drawBalls(ctx: CanvasRenderingContext2D) {
        for (const ball of this.balls) {
            if (!ball.active && ball.velocity.x === 0 && ball.velocity.y === 0) {
                // Stationary ball on paddle
                ctx.beginPath();
                ctx.arc(ball.pos.x, ball.pos.y, ball.radius, 0, 6.283185);
                ctx.fillStyle = '#eab308';
                ctx.fill();
                ctx.strokeStyle = '#fff';
                ctx.lineWidth = 2;
                ctx.stroke();
                continue;
            }

            // Draw trail
            if (ball.trailCount > 1) {
                ctx.strokeStyle = ball.isFireball ? 'rgba(255,107,53,0.4)' : 'rgba(234,179,8,0.4)';
                ctx.lineWidth = 3;
                ctx.beginPath();
                for (let i = 0; i < ball.trailCount; i++) {
                    const idx = ((ball.trailHead - ball.trailCount + i + MAX_TRAIL_LEN) % MAX_TRAIL_LEN) * 2;
                    const tx = ball.trail[idx];
                    const ty = ball.trail[idx + 1];
                    if (i === 0) ctx.moveTo(tx, ty);
                    else ctx.lineTo(tx, ty);
                }
                ctx.stroke();
            }

            // Draw ball
            ctx.beginPath();
            ctx.arc(ball.pos.x, ball.pos.y, ball.radius, 0, 6.283185);
            ctx.fillStyle = ball.isFireball ? '#ff6b35' : '#eab308';
            ctx.fill();
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 2;
            ctx.stroke();
        }
    }

    private _drawFallingPowerUps(ctx: CanvasRenderingContext2D) {
        for (const p of this.fallingPowerUps) {
            this._drawPowerUpIcon(ctx, p.x, p.y, p.type, 16);
        }
    }

    private _drawPowerUpIcon(ctx: CanvasRenderingContext2D, x: number, y: number, type: PowerUpType, size: number) {
        const color = ICON_COLORS[type] || '#fff';

        // Glow effect (simple, no shadowBlur)
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.3;
        ctx.beginPath();
        ctx.arc(x, y, size + 4, 0, 6.283185);
        ctx.fill();
        ctx.globalAlpha = 1.0;

        // Icon shape
        ctx.fillStyle = color;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;

        switch (type) {
            case 'fireball':
                // Flame shape (circle)
                ctx.beginPath();
                ctx.arc(x, y, size, 0, 6.283185);
                ctx.fill();
                break;

            case 'laser_beam':
                // Lightning bolt (rectangle)
                ctx.fillRect(x - size / 3, y - size, size * 0.66, size * 2);
                ctx.strokeRect(x - size / 3, y - size, size * 0.66, size * 2);
                break;

            case 'multi_ball':
                // Three circles
                ctx.beginPath();
                ctx.arc(x - size / 2, y, size / 2, 0, 6.283185);
                ctx.arc(x + size / 2, y, size / 2, 0, 6.283185);
                ctx.arc(x, y - size / 2, size / 2, 0, 6.283185);
                ctx.fill();
                break;

            case 'wide_paddle':
                // Wide rectangle
                ctx.fillRect(x - size, y - size / 4, size * 2, size / 2);
                ctx.strokeRect(x - size, y - size / 4, size * 2, size / 2);
                break;

            case 'slow_motion':
                // Hourglass (two triangles)
                ctx.beginPath();
                ctx.moveTo(x - size / 2, y - size / 2);
                ctx.lineTo(x + size / 2, y - size / 2);
                ctx.lineTo(x, y);
                ctx.closePath();
                ctx.fill();
                ctx.beginPath();
                ctx.moveTo(x - size / 2, y + size / 2);
                ctx.lineTo(x + size / 2, y + size / 2);
                ctx.lineTo(x, y);
                ctx.closePath();
                ctx.fill();
                break;

            case 'ball_saver':
                // Shield shape (circle with border)
                ctx.beginPath();
                ctx.arc(x, y, size, 0, 6.283185);
                ctx.fill();
                ctx.strokeStyle = '#fff';
                ctx.stroke();
                break;

            case 'short_paddle':
                // Narrow rectangle (warning)
                ctx.fillRect(x - size / 2, y - size / 4, size, size / 2);
                ctx.strokeRect(x - size / 2, y - size / 4, size, size / 2);
                break;

            case 'speed_up':
                // Arrow up (triangle)
                ctx.beginPath();
                ctx.moveTo(x, y - size);
                ctx.lineTo(x + size / 2, y + size / 2);
                ctx.lineTo(x - size / 2, y + size / 2);
                ctx.closePath();
                ctx.fill();
                break;
        }
    }

    private _drawUltimateEffect(ctx: CanvasRenderingContext2D) {
        // Draw explosion particles
        for (const p of this._ultimateExplosionParticles) {
            ctx.globalAlpha = p.life;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 4, 0, 6.283185);
            ctx.fill();
        }
        ctx.globalAlpha = 1.0;
    }

    private _drawTapToContinue(ctx: CanvasRenderingContext2D) {
        // Linear pulse (no Math.sin for iOS compatibility)
        ctx.globalAlpha = 0.5 + this._pulsePhase * 0.5;
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('TAP TO CONTINUE', this.canvasW / 2, this.canvasH / 2);
        ctx.globalAlpha = 1.0;
    }

    // ═══════════════════════════════════════════════════════════════
    // PUBLIC API
    // ═══════════════════════════════════════════════════════════════

    getRevealedPercent(): number {
        if (this._totalBricks === 0) return 0;
        return this._revealedCount / this._totalBricks;
    }

    get activeBallsCount(): number {
        return this.balls.filter(b => b.active).length;
    }

    get hasActivePowerUps(): boolean {
        return this.activePowerUps.length > 0;
    }

    get remainingBalls(): number {
        return this.ballsRemaining;
    }
}
