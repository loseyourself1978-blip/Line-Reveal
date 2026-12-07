import { useState, useEffect, useRef } from 'react';
import { Preferences } from '@capacitor/preferences';

const STORAGE_KEY = 'line_reveal_save_v1';

export interface SaveData {
    fragments: number;
    unlockedLevels: number[];
    unlockedGalleryItems: string[];
    levelStars: Record<number, number>; // levelId -> 1-3 stars
    settings: {
        audio: boolean;
        haptic: boolean;
        spiritSpeed: 1 | 2 | 3;
        fogDensity: 1 | 2 | 3;
        lineWeight: number;
        lineColor: string;
        match3Audio: boolean;
    };
    stats: {
        totalAreaUnlocked: number;
        totalPlayTime: number;
        perfectClears: number;
        totalPlays: number;
        totalStars: number;
        longestStreak: number;
        currentStreak: number;
        lastPlayDate: string;
        match3Wins: number;
        maxCombo: number;
        totalEliminations: number;
    };
    achievements: Record<string, boolean>;
    favoriteImages: string[];
    playedBgImages: string[];
    revealedImages: string[]; // v1.2: 真正通关揭开过的图（图鉴解锁依据）
}

const DEFAULT_SAVE: SaveData = {
    fragments: 0,
    unlockedLevels: [1],
    unlockedGalleryItems: [],
    levelStars: {},
    settings: {
        audio: true,
        haptic: true,
        spiritSpeed: 2,
        fogDensity: 2,
        lineWeight: 4,
        lineColor: '#facc15',
        match3Audio: true
    },
    stats: {
        totalAreaUnlocked: 0,
        totalPlayTime: 0,
        perfectClears: 0,
        totalPlays: 0,
        totalStars: 0,
        longestStreak: 0,
        currentStreak: 0,
        lastPlayDate: '',
        match3Wins: 0,
        maxCombo: 0,
        totalEliminations: 0
    },
    achievements: {},
    favoriteImages: [],
    playedBgImages: [],
    revealedImages: []
};

function mergeSave(parsed: Partial<SaveData>): SaveData {
    return {
        ...DEFAULT_SAVE,
        ...parsed,
        settings: { ...DEFAULT_SAVE.settings, ...(parsed.settings || {}) },
        stats: { ...DEFAULT_SAVE.stats, ...(parsed.stats || {}) },
        achievements: { ...DEFAULT_SAVE.achievements, ...(parsed.achievements || {}) }
    };
}

/** 存档进度粗略打分：用来在两份存档里挑更新的那份 */
function progressScore(d: SaveData): number {
    return (d.stats?.totalPlays || 0) * 1000 + (d.unlockedLevels?.length || 0) * 10 + (d.fragments || 0) / 1000;
}

export function usePersistence() {
    const [data, setData] = useState<SaveData>(() => {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (!saved) return DEFAULT_SAVE;
        try {
            return mergeSave(JSON.parse(saved));
        } catch (e) {
            return DEFAULT_SAVE;
        }
    });
    const nativeLoaded = useRef(false);

    // v1.2: iOS 可能清理 WebView 的 localStorage，存档同时写入原生 Preferences（UserDefaults）。
    // 启动时读原生存档，如果比 localStorage 里的进度更多就用原生的。
    useEffect(() => {
        Preferences.get({ key: STORAGE_KEY }).then(({ value }) => {
            if (value) {
                try {
                    const nativeSave = mergeSave(JSON.parse(value));
                    setData(prev => progressScore(nativeSave) > progressScore(prev) ? nativeSave : prev);
                } catch { /* 损坏的原生存档：忽略 */ }
            }
        }).catch(() => { /* 浏览器环境 */ }).finally(() => { nativeLoaded.current = true; });
    }, []);

    useEffect(() => {
        const json = JSON.stringify(data);
        localStorage.setItem(STORAGE_KEY, json);
        if (nativeLoaded.current) Preferences.set({ key: STORAGE_KEY, value: json }).catch(() => {});
    }, [data]);

    const addFragments = (amount: number) => {
        setData(prev => ({ ...prev, fragments: prev.fragments + amount }));
    };

    const unlockLevel = (levelId: number) => {
        setData(prev => {
            if (prev.unlockedLevels.includes(levelId)) return prev;
            return { ...prev, unlockedLevels: [...prev.unlockedLevels, levelId] };
        });
    };

    const unlockGalleryItem = (itemId: string) => {
        setData(prev => {
            if (prev.unlockedGalleryItems.includes(itemId)) return prev;
            return { ...prev, unlockedGalleryItems: [...prev.unlockedGalleryItems, itemId] };
        });
    };

    const spendFragments = (amount: number): boolean => {
        if (data.fragments >= amount) {
            setData(prev => ({ ...prev, fragments: prev.fragments - amount }));
            return true;
        }
        return false;
    };

    const updateSettings = (settings: Partial<SaveData['settings']>) => {
        setData(prev => ({ ...prev, settings: { ...prev.settings, ...settings } }));
    };

    const setLevelStars = (levelId: number, stars: number) => {
        setData(prev => {
            const currentStars = prev.levelStars[levelId] || 0;
            if (stars <= currentStars) return prev;
            return {
                ...prev,
                levelStars: { ...prev.levelStars, [levelId]: stars }
            };
        });
    };

    const updateStats = (stats: Partial<SaveData['stats']>) => {
        setData(prev => ({ ...prev, stats: { ...prev.stats, ...stats } }));
    };

    const unlockAchievement = (id: string) => {
        setData(prev => {
            if (prev.achievements[id]) return prev;
            return { ...prev, achievements: { ...prev.achievements, [id]: true } };
        });
    };

    const toggleFavorite = (imagePath: string) => {
        setData(prev => {
            const isFav = prev.favoriteImages.includes(imagePath);
            return {
                ...prev,
                favoriteImages: isFav
                    ? prev.favoriteImages.filter(i => i !== imagePath)
                    : [...prev.favoriteImages, imagePath]
            };
        });
    };

    const addRevealedImage = (img: string) => {
        setData(prev => prev.revealedImages?.includes(img) ? prev : { ...prev, revealedImages: [...(prev.revealedImages || []), img] });
    };

    const setPlayedBgImages = (images: string[]) => {
        setData(prev => ({ ...prev, playedBgImages: images }));
    };

    return {
        saveData: data,
        addFragments,
        unlockLevel,
        unlockGalleryItem,
        spendFragments,
        updateSettings,
        setLevelStars,
        updateStats,
        unlockAchievement,
        toggleFavorite,
        setPlayedBgImages,
        addRevealedImage
    };
}
