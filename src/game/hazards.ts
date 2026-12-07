/**
 * v1.2 圈地机关（hj 12-07）：
 *  - steel 钢板：线画不过去，只能绕；精灵碰到会弹开；被圈进揭开区域后碎掉
 *  - bomb  炸弹：线碰到就爆炸、掉一条命；被圈进去则安全引爆，炸掉附近小精灵、震晕 Boss
 *  - item  道具：要圈进去才拿到 —— freeze 定身 / slow 减速 / shield 护盾 / heart 加命
 * 以及每个主题 Boss 的招式：圣诞扔雪球、星座冲刺、魔法瞬移、萌宠召唤小怪。
 */
import type { Point } from './math';

export type ItemKind = 'freeze' | 'slow' | 'shield' | 'heart';
export interface Steel { kind: 'steel'; x: number; y: number; w: number; h: number; }
export interface Bomb { kind: 'bomb'; x: number; y: number; r: number; t: number; }
export interface Item { kind: 'item'; x: number; y: number; r: number; item: ItemKind; t: number; }
export type Hazard = Steel | Bomb | Item;

export interface HazardPlan { steel: number; bombs: number; items: number; }

/** 一个简单可复现的随机数（同一关每次布局一样，方便玩家记住和练习） */
export function rng(seed: number) {
    let s = seed >>> 0 || 1;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const ITEM_ORDER: ItemKind[] = ['freeze', 'heart', 'slow', 'shield'];

export function placeHazards(plan: HazardPlan, w: number, h: number, seed: number): Hazard[] {
    const r = rng(seed);
    const out: Hazard[] = [];
    const top = 150, bottom = h - 90, side = 36; // 避开 HUD 和底边起点
    const free = (x: number, y: number, rad: number) =>
        out.every(o => o.kind === 'steel'
            ? !(x + rad > o.x - 24 && x - rad < o.x + o.w + 24 && y + rad > o.y - 24 && y - rad < o.y + o.h + 24)
            : Math.hypot(o.x - x, o.y - y) > o.r + rad + 40)
        && Math.hypot(x - w / 2, y - h / 2) > 70; // Boss 出生点留空
    for (let i = 0; i < plan.steel; i++) {
        for (let tries = 0; tries < 40; tries++) {
            const horiz = r() < 0.5;
            const sw = horiz ? 70 + r() * 70 : 18, sh = horiz ? 18 : 70 + r() * 70;
            const x = side + r() * (w - side * 2 - sw), y = top + r() * (bottom - top - sh);
            if (free(x + sw / 2, y + sh / 2, Math.max(sw, sh) / 2)) { out.push({ kind: 'steel', x, y, w: sw, h: sh }); break; }
        }
    }
    const put = (make: (x: number, y: number) => Hazard, rad: number) => {
        for (let tries = 0; tries < 40; tries++) {
            const x = side + rad + r() * (w - (side + rad) * 2), y = top + r() * (bottom - top);
            if (free(x, y, rad)) { out.push(make(x, y)); return; }
        }
    };
    for (let i = 0; i < plan.bombs; i++) put((x, y) => ({ kind: 'bomb', x, y, r: 15, t: r() * 6 }), 15);
    for (let i = 0; i < plan.items; i++) put((x, y) => ({ kind: 'item', x, y, r: 17, item: ITEM_ORDER[i % ITEM_ORDER.length], t: r() * 6 }), 17);
    return out;
}

/** 点是否在钢板里（pad 是额外的安全边距） */
export function inSteel(p: Point, s: Steel, pad = 0) {
    return p.x > s.x - pad && p.x < s.x + s.w + pad && p.y > s.y - pad && p.y < s.y + s.h + pad;
}

const ITEM_LOOK: Record<ItemKind, { icon: string; color: string }> = {
    freeze: { icon: '❄', color: '#38BDF8' },
    slow: { icon: '🐢', color: '#A78BFA' },
    shield: { icon: '🛡', color: '#34D399' },
    heart: { icon: '❤', color: '#F472B6' },
};

export function drawHazards(ctx: CanvasRenderingContext2D, list: Hazard[], time: number) {
    for (const o of list) {
        ctx.save();
        if (o.kind === 'steel') {
            // 拉丝金属板 + 铆钉 + 斜纹警示边
            const g = ctx.createLinearGradient(o.x, o.y, o.x + o.w, o.y + o.h);
            // 蓝色钢板：在灰底 / 黑色剪影上都很显眼
            g.addColorStop(0, '#BFDBFE'); g.addColorStop(0.45, '#3B82F6'); g.addColorStop(0.55, '#60A5FA'); g.addColorStop(1, '#1E40AF');
            ctx.shadowColor = 'rgba(15,23,42,0.45)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
            ctx.fillStyle = g;
            roundRect(ctx, o.x, o.y, o.w, o.h, 4); ctx.fill();
            ctx.shadowColor = 'transparent';
            ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2.5; ctx.stroke();
            ctx.fillStyle = '#DBEAFE';
            const rivets = o.w > o.h ? [[6, o.h / 2], [o.w - 6, o.h / 2]] : [[o.w / 2, 6], [o.w / 2, o.h - 6]];
            for (const [rx, ry] of rivets) { ctx.beginPath(); ctx.arc(o.x + rx, o.y + ry, 2.5, 0, Math.PI * 2); ctx.fill(); }
        } else if (o.kind === 'bomb') {
            const pulse = 1 + Math.sin(time * 6 + o.t) * 0.06;
            ctx.translate(o.x, o.y); ctx.scale(pulse, pulse);
            ctx.shadowColor = 'rgba(239,68,68,0.7)'; ctx.shadowBlur = 10 + Math.sin(time * 6 + o.t) * 6;
            const g = ctx.createRadialGradient(-5, -5, 2, 0, 0, o.r);
            g.addColorStop(0, '#64748B'); g.addColorStop(1, '#0F172A');
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, o.r, 0, Math.PI * 2); ctx.fill();
            ctx.shadowColor = 'transparent';
            ctx.fillStyle = '#475569'; ctx.fillRect(-4, -o.r - 5, 8, 6);
            ctx.strokeStyle = '#A16207'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(0, -o.r - 5); ctx.quadraticCurveTo(6, -o.r - 12, 3, -o.r - 16); ctx.stroke();
            // 火花
            const sp = (Math.sin(time * 20 + o.t) + 1) / 2;
            ctx.fillStyle = sp > 0.5 ? '#FDE047' : '#FB923C';
            ctx.beginPath(); ctx.arc(3, -o.r - 17, 3 + sp * 2, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.arc(-5, -5, 4, 0, Math.PI * 2); ctx.fill();
        } else {
            const look = ITEM_LOOK[o.item];
            const bob = Math.sin(time * 3 + o.t) * 3;
            ctx.translate(o.x, o.y + bob);
            ctx.shadowColor = look.color; ctx.shadowBlur = 16;
            ctx.fillStyle = 'rgba(255,255,255,0.92)';
            ctx.beginPath(); ctx.arc(0, 0, o.r, 0, Math.PI * 2); ctx.fill();
            ctx.shadowColor = 'transparent';
            ctx.strokeStyle = look.color; ctx.lineWidth = 3; ctx.stroke();
            ctx.font = '18px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillStyle = look.color; ctx.fillText(look.icon, 0, 1);
        }
        ctx.restore();
    }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
}

export const ITEM_LABEL: Record<ItemKind, string> = { freeze: 'FREEZE!', slow: 'SLOW!', shield: 'SHIELD!', heart: '+1 LIFE' };

/** Boss 射出的雪球 / 星弹 */
export interface Shot { x: number; y: number; vx: number; vy: number; r: number; life: number; color: string; }
