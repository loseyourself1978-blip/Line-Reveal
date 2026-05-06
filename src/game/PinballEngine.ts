/**
 * Pinball Engine — v1.11.0
 *
 * 重大重构（v1.11.0）：
 * 1. 砖块外观：暗灰/纯黑不透明立体展示（同Classic模式迷雾黑色）
 * 2. 道具显示：道具图案显示在砖块上
 * 3. 道具掉落：击中砖块后道具掉落，横板拾取激活
 * 4. 道具叠加：道具有时效性，可以叠加使用
 * 5. 初始状态：所有砖块遮挡背景，只显示人物轮廓（Sobel边缘检测）
 * 6. 无教程提示：删除"Slide to move paddle"等UI
 */

import type { RefObject } from 'react';
import type { Point } from './math';

// ═══════════════════════════════════════════════════════════════════════════
// Type Definitions
// ═══════════════════════════════════════════════════════════════════════════

export type BrickType = 'standard' | 'tough' | 'spirit_guard' | 'explosive' | 'shield' | 'bonus';

export type PowerUpType = 'multi_ball' | 'wide_paddle' | 'slow_motion' | 'laser' | 'fireball' | 'short_paddle' | 'speed_up';

export type SpiritType = 'butterfly' | 'scorpion' | 'spider';

export interface Brick {
    id: string;
    gridX: number;
    gridY: number;
    type: BrickType;
    hp: number;
    maxHp: number;
    revealed: boolean;
    pixelX: number;
    pixelY: number;
    pixelRight: number;
    pixelBottom: number;
    powerUpType?: PowerUpType;  // 道具类型绑定砖块
    spiritType?: SpiritType;
}

export interface Ball {
    pos: Point;
    velocity: Point;
    radius: number;
    active: boolean;
    isFireball: boolean;
    trail: Float32Array;
    trailHead: number;
    trailCount: number;
}

export interface SmallSpirit {
    pos: Point;
    velocity: Point;
    type: SpiritType;
    radius: number;
    pulsePhase: number;
    active: boolean;
}

// 掉落道具
export interface FallingPowerUp {
    type: PowerUpType;
    x: number;          // 当前X坐标
    y: number;          // 当前Y坐标
    velocityY: number;   // 下落速度
    createdAt: number;   // 创建时间戳
    expiresAt: number;   // 过期时间戳
    active: boolean;
}

// ═══════════════════════════════════════════════════════════════════════════
// Constants
// ═══════════════════════════════════════════════════════════════════════════

const GRID_WIDTH = 20;
const GRID_HEIGHT = 30;
const MAX_TRAIL_LEN = 12;
const MAX_BALLS = 6;
const MAX_FALLING_POWERUPS = 10;
const BALL_RADIUS = 8;
const BALL_SPEED = 400;
const PADDLE_WIDTH_RATIO = 0.22;
const POWERUP_DURATION = 8000;
const FIREBALL_DURATION = 5000;
const SLOW_MO_DURATION = 5000;
const FALLING_POWERUP_SPEED = 150;  // px/s
const FALLING_POWERUP_LIFETIME = 8000;  // 8秒

// 砖块暗色配色（纯黑/暗灰，遮挡背景）
const BRICK_COLORS: Record<BrickType, { fill: string; stroke: string }> = {
    standard: { fill: '#0d0d0d', stroke: '#1a1a1a' },
    tough: { fill: '#1a1a2e', stroke: '#2d4a6e' },
    spirit_guard: { fill: '#1a1a1a', stroke: '#e67e22' },
    explosive: { fill: '#0d0d0d', stroke: '#c0392b' },
    shield: { fill: '#2c3e50', stroke: '#7f8c8d' },
    bonus: { fill: '#1a1a1a', stroke: '#f39c12' }
};

const BONUS_POWERUPS: PowerUpType[] = ['multi_ball', 'wide_paddle', 'slow_motion', 'laser', 'fireball'];

// ═══════════════════════════════════════════════════════════════════════════
// Brick Layout Generator
// ═══════════════════════════════════════════════════════════════════════════

interface LayoutConfig {
    gridWidth: number;
    gridHeight: number;
    levelId: number;
    includeSpirits: boolean;
    includeShields: boolean;
}

class BrickLayout {
    static async generateFromImage(imageSrc: string, config: LayoutConfig): Promise<Brick[]> {
        const img = await this.loadImage(imageSrc);
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

        canvas.width = config.gridWidth;
        canvas.height = config.gridHeight;
        ctx.drawImage(img, 0, 0, config.gridWidth, config.gridHeight);

        const imageData = ctx.getImageData(0, 0, config.gridWidth, config.gridHeight);
        const edgeMap = this.detectEdges(imageData);

        return this.createBricksFromEdgeMap(edgeMap, config);
    }

