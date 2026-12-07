/**
 * PinballLevelSelect.tsx — v1.5.0
 * Pinball Reveal 专属关卡选择器
 *
 * 独立于 Classic ChapterSelection，读取 PINBALL_LEVELS
 */

import { useState } from 'react';
import { PINBALL_LEVELS } from '../data/pinball-levels';
import { useGame } from '../hooks/useGame';
import { BG_IMAGE_POOL } from '../data/levels';
import { audioManager } from '../game/AudioManager';
import { t } from '../i18n';
import { BALL_KINDS, pinballCleared, ballUnlocked, selectedBall, selectBall, pinballDesign, type BallKind } from '../game/pinballDesign';
import { getShop } from '../monetization';

interface PinballLevelSelectProps {
    onBack: () => void;
}

export function PinballLevelSelect({ onBack }: PinballLevelSelectProps) {
    const { startPinballGame } = useGame();
    const [touchStartX, setTouchStartX] = useState<number | null>(null);
    // v1.2: 关卡逐关解锁（VIP 全开）；选球
    const vip = getShop().vip;
    const cleared = pinballCleared();
    const [ball, setBall] = useState<BallKind>(selectedBall(vip));
    const locked = (id: number) => !vip && id > cleared + 1;

    // 背景图轮换：Pinball 关卡1-30 对应 BG_IMAGE_POOL 1-30
    const getBgForLevel = (levelId: number): string => {
        const index = (levelId - 1) % BG_IMAGE_POOL.length;
        return BG_IMAGE_POOL[index];
    };

    const handleLevelClick = (levelId: number) => {
        if (locked(levelId)) return;
        audioManager.triggerHaptic();
        startPinballGame(levelId);
        // startPinballGame 已经调用了 setStatus('playing')，游戏会立即启动
    };

    const handleTouchStart = (e: React.TouchEvent) => {
        setTouchStartX(e.touches[0].clientX);
    };

    const handleTouchEnd = (e: React.TouchEvent) => {
        if (touchStartX === null) return;
        const diffX = e.changedTouches[0].clientX - touchStartX;
        if (diffX > 50) onBack(); // 右滑返回
        setTouchStartX(null);
    };

    // 难度颜色
    const difficultyColor = (levelId: number): string => {
        if (levelId <= 5) return 'text-emerald-400';
        if (levelId <= 15) return 'text-yellow-400';
        if (levelId <= 23) return 'text-orange-400';
        return 'text-red-400';
    };

    const difficultyLabel = (levelId: number): string => {
        if (levelId <= 5) return 'EASY';
        if (levelId <= 15) return 'MEDIUM';
        if (levelId <= 23) return 'HARD';
        return 'EXPERT';
    };

    return (
        <div
            className="absolute inset-0 bg-gradient-to-b from-pink-100 via-violet-100 to-sky-100 text-violet-900 z-[9999] animate-in fade-in slide-in-from-bottom-4"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
        >
            {/* 头部 */}
            <div className="sticky top-0 z-10 bg-slate-950/90 backdrop-blur-md border-b border-slate-800 px-4 pt-[60px] pb-4">
                <div className="flex items-center gap-4 mb-3">
                    <button
                        onClick={onBack}
                        className="p-2 bg-white text-violet-600 rounded-full shadow border border-slate-800 active:scale-90 transition-transform"
                    >
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                        </svg>
                    </button>
                    <div>
                        <h1 className="text-xl font-black tracking-tighter uppercase text-orange-400">
                            {t('Pinball Reveal')}
                        </h1>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">
                            {t('Select Level')}
                        </p>
                    </div>
                </div>

                {/* 难度图例 */}
                <div className="flex items-center gap-4 text-[10px] font-bold uppercase tracking-widest">
                    <span className="text-emerald-400">{t('● EASY')}</span>
                    <span className="text-yellow-400">{t('● MEDIUM')}</span>
                    <span className="text-orange-400">{t('● HARD')}</span>
                    <span className="text-red-400">{t('● EXPERT')}</span>
                </div>
            </div>

            {/* v1.2 选球（借鉴 BALL x PIT：过关解锁新球） */}
            <div className="px-4 pt-4 max-w-md mx-auto">
                <p className="text-[10px] font-black uppercase tracking-widest text-violet-500 mb-2">{t('Choose your ball')}</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                    {BALL_KINDS.map(b => {
                        const open = ballUnlocked(b.kind, vip);
                        const on = ball === b.kind;
                        return (
                            <button key={b.kind} disabled={!open}
                                onClick={() => { selectBall(b.kind); setBall(b.kind); audioManager.triggerHaptic(); }}
                                className={`shrink-0 w-[84px] rounded-2xl p-2 text-center border-2 transition-transform active:scale-95 ${on ? 'bg-white border-violet-500 shadow-lg shadow-violet-200' : 'bg-white/70 border-transparent'} ${open ? '' : 'opacity-50'}`}>
                                <div className="text-2xl leading-none" style={{ filter: open ? 'none' : 'grayscale(1)' }}>{open ? b.icon : '🔒'}</div>
                                <div className="text-[10px] font-black text-violet-700 mt-1 leading-tight">{t(b.name)}</div>
                                <div className="text-[9px] font-bold text-slate-400 leading-tight mt-0.5">{open ? t(b.desc) : `${t('Clear level')} ${b.unlockAt}`}</div>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* 关卡网格 */}
            <div className="px-4 py-6 grid grid-cols-3 gap-3 max-w-md mx-auto">
                {PINBALL_LEVELS.map(lvl => (
                    <button
                        key={lvl.levelId}
                        onClick={() => handleLevelClick(lvl.levelId)}
                        disabled={locked(lvl.levelId)}
                        className="relative aspect-square rounded-2xl overflow-hidden border-2 border-slate-800 active:scale-95 transition-all flex flex-col items-center justify-center gap-1"
                        style={{
                            borderColor: lvl.levelId <= 5 ? '#22C55E' :
                                lvl.levelId <= 15 ? '#EAB308' :
                                    lvl.levelId <= 23 ? '#F97316' : '#EF4444',
                            borderWidth: '2px'
                        }}
                    >
                        {/* 背景缩略图 */}
                        <img
                            src={getBgForLevel(lvl.levelId)}
                            alt=""
                            className="absolute inset-0 w-full h-full object-cover opacity-30"
                        />
                        <div className="absolute inset-0 bg-slate-950/60" />
                        {locked(lvl.levelId) && <div className="absolute inset-0 z-20 bg-slate-950/70 flex items-center justify-center text-2xl">🔒</div>}
                        {lvl.levelId % 5 === 0 && <div className="absolute top-1 right-1 z-10 text-[9px] font-black bg-orange-500 text-white rounded-full px-1.5">BOSS</div>}
                        {lvl.levelId <= cleared && <div className="absolute top-1 left-1 z-10 text-xs">✅</div>}

                        {/* 关卡号 */}
                        <span className={`relative z-10 text-3xl font-black ${difficultyColor(lvl.levelId)}`}>
                            {lvl.levelId}
                        </span>

                        {/* 关卡形状名 */}
                        <span className={`relative z-10 text-[9px] font-black uppercase tracking-wide ${difficultyColor(lvl.levelId)}`}>
                            {t(pinballDesign(lvl.levelId).name)}
                        </span>
                        <span className={`relative z-10 text-[8px] font-black uppercase tracking-widest ${difficultyColor(lvl.levelId)} opacity-70`}>
                            {difficultyLabel(lvl.levelId)}
                        </span>

                        {/* 球数图标 */}
                        <div className="relative z-10 flex gap-0.5 mt-0.5">
                            {Array.from({ length: lvl.initialBalls }).map((_, i) => (
                                <div
                                    key={i}
                                    className="w-1.5 h-1.5 rounded-full bg-yellow-400"
                                />
                            ))}
                        </div>
                    </button>
                ))}
            </div>

            {/* 底部提示 */}
            <div className="text-center pb-8 px-4">
                <p className="text-slate-600 text-xs">
                    {t('Swipe right to go back')}
                </p>
            </div>
        </div>
    );
}
