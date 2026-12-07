export type SpiritType = 'basic' | 'spider' | 'scorpion' | 'butterfly';

export interface Point {
    x: number;
    y: number;
}

export abstract class Spirit {
    position: Point;
    velocity: Point;
    radius: number = 20;
    type: SpiritType;
    color: string;

    // Animation state
    angle: number = 0;
    animState: number = 0;

    image: HTMLImageElement | null = null;

    constructor(x: number, y: number, type: SpiritType) {
        this.position = { x, y };
        this.velocity = { x: 0, y: 0 };
        this.type = type;
        this.color = '#fff';
    }

    abstract update(dt: number, bounds: { width: number, height: number }): void;
    abstract draw(ctx: CanvasRenderingContext2D): void;

    loadImage(src: string) {
        this.image = new Image();
        this.image.src = src;
    }

    // Helper to bounce off walls
    checkBounds(bounds: { width: number, height: number }) {
        if (this.position.x - this.radius < 0) {
            this.position.x = this.radius;
            this.velocity.x = Math.abs(this.velocity.x);
        } else if (this.position.x + this.radius > bounds.width) {
            this.position.x = bounds.width - this.radius;
            this.velocity.x = -Math.abs(this.velocity.x);
        }

        if (this.position.y - this.radius < 0) {
            this.position.y = this.radius;
            this.velocity.y = Math.abs(this.velocity.y);
        } else if (this.position.y + this.radius > bounds.height) {
            this.position.y = bounds.height - this.radius;
            this.velocity.y = -Math.abs(this.velocity.y);
        }
    }
}

/** v1.2: 可爱的果冻史莱姆（代码绘制，透明背景，明亮配色） */
function drawSlime(ctx: CanvasRenderingContext2D, r: number, color: string, t: number, angry: boolean) {
    const squish = 1 + Math.sin(t) * 0.06;
    ctx.save();
    ctx.scale(1 / squish, squish);
    // 身体
    const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.1);
    g.addColorStop(0, '#FFFFFF');
    g.addColorStop(0.35, color);
    g.addColorStop(1, color);
    ctx.beginPath();
    ctx.moveTo(-r, r * 0.55);
    ctx.bezierCurveTo(-r * 1.1, -r * 0.9, r * 1.1, -r * 0.9, r, r * 0.55);
    ctx.quadraticCurveTo(0, r * 0.95, -r, r * 0.55);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.shadowColor = color;
    ctx.shadowBlur = r * 0.6;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = Math.max(2, r * 0.08);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.stroke();
    // 眼睛
    const ex = r * 0.36, ey = -r * 0.05, er = r * 0.2;
    ctx.fillStyle = '#3B0764';
    ctx.beginPath(); ctx.ellipse(-ex, ey, er * 0.75, er, 0, 0, Math.PI * 2); ctx.ellipse(ex, ey, er * 0.75, er, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(-ex + er * 0.25, ey - er * 0.35, er * 0.3, 0, Math.PI * 2); ctx.arc(ex + er * 0.25, ey - er * 0.35, er * 0.3, 0, Math.PI * 2); ctx.fill();
    if (angry) {
        ctx.strokeStyle = '#3B0764'; ctx.lineWidth = Math.max(2, r * 0.07); ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-ex - er, ey - er * 1.6); ctx.lineTo(-ex + er * 0.6, ey - er * 1.1);
        ctx.moveTo(ex + er, ey - er * 1.6); ctx.lineTo(ex - er * 0.6, ey - er * 1.1);
        ctx.stroke();
    }
    // 腮红
    ctx.fillStyle = 'rgba(244,114,182,0.55)';
    ctx.beginPath(); ctx.ellipse(-ex * 1.6, ey + er * 1.3, er * 0.6, er * 0.35, 0, 0, Math.PI * 2); ctx.ellipse(ex * 1.6, ey + er * 1.3, er * 0.6, er * 0.35, 0, 0, Math.PI * 2); ctx.fill();
    // 嘴
    ctx.strokeStyle = '#3B0764'; ctx.lineWidth = Math.max(1.5, r * 0.06);
    ctx.beginPath();
    if (angry) { ctx.moveTo(-er * 0.7, ey + er * 1.6); ctx.quadraticCurveTo(0, ey + er * 1.1, er * 0.7, ey + er * 1.6); }
    else { ctx.arc(0, ey + er * 1.0, er * 0.55, 0.15 * Math.PI, 0.85 * Math.PI); }
    ctx.stroke();
    ctx.restore();
}

