import type { RefObject } from 'react';
import { BigSpirit, SmallSpirit, type Spirit, type SpiritType, type SpiritTheme } from './entities';
import { circleSegmentIntersect, dist } from './math';
import type { Point } from './math';
import { isPointInPolygon, getPolygonArea, getClosestPointOnPolygon, splitPolygon } from './polygon';
import type { Polygon } from './polygon';
import { audioManager } from './AudioManager';
import { t } from '../i18n';

export class GameEngine {
    private canvasRef: RefObject<HTMLCanvasElement | null>;
    private bgImage: HTMLImageElement | null = null;
    private ctx: CanvasRenderingContext2D | null = null;
    private bufferCanvas: HTMLCanvasElement;
    private bufferCtx: CanvasRenderingContext2D;
    private blurredBgCanvas: HTMLCanvasElement;
    private blurredBgCtx: CanvasRenderingContext2D;
    private isRunning: boolean = false;
    private animationId: number = 0;
    private lastFrameTime: number = 0;
    private activePolygon: Polygon = [];
    private unlockedPolygons: Polygon[] = [];
    private originalActivePolygon: Polygon | null = null;
    private playerPos: Point = { x: 0, y: 0 };
    private playerSegmentIndex: number = 0;
    private isDrawing: boolean = false;
    private drawPath: Point[] = [];
    private drawStart: { point: Point, segmentIndex: number } | null = null;
    private spirits: Spirit[] = [];
    private bigSpirit: BigSpirit | null = null;
    public isWon = false;
    public winAnimProgress: number = 0; // v1.4.2: 迷雾消散动画进度 (0-1)
    public showTapHint = false;
    public hintVisible = true;
    public hintBlinkTime = 0;
    public wowPlayed = false; // v1.4.2: wow 语音是否已播放
    public onWonClick: (() => void) | null = null;
    public lastUnlockPercent = 0;
    public cumulativeUnlockedPercent = 0;
    public spiritSpeed: 1 | 2 | 3 = 2;
    public fogDensity: 1 | 2 | 3 = 2;
    public lives = 1;
    public initialLives = 1;
    public hapticEnabled = true;
    public levelTimeElapsed = 0;
    public onLivesZero: (() => void) | null = null;
    private cancelDrawInProgress = false;
    private readonly MIN_UNLOCK_RATIO = 0.03;
    private totalArea = 0;
    private readonly SPEED = 250;
    private readonly DRAW_SPEED = 300;

    // v1.2 爽感反馈：切割闪光、碎片、浮动文字、连击、困住 Boss
    private cutFlashes: { poly: Polygon; life: number }[] = [];
    private shards: { x: number; y: number; vx: number; vy: number; life: number; size: number; color: string }[] = [];
    private floatTexts: { x: number; y: number; text: string; color: string; life: number; size: number }[] = [];
    private lastCutTime = -10;
    public combo = 0;
    public bossTrapped = false;
    public biggestCut = 0;
    private fogCanvas: HTMLCanvasElement | null = null;
    private fogKey = '';
    private shakeT = 0;
    /** Boss 所在区域 ≤ 总面积这个比例、且一刀切掉当前区域 75% 以上 → 困住 Boss，直接通关 */
    private readonly BOSS_TRAP_RATIO = 0.35;

    constructor(canvasRef: RefObject<HTMLCanvasElement | null>) {
        this.canvasRef = canvasRef;
        this.bufferCanvas = document.createElement('canvas');
        this.bufferCtx = this.bufferCanvas.getContext('2d')!;
        this.blurredBgCanvas = document.createElement('canvas');
        this.blurredBgCtx = this.blurredBgCanvas.getContext('2d', { willReadFrequently: true })!;
    }

