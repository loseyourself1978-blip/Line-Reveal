/**
 * v1.2 弹球关卡设计（hj 12-07：每关都一样、没有难度递增 → 每关一个形状 + 会动的敌人）
 *
 * 网格 20×30（与 PinballEngine 一致）。'#' = 钢板（打不坏，球只能绕 / 从窄口钻进去），其余是砖。
 * 每 5 关一个 Boss 关。敌人：
 *   slime   普通小怪
 *   shrink  被球碰到会把球变小（降一级）
 *   speed   被球碰到会让球加速
 *   guard   举着盾，从下面打会被原路挡回，要从上面或侧面打
 *   boss    大 Boss，血厚，会召唤小怪
 * 过关条件：揭开到目标比例 + 敌人全部打光。
 */

export type EnemyKind = 'slime' | 'shrink' | 'speed' | 'guard' | 'boss';

export interface PinballDesign {
    name: string;
    steel: Set<number>;          // gy * 20 + gx
    enemies: EnemyKind[];
    hint?: string;               // 开局提示
}

const W = 20, H = 30;
const idx = (x: number, y: number) => y * W + x;

type Painter = (set: (x: number, y: number) => void) => void;

function shape(p: Painter): Set<number> {
    const s = new Set<number>();
    p((x, y) => { if (x >= 0 && x < W && y >= 0 && y < H) s.add(idx(x, y)); });
    return s;
}

const hline = (set: (x: number, y: number) => void, y: number, x0: number, x1: number, gaps: number[] = []) => {
    for (let x = x0; x <= x1; x++) if (!gaps.includes(x)) set(x, y);
};
const vline = (set: (x: number, y: number) => void, x: number, y0: number, y1: number, gaps: number[] = []) => {
    for (let y = y0; y <= y1; y++) if (!gaps.includes(y)) set(x, y);
};
const ring = (set: (x: number, y: number) => void, x0: number, y0: number, x1: number, y1: number, gaps: [number, number][]) => {
    const g = new Set(gaps.map(([x, y]) => idx(x, y)));
    for (let x = x0; x <= x1; x++) for (const y of [y0, y1]) if (!g.has(idx(x, y))) set(x, y);
    for (let y = y0; y <= y1; y++) for (const x of [x0, x1]) if (!g.has(idx(x, y))) set(x, y);
};

/** 形状库：从易到难 */
const SHAPES: { name: string; hint?: string; paint: Painter }[] = [
    { name: 'Open Sky', paint: () => { } },
    // 只留一条通道：横贯的钢板墙中间一个 2 格窄口
    { name: 'One Way In', hint: 'Aim for the gap!', paint: s => hline(s, 24, 0, 19, [9, 10]) },
    // 两侧窄口
    { name: 'Twin Gates', hint: 'Two gates — find them!', paint: s => { hline(s, 22, 0, 19, [2, 17]); } },
    // 柱阵
    { name: 'Pillars', paint: s => { for (const x of [3, 8, 11, 16]) vline(s, x, 8, 24); } },
    // 城堡：钢板围城，底部一个窄口
    { name: 'Fortress', hint: 'Get inside the fortress!', paint: s => ring(s, 2, 3, 17, 22, [[9, 22], [10, 22]]) },
    // 漏斗：V 形钢板把球引向中间
    { name: 'Funnel', paint: s => { for (let i = 0; i < 8; i++) { s(i, 26 - i); s(19 - i, 26 - i); } } },
    // 之字形挡板
    { name: 'Zigzag', paint: s => { hline(s, 21, 0, 13); hline(s, 15, 6, 19); hline(s, 9, 0, 13); } },
    // 菱形城堡，口在下面
    { name: 'Diamond', hint: 'One door at the bottom!', paint: s => {
        for (let i = 0; i <= 9; i++) { s(10 - i, 4 + i); s(9 + i, 4 + i); if (i !== 0) { s(10 - i, 23 - i); s(9 + i, 23 - i); } }
        // 底部开口
    } },
    // 双层城墙，口在相反两侧
    { name: 'Double Wall', hint: 'Left gate, then right gate!', paint: s => { ring(s, 1, 2, 18, 24, [[2, 24], [3, 24]]); ring(s, 5, 6, 14, 19, [[13, 6], [14, 6], [14, 7]]); } },
    // 棋盘钢块
    { name: 'Checker', paint: s => { for (let y = 5; y < 24; y += 4) for (let x = (y / 4) % 2 ? 1 : 3; x < 20; x += 5) { s(x, y); s(x + 1, y); } } },
    // 螺旋
    { name: 'Spiral', hint: 'Follow the spiral in!', paint: s => {
        hline(s, 25, 0, 17); vline(s, 17, 3, 25); hline(s, 3, 2, 17); vline(s, 2, 3, 21); hline(s, 21, 2, 13); vline(s, 13, 7, 21); hline(s, 7, 6, 13);
    } },
    // 窄缝：两道墙都只有 1 格缝
    { name: 'Needle', hint: 'Thread the needle!', paint: s => { hline(s, 25, 0, 19, [4]); hline(s, 14, 0, 19, [15]); } },
];

