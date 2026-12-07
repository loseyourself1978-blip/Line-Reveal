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
 * v1.2 关卡：32 关，第 N 关固定揭开第 N 张图。难度随关卡平滑上升：
 * 史莱姆数量 2→7、速度 110→230、过关面积 70%→85%、时间 90→180 秒。
 */
const TYPES: SpiritType[] = ['butterfly', 'scorpion', 'spider'];
export const LEVELS: LevelConfig[] = Array.from({ length: 32 }, (_, i) => {
    const id = i + 1;
    const k = i / 31; // 0..1
    const series = SERIES.find(s => id >= s.from && id <= s.to)!;
    const chapterId = SERIES.indexOf(series) + 1;
    const idxInChapter = id - series.from + 1;
    const count = 2 + Math.round(k * 5);
    const speed = Math.round(110 + k * 120);
    const spirits = count <= 3
        ? [{ type: TYPES[i % 3], count, speed }]
        : [{ type: TYPES[i % 3], count: Math.ceil(count / 2), speed }, { type: TYPES[(i + 1) % 3], count: Math.floor(count / 2), speed: speed + 20 }];
    const title = series.category === 'Zodiac' ? ZODIAC_NAMES[idxInChapter - 1] : `${chapterId}-${idxInChapter}`;
    return {
        id, chapterId, title, description: series.description,
        bgImage: art(id),
        timeLimit: Math.round(90 + k * 90),
        spirits,
        unlockThreshold: Math.round((0.70 + k * 0.15) * 100) / 100,
        perfectThreshold: 0.95,
    };
});

/** v1.2: 录制宣传视频用——URL 带 ?clipbg=<图片路径> 时强制使用该图 */
export function clipOverrideBg(): string | null {
    try { return new URLSearchParams(window.location.search).get('clipbg'); } catch { return null; }
}