    init(config: { spirits: any[], bgImage: string, theme?: SpiritTheme, bossSpeed?: number, spiritSpeed?: 1 | 2 | 3, fogDensity?: 1 | 2 | 3, lives?: number, haptic?: boolean, onLivesZero?: () => void, onWonClick?: () => void }) {
        const canvas = this.canvasRef.current;
        if (!canvas || !this.bufferCtx) return;
        this.ctx = canvas.getContext('2d');
        if (!this.ctx) return;
        this.stop();
        this.activePolygon = [];
        this.originalActivePolygon = null;
        this.totalArea = 0;
        this.unlockedPolygons = [];
        this.isWon = false;
        this.winAnimProgress = 0; // v1.4.2: 初始化迷雾消散动画
        this.showTapHint = false;
        this.hintVisible = true;
        this.hintBlinkTime = 0;
        this.wowPlayed = false;
        this.onWonClick = config.onWonClick ?? null;
        this.levelTimeElapsed = 0;
        this.cumulativeUnlockedPercent = 0;
        this.cutFlashes = []; this.shards = []; this.floatTexts = [];
        this.combo = 0; this.lastCutTime = -10; this.bossTrapped = false; this.biggestCut = 0;
        this.fogCanvas = null; this.shakeT = 0;
        this.bgImage = new Image();
        this.bgImage.src = new URL(config.bgImage, window.location.origin).href;
        this.bgImage.onload = () => { if (this.bgImage) this.prepareSilhouetteBackground(); };
        this.bgImage.onerror = () => { console.error('Failed to load level background:', config.bgImage); this.prepareSilhouetteBackground(); };
        this.resize();
        window.addEventListener('resize', this.resize.bind(this));
        canvas.addEventListener('pointerdown', this.handleInput.bind(this));
        canvas.addEventListener('pointermove', this.handleInput.bind(this));
        canvas.addEventListener('pointerup', this.handleRelease.bind(this));
        this.spirits = [];
        this.spiritSpeed = config.spiritSpeed || 2;
        this.fogDensity = config.fogDensity || 2;
        this.initialLives = config.lives || 1;
        this.lives = this.initialLives;
        this.hapticEnabled = config.haptic ?? true;
        this.onLivesZero = config.onLivesZero ?? null;
        this.bigSpirit = new BigSpirit(canvas.width / 2, canvas.height / 2, config.theme ?? 'Christmas', (config.bossSpeed ?? 64) * (this.spiritSpeed === 3 ? 1.3 : this.spiritSpeed === 1 ? 0.75 : 1));
        this.spirits.push(this.bigSpirit);
        config.spirits.forEach(s => {
            let count = s.count;
            let speed = s.speed || 150;
            if (this.spiritSpeed === 3) { count = Math.floor(count * 1.5); speed = speed * 1.5; }
            else if (this.spiritSpeed === 1) { count = Math.max(1, Math.floor(count * 0.7)); speed = speed * 0.7; }
            for (let i = 0; i < count; i++) {
                const x = Math.random() * (this.canvasRef.current!.width - 100) + 50;
                const y = Math.random() * (this.canvasRef.current!.height - 100) + 50;
                const spirit = new SmallSpirit(x, y, s.type as SpiritType, config.theme ?? 'Christmas');
                const angle = Math.random() * Math.PI * 2;
                spirit.velocity = { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed };
                this.spirits.push(spirit);
            }
        });
        this.lastFrameTime = performance.now();
        this.start();
    }