/** 每关敌人：随关卡递增，Boss 关每 5 关一次 */
function enemiesFor(levelId: number): EnemyKind[] {
    if (levelId % 5 === 0) {
        const extra: EnemyKind[] = levelId >= 15 ? ['guard', 'shrink'] : levelId >= 10 ? ['speed'] : [];
        return ['boss', ...extra];
    }
    const n = Math.min(7, 1 + Math.floor(levelId / 3));
    const pool: EnemyKind[] = ['slime'];
    if (levelId >= 3) pool.push('shrink');
    if (levelId >= 6) pool.push('speed');
    if (levelId >= 8) pool.push('guard');
    const out: EnemyKind[] = [];
    for (let i = 0; i < n; i++) out.push(pool[(i + levelId) % pool.length]);
    return out;
}

export function pinballDesign(levelId: number): PinballDesign {
    // 1 关开阔教学；之后按顺序引入形状，Boss 关用开阔或城堡；30 关以后循环更难的形状
    let shapeIdx: number;
    if (levelId % 5 === 0) shapeIdx = levelId >= 20 ? 4 : 0;
    else {
        const nonBoss = levelId - Math.floor(levelId / 5); // 第几个普通关
        shapeIdx = nonBoss <= 1 ? 0 : 1 + ((nonBoss - 2) % (SHAPES.length - 1));
    }
    const sh = SHAPES[shapeIdx];
    return { name: sh.name, hint: sh.hint, steel: shape(sh.paint), enemies: enemiesFor(levelId) };
}

// ─── 解锁球（借鉴 BALL x PIT：收集不同能力的球） ───────────────────────

export type BallKind = 'normal' | 'fire' | 'ice' | 'thunder' | 'pierce';

export const BALL_KINDS: { kind: BallKind; name: string; icon: string; color: string; desc: string; unlockAt: number }[] = [
    { kind: 'normal', name: 'Star Ball', icon: '⭐', color: '#FDE68A', desc: 'Splits and merges', unlockAt: 0 },
    { kind: 'fire', name: 'Fire Ball', icon: '🔥', color: '#FB923C', desc: 'Bricks it breaks explode', unlockAt: 3 },
    { kind: 'ice', name: 'Ice Ball', icon: '❄️', color: '#7DD3FC', desc: 'Freezes enemies', unlockAt: 6 },
    { kind: 'thunder', name: 'Thunder Ball', icon: '⚡', color: '#C4B5FD', desc: 'Lightning chains to 3 bricks', unlockAt: 10 },
    { kind: 'pierce', name: 'Comet Ball', icon: '☄️', color: '#F472B6', desc: 'Smashes straight through', unlockAt: 15 },
];

const KEY_CLEARED = 'lr_pinball_cleared';
const KEY_BALL = 'lr_pinball_ball';

export function pinballCleared(): number {
    try { return Number(localStorage.getItem(KEY_CLEARED) || 0); } catch { return 0; }
}
/** 记录通关；返回本次新解锁的球（没有则 null） */
export function markPinballCleared(levelId: number): typeof BALL_KINDS[number] | null {
    const prev = pinballCleared();
    if (levelId <= prev) return null;
    try { localStorage.setItem(KEY_CLEARED, String(levelId)); } catch { /* ignore */ }
    newBall = BALL_KINDS.find(b => b.unlockAt > prev && b.unlockAt <= levelId) ?? null;
    return newBall;
}
let newBall: typeof BALL_KINDS[number] | null = null;
/** 结算页读一次：刚解锁的球 */
export function takeNewBall() { const b = newBall; newBall = null; return b; }
export function ballUnlocked(kind: BallKind, vip: boolean): boolean {
    if (vip) return true;
    const b = BALL_KINDS.find(k => k.kind === kind)!;
    return pinballCleared() >= b.unlockAt;
}
export function selectedBall(vip: boolean): BallKind {
    let k: BallKind = 'normal';
    try { k = (localStorage.getItem(KEY_BALL) as BallKind) || 'normal'; } catch { /* ignore */ }
    return ballUnlocked(k, vip) ? k : 'normal';
}
export function selectBall(kind: BallKind) {
    try { localStorage.setItem(KEY_BALL, kind); } catch { /* ignore */ }
}
