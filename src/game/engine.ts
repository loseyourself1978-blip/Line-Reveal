import type { RefObject } from 'react';
import { BigSpirit, SmallSpirit, type Spirit, type SpiritType, type SpiritTheme } from './entities';
import { circleSegmentIntersect, dist } from './math';
import type { Point } from './math';
import { isPointInPolygon, getPolygonArea, getClosestPointOnPolygon, splitPolygon } from './polygon';
import type { Polygon } from './polygon';
import { audioManager } from './AudioManager';
import { placeHazards, drawHazards, inSteel, ITEM_LABEL, type Hazard, type HazardPlan, type Shot, type Steel } from './hazards';
import { t } from '../i18n';

/** /assets/art/NN.jpg → /assets/art/mask/NN.png（只有自带插画有遮罩） */
export function maskFor(img: string): string | null {
    const m = img.match(/\/assets\/art\/(\d+)\.jpg$/);
    return m ? `/assets/art/mask/${m[1]}.png` : null;
}

export class GameEngine {
    private canvasRef: RefObject<HTMLCanvasElement | null>;
    private bgImage: HTMLImageElement | null = null;
    /** v1.2: 人物遮罩（Vision 抠图，白 = 人物），迷雾里只显示灰底黑色剪影 */
    private maskImage: HTMLImageElement | null = null;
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

    // v1.2 机关 / 道具 / Boss 招式（hj 12-07）
    private hazards: Hazard[] = [];
    private hazardPlan: HazardPlan = { steel: 0, bombs: 0, items: 0 };
    private levelSeed = 1;
    private shots: Shot[] = [];
    private blasts: { x: number; y: number; r: number; life: number; max: number }[] = [];
    private freezeT = 0;
    private slowT = 0;
    public shieldOn = false;
    private theme: SpiritTheme = 'Christmas';
    /** Boss 招式冷却（秒），0 = 本关 Boss 不放招 */
    private bossSkillCd = 0;
    private bossSkillT = 0;
    private bossState: 'idle' | 'tell' | 'dash' | 'blinkOut' | 'blinkIn' = 'idle';
    private bossStateT = 0;
    private bossSavedVel: Point = { x: 0, y: 0 };
    private bossStunT = 0;
    private time = 0;
    private lastSteelBump = -1;
    private winFx = false;
    /** 掉命后必须先松手再画，避免一笔连续掉好几条命 */
    private needRelease = false;

    constructor(canvasRef: RefObject<HTMLCanvasElement | null>) {
        this.canvasRef = canvasRef;
        this.bufferCanvas = document.createElement('canvas');
        this.bufferCtx = this.bufferCanvas.getContext('2d')!;
        this.blurredBgCanvas = document.createElement('canvas');
        this.blurredBgCtx = this.blurredBgCanvas.getContext('2d', { willReadFrequently: true })!;
    }

    init(config: { spirits: any[], bgImage: string, theme?: SpiritTheme, bossSpeed?: number, hazards?: HazardPlan, bossSkillCd?: number, seed?: number, spiritSpeed?: 1 | 2 | 3, fogDensity?: 1 | 2 | 3, lives?: number, haptic?: boolean, onLivesZero?: () => void, onWonClick?: () => void }) {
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
        this.combo = 0; this.lastCutTime = -10; this.bossTrapped = false; this.biggestCut = 0; this.needRelease = false; this.winFx = false;
        this.fogCanvas = null; this.shakeT = 0;
        this.hazards = []; this.shots = []; this.blasts = [];
        this.freezeT = 0; this.slowT = 0; this.shieldOn = false; this.time = 0;
        this.hazardPlan = config.hazards ?? { steel: 0, bombs: 0, items: 0 };
        this.levelSeed = config.seed ?? 1;
        this.theme = config.theme ?? 'Christmas';
        this.bossSkillCd = config.bossSkillCd ?? 0;
        this.bossSkillT = this.bossSkillCd * 0.6; this.bossState = 'idle'; this.bossStunT = 0;
        this.bgImage = new Image();
        this.bgImage.src = new URL(config.bgImage, window.location.origin).href;
        this.maskImage = null;
        const maskSrc = maskFor(config.bgImage);
        if (maskSrc) {
            const m = new Image();
            m.onload = () => { this.maskImage = m; this.fogCanvas = null; };
            m.src = new URL(maskSrc, window.location.origin).href;
        }
        this.bgImage.onload = () => { if (this.bgImage) this.prepareSilhouetteBackground(); };
        this.bgImage.onerror = () => { console.error('Failed to load level background:', config.bgImage); this.prepareSilhouetteBackground(); };
        this.resize();
        this.hazards = placeHazards(this.hazardPlan, canvas.width, canvas.height, this.levelSeed);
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
        this.needRelease = false;
        if (this.isDrawing) {
            this.isDrawing = false;
            audioManager.stopDrawSFX();
        }
    }