    prepareSilhouetteBackground() {
        if (!this.bgImage || !this.bgImage.complete || this.bgImage.naturalWidth === 0) {
            const { width, height } = this.bufferCanvas;
            this.blurredBgCanvas.width = width;
            this.blurredBgCanvas.height = height;
            this.blurredBgCtx.fillStyle = '#000000';
            this.blurredBgCtx.fillRect(0, 0, width, height);
            return;
        }
        const { width, height } = this.bufferCanvas;
        this.blurredBgCanvas.width = width;
        this.blurredBgCanvas.height = height;
        const scale = Math.max(width / this.bgImage.width, height / this.bgImage.height);
        const imgWidth = this.bgImage.width * scale;
        const imgHeight = this.bgImage.height * scale;
        const x = width / 2 - imgWidth / 2;
        const y = height / 2 - imgHeight / 2;
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = width;
        tempCanvas.height = height;
        const tempCtx = tempCanvas.getContext('2d', { willReadFrequently: true })!;
        tempCtx.drawImage(this.bgImage, x, y, imgWidth, imgHeight);
        const imageData = tempCtx.getImageData(0, 0, width, height);
        const data = imageData.data;
        const grayscale = new Float32Array(width * height);
        for (let i = 0; i < data.length; i += 4) { grayscale[i / 4] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; }
        const edges = new Float32Array(width * height);
        const kernelX = [[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]];
        const kernelY = [[-1, -2, -1], [0, 0, 0], [1, 2, 1]];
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
        let maxEdge = 0;
        for (let i = 0; i < edges.length; i++) { if (edges[i] > maxEdge) maxEdge = edges[i]; }
        this.blurredBgCtx.fillStyle = '#000000';
        this.blurredBgCtx.fillRect(0, 0, width, height);
        const output = this.blurredBgCtx.getImageData(0, 0, width, height);
        const outData = output.data;
        const threshold = 30;
        for (let i = 0; i < edges.length; i++) {
            const edgeValue = maxEdge > 0 ? (edges[i] / maxEdge) * 255 : 0;
            if (edgeValue > threshold) {
                const brightness = Math.min(255, edgeValue * 2);
                outData[i * 4] = brightness;
                outData[i * 4 + 1] = brightness;
                outData[i * 4 + 2] = brightness;
                outData[i * 4 + 3] = 255;
            }
        }
        this.blurredBgCtx.putImageData(output, 0, 0);
        this.blurredBgCtx.filter = 'blur(1px)';
        this.blurredBgCtx.drawImage(this.blurredBgCanvas, 0, 0);
        this.blurredBgCtx.filter = 'none';
    }

    resize() {
        if (!this.canvasRef.current || !this.ctx) return;
        // v1.3.4 Bug Fix: 使用 canvas 元素的实际渲染尺寸，而非 window.innerWidth/innerHeight
        // 在 iOS Capacitor WKWebView 中 window.innerHeight 可能不含 safe area，
        // 导致 canvas.height < 实际屏幕高度，背景图底部出现黑边
        const rect = this.canvasRef.current.getBoundingClientRect();
        const cssWidth = rect.width > 0 ? rect.width : (this.canvasRef.current.offsetWidth || window.innerWidth);
        const cssHeight = rect.height > 0 ? rect.height : (this.canvasRef.current.offsetHeight || window.innerHeight);
        const width = Math.round(cssWidth);
        const height = Math.round(cssHeight);
        this.canvasRef.current.width = width;
        this.canvasRef.current.height = height;
        this.bufferCanvas.width = width;
        this.bufferCanvas.height = height;
        this.prepareSilhouetteBackground();
        if (this.activePolygon.length === 0) {
            this.activePolygon = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
            this.totalArea = width * height;
            this.playerPos = { x: width / 2, y: height };
            const snap = getClosestPointOnPolygon(this.playerPos, this.activePolygon);
            this.playerPos = snap.point;
            this.playerSegmentIndex = snap.segmentIndex;
        }
    }

    targetInputPos: Point | null = null;

    handleInput(e: PointerEvent) {
        if (!this.canvasRef.current) return;
        const rect = this.canvasRef.current.getBoundingClientRect();
        this.targetInputPos = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        // 胜利后点击显示 ResultScreen
        if (this.isWon && this.showTapHint && this.onWonClick) {
            this.onWonClick();
        }
    }

    handleRelease() {
        this.targetInputPos = null;
        if (this.isDrawing) {
            this.isDrawing = false;
            audioManager.stopDrawSFX();
        }
    }

    cancelDraw() {
        if (!this.cancelDrawInProgress) {
            this.cancelDrawInProgress = true;
            this.lives--;
            if (this.lives > 0) {
                if (this.drawPath.length > 0) this.playerPos = { ...this.drawPath[0] };
                else if (this.drawStart) this.playerPos = { ...this.drawStart.point };
                this.isDrawing = false;
                this.drawPath = [];
                this.drawStart = null;
                audioManager.stopDrawSFX();
                audioManager.triggerHaptic();
                this.cancelDrawInProgress = false;
                return;
            }
            this.isRunning = false;
            cancelAnimationFrame(this.animationId);
            this.isDrawing = false;
            this.drawPath = [];
            this.drawStart = null;
            audioManager.stopDrawSFX();
            audioManager.triggerHaptic();
            this.onLivesZero && this.onLivesZero();
            this.cancelDrawInProgress = false;
        }
    }

