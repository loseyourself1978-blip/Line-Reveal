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

export class BigSpirit extends Spirit {
    constructor(x: number, y: number) {
        super(x, y, 'basic');
        this.radius = 40;
        this.color = '#A78BFA'; // v1.2: 紫色大果冻 Boss
        this.velocity = { x: 50, y: 40 }; // Slow movement
    }

    update(dt: number, bounds: { width: number, height: number }) {
        this.position.x += this.velocity.x * dt;
        this.position.y += this.velocity.y * dt;
        this.checkBounds(bounds);
        this.animState += dt * 2;
    }

    draw(ctx: CanvasRenderingContext2D) {
        ctx.save();
        ctx.translate(this.position.x, this.position.y);
        drawSlime(ctx, this.radius, this.color, this.animState * 2, true);
        // 小皇冠
        const r = this.radius;
        ctx.fillStyle = '#FCD34D'; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-r * 0.4, -r * 0.62); ctx.lineTo(-r * 0.45, -r * 1.0); ctx.lineTo(-r * 0.2, -r * 0.8);
        ctx.lineTo(0, -r * 1.1); ctx.lineTo(r * 0.2, -r * 0.8); ctx.lineTo(r * 0.45, -r * 1.0); ctx.lineTo(r * 0.4, -r * 0.62);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
    }
}

const SLIME_COLORS: Record<SpiritType, string> = {
    basic: '#7DD3FC', spider: '#86EFAC', scorpion: '#FDA4AF', butterfly: '#F9A8D4',
};

export class SmallSpirit extends Spirit {
    constructor(x: number, y: number, type: SpiritType) {
        super(x, y, type);
        this.radius = 15;
        this.velocity = {
            x: (Math.random() - 0.5) * 200,
            y: (Math.random() - 0.5) * 200
        };
        this.color = SLIME_COLORS[type] ?? '#7DD3FC';
    }

    update(dt: number, bounds: { width: number, height: number }) {
        this.position.x += this.velocity.x * dt;
        this.position.y += this.velocity.y * dt;
        this.checkBounds(bounds);
        this.animState += dt * 10;
        this.angle = Math.atan2(this.velocity.y, this.velocity.x);
    }

    draw(ctx: CanvasRenderingContext2D) {
        ctx.save();
        ctx.translate(this.position.x, this.position.y);
        drawSlime(ctx, this.radius * 1.15, this.color, this.animState, false);
        ctx.restore();
    }
}