export type SpiritTheme = 'Christmas' | 'Zodiac' | 'Magical' | 'Pets';

/** v1.2: 每个主题的 Boss 和小精灵配色 + 头饰 */
const THEME_LOOK: Record<SpiritTheme, { boss: string; minis: string[] }> = {
    Christmas: { boss: '#F87171', minis: ['#F8FAFC', '#86EFAC', '#FCA5A5'] },
    Zodiac:    { boss: '#818CF8', minis: ['#FDE68A', '#93C5FD', '#C4B5FD'] },
    Magical:   { boss: '#F472B6', minis: ['#F9A8D4', '#A5F3FC', '#DDD6FE'] },
    Pets:      { boss: '#FDBA74', minis: ['#FED7AA', '#E7E5E4', '#FBCFE8'] },
};

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, r: number) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5;
        const rad = i % 2 ? r : R;
        ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
    }
    ctx.closePath();
}

function drawBossHat(ctx: CanvasRenderingContext2D, theme: SpiritTheme, r: number) {
    ctx.lineWidth = 2; ctx.strokeStyle = '#FFFFFF'; ctx.lineJoin = 'round';
    if (theme === 'Christmas') {
        // 圣诞帽
        ctx.fillStyle = '#DC2626';
        ctx.beginPath(); ctx.moveTo(-r * 0.6, -r * 0.6); ctx.quadraticCurveTo(-r * 0.1, -r * 1.5, r * 0.75, -r * 1.25); ctx.lineTo(r * 0.55, -r * 0.62); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath(); ctx.ellipse(0, -r * 0.6, r * 0.66, r * 0.15, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(r * 0.78, -r * 1.25, r * 0.17, 0, Math.PI * 2); ctx.fill();
    } else if (theme === 'Zodiac') {
        // 星星王冠 + 周围小星
        ctx.fillStyle = '#FCD34D';
        ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.6); ctx.lineTo(r * 0.5, -r * 0.6); ctx.lineTo(r * 0.42, -r * 0.82); ctx.lineTo(-r * 0.42, -r * 0.82); ctx.closePath(); ctx.fill(); ctx.stroke();
        star(ctx, 0, -r * 1.05, r * 0.32, r * 0.14); ctx.fill(); ctx.stroke();
        star(ctx, -r * 0.42, -r * 0.95, r * 0.18, r * 0.08); ctx.fill();
        star(ctx, r * 0.42, -r * 0.95, r * 0.18, r * 0.08); ctx.fill();
    } else if (theme === 'Magical') {
        // 魔女帽 + 星星
        ctx.fillStyle = '#7C3AED';
        ctx.beginPath(); ctx.ellipse(0, -r * 0.62, r * 0.85, r * 0.16, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-r * 0.45, -r * 0.66); ctx.quadraticCurveTo(-r * 0.05, -r * 1.2, r * 0.35, -r * 1.55); ctx.quadraticCurveTo(r * 0.2, -r * 1.1, r * 0.45, -r * 0.66); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#FDE047';
        star(ctx, r * 0.02, -r * 0.92, r * 0.17, r * 0.07); ctx.fill();
    } else {
        // 猫耳 + 胡须
        ctx.fillStyle = THEME_LOOK.Pets.boss;
        for (const sx of [-1, 1]) {
            ctx.beginPath(); ctx.moveTo(sx * r * 0.75, -r * 0.35); ctx.lineTo(sx * r * 0.62, -r * 1.05); ctx.lineTo(sx * r * 0.2, -r * 0.62); ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#FBCFE8';
            ctx.beginPath(); ctx.moveTo(sx * r * 0.62, -r * 0.48); ctx.lineTo(sx * r * 0.58, -r * 0.85); ctx.lineTo(sx * r * 0.33, -r * 0.6); ctx.closePath(); ctx.fill();
            ctx.fillStyle = THEME_LOOK.Pets.boss;
        }
        ctx.strokeStyle = '#7C2D12'; ctx.lineWidth = 1.5;
        for (const sx of [-1, 1]) for (const dy of [-0.06, 0.06]) {
            ctx.beginPath(); ctx.moveTo(sx * r * 0.55, r * 0.22 + dy * r); ctx.lineTo(sx * r * 1.0, r * 0.15 + dy * r * 2.5); ctx.stroke();
        }
    }
}