    start() { if (!this.isRunning) { this.isRunning = true; this.loop(); } }
    stop() { this.isRunning = false; cancelAnimationFrame(this.animationId); }

    loop(timestamp = 0) {
        if (!this.isRunning) return;
        const dt = (timestamp - this.lastFrameTime) / 1000;
        this.lastFrameTime = timestamp;
        this.update(dt);
        this.render();
        this.animationId = requestAnimationFrame(this.loop.bind(this));
    }

    update(dt: number) {
        this._updateEffects(dt);
        if (this.isWon) {
            // v1.4.2: 迷雾消散动画 (3 秒从中心扩散)
            if (this.winAnimProgress < 1) {
                this.winAnimProgress = Math.min(1, this.winAnimProgress + dt * 0.33); // 3 秒完成
            }
            // 迷雾消散完成后显示提示 (50% 时开始显示)
            if (this.winAnimProgress >= 0.5 && !this.showTapHint) {
                this.showTapHint = true;
                this.hintBlinkTime = 0;
            }
            // 提示闪烁动画（0.5 秒周期）
            if (this.showTapHint) {
                this.hintBlinkTime += dt;
                this.hintVisible = Math.sin(this.hintBlinkTime * Math.PI * 2) > 0;
            }
            this.render();
            return;
        }
        this.levelTimeElapsed += dt;
        const { width, height } = this.canvasRef.current!;
        this.spirits.forEach(s => {
            s.update(dt, { width, height });
            if (!isPointInPolygon(s.position, this.activePolygon)) {
                const closest = getClosestPointOnPolygon(s.position, this.activePolygon);
                s.position = closest.point;
                s.velocity.x *= -1.1;
                s.velocity.y *= -1.1;
            }
        });
        if (this.targetInputPos) this.movePlayer(dt);
        if (this.isDrawing) this.checkCollisions();
    }

    movePlayer(dt: number) {
        if (!this.targetInputPos) return;
        const maxStep = (this.isDrawing ? this.DRAW_SPEED : this.SPEED) * dt;
        if (!this.isDrawing) {
            if (isPointInPolygon(this.targetInputPos, this.activePolygon)) {
                const snap = getClosestPointOnPolygon(this.targetInputPos, this.activePolygon);
                this.playerPos = { ...snap.point };
                this.playerSegmentIndex = snap.segmentIndex;
                this.startDrawing();
                return;
            }
            const draggingState = getClosestPointOnPolygon(this.targetInputPos, this.activePolygon);
            this.playerPos = draggingState.point;
            this.playerSegmentIndex = draggingState.segmentIndex;
        } else {
            const dx = this.targetInputPos.x - this.playerPos.x;
            const dy = this.targetInputPos.y - this.playerPos.y;
            const d = Math.hypot(dx, dy);
            if (d > 0) {
                const moveDist = Math.min(d, maxStep);
                const nextPos = { x: this.playerPos.x + (dx / d) * moveDist, y: this.playerPos.y + (dy / d) * moveDist };
                if (this.drawPath.length === 0 || dist(nextPos, this.drawPath[this.drawPath.length - 1]) > 5) {
                    this.drawPath.push(nextPos);
                    if (this.hapticEnabled && this.drawPath.length % 4 === 0) audioManager.triggerLightHaptic();
                }
                this.playerPos = nextPos;
                const closest = getClosestPointOnPolygon(nextPos, this.activePolygon);
                if (closest.distance < 10 && this.drawStart && dist(nextPos, this.drawStart.point) > 30) {
                    this.finishDrawing(closest);
                }
            }
        }
    }