    private static loadImage(src: string): Promise<HTMLImageElement> {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = new URL(src, window.location.origin).href;
        });
    }

    private static detectEdges(imageData: ImageData): number[][] {
        const { width, height, data } = imageData;
        const grayscale = new Float32Array(width * height);
        for (let i = 0; i < data.length; i += 4) {
            grayscale[i / 4] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        }

        const kernelX = [[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]];
        const kernelY = [[-1, -2, -1], [0, 0, 0], [1, 2, 1]];

        const edges = Array.from({ length: height }, () => Array(width).fill(0));

        for (let row = 1; row < height - 1; row++) {
            for (let col = 1; col < width - 1; col++) {
                let gx = 0, gy = 0;
                for (let ky = -1; ky <= 1; ky++) {
                    for (let kx = -1; kx <= 1; kx++) {
                        const idx = (row + ky) * width + (col + kx);
                        gx += grayscale[idx] * kernelX[ky + 1][kx + 1];
                        gy += grayscale[idx] * kernelY[ky + 1][kx + 1];
                    }
                }
                edges[row][col] = Math.sqrt(gx * gx + gy * gy);
            }
        }

        return edges;
    }

    private static createBricksFromEdgeMap(edgeMap: number[][], config: LayoutConfig): Brick[] {
        const height = edgeMap.length;
        const width = edgeMap[0].length;
        const bricks: Brick[] = [];

        let maxEdge = 0;
        for (let row = 0; row < height; row++) {
            for (let col = 0; col < width; col++) {
                if (edgeMap[row][col] > maxEdge) maxEdge = edgeMap[row][col];
            }
        }

        const threshold = maxEdge * 0.15;
        const insideMap: boolean[][] = Array.from({ length: height }, () => Array(width).fill(false));

        for (let row = 0; row < height; row++) {
            for (let col = 0; col < width; col++) {
                insideMap[row][col] = edgeMap[row][col] < threshold;
            }
        }

        const outsideMap = this.floodFillOutside(insideMap);

        let brickId = 0;
        const spiritTypes: SpiritType[] = ['butterfly', 'scorpion', 'spider'];

        for (let row = 0; row < height; row++) {
            for (let col = 0; col < width; col++) {
                const isInside = !outsideMap[row][col];

                if (isInside) {
                    const rand = Math.random();
                    let type: BrickType = 'standard';
                    let hp = 1;
                    let spiritType: SpiritType | undefined;
                    let powerUpType: PowerUpType | undefined;

                    if (config.includeSpirits && rand < 0.12) {
                        type = 'spirit_guard';
                        spiritType = spiritTypes[Math.floor(Math.random() * spiritTypes.length)];
                    } else if (rand < 0.22) {
                        type = 'explosive';
                    } else if (rand < 0.32) {
                        type = 'bonus';
                        powerUpType = BONUS_POWERUPS[Math.floor(Math.random() * BONUS_POWERUPS.length)];
                    } else if (config.levelId > 10 && rand < 0.52) {
                        type = 'tough';
                        hp = config.levelId > 20 ? 3 : 2;
                    }

                    bricks.push({
                        id: `brick-${brickId++}`,
                        gridX: col,
                        gridY: row,
                        type,
                        hp,
                        maxHp: hp,
                        revealed: false,
                        pixelX: 0, pixelY: 0, pixelRight: 0, pixelBottom: 0,
                        spiritType,
                        powerUpType
                    });
                } else if (config.includeShields && Math.random() < 0.3) {
                    bricks.push({
                        id: `brick-${brickId++}`,
                        gridX: col,
                        gridY: row,
                        type: 'shield',
                        hp: Infinity,
                        maxHp: Infinity,
                        revealed: false,
                        pixelX: 0, pixelY: 0, pixelRight: 0, pixelBottom: 0
                    });
                }
            }
        }

        return bricks;
    }

    private static floodFillOutside(insideMap: boolean[][]): boolean[][] {
        const height = insideMap.length;
        const width = insideMap[0].length;
        const outsideMap: boolean[][] = Array.from({ length: height }, () => Array(width).fill(false));
        const visited: boolean[][] = Array.from({ length: height }, () => Array(width).fill(false));

        const queue: [number, number][] = [];
        const corners: [number, number][] = [
            [0, 0], [0, width - 1], [height - 1, 0], [height - 1, width - 1]
        ];

        corners.forEach(([r, c]) => {
            if (r >= 0 && r < height && c >= 0 && c < width && !insideMap[r][c]) {
                queue.push([r, c]);
                visited[r][c] = true;
                outsideMap[r][c] = true;
            }
        });

        while (queue.length > 0) {
            const [row, col] = queue.shift()!;
            const neighbors: [number, number][] = [
                [row - 1, col], [row + 1, col], [row, col - 1], [row, col + 1]
            ];

            neighbors.forEach(([nr, nc]) => {
                if (nr >= 0 && nr < height && nc >= 0 && nc < width &&
                    !visited[nr][nc] && !insideMap[nr][nc]) {
                    visited[nr][nc] = true;
                    outsideMap[nr][nc] = true;
                    queue.push([nr, nc]);
                }
            });
        }

        return outsideMap;
    }

    static generateTestLayout(config: LayoutConfig): Brick[] {
        const bricks: Brick[] = [];
        let id = 0;

        for (let row = 0; row < Math.floor(config.gridHeight * 0.6); row++) {
            for (let col = 0; col < config.gridWidth; col++) {
                const rand = Math.random();
                let type: BrickType = 'standard';
                let hp = 1;
                let powerUpType: PowerUpType | undefined;

                if (config.includeSpirits && rand < 0.1) {
                    type = 'spirit_guard';
                } else if (rand < 0.15) {
                    type = 'explosive';
                } else if (rand < 0.2) {
                    type = 'bonus';
                    powerUpType = BONUS_POWERUPS[Math.floor(Math.random() * BONUS_POWERUPS.length)];
                }

                bricks.push({
                    id: `brick-${id++}`,
                    gridX: col,
                    gridY: row,
                    type,
                    hp,
                    maxHp: hp,
                    revealed: false,
                    pixelX: 0, pixelY: 0, pixelRight: 0, pixelBottom: 0,
                    powerUpType
                });
            }
        }

        return bricks;
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// Pinball Engine
// ═══════════════════════════════════════════════════════════════════════════

export class PinballEngine {
    private canvasRef: RefObject<HTMLCanvasElement | null>;
    private ctx: CanvasRenderingContext2D | null = null;
    private bgImage: HTMLImageElement | null = null;
    private blurredBgCanvas: HTMLCanvasElement | null = null;
    private revealedCanvas: HTMLCanvasElement | null = null;
    private revealedCtx: CanvasRenderingContext2D | null = null;

    private isRunning = false;
    private animationId = 0;
    private lastFrameTime = 0;
    private _imageLoadTimeout = 0;

    private canvasWidth = 0;
    private canvasHeight = 0;
    private brickW = 0;
    private brickH = 0;

    private bricks: Brick[] = [];
    private revealedCount = 0;
    private totalBricks = 0;
    private _brickGridMap: Map<string, number> = new Map();

    private balls: Ball[] = [];
    private launchPending = false;

    private paddleX = 0;
    private paddleY = 0;
    private paddleHalfW = 0;
    private paddleTop = 0;
    private paddleBottom = 0;
    private paddleFlashTime = 0;

    private spirits: SmallSpirit[] = [];

    // 掉落道具
    private fallingPowerUps: FallingPowerUp[] = [];

    // 道具效果时间戳（用于叠加）
    private widePaddleExpiresAt = 0;
    private slowMoExpiresAt = 0;
    private fireballExpiresAt = 0;
    private shortPaddleExpiresAt = 0;
    private speedUpExpiresAt = 0;

    public lives = 3;
    public isWon = false;
    public winAnimProgress = 0;
    public showTapHint = false;
    public wowPlayed = false;
    public levelTimeElapsed = 0;
    public unlockThreshold = 0.7;

    public onLivesZero: (() => void) | null = null;
    public onWonClick: (() => void) | null = null;

    private _candidateBuffer: number[] = [];

    constructor(canvasRef: RefObject<HTMLCanvasElement | null>) {
        this.canvasRef = canvasRef;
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
        console.log('PinballEngine.init: Starting with config:', { levelId: config.levelId, bgImage: config.bgImage });

        const canvas = this.canvasRef.current;
        if (!canvas) {
            console.error('PinballEngine.init: Canvas not found!');
            return;
        }

        this.ctx = canvas.getContext('2d');
        if (!this.ctx) {
            console.error('PinballEngine.init: Canvas context not found!');
            return;
        }

        this.stop();
        this.isWon = false;
        this.winAnimProgress = 0;
        this.showTapHint = false;
        this.wowPlayed = false;
        this.levelTimeElapsed = 0;
        this.lives = 3;
        this.unlockThreshold = config.unlockThreshold ?? 0.7;
        this.onLivesZero = config.onLivesZero ?? null;
        this.onWonClick = config.onWonClick ?? null;

        // 清空掉落道具
        this.fallingPowerUps = [];

        this.revealedCanvas = document.createElement('canvas');
        this.revealedCtx = this.revealedCanvas.getContext('2d')!;

        this.bgImage = new Image();

        // 先设置回调，再设置src（避免缓存图片的onload丢失）
        this.bgImage.onload = async () => {
            console.log('PinballEngine: onload fired!');
            clearTimeout(this._imageLoadTimeout);
            console.log('PinballEngine: About to load bricks...');
            await this.loadBricks(config);
            console.log('PinballEngine: Bricks loaded, about to resize...');
            this.resize();
            console.log('PinballEngine: Resize done, preparing background and starting...');
            // resize() 之后才 prepareBackground()，确保 canvasWidth/Height 已设置
            if (this.bgImage) this.prepareBackground();
            this.lastFrameTime = performance.now();
            this.start();
            console.log('PinballEngine: Started!');
        };
        this.bgImage.onerror = async () => {
            console.warn('PinballEngine: onerror fired!');
            clearTimeout(this._imageLoadTimeout);
            console.warn('PinballEngine: bgImage onerror, using test layout');
            await this.loadBricks(config);
            this.resize();
            this.lastFrameTime = performance.now();
            this.start();
        };

        this.bgImage.src = new URL(config.bgImage, window.location.origin).href;
        console.log('PinballEngine: Image src set to:', this.bgImage.src);

        // 超时保护：5秒后强制开始（缩短到5秒加速调试）
        this._imageLoadTimeout = window.setTimeout(async () => {
            console.warn('PinballEngine: Image load timeout, forcing start');
            await this.loadBricks(config);
            this.resize();
            this.lastFrameTime = performance.now();
            this.start();
        }, 5000);

        this.resize();
        window.addEventListener('resize', () => this.resize());

        this.initPaddle();
        this.initBalls();

        // ❌ 不再这里start，等砖块加载完再start
    }

    private resize() {
        const canvas = this.canvasRef.current;
        if (!canvas || !this.ctx) return;

        const rect = canvas.getBoundingClientRect();
        this.canvasWidth = Math.round(rect.width);
        this.canvasHeight = Math.round(rect.height);
        canvas.width = this.canvasWidth;
        canvas.height = this.canvasHeight;

        console.log(`PinballEngine.resize: canvas=${this.canvasWidth}x${this.canvasHeight}, bricks=${this.bricks.length}`);

        if (this.revealedCanvas) {
            this.revealedCanvas.width = this.canvasWidth;
            this.revealedCanvas.height = this.canvasHeight;
        }

        this.brickW = this.canvasWidth / GRID_WIDTH;
        this.brickH = this.canvasHeight / GRID_HEIGHT;

        for (const brick of this.bricks) {
            brick.pixelX = brick.gridX * this.brickW;
            brick.pixelY = brick.gridY * this.brickH;
            brick.pixelRight = brick.pixelX + this.brickW;
            brick.pixelBottom = brick.pixelY + this.brickH;
        }

        // 调试：打印第一个砖块的坐标
        if (this.bricks.length > 0) {
            const firstBrick = this.bricks[0];
            console.log(`PinballEngine: First brick coords - grid(${firstBrick.gridX},${firstBrick.gridY}) pixel(${firstBrick.pixelX.toFixed(1)},${firstBrick.pixelY.toFixed(1)}) size(${this.brickW.toFixed(1)}x${this.brickH.toFixed(1)})`);
        }

        // 重建空间分区网格（在砖块坐标设置之后）
        this._brickGridMap.clear();
        for (let i = 0; i < this.bricks.length; i++) {
            const b = this.bricks[i];
            const key = `${Math.floor(b.pixelX / (this.canvasWidth / 4))},${Math.floor(b.pixelY / (this.canvasHeight / 6))}`;
            this._brickGridMap.set(key, i);
        }

        this.initPaddle();
    }

    private initPaddle() {
        this.paddleY = this.canvasHeight - 40;
        this.paddleHalfW = (this.canvasWidth * PADDLE_WIDTH_RATIO) / 2;
        this.paddleX = this.canvasWidth / 2;
        this.paddleTop = this.paddleY - 12;
        this.paddleBottom = this.paddleY + 12;
    }

    private initBalls() {
        this.balls = [];
        for (let i = 0; i < MAX_BALLS; i++) {
            this.balls.push(this.createBall());
        }
        this.balls[0].active = false;
        this.launchPending = true;
    }

    private createBall(): Ball {
        return {
            pos: { x: this.paddleX, y: this.paddleY - 20 },
            velocity: { x: 0, y: 0 },
            radius: BALL_RADIUS,
            active: false,
            isFireball: false,
            trail: new Float32Array(MAX_TRAIL_LEN * 2),
            trailHead: 0,
            trailCount: 0
        };
    }

    private prepareBackground() {
        if (!this.bgImage || !this.bgImage.complete || this.bgImage.naturalWidth === 0) {
            console.warn('prepareBackground: bgImage not ready, skip');
            return;
        }

        if (this.canvasWidth === 0 || this.canvasHeight === 0) {
            console.warn('prepareBackground: canvas dimensions not set yet, skip');
            return;
        }

        // 1. 创建透明背景的轮廓Canvas
        this.blurredBgCanvas = document.createElement('canvas');
        const ctx = this.blurredBgCanvas.getContext('2d', { willReadFrequently: true })!;
        this.blurredBgCanvas.width = this.canvasWidth;
        this.blurredBgCanvas.height = this.canvasHeight;

        // 2. 临时Canvas处理背景图，做Sobel边缘检测
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = this.canvasWidth;
        tempCanvas.height = this.canvasHeight;
        const tempCtx = tempCanvas.getContext('2d')!;
        
        const scale = Math.max(this.canvasWidth / this.bgImage.width, this.canvasHeight / this.bgImage.height);
        const imgW = this.bgImage.width * scale;
        const imgH = this.bgImage.height * scale;
        const x = (this.canvasWidth - imgW) / 2;
        const y = (this.canvasHeight - imgH) / 2;
        tempCtx.drawImage(this.bgImage, x, y, imgW, imgH);
        
        const imageData = tempCtx.getImageData(0, 0, this.canvasWidth, this.canvasHeight);
        const edges = this.sobelEdgeDetection(imageData);

        // 3. 在透明Canvas上只绘制边缘线条（白色1px，仅轮廓可见）
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const threshold = 30;

        // 绘制边缘线条
        for (let row = 1; row < this.canvasHeight - 1; row++) {
            for (let col = 1; col < this.canvasWidth - 1; col++) {
                const idx = row * this.canvasWidth + col;
                if (edges[idx] > threshold) {
                    ctx.beginPath();
                    ctx.moveTo(col, row);
                    ctx.lineTo(col + 1, row + 1);
                    ctx.stroke();
                }
            }
        }

        console.log('prepareBackground: 轮廓Canvas生成完成，尺寸：', this.canvasWidth, this.canvasHeight);
    }

    private sobelEdgeDetection(imageData: ImageData): Float32Array {
        const { width, height, data } = imageData;
        const grayscale = new Float32Array(width * height);
        for (let i = 0; i < data.length; i += 4) {
            grayscale[i / 4] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        }

        const kernelX = [[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]];
        const kernelY = [[-1, -2, -1], [0, 0, 0], [1, 2, 1]];

        const edges = new Float32Array(width * height);

        for (let row = 1; row < height - 1; row++) {
            for (let col = 1; col < width - 1; col++) {
                let gx = 0, gy = 0;
                for (let ky = -1; ky <= 1; ky++) {
                    for (let kx = -1; kx <= 1; kx++) {
                        const idx = (row + ky) * width + (col + kx);
                        gx += grayscale[idx] * kernelX[ky + 1][kx + 1];
                        gy += grayscale[idx] * kernelY[ky + 1][kx + 1];
                    }
                }
                edges[row * width + col] = Math.sqrt(gx * gx + gy * gy);
            }
        }

        return edges;
    }

    private async loadBricks(config: {
        bgImage: string;
        levelId: number;
        includeSpirits?: boolean;
        includeShields?: boolean;
    }) {
        console.log('PinballEngine.loadBricks: Starting, config.includeSpirits=', config.includeSpirits);

        try {
            console.log('PinballEngine: Loading bricks from image:', config.bgImage);
            this.bricks = await BrickLayout.generateFromImage(config.bgImage, {
                gridWidth: GRID_WIDTH,
                gridHeight: GRID_HEIGHT,
                levelId: config.levelId,
                includeSpirits: config.includeSpirits ?? false,
                includeShields: config.includeShields ?? false
            });
            console.log('PinballEngine: Bricks loaded from image:', this.bricks.length);
        } catch (e) {
            console.warn('PinballEngine: Failed to load bricks from image, using test layout', e);
            this.bricks = BrickLayout.generateTestLayout({
                gridWidth: GRID_WIDTH,
                gridHeight: GRID_HEIGHT,
                levelId: config.levelId,
                includeSpirits: config.includeSpirits ?? false,
                includeShields: config.includeShields ?? false
            });
            console.log('PinballEngine: Bricks loaded from test layout:', this.bricks.length);
        }

        console.log('PinballEngine.loadBricks: Final bricks count:', this.bricks.length);

        this.totalBricks = this.bricks.length;
        this.revealedCount = 0;

        // 延迟初始化 _brickGridMap，直到 resize() 设置了 canvasWidth/Height
        this._brickGridMap.clear();
    }

    private start() { if (!this.isRunning) { this.isRunning = true; this.loop(); } }
    private stop() {
        this.isRunning = false;
        cancelAnimationFrame(this.animationId);
        clearTimeout(this._imageLoadTimeout);
    }

    private loop(timestamp = 0) {
        if (!this.isRunning) return;
        const dt = (timestamp - this.lastFrameTime) / 1000;
        this.lastFrameTime = timestamp;
        this.update(dt);
        this.render();
        this.animationId = requestAnimationFrame(this.loop.bind(this));
    }

    private update(dt: number) {
        if (this.isWon) {
            if (this.winAnimProgress < 1) {
                this.winAnimProgress = Math.min(1, this.winAnimProgress + dt * 0.33);
            }
            if (this.winAnimProgress >= 0.5 && !this.showTapHint) {
                this.showTapHint = true;
            }
            return;
        }

        this.levelTimeElapsed += dt;

        const now = performance.now();

        if (this.paddleFlashTime > 0) {
            this.paddleFlashTime = Math.max(0, this.paddleFlashTime - dt);
        }

        let speedMultiplier = 1;
        if (now < this.speedUpExpiresAt) speedMultiplier *= 1.35;
        if (now < this.slowMoExpiresAt) speedMultiplier *= 0.6;

        let currentPaddleHalfW = this.paddleHalfW;
        if (now < this.widePaddleExpiresAt) currentPaddleHalfW *= 1.5;
        if (now < this.shortPaddleExpiresAt) currentPaddleHalfW *= 0.65;

        // 更新弹球
        for (const ball of this.balls) {
            if (!ball.active) continue;

            ball.pos.x += ball.velocity.x * speedMultiplier * dt;
            ball.pos.y += ball.velocity.y * speedMultiplier * dt;

            const trailIdx = ball.trailHead * 2;
            ball.trail[trailIdx] = ball.pos.x;
            ball.trail[trailIdx + 1] = ball.pos.y;
            ball.trailHead = (ball.trailHead + 1) % MAX_TRAIL_LEN;
            ball.trailCount = Math.min(MAX_TRAIL_LEN, ball.trailCount + 1);

            if (ball.pos.x - ball.radius < 0) {
                ball.pos.x = ball.radius;
                ball.velocity.x *= -1;
            }
            if (ball.pos.x + ball.radius > this.canvasWidth) {
                ball.pos.x = this.canvasWidth - ball.radius;
                ball.velocity.x *= -1;
            }
            if (ball.pos.y - ball.radius < 0) {
                ball.pos.y = ball.radius;
                ball.velocity.y *= -1;
            }

            if (ball.pos.y + ball.radius > this.canvasHeight) {
                ball.active = false;
                this.launchPending = true;
                this.onBallLost();
                continue;
            }

            if (this.checkPaddleCollision(ball, currentPaddleHalfW)) {
                this.paddleFlashTime = 0.1;
            }

            // 更新fireball状态
            ball.isFireball = now < this.fireballExpiresAt;

            this.checkBrickCollisions(ball);
        }

        // 更新精灵
        for (const spirit of this.spirits) {
            if (!spirit.active) continue;

            spirit.pos.x += spirit.velocity.x * dt;
            spirit.pos.y += spirit.velocity.y * dt;
            spirit.pulsePhase += dt * 4;

            if (spirit.pos.x < 20 || spirit.pos.x > this.canvasWidth - 20) {
                spirit.velocity.x *= -1;
            }
            if (spirit.pos.y < 20 || spirit.pos.y > this.canvasHeight * 0.7) {
                spirit.velocity.y *= -1;
            }

            for (const ball of this.balls) {
                if (!ball.active) continue;
                const dx = ball.pos.x - spirit.pos.x;
                const dy = ball.pos.y - spirit.pos.y;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist < ball.radius + spirit.radius) {
                    const angle = Math.atan2(spirit.velocity.y, spirit.velocity.x);
                    const speed = Math.hypot(ball.velocity.x, ball.velocity.y);
                    const deflection = (Math.random() - 0.5) * 0.7;
                    ball.velocity.x = Math.cos(angle + deflection) * speed;
                    ball.velocity.y = Math.sin(angle + deflection) * speed;
                    spirit.active = false;
                    this.slowMoExpiresAt = now + SLOW_MO_DURATION;
                }
            }
        }

        // 更新掉落道具
        this.updateFallingPowerUps(dt);

        // 横板拾取道具检测
        this.checkPaddlePickup(currentPaddleHalfW);

        this.checkWinCondition();
    }

    private updateFallingPowerUps(dt: number) {
        const now = performance.now();

        for (const powerUp of this.fallingPowerUps) {
            if (!powerUp.active) continue;

            // 下落
            powerUp.y += powerUp.velocityY * dt;

            // 检查过期
            if (now >= powerUp.expiresAt) {
                powerUp.active = false;
                continue;
            }

            // 检查是否落出屏幕
            if (powerUp.y > this.canvasHeight + 20) {
                powerUp.active = false;
            }
        }

        // 清理过期道具
        this.fallingPowerUps = this.fallingPowerUps.filter(p => p.active);
    }

    private checkPaddlePickup(paddleHalfW: number) {
        const now = performance.now();

        for (const powerUp of this.fallingPowerUps) {
            if (!powerUp.active) continue;

            const paddleLeft = this.paddleX - paddleHalfW;
            const paddleRight = this.paddleX + paddleHalfW;

            // 检测横板拾取
            if (powerUp.x >= paddleLeft &&
                powerUp.x <= paddleRight &&
                powerUp.y >= this.paddleTop &&
                powerUp.y <= this.paddleBottom) {

                // 拾取成功，激活道具效果
                powerUp.active = false;
                console.log('checkPaddlePickup: 拾取道具', powerUp.type, 'x:', powerUp.x.toFixed(1), 'y:', powerUp.y.toFixed(1));
                this.activatePowerUp(powerUp.type);
            }
        }
    }

    private checkPaddleCollision(ball: Ball, paddleHalfW: number): boolean {
        const paddleLeft = this.paddleX - paddleHalfW;
        const paddleRight = this.paddleX + paddleHalfW;

        if (ball.pos.y + ball.radius >= this.paddleTop &&
            ball.pos.y - ball.radius <= this.paddleBottom &&
            ball.pos.x >= paddleLeft &&
            ball.pos.x <= paddleRight &&
            ball.velocity.y > 0) {

            ball.pos.y = this.paddleTop - ball.radius;

            const hitPos = (ball.pos.x - this.paddleX) / paddleHalfW;
            const angle = -Math.PI / 2 + hitPos * (Math.PI / 3);
            const speed = Math.hypot(ball.velocity.x, ball.velocity.y);

            ball.velocity.x = Math.cos(angle) * speed;
            ball.velocity.y = Math.sin(angle) * speed;

            return true;
        }
        return false;
    }

    private checkBrickCollisions(ball: Ball) {
        this._candidateBuffer.length = 0;
        const gridX = Math.floor(ball.pos.x / (this.canvasWidth / 4));
        const gridY = Math.floor(ball.pos.y / (this.canvasHeight / 6));

        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const key = `${gridX + dx},${gridY + dy}`;
                const idx = this._brickGridMap.get(key);
                if (idx !== undefined) {
                    this._candidateBuffer.push(idx);
                }
            }
        }

        for (const idx of this._candidateBuffer) {
            const brick = this.bricks[idx];
            if (brick.revealed) continue;

            if (ball.pos.x + ball.radius > brick.pixelX &&
                ball.pos.x - ball.radius < brick.pixelRight &&
                ball.pos.y + ball.radius > brick.pixelY &&
                ball.pos.y - ball.radius < brick.pixelBottom) {

                const overlapLeft = (ball.pos.x + ball.radius) - brick.pixelX;
                const overlapRight = brick.pixelRight - (ball.pos.x - ball.radius);
                const overlapTop = (ball.pos.y + ball.radius) - brick.pixelY;
                const overlapBottom = brick.pixelBottom - (ball.pos.y - ball.radius);

                const minOverlapX = Math.min(overlapLeft, overlapRight);
                const minOverlapY = Math.min(overlapTop, overlapBottom);

                if (!ball.isFireball) {
                    if (minOverlapX < minOverlapY) {
                        ball.velocity.x *= -1;
                        ball.pos.x += overlapLeft < overlapRight ? -minOverlapX : minOverlapX;
                    } else {
                        ball.velocity.y *= -1;
                        ball.pos.y += overlapTop < overlapBottom ? -minOverlapY : minOverlapY;
                    }
                }

                this.hitBrick(brick, idx);
                break;
            }
        }
    }

    private hitBrick(brick: Brick, idx: number) {
        if (brick.type === 'shield') return;

        brick.hp--;

        if (brick.hp <= 0) {
            brick.revealed = true;
            this.revealedCount++;

            // Bonus砖块：掉落道具
            if (brick.type === 'bonus' && brick.powerUpType) {
                this.spawnFallingPowerUp(brick.powerUpType, brick.pixelX + (brick.pixelRight - brick.pixelX) / 2, brick.pixelY);
            }

            // 精灵守护者
            if (brick.type === 'spirit_guard' && brick.spiritType) {
                this.spawnSpirit(brick.spiritType);
            }

            // Explosive爆炸
            if (brick.type === 'explosive') {
                this.explodeAdjacentBricks(brick);
            }

            this.updateRevealedArea(brick);
        }
    }

    // 生成掉落道具
    private spawnFallingPowerUp(type: PowerUpType, x: number, y: number) {
        const now = performance.now();

        // 限制同时存在的掉落道具数量
        const activeCount = this.fallingPowerUps.filter(p => p.active).length;
        if (activeCount >= MAX_FALLING_POWERUPS) return;

        const powerUp: FallingPowerUp = {
            type,
            x,
            y,
            velocityY: FALLING_POWERUP_SPEED,
            createdAt: now,
            expiresAt: now + FALLING_POWERUP_LIFETIME,
            active: true
        };

        this.fallingPowerUps.push(powerUp);
        console.log('spawnFallingPowerUp: 生成道具', type, 'x:', x.toFixed(1), 'y:', y.toFixed(1), '总数:', this.fallingPowerUps.length);
    }

    // 激活道具效果（拾取后调用）
    private activatePowerUp(type: PowerUpType) {
        const now = performance.now();

        switch (type) {
            case 'multi_ball':
                this.spawnExtraBalls(2);
                break;
            case 'wide_paddle':
                // 叠加效果：延长或设置过期时间
                this.widePaddleExpiresAt = now + POWERUP_DURATION;
                break;
            case 'slow_motion':
                // 叠加效果
                this.slowMoExpiresAt = now + SLOW_MO_DURATION;
                break;
            case 'fireball':
                // 叠加效果
                this.fireballExpiresAt = now + FIREBALL_DURATION;
                for (const ball of this.balls) {
                    if (ball.active) ball.isFireball = true;
                }
                break;
            case 'laser':
                this.fireLaserBeam();
                break;
            case 'short_paddle':
                this.shortPaddleExpiresAt = now + POWERUP_DURATION;
                break;
            case 'speed_up':
                this.speedUpExpiresAt = now + POWERUP_DURATION;
                break;
        }
    }

    private spawnExtraBalls(count: number) {
        let spawned = 0;
        for (const ball of this.balls) {
            if (!ball.active && spawned < count) {
                ball.active = true;
                ball.pos = { x: this.paddleX, y: this.paddleY - 20 };
                const angle = (Math.random() - 0.5) * Math.PI * 0.6 - Math.PI / 2;
                ball.velocity = {
                    x: Math.cos(angle) * BALL_SPEED,
                    y: Math.sin(angle) * BALL_SPEED
                };
                ball.trailCount = 0;
                ball.trailHead = 0;
                spawned++;
            }
        }
    }

    private spawnSpirit(type: SpiritType) {
        const spirit: SmallSpirit = {
            pos: { x: this.canvasWidth / 2, y: this.canvasHeight / 3 },
            velocity: {
                x: (Math.random() - 0.5) * 200,
                y: (Math.random() - 0.5) * 200
            },
            type,
            radius: 15,
            pulsePhase: 0,
            active: true
        };
        this.spirits.push(spirit);
    }

    private explodeAdjacentBricks(sourceBrick: Brick) {
        const gridX = sourceBrick.gridX;
        const gridY = sourceBrick.gridY;

        for (let i = 0; i < this.bricks.length; i++) {
            const brick = this.bricks[i];
            if (brick.revealed || brick.type === 'shield') continue;

            const dx = Math.abs(brick.gridX - gridX);
            const dy = Math.abs(brick.gridY - gridY);

            if (dx <= 1 && dy <= 1 && !(dx === 0 && dy === 0)) {
                brick.revealed = true;
                this.revealedCount++;
                this.updateRevealedArea(brick);
            }
        }
    }

    private updateRevealedArea(brick: Brick) {
        if (!this.revealedCtx || !this.revealedCanvas) return;
        this.revealedCtx.fillStyle = 'rgba(0,0,0,0)';
        this.revealedCtx.fillRect(brick.pixelX, brick.pixelY, this.brickW, this.brickH);
    }

    private fireLaserBeam() {
        const laserX = this.paddleX;

        for (const brick of this.bricks) {
            if (brick.revealed || brick.type === 'shield') continue;

            if (brick.pixelX < laserX && laserX < brick.pixelRight) {
                brick.revealed = true;
                this.revealedCount++;
                this.updateRevealedArea(brick);
            }
        }
    }

    private onBallLost() {
        this.lives--;
        if (this.lives <= 0) {
            this.stop();
            this.onLivesZero?.();
        } else {
            for (const ball of this.balls) {
                if (!ball.active) {
                    ball.pos = { x: this.paddleX, y: this.paddleY - 20 };
                    ball.velocity = { x: 0, y: 0 };
                    ball.trailCount = 0;
                    ball.trailHead = 0;
                    ball.active = false;
                    this.launchPending = true;
                    break;
                }
            }
        }
    }

    private checkWinCondition() {
        const percent = this.revealedCount / this.totalBricks;
        if (percent >= this.unlockThreshold) {
            this.triggerWin();
        }
    }

    private triggerWin() {
        this.isWon = true;
        this.winAnimProgress = 0;

        for (const brick of this.bricks) {
            if (!brick.revealed) {
                brick.revealed = true;
                this.revealedCount++;
            }
        }
    }

    private render() {
        if (!this.ctx || !this.canvasRef.current) return;

        const ctx = this.ctx;
        const { width, height } = this.canvasRef.current;

        ctx.clearRect(0, 0, width, height);

        // 1. 底层：绘制完整背景图（letter-box，保持比例）
        if (this.bgImage && this.bgImage.complete && this.bgImage.naturalWidth > 0) {
            const scale = Math.max(width / this.bgImage.width, height / this.bgImage.height);
            const imgW = this.bgImage.width * scale;
            const imgH = this.bgImage.height * scale;
            const x = (width - imgW) / 2;
            const y = (height - imgH) / 2;
            ctx.drawImage(this.bgImage, x, y, imgW, imgH);
        } else {
            ctx.save();
            ctx.fillStyle = '#1a1a2e';
            ctx.fillRect(0, 0, width, height);
            ctx.restore();
        }

        // 2. 中层：绘制Sobel轮廓（在砖块之下，显示人物轮廓）
        if (this.blurredBgCanvas) {
            ctx.drawImage(this.blurredBgCanvas, 0, 0, width, height);
        }

        // 绘制已揭示区域（显示完整背景图）
        // 使用clipRect只绘制已揭示的砖块区域
        for (const brick of this.bricks) {
            if (brick.revealed) {
                ctx.save();
                ctx.beginPath();
                ctx.rect(brick.pixelX, brick.pixelY, this.brickW, this.brickH);
                ctx.clip();
                // 重新绘制背景图（与步骤1相同的绘制方式）
                if (this.bgImage && this.bgImage.complete) {
                    const scale = Math.max(width / this.bgImage.width, height / this.bgImage.height);
                    const imgW = this.bgImage.width * scale;
                    const imgH = this.bgImage.height * scale;
                    const imgX = (width - imgW) / 2;
                    const imgY = (height - imgH) / 2;
                    ctx.drawImage(this.bgImage, imgX, imgY, imgW, imgH);
                }
                ctx.restore();
            }
        }

        // 3. 顶层：绘制半透明砖块（保留轮廓可见性）
        this.drawBricks(ctx);

        // 胜利动画
        if (this.isWon) {
            if (!this.wowPlayed) {
                this.wowPlayed = true;
            }

            if (this.showTapHint) {
                ctx.save();
                ctx.fillStyle = '#ffffff';
                ctx.font = 'bold 24px -apple-system, BlinkMacSystemFont, sans-serif';
                ctx.textAlign = 'center';
                ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
                ctx.shadowBlur = 10;
                ctx.fillText('TAP TO CONTINUE', width / 2, height - 100);
                ctx.restore();
            }
            return;
        }

        // 绘制其他元素
        this.drawFallingPowerUps(ctx);
        this.drawSpirits(ctx);
        this.drawBalls(ctx);
        this.drawPaddle(ctx);

        // 调试信息
        this.drawDebugInfo(ctx, width, height);
    }

    // 调试信息绘制函数
    private drawDebugInfo(ctx: CanvasRenderingContext2D, width: number, height: number) {
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillRect(width - 170, 10, 160, 80);
        ctx.fillStyle = '#ffffff';
        ctx.font = '12px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`Bricks: ${this.bricks.length}`, width - 160, 30);
        ctx.fillText(`Revealed: ${this.revealedCount}/${this.totalBricks}`, width - 160, 46);
        ctx.fillText(`Canvas: ${this.canvasWidth}x${this.canvasHeight}`, width - 160, 62);
        ctx.fillText(`Running: ${this.isRunning}`, width - 160, 78);
        ctx.restore();
    }

    private drawBricks(ctx: CanvasRenderingContext2D) {
        // 调试：记录砖块渲染
        if (this.bricks.length === 0) {
            console.warn('PinballEngine: drawBricks called but no bricks!');
            // 绘制一个大红色矩形表示没有砖块
            ctx.save();
            ctx.fillStyle = '#ff0000';
            ctx.fillRect(100, 100, 200, 200);
            ctx.restore();
            return;
        }

        const now = performance.now();

        for (const brick of this.bricks) {
            if (brick.revealed) continue;

            const { pixelX, pixelY, pixelRight, pixelBottom, type, hp, maxHp, powerUpType } = brick;
            const w = pixelRight - pixelX;
            const h = pixelBottom - pixelY;

            // 跳过无效尺寸的砖块
            if (w <= 0 || h <= 0) continue;

            const colors = BRICK_COLORS[type];

            // 砖块半透明填充（让背景轮廓透过来）
            ctx.save();
            ctx.globalAlpha = 0.85;  // 85%不透明，15%透明

            // 1. 3D渐变填充（顶部亮，底部暗，模拟立体感）
            const gradient = ctx.createLinearGradient(pixelX, pixelY, pixelX, pixelBottom);
            gradient.addColorStop(0, '#2a2a2a'); // 顶部稍亮
            gradient.addColorStop(1, colors.fill); // 底部用原暗色
            ctx.fillStyle = gradient;
            ctx.fillRect(pixelX, pixelY, w, h);

            // 2. 顶部高光（1px亮线，增强立体感）
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(pixelX, pixelY);
            ctx.lineTo(pixelX + w, pixelY);
            ctx.stroke();

            // 3. 边框
            ctx.strokeStyle = colors.stroke;
            ctx.lineWidth = 1;
            ctx.strokeRect(pixelX + 0.5, pixelY + 0.5, w - 1, h - 1);

            ctx.restore();

            // Tough砖块显示耐久
            if (type === 'tough' && hp < maxHp) {
                ctx.fillStyle = '#ffffff';
                ctx.font = 'bold 10px -apple-system, sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(`${hp}`, pixelX + w / 2, pixelY + h / 2);
            }

            // 道具图案显示在砖块上
            if (powerUpType) {
                this.drawPowerUpIcon(ctx, powerUpType, pixelX + w / 2, pixelY + h / 2);
            }

            // 精灵守护者图标
            if (type === 'spirit_guard') {
                this.drawSpiritGuardIcon(ctx, brick.spiritType!, pixelX + w / 2, pixelY + h / 2);
            }

            // Explosive裂纹
            if (type === 'explosive') {
                ctx.strokeStyle = '#c0392b';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(pixelX + w * 0.3, pixelY + h * 0.2);
                ctx.lineTo(pixelX + w * 0.5, pixelY + h * 0.5);
                ctx.lineTo(pixelX + w * 0.7, pixelY + h * 0.3);
                ctx.moveTo(pixelX + w * 0.5, pixelY + h * 0.5);
                ctx.lineTo(pixelX + w * 0.4, pixelY + h * 0.8);
                ctx.stroke();
            }

            // Shield金属质感
            if (type === 'shield') {
                ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
                ctx.fillRect(pixelX + 2, pixelY + 2, w - 4, 3);
            }
        }
    }

    // 绘制掉落道具
    private drawFallingPowerUps(ctx: CanvasRenderingContext2D) {
        const now = performance.now();

        for (const powerUp of this.fallingPowerUps) {
            if (!powerUp.active) continue;

            // 闪烁效果（接近过期时）
            const remaining = powerUp.expiresAt - now;
            if (remaining < 2000) {
                const blink = Math.sin(now / 100) > 0;
                if (!blink) continue;
            }

            const size = 16;
            const x = powerUp.x;
            const y = powerUp.y;

            ctx.save();

            // 发光效果
            ctx.shadowColor = this.getPowerUpColor(powerUp.type);
            ctx.shadowBlur = 10;

            // 背景圆
            ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
            ctx.beginPath();
            ctx.arc(x, y, size, 0, 6.28);
            ctx.fill();

            // 边框
            ctx.strokeStyle = this.getPowerUpColor(powerUp.type);
            ctx.lineWidth = 2;
            ctx.stroke();

            // 道具图标
            ctx.fillStyle = this.getPowerUpColor(powerUp.type);
            this.drawPowerUpIcon(ctx, powerUp.type, x, y);

            ctx.restore();
        }
    }

    private getPowerUpColor(type: PowerUpType): string {
        switch (type) {
            case 'multi_ball': return '#ff69b4';
            case 'wide_paddle': return '#ffd700';
            case 'slow_motion': return '#87ceeb';
            case 'laser': return '#00d4ff';
            case 'fireball': return '#ff6b35';
            case 'short_paddle': return '#e74c3c';
            case 'speed_up': return '#27ae60';
            default: return '#ffffff';
        }
    }

    private drawPowerUpIcon(ctx: CanvasRenderingContext2D, type: PowerUpType, cx: number, cy: number) {
        const size = 8;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        switch (type) {
            case 'multi_ball':
                ctx.fillStyle = '#ff69b4';
                ctx.beginPath();
                ctx.arc(cx - 3, cy - 2, 2.5, 0, 6.28);
                ctx.arc(cx + 3, cy - 2, 2.5, 0, 6.28);
                ctx.arc(cx, cy + 3, 2.5, 0, 6.28);
                ctx.fill();
                break;
            case 'wide_paddle':
                ctx.fillStyle = '#ffd700';
                ctx.fillRect(cx - 6, cy - 2, 12, 4);
                break;
            case 'slow_motion':
                ctx.fillStyle = '#87ceeb';
                ctx.beginPath();
                ctx.moveTo(cx, cy - 5);
                ctx.lineTo(cx + 4, cy);
                ctx.lineTo(cx, cy + 5);
                ctx.lineTo(cx - 4, cy);
                ctx.closePath();
                ctx.fill();
                break;
            case 'laser':
                ctx.strokeStyle = '#00d4ff';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(cx, cy - 6);
                ctx.lineTo(cx, cy + 6);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(cx - 4, cy);
                ctx.lineTo(cx + 4, cy);
                ctx.stroke();
                break;
            case 'fireball':
                ctx.fillStyle = '#ff6b35';
                ctx.beginPath();
                ctx.arc(cx, cy, size * 0.6, 0, 6.28);
                ctx.fill();
                break;
            case 'short_paddle':
                ctx.fillStyle = '#e74c3c';
                ctx.fillRect(cx - 4, cy - 1, 8, 2);
                break;
            case 'speed_up':
                ctx.fillStyle = '#27ae60';
                ctx.beginPath();
                ctx.moveTo(cx, cy - 5);
                ctx.lineTo(cx + 4, cy + 3);
                ctx.lineTo(cx - 4, cy + 3);
                ctx.closePath();
                ctx.fill();
                break;
        }

        ctx.restore();
    }

    private drawSpiritGuardIcon(ctx: CanvasRenderingContext2D, type: SpiritType, cx: number, cy: number) {
        ctx.save();
        ctx.fillStyle = '#e67e22';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        switch (type) {
            case 'butterfly':
                ctx.beginPath();
                ctx.ellipse(cx - 3, cy, 3, 5, -0.3, 0, 6.28);
                ctx.ellipse(cx + 3, cy, 3, 5, 0.3, 0, 6.28);
                ctx.fill();
                break;
            case 'scorpion':
                ctx.beginPath();
                ctx.arc(cx, cy, 4, 0, 6.28);
                ctx.fill();
                break;
            case 'spider':
                ctx.beginPath();
                ctx.arc(cx, cy, 3, 0, 6.28);
                ctx.fill();
                for (let i = 0; i < 4; i++) {
                    const angle = (i / 4) * 6.28;
                    ctx.beginPath();
                    ctx.moveTo(cx, cy);
                    ctx.lineTo(cx + Math.cos(angle) * 7, cy + Math.sin(angle) * 7);
                    ctx.strokeStyle = '#e67e22';
                    ctx.lineWidth = 1;
                    ctx.stroke();
                }
                break;
        }

        ctx.restore();
    }

    private drawSpirits(ctx: CanvasRenderingContext2D) {
        for (const spirit of this.spirits) {
            if (!spirit.active) continue;

            const pulse = Math.sin(spirit.pulsePhase) * 0.2 + 1;
            const size = spirit.radius * pulse;

            ctx.save();
            ctx.fillStyle = spirit.type === 'butterfly' ? '#ff69b4' :
                           spirit.type === 'scorpion' ? '#e67e22' : '#9b59b6';

            ctx.shadowColor = ctx.fillStyle as string;
            ctx.shadowBlur = 15;

            ctx.beginPath();
            ctx.arc(spirit.pos.x, spirit.pos.y, size, 0, 6.28);
            ctx.fill();

            if (spirit.type === 'butterfly') {
                ctx.beginPath();
                ctx.ellipse(spirit.pos.x - 6, spirit.pos.y - 4, 5, 8, -0.3, 0, 6.28);
                ctx.ellipse(spirit.pos.x + 6, spirit.pos.y - 4, 5, 8, 0.3, 0, 6.28);
                ctx.fill();
            }

            ctx.restore();
        }
    }

    private drawBalls(ctx: CanvasRenderingContext2D) {
        for (const ball of this.balls) {
            if (!ball.active) continue;

            // Trail
            ctx.save();
            for (let i = 0; i < ball.trailCount; i++) {
                const idx = (ball.trailHead - ball.trailCount + i + MAX_TRAIL_LEN) % MAX_TRAIL_LEN;
                const x = ball.trail[idx * 2];
                const y = ball.trail[idx * 2 + 1];
                const alpha = (i / ball.trailCount) * 0.5;
                const r = ball.radius * (i / ball.trailCount);

                ctx.globalAlpha = alpha;
                ctx.fillStyle = ball.isFireball ? '#ff6b35' : '#facc15';
                ctx.beginPath();
                ctx.arc(x, y, r, 0, 6.28);
                ctx.fill();
            }
            ctx.restore();

            // Ball
            ctx.save();
            if (ball.isFireball) {
                ctx.shadowColor = '#ff6b35';
                ctx.shadowBlur = 20;
                ctx.fillStyle = '#ff6b35';
            } else {
                ctx.fillStyle = '#facc15';
            }

            ctx.beginPath();
            ctx.arc(ball.pos.x, ball.pos.y, ball.radius, 0, 6.28);
            ctx.fill();

            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(ball.pos.x - 2, ball.pos.y - 2, ball.radius * 0.3, 0, 6.28);
            ctx.fill();

            ctx.restore();
        }
    }

    private drawPaddle(ctx: CanvasRenderingContext2D) {
        const now = performance.now();
        const isFlashing = this.paddleFlashTime > 0;
        const isWide = now < this.widePaddleExpiresAt;
        const isShort = now < this.shortPaddleExpiresAt;

        let halfW = this.paddleHalfW;
        if (isWide) halfW *= 1.5;
        if (isShort) halfW *= 0.65;

        const left = this.paddleX - halfW;
        const right = this.paddleX + halfW;
        const top = this.paddleTop;
        const bottom = this.paddleBottom;

        ctx.save();

        if (isFlashing) {
            ctx.shadowColor = '#ffffff';
            ctx.shadowBlur = 20;
        }

        const gradient = ctx.createLinearGradient(left, top, left, bottom);
        if (isFlashing) {
            gradient.addColorStop(0, '#ffffff');
            gradient.addColorStop(1, '#cccccc');
        } else {
            gradient.addColorStop(0, '#4a90d9');
            gradient.addColorStop(1, '#2d5a87');
        }

        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(left + 15, top + (bottom - top) / 2, (bottom - top) / 2, 0, 6.28);
        ctx.arc(right - 15, top + (bottom - top) / 2, (bottom - top) / 2, 0, 6.28);
        ctx.fill();

        ctx.fillRect(left + 15, top, right - left - 30, bottom - top);

        ctx.restore();
    }

    private lightenColor(hex: string, amount: number): string {
        const num = parseInt(hex.replace('#', ''), 16);
        const r = Math.min(255, (num >> 16) + amount);
        const g = Math.min(255, ((num >> 8) & 0x00ff) + amount);
        const b = Math.min(255, (num & 0x0000ff) + amount);
        return `rgb(${r},${g},${b})`;
    }

    // Public Methods
    handleTouch(x: number) {
        this.paddleX = Math.max(this.paddleHalfW, Math.min(this.canvasWidth - this.paddleHalfW, x));

        if (this.launchPending) {
            this.launchBall();
        }
    }

    private launchBall() {
        const ball = this.balls.find(b => !b.active);
        if (ball) {
            ball.active = true;
            ball.pos = { x: this.paddleX, y: this.paddleY - 20 };
            const angle = (Math.random() - 0.5) * 0.5 - Math.PI / 2;
            ball.velocity = {
                x: Math.cos(angle) * BALL_SPEED,
                y: Math.sin(angle) * BALL_SPEED
            };
            ball.trailCount = 0;
            ball.trailHead = 0;
            this.launchPending = false;
        }
    }

    handleTap() {
        if (this.isWon && this.showTapHint && this.onWonClick) {
            this.onWonClick();
        }
    }

    get revealPercent(): number {
        return this.totalBricks > 0 ? this.revealedCount / this.totalBricks : 0;
    }
}
