/**
 * PinballGame.tsx — v1.5.1
 * Pinball Reveal 游戏主组件
 *
 * v1.5.1 Bugfix:
 * - 接入全局生命系统（engineLives），与 Classic 模式一致
 * - 右上角显示 LivesDisplay
 * - 球耗尽时减少生命，生命耗尽时显示失败
 * - 通关时增加生命
 */

import { useEffect, useRef, useState, useCallback } from 'react';
import { PinballEngine, type FloatingSpirit } from '../game/PinballEngine';
import { getPinballLevelConfig } from '../data/pinball-levels';
import { useGame } from '../hooks/useGame';
import { BG_IMAGE_POOL } from '../data/levels';
import { LivesDisplay } from './LivesDisplay';

interface PinballGameProps {
    onBack: () => void;
}

export function PinballGame({ onBack }: PinballGameProps) {
    // v1.5.1: 使用全局生命系统（与其他模式一致）
    const { currentPinballLevelId, endGame, engineLives, setEngineLives } = useGame();

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const engineRef = useRef<PinballEngine | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    const [ballsLeft, setBallsLeft] = useState(3);
    const [timeLeft, setTimeLeft] = useState(120);
    const [revealPercent, setRevealPercent] = useState(0);
    const [gameOver, setGameOver] = useState<'won' | 'lost' | null>(null);
    // v1.6.0: Session Failed — 3球全失但还有命时，显示重试而非立即 Game Over
    const [sessionFailed, setSessionFailed] = useState(false);
    const [canvasSize, setCanvasSize] = useState({ w: 390, h: 720 });
    const [paddleFlash, setPaddleFlash] = useState(false);
    const [showCountdown, setShowCountdown] = useState(true);
    const [countdown, setCountdown] = useState(3);
    const [activePowerUps, setActivePowerUps] = useState<string[]>([]);
    const [liveSpirits, setLiveSpirits] = useState<FloatingSpirit[]>([]);

    const gameEndedRef = useRef(false);
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const hapticsShown = useRef(false);
    // 始终持有最新的 startEngine / startTimer，避免 stale closure
    const startEngineRef = useRef<() => void>(() => {});
    const startTimerRef = useRef<() => void>(() => {});
    // v1.5.2: livesRef 解决 onBallLost closure 过期问题
    const livesRef = useRef(engineLives);
    useEffect(() => { livesRef.current = engineLives; }, [engineLives]);

    // ─── 获取关卡配置 ───────────────────────────────────────

    const levelCfg = getPinballLevelConfig(currentPinballLevelId);

    // ─── Canvas 尺寸：直接使用 window 尺寸，避免 h-full 测量问题 ──

    useEffect(() => {
        const updateSize = () => {
            setCanvasSize({ w: Math.floor(window.innerWidth), h: Math.floor(window.innerHeight) });
        };
        updateSize();
        window.addEventListener('resize', updateSize);
        return () => window.removeEventListener('resize', updateSize);
    }, []);

    // ─── 倒计时 HUD timer（先于 startEngine 定义，供其 ref 调用）──

    const startTimer = useCallback(() => {
        if (timerRef.current) clearInterval(timerRef.current);
        let remaining = levelCfg.timeLimit;
        timerRef.current = setInterval(() => {
            remaining -= 1;
            setTimeLeft(remaining);
            if (remaining <= 0) {
                clearInterval(timerRef.current!);
            }
        }, 1000);
    }, [levelCfg.timeLimit]);

    // 保持 startTimerRef 指向最新版本
    useEffect(() => {
        startTimerRef.current = startTimer;
    }, [startTimer]);

    // ─── 引擎初始化 ─────────────────────────────────────────

    const startEngine = useCallback(() => {
        if (!canvasRef.current) return;

        // v1.6.0: 重试时必须重置游戏结束状态，否则 onBallLost 被阻塞
        gameEndedRef.current = false;
        setSessionFailed(false);
        setGameOver(null);

        // v1.5.0: Pinball 关卡使用 BG_IMAGE_POOL 对应图片（与 Classic 关卡1-30对应）
        const bgSrc = BG_IMAGE_POOL[(currentPinballLevelId - 1) % BG_IMAGE_POOL.length];

        const engine = new PinballEngine({
            canvasW: canvasSize.w,
            canvasH: canvasSize.h,
            levelId: currentPinballLevelId,
            bgImageSrc: bgSrc,
            initialBalls: levelCfg.initialBalls,
            timeLimit: levelCfg.timeLimit,
            unlockThreshold: levelCfg.unlockThreshold,
            perfectThreshold: levelCfg.perfectThreshold,
            initialSpeed: levelCfg.initialSpeed,
            spiritGuardRatio: levelCfg.spiritGuardRatio,

            onBallLost: () => {
                if (gameEndedRef.current) return;
                // v1.6.0: 每次 3 球全失，扣 1 条命
                livesRef.current = livesRef.current - 1;
                setEngineLives(livesRef.current);
                setBallsLeft(0);

                if (livesRef.current <= 0) {
                    // 生命耗尽 → 游戏失败（显示完整 Game Over + Try Again）
                    gameEndedRef.current = true;
                    setSessionFailed(false);
                    setGameOver('lost');
                    const eng = engineRef.current;
                    endGame(false, eng?.currentRevealedPercent ?? 0, eng?.currentTimeElapsed ?? 0);
                } else {
                    // 还有命 → Session Failed，显示重试界面
                    setSessionFailed(true);
                }
            },

            onRevealUpdate: (pct) => {
                setRevealPercent(pct);
            },

            onGameWon: (percent, time) => {
                if (gameEndedRef.current) return;
                gameEndedRef.current = true;
                setGameOver('won');
                // v1.5.1: 通关时增加生命（最多5命上限）
                setEngineLives(prev => Math.min(prev + 1, 5));
                endGame(true, percent, time);
            },

            onGameLost: () => {
                if (gameEndedRef.current) return;
                gameEndedRef.current = true;
                setGameOver('lost');
                endGame(false, engine.currentRevealedPercent, engine.currentTimeElapsed);
            },

            onSpiritReleased: (spirit) => {
                setLiveSpirits(prev => [...prev, spirit]);
            },
        });

        engine.init(canvasRef);
        engineRef.current = engine;
        setBallsLeft(levelCfg.initialBalls);
        setTimeLeft(levelCfg.timeLimit);

        // 等背景图加载完成（最多等 2s）后启动；通过 ref 调用最新 startTimer
        const tryStart = () => {
            if (engine.allBricks.length > 0 || Date.now() - startTs > 2000) {
                console.log('[PinballGame] tryStart: bricks=', engine.allBricks.length, 'elapsed=', Date.now() - startTs, 'ms');
                engine.start();
                startTimerRef.current();
            } else {
                setTimeout(tryStart, 100);
            }
        };
        const startTs = Date.now();
        setTimeout(tryStart, 200);

    }, [canvasSize, currentPinballLevelId, levelCfg, engineLives, setEngineLives]);

    // ─── 保持 startEngineRef 指向最新的 startEngine ─────────

    useEffect(() => {
        startEngineRef.current = startEngine;
    }, [startEngine]);

    // ─── 倒计时启动 ─────────────────────────────────────────

    useEffect(() => {
        let c = 3;
        setCountdown(c);
        setShowCountdown(true);
        const t = setInterval(() => {
            c--;
            if (c <= 0) {
                clearInterval(t);
                setShowCountdown(false);
                startEngineRef.current();  // 始终调用最新版本，消除 stale closure
            } else {
                setCountdown(c);
            }
        }, 1000);
        return () => clearInterval(t);
    }, []);  // 仅挂载时执行一次

    useEffect(() => {
        return () => {
            engineRef.current?.destroy();
            if (timerRef.current) clearInterval(timerRef.current);
        };
    }, []);

    // ─── 同步 Spirit 状态 ────────────────────────────────────

    useEffect(() => {
        const interval = setInterval(() => {
            if (engineRef.current) {
                setLiveSpirits(engineRef.current.liveSpirits);
                setActivePowerUps(engineRef.current.activePowerUpList.map(p => p.type));
            }
        }, 500);
        return () => clearInterval(interval);
    }, []);

    // ─── 触摸控制 ────────────────────────────────────────────

    const handleTouchMove = useCallback((e: React.TouchEvent) => {
        if (!engineRef.current) return;
        e.preventDefault();
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const touch = e.touches[0];
        const x = touch.clientX - rect.left;
        engineRef.current.movePaddle(x * (canvasSize.w / rect.width));
    }, [canvasSize.w]);

    const handleMouseMove = useCallback((e: React.MouseEvent) => {
        if (!engineRef.current) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const x = (e.clientX - rect.left) * (canvasSize.w / rect.width);
        engineRef.current.movePaddle(x);
    }, [canvasSize.w]);

    // ─── HUD 辅助 ─────────────────────────────────────────────

    const formatTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;
    const isWarning = timeLeft <= 10;
    const pct = Math.round(revealPercent * 100);

    // ─── Session Retry（v1.6.0：3球全失但还有命 → 不触发 Game Over）──
    const handleSessionRetry = useCallback(() => {
        setBallsLeft(levelCfg.initialBalls);
        engineRef.current?.respawnBall();
        setSessionFailed(false);
    }, [levelCfg.initialBalls]);

    // ─── 渲染 ─────────────────────────────────────────────────

    return (
        <div
            ref={containerRef}
            className="w-full h-full relative bg-slate-950 overflow-hidden select-none"
            style={{ touchAction: 'none' }}
        >
            {/* 游戏 Canvas */}
            <canvas
                ref={canvasRef}
                width={canvasSize.w}
                height={canvasSize.h}
                className="absolute inset-0 w-full h-full"
                onTouchMove={handleTouchMove}
                onMouseMove={handleMouseMove}
                style={{ touchAction: 'none', userSelect: 'none' }}
            />

            {/* HUD 顶部 */}
            {!gameOver && !showCountdown && (
                <div className="absolute top-0 left-0 right-0 z-20 pt-safe px-4 pt-3 pb-2 bg-gradient-to-b from-slate-950/90 to-transparent pointer-events-none">
                    <div className="flex items-center justify-between">
                        {/* 左侧：时间倒计时 */}
                        <div className={`font-black text-lg tracking-widest transition-colors ${
                            isWarning ? 'text-red-400 animate-pulse' : 'text-white'
                        }`}>
                            {formatTime(timeLeft)}
                        </div>

                        {/* 中间：解锁进度 */}
                        <div className="text-center">
                            <span className="text-yellow-400 font-black text-sm">{pct}%</span>
                            <span className="text-slate-500 text-xs ml-1">REVEAL</span>
                        </div>

                        {/* 右侧：生命（与其他模式一致） */}
                        <LivesDisplay />
                    </div>

                    {/* 进度条 */}
                    <div className="mt-1.5 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                            className="h-full bg-gradient-to-r from-yellow-400 to-orange-400 transition-all duration-300"
                            style={{ width: `${pct}%` }}
                        />
                    </div>

                    {/* 通关阈值指示 */}
                    <div
                        className="absolute top-[52px] h-1.5 w-0.5 bg-white/40"
                        style={{ left: `${levelCfg.unlockThreshold * 100}%`, marginLeft: '1rem' }}
                    />
                </div>
            )}

            {/* 道具状态 */}
            {activePowerUps.length > 0 && !gameOver && (
                <div className="absolute top-16 left-4 z-20 flex flex-col gap-1 pointer-events-none">
                    {activePowerUps.includes('slow_motion') && (
                        <div className="bg-purple-500/80 rounded-full px-2 py-0.5 text-white text-[10px] font-bold">
                            🐢 SLOW MO
                        </div>
                    )}
                    {activePowerUps.includes('wide_paddle') && (
                        <div className="bg-blue-500/80 rounded-full px-2 py-0.5 text-white text-[10px] font-bold">
                            ↔ WIDE
                        </div>
                    )}
                    {activePowerUps.includes('fireball') && (
                        <div className="bg-orange-500/80 rounded-full px-2 py-0.5 text-white text-[10px] font-bold animate-pulse">
                            🔥 FIREBALL
                        </div>
                    )}
                    {activePowerUps.includes('ball_saver') && (
                        <div className="bg-green-500/80 rounded-full px-2 py-0.5 text-white text-[10px] font-bold">
                            🛡️ BALL SAVER
                        </div>
                    )}
                </div>
            )}

            {/* 精灵提示 */}
            {liveSpirits.length > 0 && !gameOver && (
                <div className="absolute top-16 right-4 z-20 pointer-events-none">
                    <div className="bg-orange-500/80 rounded-full px-2 py-0.5 text-white text-[10px] font-bold animate-pulse">
                        ✨ SPIRIT ×{liveSpirits.length}
                    </div>
                </div>
            )}

            {/* 返回按钮 */}
            {!gameOver && !showCountdown && (
                <button
                    onClick={onBack}
                    className="absolute top-safe-3 left-4 z-30 mt-2 w-9 h-9 flex items-center justify-center bg-slate-800/70 rounded-full active:scale-90 transition-transform pointer-events-auto"
                    style={{ top: '3.5rem' }}
                >
                    <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                    </svg>
                </button>
            )}

            {/* 倒计时覆盖层 */}
            {showCountdown && (
                <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-slate-950/80">
                    <p className="text-slate-400 text-sm font-bold uppercase tracking-widest mb-4">
                        PINBALL REVEAL
                    </p>
                    <div className="text-8xl font-black text-yellow-400 tabular-nums drop-shadow-[0_0_40px_rgba(251,191,36,0.6)]">
                        {countdown}
                    </div>
                    <p className="text-slate-500 text-xs mt-6 uppercase tracking-widest">
                        Break Blocks. Uncover Beauty.
                    </p>
                </div>
            )}

            {/* v1.6.0: Session Failed 覆盖层 — 3球全失但还有命 */}
            {sessionFailed && (
                <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/85 backdrop-blur-sm">
                    {/* 剩余生命数 */}
                    <div className="mb-4">
                        <LivesDisplay />
                    </div>
                    <p className="text-red-400 text-xs font-bold uppercase tracking-widest mb-1">
                        OUT OF BALLS
                    </p>
                    <p className="text-slate-300 text-base font-bold mb-8">
                        剩余 {engineLives} 条命
                    </p>

                    {/* 重试按钮 */}
                    <button
                        onClick={handleSessionRetry}
                        className="px-8 py-3 bg-yellow-400 text-slate-900 font-black text-sm rounded-full active:scale-95 transition-transform shadow-[0_0_30px_rgba(250,204,21,0.4)]"
                    >
                        继续挑战
                    </button>

                    {/* 返回按钮 */}
                    <button
                        onClick={onBack}
                        className="mt-4 text-slate-500 text-xs font-medium underline underline-offset-2 active:scale-95 transition-transform"
                    >
                        返回选关
                    </button>
                </div>
            )}

            {/* 底部模式标签 */}
            {!gameOver && !showCountdown && (
                <div className="absolute bottom-safe-4 left-0 right-0 z-20 flex justify-center pointer-events-none" style={{ bottom: '1rem' }}>
                    <div className="bg-slate-900/60 backdrop-blur-sm rounded-full px-4 py-1.5 border border-slate-700/50">
                        <span className="text-slate-400 text-[10px] font-bold uppercase tracking-widest">
                            PINBALL REVEAL · Lv {currentPinballLevelId}
                        </span>
                    </div>
                </div>
            )}
        </div>
    );
}