/** 愤怒的大眼睛 + 眉毛 + 腮红（Boss 共用的脸） */
function bossFace(ctx: CanvasRenderingContext2D, r: number, cy: number, eye = '#3B0764') {
    const ex = r * 0.3, er = r * 0.17;
    ctx.fillStyle = eye;
    ctx.beginPath(); ctx.ellipse(-ex, cy, er * 0.75, er, 0, 0, Math.PI * 2); ctx.ellipse(ex, cy, er * 0.75, er, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(-ex + er * 0.25, cy - er * 0.35, er * 0.3, 0, Math.PI * 2); ctx.arc(ex + er * 0.25, cy - er * 0.35, er * 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = eye; ctx.lineWidth = Math.max(2, r * 0.07); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-ex - er, cy - er * 1.6); ctx.lineTo(-ex + er * 0.6, cy - er * 1.1);
    ctx.moveTo(ex + er, cy - er * 1.6); ctx.lineTo(ex - er * 0.6, cy - er * 1.1);
    ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,0.55)';
    ctx.beginPath(); ctx.ellipse(-ex * 1.7, cy + er * 1.3, er * 0.6, er * 0.35, 0, 0, Math.PI * 2); ctx.ellipse(ex * 1.7, cy + er * 1.3, er * 0.6, er * 0.35, 0, 0, Math.PI * 2); ctx.fill();
}