    cancelDraw() {
        if (this.shieldOn && !this.cancelDrawInProgress) {
            // 护盾挡一次：线作废但不掉命
            this.shieldOn = false;
            if (this.drawPath.length > 0) this.playerPos = { ...this.drawPath[0] };
            if (this.originalActivePolygon) this.activePolygon = this.originalActivePolygon;
            this.isDrawing = false; this.drawPath = []; this.drawStart = null; this.needRelease = true;
            audioManager.stopDrawSFX();
            this.floatTexts.push({ x: this.playerPos.x, y: this.playerPos.y - 30, text: 'SHIELD SAVED!', color: '#34D399', life: 1.2, size: 26 });
            return;
        }
        if (!this.cancelDrawInProgress) {
            this.cancelDrawInProgress = true;
            this.needRelease = true;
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
            if (!this.winFx) {
                // v1.2 过关特效：彩带从天而降 + 大字 + 震一下
                this.winFx = true;
                const w = this.canvasRef.current?.width ?? 390, h = this.canvasRef.current?.height ?? 844;
                const cols = ['#F472B6', '#FDE68A', '#67E8F9', '#A78BFA', '#86EFAC', '#FFFFFF'];
                for (let i = 0; i < 160; i++) this.shards.push({ x: Math.random() * w, y: -20 - Math.random() * 200, vx: (Math.random() - 0.5) * 140, vy: 60 + Math.random() * 220, life: 1.6 + Math.random() * 1.2, size: 4 + Math.random() * 6, color: cols[i % cols.length] });
                this.floatTexts.push({ x: w / 2, y: h * 0.4, text: this.bossTrapped ? 'PERFECT TRAP!' : 'STAGE CLEAR!', color: '#FDE68A', life: 2.2, size: 40 });
                this.hazards = []; this.shots = [];
                this.shakeT = 0.3;
            }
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
        this.time += dt;
        const { width, height } = this.canvasRef.current!;
        if (this.freezeT > 0) this.freezeT -= dt;
        if (this.slowT > 0) this.slowT -= dt;
        const sdt = this.freezeT > 0 ? 0 : this.slowT > 0 ? dt * 0.45 : dt;
        this._updateBoss(sdt, dt);
        this._updateShots(sdt);
        this.spirits.forEach(s => {
            if (s === this.bigSpirit && (this.bossStunT > 0 || this.bossState === 'tell' || this.bossState === 'blinkOut' || this.bossState === 'blinkIn')) { s.animState += dt; }
            else s.update(sdt, { width, height });
            for (const h of this.hazards) if (h.kind === 'steel') this._bounceOffSteel(s, h);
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
            if (isPointInPolygon(this.targetInputPos, this.activePolygon) && !this.needRelease) {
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
                let nextPos = { x: this.playerPos.x + (dx / d) * moveDist, y: this.playerPos.y + (dy / d) * moveDist };
                // 钢板：线画不过去，沿钢板滑开；完全挡住就停住
                const blocked = (q: Point) => this.hazards.some(h => h.kind === 'steel' && inSteel(q, h, 5));
                if (blocked(nextPos)) {
                    const sx = { x: nextPos.x, y: this.playerPos.y }, sy = { x: this.playerPos.x, y: nextPos.y };
                    if (!blocked(sx) && Math.abs(dx) > 0.5) nextPos = sx;
                    else if (!blocked(sy) && Math.abs(dy) > 0.5) nextPos = sy;
                    else { if (this.time - this.lastSteelBump > 0.5) { this.lastSteelBump = this.time; audioManager.triggerLightHaptic(); } return; }
                }
                // 炸弹：线碰到就爆炸
                const bomb = this.hazards.find(h => h.kind === 'bomb' && Math.hypot(h.x - nextPos.x, h.y - nextPos.y) < h.r + 6);
                if (bomb) {
                    this.hazards = this.hazards.filter(h => h !== bomb);
                    this._explode(bomb.x, bomb.y, 90, false);
                    this.floatTexts.push({ x: bomb.x, y: bomb.y - 30, text: 'BOOM! -1 ❤', color: '#F87171', life: 1.3, size: 30 });
                    this.cancelDraw();
                    return;
                }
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
        this._captureHazards(trashPoly);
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


    // ───────── v1.2 机关 / 道具 / Boss 招式 ─────────

    private _bounceOffSteel(sp: Spirit, h: Steel) {
        const r = sp.radius * 0.8;
        if (!inSteel(sp.position, h, r)) return;
        const left = sp.position.x - (h.x - r), right = h.x + h.w + r - sp.position.x;
        const up = sp.position.y - (h.y - r), down = h.y + h.h + r - sp.position.y;
        const m = Math.min(left, right, up, down);
        if (m === left) { sp.position.x = h.x - r; sp.velocity.x = -Math.abs(sp.velocity.x); }
        else if (m === right) { sp.position.x = h.x + h.w + r; sp.velocity.x = Math.abs(sp.velocity.x); }
        else if (m === up) { sp.position.y = h.y - r; sp.velocity.y = -Math.abs(sp.velocity.y); }
        else { sp.position.y = h.y + h.h + r; sp.velocity.y = Math.abs(sp.velocity.y); }
    }

    /** 每个主题的 Boss 招式：圣诞扔雪球、星座冲刺、魔法瞬移、萌宠召唤小怪 */
    private _updateBoss(sdt: number, dt: number) {
        const b = this.bigSpirit;
        if (!b) return;
        if (this.bossStunT > 0) { this.bossStunT -= dt; return; }
        if (this.bossSkillCd <= 0 || sdt === 0) return;
        const target = this.playerPos;
        if (this.bossState === 'idle') {
            this.bossSkillT -= sdt;
            if (this.bossSkillT > 0) return;
            this.bossSkillT = this.bossSkillCd;
            if (this.theme === 'Christmas') {
                const a0 = Math.atan2(target.y - b.position.y, target.x - b.position.x);
                for (const da of [-0.32, 0, 0.32]) {
                    const a = a0 + da;
                    this.shots.push({ x: b.position.x, y: b.position.y, vx: Math.cos(a) * 175, vy: Math.sin(a) * 175, r: 9, life: 6, color: '#FFFFFF' });
                }
                this.floatTexts.push({ x: b.position.x, y: b.position.y - 56, text: '❄ SNOWBALL!', color: '#E0F2FE', life: 0.9, size: 22 });
            } else if (this.theme === 'Zodiac') {
                this.bossState = 'tell'; this.bossStateT = 0.75;
                this.bossSavedVel = { ...b.velocity };
            } else if (this.theme === 'Magical') {
                this.bossState = 'blinkOut'; this.bossStateT = 0.35;
            } else {
                const minis = this.spirits.filter(s => s instanceof SmallSpirit).length;
                if (minis < 10) {
                    for (let i = 0; i < 2; i++) {
                        const m = new SmallSpirit(b.position.x, b.position.y, i ? 'scorpion' : 'butterfly', this.theme);
                        const a = Math.random() * Math.PI * 2;
                        m.velocity = { x: Math.cos(a) * 160, y: Math.sin(a) * 160 };
                        this.spirits.push(m);
                    }
                    this._puff(b.position.x, b.position.y, '#FDBA74');
                    this.floatTexts.push({ x: b.position.x, y: b.position.y - 56, text: 'CALL FRIENDS!', color: '#FDBA74', life: 0.9, size: 22 });
                }
            }
            return;
        }
        this.bossStateT -= sdt;
        if (this.bossState === 'tell' && this.bossStateT <= 0) {
            const a = Math.atan2(target.y - b.position.y, target.x - b.position.x);
            const sp = Math.max(260, Math.hypot(this.bossSavedVel.x, this.bossSavedVel.y) * 3.4);
            b.velocity = { x: Math.cos(a) * sp, y: Math.sin(a) * sp };
            this.bossState = 'dash'; this.bossStateT = 0.85;
            this.floatTexts.push({ x: b.position.x, y: b.position.y - 56, text: '★ DASH!', color: '#FDE68A', life: 0.8, size: 24 });
        } else if (this.bossState === 'dash' && this.bossStateT <= 0) {
            const sp = Math.hypot(this.bossSavedVel.x, this.bossSavedVel.y) || 60, cur = Math.hypot(b.velocity.x, b.velocity.y) || 1;
            b.velocity = { x: b.velocity.x / cur * sp, y: b.velocity.y / cur * sp };
            this.bossState = 'idle';
        } else if (this.bossState === 'blinkOut' && this.bossStateT <= 0) {
            // 瞬移到迷雾里离玩家不太近的随机点
            const w = this.canvasRef.current?.width ?? 390, h = this.canvasRef.current?.height ?? 844;
            for (let i = 0; i < 30; i++) {
                const q = { x: 40 + Math.random() * (w - 80), y: 160 + Math.random() * (h - 260) };
                if (isPointInPolygon(q, this.activePolygon) && Math.hypot(q.x - target.x, q.y - target.y) > 140
                    && !this.hazards.some(o => o.kind === 'steel' && inSteel(q, o, 44))) { b.position = q; break; }
            }
            this._puff(b.position.x, b.position.y, '#F0ABFC');
            this.bossState = 'blinkIn'; this.bossStateT = 0.35;
        } else if (this.bossState === 'blinkIn' && this.bossStateT <= 0) {
            this.bossState = 'idle';
        }
    }

    private _updateShots(sdt: number) {
        for (const sh of this.shots) {
            sh.x += sh.vx * sdt; sh.y += sh.vy * sdt; sh.life -= sdt;
            if (!isPointInPolygon({ x: sh.x, y: sh.y }, this.activePolygon)) sh.life = 0;
            if (this.hazards.some(h => h.kind === 'steel' && inSteel({ x: sh.x, y: sh.y }, h, sh.r))) { sh.life = 0; this._puff(sh.x, sh.y, '#E0F2FE'); }
        }
        this.shots = this.shots.filter(sh => sh.life > 0);
    }

    private _renderShots() {
        const ctx = this.ctx!;
        for (const sh of this.shots) {
            ctx.save();
            ctx.shadowColor = '#7DD3FC'; ctx.shadowBlur = 10;
            const g = ctx.createRadialGradient(sh.x - 3, sh.y - 3, 1, sh.x, sh.y, sh.r);
            g.addColorStop(0, '#FFFFFF'); g.addColorStop(1, '#BAE6FD');
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sh.x, sh.y, sh.r, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
        }
    }

    private _drawBoss() {
        const b = this.bigSpirit!, ctx = this.ctx!;
        ctx.save();
        let k = 1, alpha = 1;
        if (this.bossState === 'blinkOut') { k = Math.max(0.05, this.bossStateT / 0.35); alpha = k; }
        else if (this.bossState === 'blinkIn') { k = 1 - Math.max(0, this.bossStateT / 0.35) * 0.95; alpha = k; }
        if (this.bossState === 'tell') {
            // 冲刺前蓄力：红光圈 + 抖动
            const p = 1 - this.bossStateT / 0.75;
            ctx.strokeStyle = `rgba(239,68,68,${0.4 + p * 0.5})`; ctx.lineWidth = 4;
            ctx.beginPath(); ctx.arc(b.position.x, b.position.y, b.radius + 10 + p * 14, 0, Math.PI * 2); ctx.stroke();
            ctx.translate((Math.random() - 0.5) * 5 * p, (Math.random() - 0.5) * 5 * p);
        }
        ctx.globalAlpha = alpha;
        ctx.translate(b.position.x, b.position.y); ctx.scale(k, k); ctx.translate(-b.position.x, -b.position.y);
        b.draw(ctx);
        ctx.restore();
        if (this.bossStunT > 0) {
            ctx.save(); ctx.font = '18px system-ui'; ctx.textAlign = 'center';
            for (let i = 0; i < 3; i++) {
                const a = this.time * 4 + i * 2.1;
                ctx.fillText('💫', b.position.x + Math.cos(a) * 30, b.position.y - b.radius - 8 + Math.sin(a) * 8);
            }
            ctx.restore();
        }
    }

    private _puff(x: number, y: number, color: string) {
        for (let i = 0; i < 14; i++) {
            const a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 140;
            this.shards.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, life: 0.5 + Math.random() * 0.3, size: 3 + Math.random() * 4, color });
        }
    }

    /** 爆炸：画面冲击波 + 碎片 + 震屏；safe=true 时是被圈进去的安全引爆，会炸掉附近的小精灵并震晕 Boss */
    private _explode(x: number, y: number, r: number, safe: boolean) {
        this.blasts.push({ x, y, r, life: 0.5, max: 0.5 });
        const colors = ['#FDE047', '#FB923C', '#F87171', '#FFFFFF'];
        for (let i = 0; i < 40; i++) {
            const a = Math.random() * Math.PI * 2, sp = 120 + Math.random() * 380;
            this.shards.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 100, life: 0.6 + Math.random() * 0.5, size: 3 + Math.random() * 6, color: colors[i % 4] });
        }
        this.shakeT = Math.max(this.shakeT, 0.35);
        audioManager.triggerHaptic();
        audioManager.playPinballSFX('explosion');
        if (!safe) return;
        let killed = 0;
        this.spirits = this.spirits.filter(sp => {
            if (sp instanceof BigSpirit) return true;
            if (Math.hypot(sp.position.x - x, sp.position.y - y) < r + 40) { killed++; this._puff(sp.position.x, sp.position.y, sp.color); return false; }
            return true;
        });
        if (this.bigSpirit && Math.hypot(this.bigSpirit.position.x - x, this.bigSpirit.position.y - y) < r + 120) {
            this.bossStunT = 2.5; this.bossState = 'idle';
            this.floatTexts.push({ x: this.bigSpirit.position.x, y: this.bigSpirit.position.y - 60, text: 'STUNNED!', color: '#FDE047', life: 1.3, size: 26 });
        }
        if (killed > 0) this.floatTexts.push({ x, y: y + 34, text: `×${killed} KO!`, color: '#FCA5A5', life: 1.2, size: 26 });
    }

    /** 被圈进揭开区域的机关：钢板碎掉、炸弹安全引爆、道具生效 */
    private _captureHazards(trashPoly: Polygon) {
        const keep: Hazard[] = [];
        for (const h of this.hazards) {
            const c = h.kind === 'steel' ? { x: h.x + h.w / 2, y: h.y + h.h / 2 } : { x: h.x, y: h.y };
            if (!isPointInPolygon(c, trashPoly)) { keep.push(h); continue; }
            if (h.kind === 'steel') {
                const steelColors = ['#E2E8F0', '#94A3B8', '#64748B', '#FFFFFF'];
                for (let i = 0; i < 26; i++) {
                    const a = Math.random() * Math.PI * 2, sp = 100 + Math.random() * 260;
                    this.shards.push({ x: c.x, y: c.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 80, life: 0.7 + Math.random() * 0.4, size: 4 + Math.random() * 6, color: steelColors[i % 4] });
                }
                this.floatTexts.push({ x: c.x, y: c.y - 20, text: 'STEEL CRUSHED!', color: '#CBD5E1', life: 1.2, size: 24 });
                audioManager.playPinballSFX('brick_crack');
            } else if (h.kind === 'bomb') {
                this._explode(h.x, h.y, 110, true);
                this.floatTexts.push({ x: h.x, y: h.y - 30, text: 'KABOOM!', color: '#FDE047', life: 1.2, size: 32 });
            } else {
                if (h.item === 'freeze') this.freezeT = 4;
                else if (h.item === 'slow') this.slowT = 7;
                else if (h.item === 'shield') this.shieldOn = true;
                else if (h.item === 'heart') this.lives++;
                this._puff(h.x, h.y, '#FFFFFF');
                this.floatTexts.push({ x: h.x, y: h.y - 26, text: ITEM_LABEL[h.item], color: '#FFFFFF', life: 1.3, size: 28 });
                audioManager.playPinballSFX('bonus');
            }
        }
        this.hazards = keep;
    }

    private _updateEffects(dt: number) {
        this.blasts = this.blasts.filter(b => (b.life -= dt) > 0);
        this.cutFlashes = this.cutFlashes.filter(f => (f.life -= dt) > 0);
        this.shards = this.shards.filter(s => { s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 600 * dt; return (s.life -= dt) > 0; });
        this.floatTexts = this.floatTexts.filter(t => { t.y -= 40 * dt; return (t.life -= dt) > 0; });
        if (this.shakeT > 0) this.shakeT -= dt;
    }

    /** v1.2 明亮的「磨砂玻璃」迷雾：模糊原图 + 白色柔光，人物轮廓隐约可见（替代纯黑迷雾） */
    private _getFog(width: number, height: number): HTMLCanvasElement | null {
        if (!this.bgImage || !this.bgImage.complete || this.bgImage.naturalWidth === 0) return null;
        const key = `${width}x${height}:${this.bgImage.src}:${this.fogDensity}:${this.maskImage ? 'm' : ''}`;
        if (this.fogCanvas && this.fogKey === key) return this.fogCanvas;
        const c = document.createElement('canvas');
        c.width = width; c.height = height;
        const g = c.getContext('2d')!;
        const scale = Math.max(width / this.bgImage.width, height / this.bgImage.height);
        const w = this.bgImage.width * scale, h = this.bgImage.height * scale;
        if (this.maskImage) {
            // hj 12-07：迷雾 = 灰色底 + 黑色人物剪影，形状一眼看清；揭开的地方才是真彩色
            const bg = g.createLinearGradient(0, 0, 0, height);
            bg.addColorStop(0, '#D6D9E0'); bg.addColorStop(1, '#BCC1CB');
            g.fillStyle = bg; g.fillRect(0, 0, width, height);
            // 遮罩是灰度图：先转成透明度（白 = 不透明）
            const md = document.createElement('canvas'); md.width = width; md.height = height;
            const mg = md.getContext('2d', { willReadFrequently: true })!;
            mg.drawImage(this.maskImage, width / 2 - w / 2, height / 2 - h / 2, w, h);
            const id = mg.getImageData(0, 0, width, height), d = id.data;
            for (let i = 0; i < d.length; i += 4) { d[i + 3] = d[i]; d[i] = 0x1F; d[i + 1] = 0x24; d[i + 2] = 0x30; }
            mg.putImageData(id, 0, 0);
            g.drawImage(md, 0, 0);
            this.fogCanvas = c; this.fogKey = key;
            return c;
        }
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
        for (const b of this.blasts) {
            const p = 1 - b.life / b.max;
            ctx.save();
            ctx.globalAlpha = (1 - p) * 0.9;
            const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r * (0.4 + p));
            g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.4, '#FDE047'); g.addColorStop(0.75, 'rgba(251,146,60,0.6)'); g.addColorStop(1, 'rgba(251,146,60,0)');
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (0.4 + p), 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 4 * (1 - p);
            ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (0.5 + p * 1.2), 0, Math.PI * 2); ctx.stroke();
            ctx.restore();
        }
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
            for (const sh of this.shots) {
                for (let i = 0; i < this.drawPath.length - 1; i++) {
                    if (circleSegmentIntersect({ x: sh.x, y: sh.y }, sh.r, this.drawPath[i], this.drawPath[i + 1])) {
                        sh.life = 0;
                        if (this.hapticEnabled) audioManager.triggerHaptic();
                        audioManager.playCollisionSFX();
                        this.cancelDraw();
                        return;
                    }
                }
            }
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
        
        // 4b. 机关 / 道具 / Boss 子弹
        drawHazards(this.ctx, this.hazards, this.time);
        this._renderShots();

        // 5. 绘制玩家
        this.ctx.beginPath();
        this.ctx.arc(this.playerPos.x, this.playerPos.y, 8, 0, Math.PI * 2);
        this.ctx.fillStyle = '#facc15';
        this.ctx.fill();
        this.ctx.strokeStyle = '#fff';
        this.ctx.stroke();
        if (this.shieldOn) {
            this.ctx.save();
            this.ctx.strokeStyle = '#34D399'; this.ctx.lineWidth = 3; this.ctx.shadowColor = '#34D399'; this.ctx.shadowBlur = 10;
            this.ctx.beginPath(); this.ctx.arc(this.playerPos.x, this.playerPos.y, 15 + Math.sin(this.time * 6) * 2, 0, Math.PI * 2); this.ctx.stroke();
            this.ctx.restore();
        }
        
        // 6. 绘制精灵
        this.spirits.forEach(s => { if (s === this.bigSpirit) this._drawBoss(); else s.draw(this.ctx!); });
        if (this.freezeT > 0) {
            this.ctx.save(); this.ctx.fillStyle = `rgba(186,230,253,${Math.min(0.28, this.freezeT * 0.1)})`; this.ctx.fillRect(0, 0, width, height); this.ctx.restore();
        }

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
