import { useState } from 'react';
import { ChapterSelection } from './ChapterSelection';
import { PinballLevelSelect } from './PinballLevelSelect';
import { GalleryPage } from './GalleryPage';
import { SettingsPage } from './SettingsPage';
import { ProfilePage } from './ProfilePage';
import { useGame } from '../hooks/useGame';
import { ALL_BG_IMAGES } from '../data/levels';
import { audioManager } from '../game/AudioManager';
import { t } from '../i18n';

export function WelcomeScreen() {
    const { setPlayMode, activeTab, setActiveTab, setStatus } = useGame();
    const [showChapters, setShowChapters] = useState(false);
    const [showPinballLevels, setShowPinballLevels] = useState(false);

    const go = (mode: 'classic' | 'pinball' | 'jigsaw' | 'match3') => {
        audioManager.playBGM('');
        audioManager.triggerHaptic();
        setPlayMode(mode);
        if (mode === 'pinball') setShowPinballLevels(true);
        else if (mode === 'match3') setStatus('playing');
        else setShowChapters(true);
    };

    // v1.2 明亮首页：两个主玩法大卡片 + 小号的拼图/消除入口（减少选择）
    const renderHome = () => (
        <div className="w-full h-full relative flex flex-col pt-12 pb-24 px-5 overflow-y-auto overflow-x-hidden bg-gradient-to-b from-pink-100 via-violet-100 to-sky-100">
            <div className="relative z-10 text-center mt-6 mb-7">
                <h1 className="text-6xl font-black tracking-tighter uppercase italic leading-[0.9] text-violet-600 drop-shadow-[0_3px_0_rgba(255,255,255,1)]">
                    {t('Line')}<br />
                    <span className="text-pink-500">{t('Reveal')}</span>
                </h1>
                <p className="text-violet-400 font-bold uppercase tracking-widest text-xs mt-3">
                    {t('Premium Art Collection')}
                </p>
            </div>

            <div className="relative z-10 w-full max-w-sm mx-auto flex flex-col gap-5">
                <button onClick={() => go('classic')} className="text-left bg-white rounded-3xl shadow-xl shadow-violet-200 overflow-hidden active:scale-[0.97] transition-transform">
                    <div className="h-36 relative overflow-hidden">
                        <img src={ALL_BG_IMAGES[0]} className="absolute inset-0 w-full h-full object-cover object-top" alt="" />
                        <div className="absolute inset-0 bg-gradient-to-br from-white/95 via-violet-100/90 to-transparent" style={{ clipPath: 'polygon(0 0, 62% 0, 38% 100%, 0 100%)' }} />
                        <div className="absolute left-[38%] top-0 bottom-0 w-1 bg-yellow-300 shadow-[0_0_12px_#fde047] rotate-[14deg] origin-top" />
                    </div>
                    <div className="p-5">
                        <h2 className="text-xl font-black text-violet-700 uppercase tracking-tight mb-1">{t('Classic Mode')}</h2>
                        <p className="text-sm text-slate-500 mb-4">{t('Draw lines to clear the fog and reveal the hidden artworks.')}</p>
                        <div className="w-full p-4 bg-gradient-to-r from-pink-400 to-violet-500 rounded-2xl text-white text-center font-black uppercase tracking-tight shadow-lg shadow-pink-300">
                            {t('Play Line Reveal')}
                        </div>
                    </div>
                </button>

                <button onClick={() => go('pinball')} className="text-left bg-white rounded-3xl shadow-xl shadow-sky-200 overflow-hidden relative active:scale-[0.97] transition-transform">
                    <div className="absolute top-3 right-3 z-10 bg-pink-500 text-white text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full">{t('NEW')}</div>
                    <div className="h-36 relative overflow-hidden grid grid-cols-8 grid-rows-4">
                        <img src={ALL_BG_IMAGES[12] ?? ALL_BG_IMAGES[0]} className="absolute inset-0 w-full h-full object-cover object-top" alt="" />
                        {Array.from({ length: 32 }, (_, i) => (
                            <div key={i} className={`relative border border-white/60 ${(i * 7) % 5 < 2 ? 'bg-transparent' : i % 9 === 0 ? 'bg-yellow-300/95' : 'bg-sky-200/95'}`} />
                        ))}
                    </div>
                    <div className="p-5">
                        <h2 className="text-xl font-black text-sky-600 uppercase tracking-tight mb-1">{t('Pinball Reveal')}</h2>
                        <p className="text-sm text-slate-500 mb-4">{t('Break blocks. Uncover beauty. Classic arcade meets art collection.')}</p>
                        <div className="w-full p-4 bg-gradient-to-r from-sky-400 to-cyan-400 rounded-2xl text-white text-center font-black uppercase tracking-tight shadow-lg shadow-sky-300">
                            {t('Play Pinball Reveal')}
                        </div>
                    </div>
                </button>

                <div className="grid grid-cols-2 gap-3">
                    <button onClick={() => go('jigsaw')} className="bg-white/80 rounded-2xl p-4 text-center font-black text-violet-500 uppercase text-sm shadow-md active:scale-95 transition-transform">
                        🧩 {t('Jigsaw Mode')}
                    </button>
                    <button onClick={() => go('match3')} className="bg-white/80 rounded-2xl p-4 text-center font-black text-pink-500 uppercase text-sm shadow-md active:scale-95 transition-transform">
                        💎 {t('Match-3 Mode')}
                    </button>
                </div>
            </div>
        </div>
    );

    const renderView = () => {
        if (showPinballLevels) {
            return <PinballLevelSelect onBack={() => setShowPinballLevels(false)} />;
        }
        if (showChapters) {
            return <ChapterSelection onBack={() => setShowChapters(false)} isEmbedded />;
        }

        switch (activeTab) {
            case 'home': return renderHome();
            case 'gallery': return <GalleryPage onBack={() => setActiveTab('home')} isEmbedded />;
            case 'settings': return <SettingsPage onBack={() => setActiveTab('home')} isEmbedded />;
            case 'my': return <ProfilePage onBack={() => setActiveTab('home')} isEmbedded />;
            default: return renderHome();
        }
    };

    return (
        <div className="w-full h-full absolute inset-0 bg-slate-950 z-[50] flex flex-col overflow-hidden">
            {/* Main Content Area */}
            <div className="flex-1 relative overflow-hidden z-[50]">
                {renderView()}
            </div>

            {/* Persistent Bottom Tab Bar */}
            <div className="h-20 bg-white border-t border-violet-100 flex justify-around items-center px-4 pb-safe shrink-0 z-[100] relative">
                <button onClick={() => setActiveTab('home')} className={`flex flex-col items-center gap-1 p-2 transition-colors ${activeTab === 'home' ? 'text-pink-500' : 'text-slate-400'}`}>
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" /></svg>
                    <span className="text-[10px] font-bold uppercase tracking-widest">{t('Home')}</span>
                </button>
                <button onClick={() => setActiveTab('gallery')} className={`flex flex-col items-center gap-1 p-2 transition-colors ${activeTab === 'gallery' ? 'text-pink-500' : 'text-slate-400'}`}>
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
                    <span className="text-[10px] font-bold uppercase tracking-widest">{t('Gallery')}</span>
                </button>
                <button onClick={() => setActiveTab('my')} className={`flex flex-col items-center gap-1 p-2 transition-colors ${activeTab === 'my' ? 'text-pink-500' : 'text-slate-400'}`}>
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
                    <span className="text-[10px] font-bold uppercase tracking-widest">{t('My')}</span>
                </button>
                <button onClick={() => setActiveTab('settings')} className={`flex flex-col items-center gap-1 p-2 transition-colors ${activeTab === 'settings' ? 'text-pink-500' : 'text-slate-400'}`}>
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37a1.724 1.724 0 002.572-1.065z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                    <span className="text-[10px] font-bold uppercase tracking-widest">{t('Settings')}</span>
                </button>
            </div>
        </div>
    );
}