/** v1.2（hj 12-07：Boss 要有特色）——每个主题一种完全不同的 Boss 身形 */
function drawBoss(ctx: CanvasRenderingContext2D, theme: SpiritTheme, r: number) {
    ctx.lineJoin = 'round';
    if (theme === 'Christmas') {
        // 雪人大王：两个雪球 + 红围巾 + 胡萝卜鼻 + 圣诞帽
        const body = (cx: number, cy: number, rr: number) => {
            const g = ctx.createRadialGradient(cx - rr * 0.35, cy - rr * 0.4, rr * 0.1, cx, cy, rr);
            g.addColorStop(0, '#FFFFFF'); g.addColorStop(1, '#CBD5E1');
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#94A3B8'; ctx.lineWidth = 2; ctx.stroke();
        };
        ctx.shadowColor = '#7DD3FC'; ctx.shadowBlur = r * 0.5;
        body(0, r * 0.45, r * 0.62);
        ctx.shadowBlur = 0;
        body(0, -r * 0.2, r * 0.5);
        // 纽扣
        ctx.fillStyle = '#1E293B';
        for (const y of [0.3, 0.55, 0.8]) { ctx.beginPath(); ctx.arc(0, r * y, r * 0.06, 0, Math.PI * 2); ctx.fill(); }
        // 树枝手
        ctx.strokeStyle = '#78350F'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-r * 0.55, r * 0.3); ctx.lineTo(-r * 1.0, r * 0.0); ctx.moveTo(-r * 0.85, r * 0.08); ctx.lineTo(-r * 0.95, -r * 0.12);
        ctx.moveTo(r * 0.55, r * 0.3); ctx.lineTo(r * 1.0, r * 0.0); ctx.moveTo(r * 0.85, r * 0.08); ctx.lineTo(r * 0.95, -r * 0.12); ctx.stroke();
        // 围巾
        ctx.fillStyle = '#DC2626';
        ctx.beginPath(); ctx.ellipse(0, r * 0.18, r * 0.5, r * 0.11, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillRect(r * 0.15, r * 0.2, r * 0.16, r * 0.4);
        ctx.fillStyle = '#FFFFFF'; ctx.fillRect(r * 0.15, r * 0.34, r * 0.16, r * 0.05);
        bossFace(ctx, r * 0.95, -r * 0.27, '#0F172A');
        // 胡萝卜鼻
        ctx.fillStyle = '#F97316'; ctx.beginPath(); ctx.moveTo(0, -r * 0.12); ctx.lineTo(r * 0.32, -r * 0.06); ctx.lineTo(0, -r * 0.02); ctx.closePath(); ctx.fill();
        ctx.save(); ctx.translate(0, r * 0.05); ctx.scale(0.8, 0.8); drawBossHat(ctx, 'Christmas', r); ctx.restore();
    } else if (theme === 'Zodiac') {
        // 星宿之灵：一颗会发光的大星星 + 星环
        ctx.save();
        ctx.strokeStyle = 'rgba(253,230,138,0.85)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(0, r * 0.1, r * 1.15, r * 0.35, -0.25, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
        const g = ctx.createRadialGradient(-r * 0.2, -r * 0.3, r * 0.1, 0, 0, r * 1.1);
        g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.35, '#A5B4FC'); g.addColorStop(1, '#4F46E5');
        ctx.fillStyle = g; ctx.shadowColor = '#818CF8'; ctx.shadowBlur = r * 0.7;
        star(ctx, 0, r * 0.05, r * 1.05, r * 0.55); ctx.fill();
        ctx.shadowBlur = 0; ctx.strokeStyle = '#FDE68A'; ctx.lineWidth = 3; ctx.stroke();
        bossFace(ctx, r * 0.9, r * 0.08, '#1E1B4B');
        ctx.fillStyle = '#FDE68A';
        for (const [x, y, R] of [[-r * 1.05, -r * 0.65, 0.18], [r * 1.0, -r * 0.75, 0.14], [r * 0.95, r * 0.75, 0.12]] as const) { star(ctx, x, y, r * R, r * R * 0.45); ctx.fill(); }
        ctx.save(); ctx.translate(0, -r * 0.35); ctx.scale(0.75, 0.75); drawBossHat(ctx, 'Zodiac', r); ctx.restore();
    } else if (theme === 'Magical') {
        // 魔女幽灵：飘浮的紫色幽灵 + 波浪下摆 + 魔女帽 + 魔杖
        const g = ctx.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.1, 0, 0, r * 1.2);
        g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.35, '#F0ABFC'); g.addColorStop(1, '#A21CAF');
        ctx.fillStyle = g; ctx.shadowColor = '#F0ABFC'; ctx.shadowBlur = r * 0.7;
        ctx.beginPath();
        ctx.moveTo(-r * 0.8, r * 0.7);
        ctx.lineTo(-r * 0.8, -r * 0.1);
        ctx.bezierCurveTo(-r * 0.8, -r * 0.95, r * 0.8, -r * 0.95, r * 0.8, -r * 0.1);
        ctx.lineTo(r * 0.8, r * 0.7);
        for (let i = 0; i < 4; i++) { const x0 = r * 0.8 - i * r * 0.4; ctx.quadraticCurveTo(x0 - r * 0.1, r * 1.05, x0 - r * 0.2, r * 0.75); ctx.quadraticCurveTo(x0 - r * 0.3, r * 0.5, x0 - r * 0.4, r * 0.7); }
        ctx.closePath(); ctx.fill();
        ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2.5; ctx.stroke();
        bossFace(ctx, r * 0.95, -r * 0.05, '#4A044E');
        // 魔杖
        ctx.strokeStyle = '#78350F'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(r * 0.7, r * 0.3); ctx.lineTo(r * 1.15, -r * 0.3); ctx.stroke();
        ctx.fillStyle = '#FDE047'; ctx.shadowColor = '#FDE047'; ctx.shadowBlur = 10;
        star(ctx, r * 1.2, -r * 0.38, r * 0.2, r * 0.09); ctx.fill(); ctx.shadowBlur = 0;
        ctx.save(); ctx.translate(0, -r * 0.08); drawBossHat(ctx, 'Magical', r); ctx.restore();
    } else {
        // 大胖猫：圆脸 + 尖耳 + 虎斑 + 小爪子 + 胡须
        const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r * 1.1);
        g.addColorStop(0, '#FFF7ED'); g.addColorStop(0.4, '#FDBA74'); g.addColorStop(1, '#EA580C');
        ctx.fillStyle = g; ctx.shadowColor = '#FDBA74'; ctx.shadowBlur = r * 0.5;
        ctx.beginPath(); ctx.ellipse(0, r * 0.1, r * 0.95, r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2.5; ctx.stroke();
        // 虎斑
        ctx.strokeStyle = '#C2410C'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        for (const dx of [-0.2, 0, 0.2]) { ctx.beginPath(); ctx.moveTo(r * dx, -r * 0.65); ctx.lineTo(r * dx * 1.2, -r * 0.42); ctx.stroke(); }
        for (const sx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sx * r * 0.92, r * 0.0); ctx.lineTo(sx * r * 0.7, r * 0.05); ctx.moveTo(sx * r * 0.9, r * 0.22); ctx.lineTo(sx * r * 0.68, r * 0.24); ctx.stroke(); }
        // 白色嘴套
        ctx.fillStyle = '#FFF7ED'; ctx.beginPath(); ctx.ellipse(0, r * 0.35, r * 0.38, r * 0.25, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#F472B6'; ctx.beginPath(); ctx.moveTo(-r * 0.08, r * 0.24); ctx.lineTo(r * 0.08, r * 0.24); ctx.lineTo(0, r * 0.33); ctx.closePath(); ctx.fill();
        bossFace(ctx, r, -r * 0.08, '#431407');
        // 小爪子
        ctx.fillStyle = '#FFF7ED';
        for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sx * r * 0.45, r * 0.85, r * 0.22, r * 0.14, 0, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#EA580C'; ctx.lineWidth = 1.5; ctx.stroke(); }
        drawBossHat(ctx, 'Pets', r);
    }
}

