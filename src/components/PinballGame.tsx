/**
 * PinballGame.tsx — v2.0.0
 * Pinball Reveal 模式 React 入口 — 完整重写
 * 2026-05-03
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useGame } from '../hooks/useGame';
import { PinballEngine } from '../game/PinballEngine';
import { getPinballLevelConfig } from '../data/pinball-levels';
import { LivesDisplay } from './LivesDisplay';

interface PinballGameProps {
    onBack?: () => void;
}

export function PinballGame({ onBack }: PinballGameProps = {}) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const engineRef = useRef<PinballEngine | null>(null);
    const { currentLevel, endGame } = useGame();

    const [revealedPct, setRevealedPct] = useState(0);
    const [ballsLeft, setBallsLeft] = useState(3);
    const [activePUs, setActivePUs] = useState<string[]>([]);
    const [timeElapsed, setTimeElapsed] = useState(0);

    // stable ref for callbacks
    const cbRef = useRef({ endGame });
    cbRef.current = { endGame };

    const pinballCfg = getPinballLevelConfig(currentLevel.id);

    const startEngine = useCallback(() => {
        if (!canvasRef.current || !pinballCfg) return;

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
    }, [currentLevel, pinballCfg]);

    // Start engine when level changes
    useEffect(() => {
        startEngine();
        return () => {
            engineRef.current?.stop();
            engineRef.current = null;
        };
    }, [startEngine]);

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
                                {type === 'wide_paddle' && '⬌ WIDE PADDLE'}
                                {type === 'multi_ball' && '● MULTI BALL'}
                                {type === 'slow_motion' && '⏱ SLOW MO'}
                                {type === 'fireball' && '🔥 FIREBALL'}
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