    startDrawing() {
        this.isDrawing = true;
        this.drawPath = [this.playerPos];
        this.originalActivePolygon = this.activePolygon.map(p => ({ ...p }));
        this.drawStart = { point: { ...this.playerPos }, segmentIndex: this.playerSegmentIndex };
        audioManager.startDrawSFX();
    }

    finishDrawing(closest: { point: Point; segmentIndex: number; distance: number }) {
        if (!this.drawStart) return;
        const [poly1, poly2] = splitPolygon(this.activePolygon, this.drawStart, closest, this.drawPath);
        const area1 = getPolygonArea(poly1);
        const area2 = getPolygonArea(poly2);
        if (area1 < 100 && area2 < 100) {
            this.isDrawing = false;
            this.drawPath = [];
            this.drawStart = null;
            audioManager.stopDrawSFX();
            return;
        }
        let keepPoly: Polygon, trashPoly: Polygon;
        const checkSpiritIn = (spirit: Spirit, poly: Polygon) => {
            if (isPointInPolygon(spirit.position, poly)) return true;
            const margin = 4;
            const offsets = [
                { x: spirit.position.x + margin, y: spirit.position.y },
                { x: spirit.position.x - margin, y: spirit.position.y },
                { x: spirit.position.x, y: spirit.position.y + margin },
                { x: spirit.position.x, y: spirit.position.y - margin },
                { x: spirit.position.x + margin * 0.7, y: spirit.position.y + margin * 0.7 },
                { x: spirit.position.x - margin * 0.7, y: spirit.position.y + margin * 0.7 },
                { x: spirit.position.x + margin * 0.7, y: spirit.position.y - margin * 0.7 },
                { x: spirit.position.x - margin * 0.7, y: spirit.position.y - margin * 0.7 }
            ];
            for (const offset of offsets) { if (isPointInPolygon(offset, poly)) return true; }
            return false;
        };
        if (this.bigSpirit) {
            const p1HasBig = checkSpiritIn(this.bigSpirit, poly1);
            const p2HasBig = checkSpiritIn(this.bigSpirit, poly2);
            if (p1HasBig && !p2HasBig) { keepPoly = poly1; trashPoly = poly2; }
            else if (!p1HasBig && p2HasBig) { keepPoly = poly2; trashPoly = poly1; }
            else {
                const ratio = Math.max(area1, area2) / Math.max(Math.min(area1, area2), 1);
                if (ratio < 2) { if (area1 > area2) { keepPoly = poly1; trashPoly = poly2; } else { keepPoly = poly2; trashPoly = poly1; } }
                else { if (area1 > area2) { keepPoly = poly1; trashPoly = poly2; } else { keepPoly = poly2; trashPoly = poly1; } }
            }
        } else {
            if (area1 > area2) { keepPoly = poly1; trashPoly = poly2; } else { keepPoly = poly2; trashPoly = poly1; }
        }
        const trashArea = getPolygonArea(trashPoly);
        const percent = trashArea / this.totalArea;
        if (percent < this.MIN_UNLOCK_RATIO) {
            if (this.originalActivePolygon) this.activePolygon = this.originalActivePolygon;
            this.isDrawing = false;
            this.drawPath = [];
            this.drawStart = null;
            audioManager.stopDrawSFX();
            return;
        }
        this.activePolygon = keepPoly;
        this.unlockedPolygons.push(trashPoly);
        this.lastUnlockPercent = percent;
        this.cumulativeUnlockedPercent = Math.min(1, this.cumulativeUnlockedPercent + percent);
        this.originalActivePolygon = keepPoly;
        this._onCut(trashPoly, percent, area1 + area2);
        this.spirits = this.spirits.filter(s => { if (s instanceof BigSpirit) return true; return !isPointInPolygon(s.position, trashPoly); });
        const newRef = getClosestPointOnPolygon(this.playerPos, this.activePolygon);
        this.playerPos = newRef.point;
        this.playerSegmentIndex = newRef.segmentIndex;
        this.isDrawing = false;
        this.drawPath = [];
        this.drawStart = null;
        audioManager.stopDrawSFX();
    }

