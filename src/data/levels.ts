import type { SpiritType } from '../game/entities';

export interface LevelConfig {
    id: number;
    chapterId: number;
    title: string;
    description: string;
    bgImage: string;
    timeLimit: number; // seconds
    spirits: {
        type: SpiritType;
        count: number;
        speed?: number;
    }[];
    theme: SeriesCategory;   // v1.2: Boss/小精灵造型跟主题走
    bossSpeed: number;       // v1.2: Boss 速度也随关卡递增
    hazards: { steel: number; bombs: number; items: number }; // v1.2: 钢板 / 炸弹 / 道具（圈进去才消除）
    bossSkillCd: number;     // v1.2: Boss 招式冷却秒数，0 = 不放招
    unlockThreshold: number; // 0.7 for 70%
    perfectThreshold: number; // 0.9 for 90%
}

export type SeriesCategory = 'Christmas' | 'Zodiac' | 'Magical' | 'Pets';

export interface Chapter {
    id: number;
    title: string;
    description: string;
    icon: string;
    category: SeriesCategory;
}

/** v1.2: 32 张原创可爱插画，按 4 个系列分章（图片在 public/assets/art/NN.jpg） */
export const art = (n: number) => `/assets/art/${String(n).padStart(2, '0')}.jpg`;

const SERIES: { title: string; description: string; category: SeriesCategory; from: number; to: number }[] = [
    { title: 'Winter Christmas', description: 'Snow, gifts and cocoa. A cozy start.', category: 'Christmas', from: 1, to: 8 },
    { title: 'Zodiac Girls', description: 'Find your star sign!', category: 'Zodiac', from: 9, to: 20 },
    { title: 'Magical Girls', description: 'Wands, witches and fairy magic.', category: 'Magical', from: 21, to: 26 },
    { title: 'Cute Pets', description: 'Puppies, kittens and fluffy friends.', category: 'Pets', from: 27, to: 32 },
];

export const CHAPTERS: Chapter[] = SERIES.map((s, i) => ({
    id: i + 1, title: s.title, description: s.description, icon: art(s.from), category: s.category,
}));

export const ZODIAC_NAMES = ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'];

// Pool of all available background images (level N uses image N)
export const BG_IMAGE_POOL = Array.from({ length: 32 }, (_, i) => art(i + 1));

/** 图片属于哪个系列（图鉴筛选用） */
export function seriesOf(img: string): SeriesCategory | null {
    const m = img.match(/art\/(\d+)\.jpg$/);
    if (!m) return null;
    const n = Number(m[1]);
    return SERIES.find(s => n >= s.from && n <= s.to)?.category ?? null;
}

export const ALL_BGM_TRACKS = [
    '/assets/bgm_light.mp3',
    '/assets/bgm_light1.mp3'
];

export const SFX_CONFIG = {
    draw: '/assets/sfx_draw.mp3',
    collision: '/assets/sfx_collision.mp3',
    victory: '/assets/sfx_victory.mp3'
};

// Helper to get a random image from the pool
export function getRandomBgImage(): string {
    return BG_IMAGE_POOL[Math.floor(Math.random() * BG_IMAGE_POOL.length)];
}

// Export the pool for WelcomeScreen
export const ALL_BG_IMAGES = BG_IMAGE_POOL;

/**
 * v1.2 关卡：32 关，第 N 关固定揭开第 N 张图。
 * 难度在每个主题内逐关上升，后面的主题起点更高（hj 12-07：1-8 关要有梯度）：
 *   小精灵数量  第1章 2→5，第2章 3→6，第3章 4→7，第4章 5→8
 *   小精灵速度  95→185（每章起点 +25）
 *   Boss 速度   55→95（每章起点 +12）
 *   过关面积    70%→76%（每章起点 +3%）
 *   时间        100→140 秒（每章起点 +15，多给一点余量）
 * 第 3 关起混入第二种更快的小精灵。
 */
const TYPES: SpiritType[] = ['butterfly', 'scorpion', 'spider'];
export const LEVELS: LevelConfig[] = Array.from({ length: 32 }, (_, i) => {
    const id = i + 1;
    const series = SERIES.find(s => id >= s.from && id <= s.to)!;
    const chapterId = SERIES.indexOf(series) + 1;
    const c = chapterId - 1;
    const idxInChapter = id - series.from + 1;
    const len = series.to - series.from + 1;
    const p = len > 1 ? (idxInChapter - 1) / (len - 1) : 0; // 0..1 inside the chapter
    const count = 2 + c + Math.round(p * 3);
    const speed = Math.round(95 + c * 25 + p * 90);
    const spirits = idxInChapter < 3
        ? [{ type: TYPES[i % 3], count, speed }]
        : [{ type: TYPES[i % 3], count: Math.ceil(count / 2), speed }, { type: TYPES[(i + 1) % 3], count: Math.floor(count / 2), speed: speed + 30 }];
    // 机关梯度（hj 12-07）：第 1 主题 1–2 关空场，3–4 钢板，5–6 加炸弹和道具，7–8 全部上；之后每个主题都带机关
    const CH1 = [[0, 0, 0, 0], [0, 0, 0, 11], [2, 0, 0, 9], [3, 0, 0, 8], [1, 2, 1, 8], [2, 3, 1, 7], [2, 3, 2, 6], [3, 4, 2, 5]];
    const [steel, bombs, items, bossSkillCd] = c === 0 ? CH1[idxInChapter - 1]
        : [1 + Math.round(p * 2) + (c >= 2 ? 1 : 0), 1 + Math.round(p * 3), 1 + Math.round(p), Math.max(4, Math.round(8 - p * 3 - c * 0.5))];
    const title = series.category === 'Zodiac' ? ZODIAC_NAMES[idxInChapter - 1] : `${chapterId}-${idxInChapter}`;
    return {
        id, chapterId, title, description: series.description,
        bgImage: art(id),
        timeLimit: Math.round(100 + c * 15 + p * 40),
        spirits,
        theme: series.category,
        hazards: { steel, bombs, items }, bossSkillCd,
        bossSpeed: Math.round(55 + c * 12 + p * 40),
        unlockThreshold: Math.round((0.70 + c * 0.03 + p * 0.06) * 100) / 100,
        perfectThreshold: 0.95,
    };
});

/** v1.2: 录制宣传视频用——URL 带 ?clipbg=<图片路径> 时强制使用该图 */
export function clipOverrideBg(): string | null {
    try { return new URLSearchParams(window.location.search).get('clipbg'); } catch { return null; }
}