function drawMiniHat(ctx: CanvasRenderingContext2D, theme: SpiritTheme, r: number, variant: number) {
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#FFFFFF';
    if (theme === 'Christmas') {
        if (variant === 0) { // 雪人：胡萝卜鼻子 + 黑帽
            ctx.fillStyle = '#334155'; ctx.fillRect(-r * 0.4, -r * 1.0, r * 0.8, r * 0.38); ctx.fillRect(-r * 0.6, -r * 0.66, r * 1.2, r * 0.12);
        } else { // 红色毛线帽
            ctx.fillStyle = variant === 1 ? '#DC2626' : '#16A34A';
            ctx.beginPath(); ctx.arc(0, -r * 0.55, r * 0.55, Math.PI, 0); ctx.fill();
            ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(0, -r * 1.12, r * 0.2, 0, Math.PI * 2); ctx.fill();
        }
    } else if (theme === 'Zodiac') {
        ctx.fillStyle = '#FACC15';
        star(ctx, 0, -r * 0.85, r * 0.38, r * 0.16); ctx.fill(); ctx.stroke();
    } else if (theme === 'Magical') {
        ctx.fillStyle = variant === 1 ? '#22D3EE' : '#EC4899';
        // 蝴蝶结
        ctx.beginPath(); ctx.moveTo(0, -r * 0.7); ctx.lineTo(-r * 0.55, -r * 1.0); ctx.lineTo(-r * 0.55, -r * 0.45); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(0, -r * 0.7); ctx.lineTo(r * 0.55, -r * 1.0); ctx.lineTo(r * 0.55, -r * 0.45); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(0, -r * 0.72, r * 0.13, 0, Math.PI * 2); ctx.fill();
    } else {
        // 小狗垂耳 / 兔耳
        ctx.fillStyle = variant === 1 ? '#A8A29E' : '#FDBA74';
        if (variant === 2) {
            ctx.fillStyle = '#FFFFFF';
            for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sx * r * 0.3, -r * 1.1, r * 0.16, r * 0.45, sx * 0.15, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#F9A8D4'; ctx.stroke(); }
        } else {
            for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sx * r * 0.85, -r * 0.15, r * 0.22, r * 0.45, sx * 0.35, 0, Math.PI * 2); ctx.fill(); }
        }
    }
}