    /** v1.2: 每一刀的反馈——越大越夸张；3 秒内连续切割算连击；把 Boss 困进小区域直接胜利 */
    private _onCut(trashPoly: Polygon, percent: number, prevArea: number) {
        this.cutFlashes.push({ poly: trashPoly, life: 0.45 });
        let cx = 0, cy = 0;
        for (const p of trashPoly) { cx += p.x; cy += p.y; }
        cx /= trashPoly.length; cy /= trashPoly.length;
        const now = this.levelTimeElapsed;
        this.combo = now - this.lastCutTime < 3 ? this.combo + 1 : 1;
        this.lastCutTime = now;
        this.biggestCut = Math.max(this.biggestCut, percent);
        const pct = Math.round(percent * 100);
        const big = percent >= 0.15;
        const n = Math.min(60, 8 + Math.floor(percent * 160));
        const colors = ['#FDE68A', '#F9A8D4', '#A5F3FC', '#FFFFFF', '#C4B5FD'];
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, sp = 80 + Math.random() * (big ? 420 : 220);
            this.shards.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120, life: 0.7 + Math.random() * 0.5, size: 3 + Math.random() * (big ? 7 : 4), color: colors[i % colors.length] });
        }
        this.floatTexts.push({ x: cx, y: cy, text: `+${pct}%`, color: '#FFFFFF', life: 1.1, size: 22 + Math.min(40, pct) });
        if (big) {
            this.floatTexts.push({ x: cx, y: cy - 44, text: percent >= 0.3 ? 'MEGA CUT!' : 'BIG CUT!', color: '#FDE68A', life: 1.3, size: 34 });
            this.shakeT = 0.25;
            audioManager.triggerHaptic();
        }
        if (this.combo >= 2) {
            this.floatTexts.push({ x: cx, y: cy + 36, text: `COMBO ×${this.combo}`, color: '#F472B6', life: 1.1, size: 24 });
        }
        // 困住 Boss（技巧一击）：一刀把 Boss 关进当前区域的小角落 → 直接通关，整张图一次揭开
        if (this.bigSpirit && this.totalArea > 0 && prevArea > 0) {
            const keep = getPolygonArea(this.activePolygon);
            if (keep / prevArea <= 0.25 && keep / this.totalArea <= this.BOSS_TRAP_RATIO && !this.bossTrapped) {
                this.bossTrapped = true;
                this.cumulativeUnlockedPercent = 1; // 触发胜利，迷雾全部散开
                const cw = this.canvasRef.current?.width ?? 390, ch = this.canvasRef.current?.height ?? 844;
                this.floatTexts.push({ x: cw / 2, y: ch * 0.32, text: 'BOSS TRAPPED!', color: '#FB923C', life: 2.0, size: 38 });
                this.shakeT = 0.4;
                audioManager.triggerHaptic();
            }
        }
    }

    private _updateEffects(dt: number) {
        this.cutFlashes = this.cutFlashes.filter(f => (f.life -= dt) > 0);
        this.shards = this.shards.filter(s => { s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 600 * dt; return (s.life -= dt) > 0; });
        this.floatTexts = this.floatTexts.filter(t => { t.y -= 40 * dt; return (t.life -= dt) > 0; });
        if (this.shakeT > 0) this.shakeT -= dt;
    }

    /** v1.2 明亮的「磨砂玻璃」迷雾：模糊原图 + 白色柔光，人物轮廓隐约可见（替代纯黑迷雾） */
    private _getFog(width: number, height: number): HTMLCanvasElement | null {
        if (!this.bgImage || !this.bgImage.complete || this.bgImage.naturalWidth === 0) return null;
        const key = `${width}x${height}:${this.bgImage.src}:${this.fogDensity}`;
        if (this.fogCanvas && this.fogKey === key) return this.fogCanvas;
        const c = document.createElement('canvas');
        c.width = width; c.height = height;
        const g = c.getContext('2d')!;
        const scale = Math.max(width / this.bgImage.width, height / this.bgImage.height);
        const w = this.bgImage.width * scale, h = this.bgImage.height * scale;
        g.fillStyle = '#F5F3FF'; g.fillRect(0, 0, width, height);
        g.filter = 'blur(22px) saturate(1.2)';
        g.drawImage(this.bgImage, width / 2 - w / 2, height / 2 - h / 2, w, h);
        g.filter = 'none';
        const veil = this.fogDensity === 1 ? 0.35 : this.fogDensity === 2 ? 0.55 : 0.75;
        const grad = g.createLinearGradient(0, 0, width, height);
        grad.addColorStop(0, `rgba(253,242,248,${veil})`);
        grad.addColorStop(0.5, `rgba(237,233,254,${veil})`);
        grad.addColorStop(1, `rgba(224,242,254,${veil})`);
        g.fillStyle = grad; g.fillRect(0, 0, width, height);
        // 细小的星点纹理，让迷雾像一层魔法薄膜
        g.fillStyle = 'rgba(255,255,255,0.5)';
        for (let i = 0; i < 160; i++) g.fillRect(Math.random() * width, Math.random() * height, 2, 2);
        this.fogCanvas = c; this.fogKey = key;
        return c;
    }

    private _tracePoly(poly: Polygon) {
        const ctx = this.ctx!;
        ctx.beginPath();
        ctx.moveTo(poly[0].x, poly[0].y);
        for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
        ctx.closePath();
    }

    private _renderEffects() {
        const ctx = this.ctx!;
        for (const f of this.cutFlashes) {
            if (f.poly.length < 3) continue;
            ctx.save();
            ctx.globalAlpha = Math.min(1, f.life / 0.45) * 0.85;
            ctx.fillStyle = '#FFFFFF';
            this._tracePoly(f.poly);
            ctx.fill();
            ctx.restore();
        }
        ctx.save();
        for (const s of this.shards) {
            ctx.globalAlpha = Math.min(1, s.life * 1.5);
            ctx.fillStyle = s.color;
            ctx.fillRect(s.x, s.y, s.size, s.size);
        }
        ctx.globalAlpha = 1;
        ctx.textAlign = 'center';
        const w = this.canvasRef.current?.width ?? 390;
        for (const t of this.floatTexts) {
            ctx.globalAlpha = Math.min(1, t.life * 1.5);
            // 避开顶部 HUD，左右不出屏
            t.y = Math.max(170, t.y); t.x = Math.min(w - 90, Math.max(90, t.x));
            ctx.font = `900 ${t.size}px -apple-system, system-ui, sans-serif`;
            ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(76,29,149,0.55)';
            ctx.strokeText(t.text, t.x, t.y);
            ctx.fillStyle = t.color; ctx.fillText(t.text, t.x, t.y);
        }
        ctx.restore();
    }

    checkCollisions() {
        if (!this.cancelDrawInProgress) {
            for (const spirit of this.spirits) {
                if (spirit instanceof SmallSpirit || spirit instanceof BigSpirit) {
                    for (let i = 0; i < this.drawPath.length - 1; i++) {
                        if (circleSegmentIntersect(spirit.position, spirit.radius, this.drawPath[i], this.drawPath[i + 1])) {
                            if (this.hapticEnabled) audioManager.triggerHaptic();
                            audioManager.playCollisionSFX();
                            this.cancelDraw();
                            return;
                        }
                    }
                }
            }
        }
    }

    render() {
        if (!this.ctx || !this.canvasRef.current) return;
        const { width, height } = this.canvasRef.current;
        this.ctx.clearRect(0, 0, width, height);
        
        // 1. 绘制背景图片（保持纵横比，完全展示在屏幕内）
        if (this.bgImage && this.bgImage.complete) {
            // v1.2: cover 铺满屏幕（不再上下留黑边）
            const scale = Math.max(width / this.bgImage.width, height / this.bgImage.height);
            const imgW = this.bgImage.width * scale;
            const imgH = this.bgImage.height * scale;
            const x = width / 2 - imgW / 2;
            const y = height / 2 - imgH / 2;
            this.ctx.drawImage(this.bgImage, x, y, imgW, imgH);
        }
        
        // 2. 胜利动画：最后一块区域从迷雾中逐渐显现
        if (this.isWon) {
            // v1.4.2: 播放 wow 语音
            if (!this.wowPlayed) {
                this.wowPlayed = true;
                audioManager.playWowVoice();
            }
            
            // 绘制最后一块区域的迷雾（逐渐消散显现）
            if (this.activePolygon.length > 0) {
                // 迷雾从全黑(1)到透明(0)
                const fogAlpha = Math.max(0, 1 - this.winAnimProgress);
                
                if (fogAlpha > 0.01) {
                    const fog = this._getFog(width, height);
                    this.ctx.save();
                    this.ctx.globalAlpha = fogAlpha;
                    this._tracePoly(this.activePolygon);
                    if (fog) { this.ctx.clip(); this.ctx.drawImage(fog, 0, 0); }
                    else { this.ctx.fillStyle = '#EDE9FE'; this.ctx.fill(); }
                    this.ctx.restore();
                }
                this._renderEffects();
            }
            
            // 迷雾消散后显示提示 (50% 后显示)
            if (this.winAnimProgress >= 0.5 && this.showTapHint && this.hintVisible) {
                this.ctx.save();
                this.ctx.globalAlpha = 1;
                this.ctx.fillStyle = '#ffffff';
                this.ctx.font = 'bold 24px -apple-system, BlinkMacSystemFont, sans-serif';
                this.ctx.textAlign = 'center';
                this.ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
                this.ctx.shadowBlur = 10;
                this.ctx.fillText(t('TAP ANYWHERE TO CONTINUE'), width / 2, height - 100);
                this.ctx.restore();
            }
            return;
        }
        
        // 3. 绘制迷雾（未胜利时）— v1.2 明亮磨砂玻璃
        if (this.shakeT > 0) {
            const k = this.shakeT * 30;
            this.ctx.setTransform(1, 0, 0, 1, (Math.random() - 0.5) * k, (Math.random() - 0.5) * k);
        }
        if (this.activePolygon.length > 0) {
            const fog = this._getFog(width, height);
            this.ctx.save();
            this._tracePoly(this.activePolygon);
            if (fog) {
                this.ctx.clip();
                this.ctx.drawImage(fog, 0, 0);
            } else {
                this.ctx.fillStyle = '#EDE9FE';
                this.ctx.fill();
            }
            this.ctx.restore();
            // 迷雾边缘发光描边
            this.ctx.save();
            this._tracePoly(this.activePolygon);
            this.ctx.strokeStyle = 'rgba(255,255,255,0.95)';
            this.ctx.shadowColor = '#F0ABFC';
            this.ctx.shadowBlur = 12;
            this.ctx.lineWidth = 3;
            this.ctx.stroke();
            this.ctx.restore();
        }
        
        // 4. 绘制划线
        if (this.isDrawing && this.drawPath.length > 1) {
            this.ctx.beginPath();
            this.ctx.moveTo(this.drawPath[0].x, this.drawPath[0].y);
            for (let i = 1; i < this.drawPath.length; i++) {
                this.ctx.lineTo(this.drawPath[i].x, this.drawPath[i].y);
            }
            this.ctx.strokeStyle = '#facc15';
            this.ctx.lineWidth = 4;
            this.ctx.lineCap = 'round';
            this.ctx.stroke();
        }
        
        // 5. 绘制玩家
        this.ctx.beginPath();
        this.ctx.arc(this.playerPos.x, this.playerPos.y, 8, 0, Math.PI * 2);
        this.ctx.fillStyle = '#facc15';
        this.ctx.fill();
        this.ctx.strokeStyle = '#fff';
        this.ctx.stroke();
        
        // 6. 绘制精灵
        this.spirits.forEach(s => s.draw(this.ctx!));

        // 7. v1.2 切割反馈
        this._renderEffects();
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    calculateStars(timeElapsed: number, targetTime: number, percent: number, threshold: number): number {
        let stars = 1;
        const perfectBonus = percent >= 0.95 ? 1 : 0;
        const timeBonus = timeElapsed < targetTime * 0.5 ? 1 : 0;
        if (percent >= threshold) stars = 1 + perfectBonus + timeBonus;
        return Math.min(3, stars);
    }
}
