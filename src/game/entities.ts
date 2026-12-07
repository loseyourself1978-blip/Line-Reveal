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
        const s = spirteFor(`boss_${this.theme}_${r}`, r, g => {
            drawSlime(g, r, this.color, 0, true);
            drawBossHat(g, this.theme, r);
        });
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