/** 精灵画一次缓存成小图，之后每帧只贴图（比每帧重画渐变+光晕快很多） */
const spriteCache = new Map<string, { c: HTMLCanvasElement; half: number }>();
function spirteFor(key: string, r: number, paint: (ctx: CanvasRenderingContext2D) => void) {
    let s = spriteCache.get(key);
    if (!s) {
        const half = Math.ceil(r * 2.0);
        const c = document.createElement('canvas');
        const scale = Math.min(3, window.devicePixelRatio || 2);
        c.width = c.height = half * 2 * scale;
        const g = c.getContext('2d')!;
        g.scale(scale, scale);
        g.translate(half, half);
        paint(g);
        s = { c, half };
        spriteCache.set(key, s);
    }
    return s;
}

function drawSprite(ctx: CanvasRenderingContext2D, s: { c: HTMLCanvasElement; half: number }, x: number, y: number, t: number) {
    const squish = 1 + Math.sin(t) * 0.06;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1 / squish, squish);
    ctx.drawImage(s.c, -s.half, -s.half, s.half * 2, s.half * 2);
    ctx.restore();
}

export class BigSpirit extends Spirit {
    theme: SpiritTheme;
    constructor(x: number, y: number, theme: SpiritTheme = 'Christmas', speed = 64) {
        super(x, y, 'basic');
        this.theme = theme;
        this.radius = 40;
        this.color = THEME_LOOK[theme].boss;
        const a = Math.random() * Math.PI * 2;
        this.velocity = { x: Math.cos(a) * speed, y: Math.sin(a) * speed };
    }

    update(dt: number, bounds: { width: number, height: number }) {
        this.position.x += this.velocity.x * dt;
        this.position.y += this.velocity.y * dt;
        this.checkBounds(bounds);
        this.animState += dt * 2;
    }

    draw(ctx: CanvasRenderingContext2D) {
        const r = this.radius;
        const s = spirteFor(`boss2_${this.theme}_${r}`, r, g => drawBoss(g, this.theme, r));
        drawSprite(ctx, s, this.position.x, this.position.y, this.animState * 2);
    }
}

export class SmallSpirit extends Spirit {
    theme: SpiritTheme;
    variant: number;
    constructor(x: number, y: number, type: SpiritType, theme: SpiritTheme = 'Christmas') {
        super(x, y, type);
        this.theme = theme;
        this.radius = 15;
        this.velocity = {
            x: (Math.random() - 0.5) * 200,
            y: (Math.random() - 0.5) * 200
        };
        this.variant = type === 'scorpion' ? 1 : type === 'spider' ? 2 : 0;
        this.color = THEME_LOOK[theme].minis[this.variant];
    }

    update(dt: number, bounds: { width: number, height: number }) {
        this.position.x += this.velocity.x * dt;
        this.position.y += this.velocity.y * dt;
        this.checkBounds(bounds);
        this.animState += dt * 10;
        this.angle = Math.atan2(this.velocity.y, this.velocity.x);
    }

    draw(ctx: CanvasRenderingContext2D) {
        const r = this.radius * 1.15;
        const s = spirteFor(`mini_${this.theme}_${this.variant}_${r}`, r, g => {
            drawSlime(g, r, this.color, 0, false);
            if (this.theme === 'Christmas' && this.variant === 0) {
                g.fillStyle = '#F97316';
                g.beginPath(); g.moveTo(0, r * 0.12); g.lineTo(r * 0.55, r * 0.2); g.lineTo(0, r * 0.3); g.closePath(); g.fill();
            }
            drawMiniHat(g, this.theme, r, this.variant);
        });
        drawSprite(ctx, s, this.position.x, this.position.y, this.animState);
    }
}
