import { useEffect, useRef, useState } from 'react';
import { useGame } from '../hooks/useGame';
import { audioManager } from '../game/AudioManager';
import { LEVELS } from '../data/levels';
import { PINBALL_LEVELS } from '../data/pinball-levels';
import { BG_IMAGE_POOL, clipOverrideBg } from '../data/levels';
import { t } from '../i18n';
import { takeNewBall } from '../game/pinballDesign';
import {
    subscribeShop, getShop, showRewarded, buy, consumeReviveToken, onLevelWon, priceOf,
    PRODUCT_LIVES, PRODUCT_VIP, type ShopState,
} from '../monetization';

/**
 * ResultScreen v1.2
 * - 明亮配色
 * - 失败：看广告 +3 命重试 / 用生命包重试 / 购买生命包（变现点 1）
 * - 胜利：插屏广告规则 + VIP 推荐卡（变现点 2）
 * - 修复：弹球模式的「再试一次 / 下一张」以前会跳到划线模式
 */
export function ResultScreen() {
    const { currentLevel, status, startGame, startPinballGame, retryWithBonus, playMode, currentLevelId, currentPinballLevelId, saveData, unlockedPercent, setStatus, setActiveTab, resetGame } = useGame();
    const [shop, setShop] = useState<ShopState>(getShop());
    const [newBall] = useState(() => takeNewBall());
    const [busy, setBusy] = useState(false);
    const wonCounted = useRef(false);

    useEffect(() => subscribeShop(setShop), []);
    useEffect(() => {
        if (status === 'won' && !wonCounted.current) {
            wonCounted.current = true;
            void onLevelWon();
        }
    }, [status]);

    if (status === 'playing' || status === 'welcome') return null;

    const isPinball = playMode === 'pinball';
    const isWin = status === 'won';
    const levelStars = saveData.levelStars[currentLevelId] || 0;

    const retry = () => {
        audioManager.playBGM('');
        if (isPinball) startPinballGame(currentPinballLevelId);
        else startGame(currentLevelId, { sameImage: true });
    };
    const retryBonus = () => { audioManager.playBGM(''); retryWithBonus(8); };

    if (!isWin) {
        return (
            <div className="absolute inset-0 bg-gradient-to-b from-pink-100 via-violet-100 to-sky-100 flex flex-col items-center justify-center p-6 text-center z-[100]">
                <div className="bg-white p-8 rounded-[40px] shadow-2xl shadow-violet-200 w-full max-w-sm">
                    <div className="text-6xl mb-2">🥺</div>
                    <h1 className="text-4xl font-black mb-2 uppercase tracking-tighter text-pink-500">{t('YOU LOSE')}</h1>
                    <p className="text-slate-500 mb-6 font-bold">{t('The spirits blocked the reveal.')}</p>

                    <button
                        disabled={busy}
                        onClick={async () => { setBusy(true); const ok = await showRewarded(); setBusy(false); if (ok) retryBonus(); }}
                        className="w-full py-4 mb-3 bg-gradient-to-r from-pink-400 to-violet-500 text-white rounded-2xl font-black active:scale-95 transition-transform shadow-lg shadow-pink-200 disabled:opacity-60"
                    >
                        ▶ {t('Watch ad: retry with +3 ❤')}
                    </button>

                    {shop.reviveTokens > 0 ? (
                        <button
                            onClick={() => { if (consumeReviveToken()) retryBonus(); }}
                            className="w-full py-4 mb-3 bg-yellow-300 text-violet-800 rounded-2xl font-black active:scale-95 transition-transform"
                        >
                            ❤ {t('Use a revive')} ({shop.reviveTokens})
                        </button>
                    ) : (
                        <button
                            disabled={busy}
                            onClick={async () => { setBusy(true); const ok = await buy(PRODUCT_LIVES); setBusy(false); if (ok && consumeReviveToken()) retryBonus(); }}
                            className="w-full py-4 mb-3 bg-yellow-300 text-violet-800 rounded-2xl font-black active:scale-95 transition-transform disabled:opacity-60"
                        >
                            ❤ {t('10 revives')} · {priceOf(PRODUCT_LIVES, '$0.99')}
                        </button>
                    )}

                    <button onClick={retry} className="w-full py-3 bg-violet-50 text-violet-600 rounded-2xl font-black active:scale-95 transition-transform uppercase">
                        {t('Try Again')}
                    </button>
                    <button onClick={resetGame} className="mt-4 text-slate-400 font-bold uppercase text-xs tracking-widest">{t('Quit to Menu')}</button>
                </div>
            </div>
        );
    }

    const nextLevelExists = isPinball
        ? PINBALL_LEVELS.some(l => l.levelId === currentPinballLevelId + 1)
        : LEVELS.some(l => l.id === currentLevelId + 1);

    const handleNextLevel = () => {
        if (!nextLevelExists) return;
        audioManager.playBGM('');
        if (isPinball) startPinballGame(currentPinballLevelId + 1);
        else startGame(currentLevelId + 1);
    };

    return (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center p-6">
            {/* v1.2: 背后是刚揭开的整张图 */}
            <img src={clipOverrideBg() ?? (isPinball ? BG_IMAGE_POOL[(currentPinballLevelId - 1) % BG_IMAGE_POOL.length] : currentLevel.bgImage)} alt="" className="absolute inset-0 w-full h-full object-cover" />
            <div className="absolute inset-0 bg-white/20" />
            <div className="relative w-full flex justify-center">
            <div className="bg-white/95 p-7 rounded-[44px] shadow-2xl shadow-violet-200 max-w-sm w-full text-center">
                <div className="mb-4">
                    <div className="text-pink-500 text-xs font-black uppercase tracking-[0.3em] mb-1">{t('Victory')}</div>
                    <h2 className="text-5xl font-black text-violet-600 italic tracking-tighter">{t('UNVEILED!')}</h2>
                </div>

                {newBall && (
                    <div className="mb-4 rounded-2xl bg-gradient-to-r from-amber-100 to-pink-100 p-3 animate-bounce">
                        <div className="text-[10px] font-black uppercase tracking-widest text-pink-500">{t('New ball unlocked!')}</div>
                        <div className="text-lg font-black text-violet-700">{newBall.icon} {t(newBall.name)}</div>
                    </div>
                )}

                {!isPinball && (
                    <div className="flex justify-center gap-2 mb-5">
                        {[1, 2, 3].map(i => (
                            <div key={i} className={`text-4xl ${i <= levelStars ? 'text-yellow-400 scale-125' : 'text-slate-200'}`}>★</div>
                        ))}
                    </div>
                )}

                <div className="bg-violet-50 p-4 rounded-3xl mb-5">
                    <div className="flex justify-between items-center mb-1">
                        <span className="text-violet-400 text-[10px] font-black uppercase">{t('Area Revealed')}</span>
                        <span className="text-violet-700 font-black">{Math.round(unlockedPercent * 100)}%</span>
                    </div>
                    <div className="h-2 bg-white rounded-full overflow-hidden">
                        <div className="h-full bg-gradient-to-r from-pink-400 to-violet-500" style={{ width: `${unlockedPercent * 100}%` }} />
                    </div>
                </div>

                <div className="flex flex-col gap-3">
                    {nextLevelExists ? (
                        <button onClick={handleNextLevel} className="w-full py-5 bg-gradient-to-r from-pink-400 to-violet-500 text-white rounded-[28px] font-black shadow-xl shadow-pink-200 active:scale-95 text-lg uppercase tracking-tighter">
                            {t('Next Artwork')}
                        </button>
                    ) : (
                        <div className="w-full py-5 bg-violet-100 text-violet-400 rounded-[28px] font-black text-lg uppercase tracking-tighter">{t('Sector Cleared')}</div>
                    )}

                    <div className="grid grid-cols-3 gap-3">
                        <button onClick={() => { setActiveTab('home'); resetGame(); }} className="py-4 bg-violet-50 text-violet-600 rounded-[24px] font-bold text-sm uppercase tracking-widest active:scale-95 transition-transform">
                            {t('Home')}
                        </button>
                        <button onClick={retry} className="py-4 bg-violet-50 text-violet-600 rounded-[24px] font-bold text-sm uppercase tracking-widest active:scale-95 transition-transform">
                            {t('Replay')}
                        </button>
                        <button onClick={() => { setActiveTab('gallery'); setStatus('welcome'); }} className="py-4 bg-violet-50 text-violet-600 rounded-[24px] font-bold text-sm uppercase tracking-widest active:scale-95 transition-transform">
                            {t('Gallery')}
                        </button>
                    </div>

                    {!shop.vip && (
                        <button
                            disabled={busy}
                            onClick={async () => { setBusy(true); await buy(PRODUCT_VIP); setBusy(false); }}
                            className="mt-1 w-full p-3 rounded-2xl bg-gradient-to-r from-yellow-200 to-amber-300 text-amber-900 text-left active:scale-95 transition-transform disabled:opacity-60"
                        >
                            <div className="font-black text-sm">👑 {t('VIP Pass')} · {priceOf(PRODUCT_VIP, '$4.99')}</div>
                            <div className="text-xs font-bold opacity-80">{t('No ads · every artwork unlocked · 10 revives')}</div>
                        </button>
                    )}
                </div>
            </div>
            </div>
        </div>
    );
}
