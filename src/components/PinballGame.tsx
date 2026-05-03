/**
 * PinballGame.tsx — v3.0.0 (PRD 重写版)
 * Pinball Reveal 模式 React 入口
 * 
 * 严格按照 PRD v1.5.0：
 * 1. 生成 Sobel ImageData 传给 PinballEngine
 * 2. 引擎使用 Sobel 生成独特砖块形状
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useGame } from '../hooks/useGame';
import { PinballEngine } from '../game/PinballEngine';
import { getPinballLevelConfig } from '../data/pinball-levels';
import { LivesDisplay } from './LivesDisplay';

interface PinballGameProps {
    onBack?: () => void;
}

// ─────────────────────────────────────────────────────────────
// Sobel ImageData 生成（提取背景图特征给 PinballEngine）
// ─────────────────────────────────────────────────────────────

function loadImageData(src: string): Promise<ImageData> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            // Downscale to ~200px for Sobel processing (performance)
            const MAX_DIM = 200;
            const scale = Math.min(MAX_DIM / img.width, MAX_DIM / img.height, 1);
            const W = Math.floor(img.width * scale);
            const H = Math.floor(img.height * scale);

            const canvas = document.createElement('canvas');
            canvas.width = W;
            canvas.height = H;
            const ctx = canvas.getContext('2d')!;
            ctx.drawImage(img, 0, 0, W, H);

            try {
                const imageData = ctx.getImageData(0, 0, W, H);
                resolve(imageData);
            } catch (e) {
                reject(e);
            }
        };
        img.onerror = reject;
        img.src = src;
    });
}

// ─────────────────────────────────────────────────────────────
// COMPONENT
// ─────────────────────────────────────────────────────────────

export function PinballGame({ onBack }: PinballGameProps = {}) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const engineRef = useRef<PinballEngine | null>(null);
    const { currentLevel, endGame } = useGame();

    const [revealedPct, setRevealedPct] = useState(0);
    const [ballsLeft, setBallsLeft] = useState(3);
    const [activePUs, setActivePUs] = useState<string[]>([]);
    const [timeElapsed, setTimeElapsed] = useState(0);
    const [sobelReady, setSobelReady] = useState(false);
    const [sobelImageData, setSobelImageData] = useState<ImageData | null>(null);
    const [loadError, setLoadError] = useState(false);

    // stable ref for callbacks
    const cbRef = useRef({ endGame });
    cbRef.current = { endGame };

    const pinballCfg = getPinballLevelConfig(currentLevel.id);

    // Load background and extract ImageData for Sobel brick layout
    useEffect(() => {
        setSobelReady(false);
        setSobelImageData(null);
        setLoadError(false);

        loadImageData(currentLevel.bgImage)
            .then(data => {
                setSobelImageData(data);
                setSobelReady(true);
            })
            .catch(() => {
                // Fallback: proceed without Sobel (simple grid)
                setSobelReady(true);
                setLoadError(true);
            });
    }, [currentLevel.bgImage, currentLevel.id]);

    const startEngine = useCallback(() => {
        if (!canvasRef.current || !pinballCfg || !sobelReady) return;

        // Destroy old engine
        if (engineRef.current) {
            engineRef.current.stop();
            engineRef.current = null;
        }

        const engine = new PinballEngine(canvasRef);
        engineRef.current = engine;

        engine.init({
            bgImage: currentLevel.bgImage,
            levelId: currentLevel.id,
            initialBalls: pinballCfg.initialBalls ?? 3,
            baseSpeed: pinballCfg.initialSpeed ?? 420,
            unlockThreshold: pinballCfg.unlockThreshold ?? 0.70,
            sobelImageData: sobelImageData ?? undefined,

            onWon: () => {
                const pct = engine.getRevealedPercent();
                cbRef.current.endGame(true, pct, engine.timeElapsed, false);
            },

            onLost: () => {
                const pct = engine.getRevealedPercent();
                cbRef.current.endGame(false, pct, engine.timeElapsed, false);
            },
        });

        setBallsLeft(pinballCfg.initialBalls ?? 3);
    }, [currentLevel, pinballCfg, sobelReady, sobelImageData]);

    // Start engine when level changes AND Sobel data is ready
    useEffect(() => {
        if (sobelReady) {
            startEngine();
        }
        return () => {
            engineRef.current?.stop();
            engineRef.current = null;
        };
    }, [sobelReady, startEngine]);

    // Poll engine state every 300ms for HUD updates
    useEffect(() => {
        const timer = setInterval(() => {
            const eng = engineRef.current;
            if (!eng) return;
            setRevealedPct(eng.getRevealedPercent());
            setBallsLeft(eng.remainingBalls);
            setActivePUs(eng.getActivePowerUpTypes());
            setTimeElapsed(Math.floor(eng.timeElapsed));
        }, 300);
        return () => clearInterval(timer);
    }, []);

    return (
        <div className="fixed inset-0 bg-slate-900" style={{ touchAction: 'none' }}>
            {/* Canvas: full size, behind HUD */}
            <canvas
                ref={canvasRef}
                className="absolute inset-0 w-full h-full"
                style={{ touchAction: 'none', display: 'block' }}
            />

            {/* Loading overlay while Sobel data loads */}
            {!sobelReady && (
                <div className="absolute inset-0 flex items-center justify-center bg-slate-900/80 z-20">
                    <div className="text-white text-center">
                        <div className="w-8 h-8 border-2 border-yellow-400 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                        <p className="text-sm opacity-70">Loading level...</p>
                    </div>
                </div>
            )}

            {/* HUD overlay */}
            <div className="absolute top-0 left-0 right-0 z-10 pt-14 px-4 pointer-events-none">
                <div className="flex items-center justify-between">
                    <div className="text-white drop-shadow-md">
                        <div className="text-xs opacity-60">Level {currentLevel.id}</div>
                        <div className="text-lg font-bold leading-tight">{currentLevel.title}</div>
                    </div>
                    <LivesDisplay
                        lives={ballsLeft}
                        maxLives={pinballCfg?.initialBalls ?? 3}
                    />
                </div>

                {/* Progress bar */}
                <div className="mt-3 h-1.5 bg-white/20 rounded-full overflow-hidden">
                    <div
                        className="h-full bg-gradient-to-r from-yellow-400 to-orange-500 rounded-full transition-all duration-300"
                        style={{ width: `${revealedPct * 100}%` }}
                    />
                </div>

                {/* Timer */}
                <div className="mt-1 text-center text-white/60 text-xs">
                    Time: {timeElapsed}s
                </div>
            </div>

            {/* Active power-up badges */}
            {activePUs.length > 0 && (
                <div className="absolute right-3 z-10 pointer-events-none"
                     style={{ top: '160px' }}>
                    <div className="flex flex-col gap-1">
                        {activePUs.map((type, i) => (
                            <div key={i}
                                 className="bg-yellow-400/90 text-slate-900 px-2 py-0.5 rounded-full text-xs font-bold shadow">
                                {type === 'wide_paddle' && 'WIDE PADDLE'}
                                {type === 'multi_ball' && 'MULTI BALL'}
                                {type === 'slow_motion' && 'SLOW MO'}
                                {type === 'fireball' && 'FIREBALL'}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Tutorial hint — level 1 only */}
            {currentLevel.id === 1 && (
                <div className="absolute bottom-20 left-0 right-0 flex justify-center z-10 pointer-events-none">
                    <div className="bg-black/50 backdrop-blur-sm rounded-xl px-5 py-2.5">
                        <p className="text-white text-sm text-center">
                            Slide to move paddle · Tap to launch ball
                        </p>
                    </div>
                </div>
            )}
        </div>
    );
}
