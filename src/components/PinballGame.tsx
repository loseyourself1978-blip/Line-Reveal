import React, { useEffect, useRef, useState } from 'react';
import { useGame } from '../hooks/useGame';
import { PinballEngine } from '../game/PinballEngine';
import { getPinballLevelConfig } from '../data/pinball-levels';
import { LivesDisplay } from './LivesDisplay';

/**
 * PinballGame.tsx — v1.10.0
 * Pinball Reveal 模式 React 入口
 *
 * 核心变化（v1.10.0）：
 * - 砖块由引擎内部随机生成（_generateBricks），无需外部 BrickLayout
 * - engine.remainingBalls 是 getter 而非方法
 * - PinballConfig 使用 spiritGuardRatio/shieldEnabled 而非 includeSpirits/includeShields
 */

interface PinballGameProps {
    onBack?: () => void;
}

export function PinballGame({ onBack }: PinballGameProps = {}) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const engineRef = useRef<PinballEngine | null>(null);
    const { currentLevel, endGame } = useGame();

    const [revealedPercent, setRevealedPercent] = useState(0);
    const [activePowerUps, setActivePowerUps] = useState<string[]>([]);
    const [ballsRemaining, setBallsRemaining] = useState(3);
    const [timeRemaining, setTimeRemaining] = useState<number | null>(null);
    const [showTapPrompt, setShowTapPrompt] = useState(false);

    // 稳定的回调引用
    const callbacksRef = useRef({ endGame });
    callbacksRef.current = { endGame };

    // 获取关卡配置
    const pinballConfig = getPinballLevelConfig(currentLevel.id);

    useEffect(() => {
        if (!canvasRef.current || !pinballConfig) return;

        // 创建引擎
        const engine = new PinballEngine(canvasRef);
        engineRef.current = engine;

        // 初始化引擎（砖块由引擎内部生成，无需外部传入）
        engine.init({
            bgImage: currentLevel.bgImage,
            unlockThreshold: pinballConfig.unlockThreshold,
            perfectThreshold: pinballConfig.perfectThreshold,
            initialBalls: pinballConfig.initialBalls,
            baseSpeed: pinballConfig.initialSpeed ?? pinballConfig.initialSpeed ?? 400,
            timeLimit: pinballConfig.timeLimit,
            levelId: currentLevel.id,

            onWon: () => {
                const percent = engine.getRevealedPercent();
                const perfectLife = engine.remainingBalls === pinballConfig.initialBalls;
                callbacksRef.current.endGame(true, percent, engine.timeElapsed, perfectLife);
            },

            onLost: () => {
                const percent = engine.getRevealedPercent();
                callbacksRef.current.endGame(false, percent, engine.timeElapsed, false);
            },

            onTapToContinue: () => {
                setShowTapPrompt(true);
            }
        });

        // 清理函数
        return () => {
            engine.stop();
            engineRef.current = null;
        };
    }, [currentLevel, pinballConfig]);

    // 监听引擎状态更新（500ms 轮询）
    useEffect(() => {
        if (!engineRef.current) return;

        const interval = setInterval(() => {
            const engine = engineRef.current;
            if (!engine) return;

            setRevealedPercent(engine.getRevealedPercent());
            setBallsRemaining(engine.remainingBalls);

            if (pinballConfig?.timeLimit) {
                setTimeRemaining(Math.max(0, pinballConfig.timeLimit - Math.floor(engine.timeElapsed)));
            }

            setActivePowerUps(engine.hasActivePowerUps ? ['multi_ball', 'wide_paddle'] : []);
        }, 500);

        return () => clearInterval(interval);
    }, [currentLevel, pinballConfig]);

    return (
        <div className="fixed inset-0 bg-slate-900 flex flex-col">
            {/* HUD */}
            <div className="absolute top-0 left-0 right-0 z-10 pt-16 px-6">
                <div className="flex items-center justify-between">
                    {/* 关卡信息 */}
                    <div className="text-white">
                        <div className="text-sm opacity-70">Level {currentLevel.id}</div>
                        <div className="text-xl font-bold">{currentLevel.title}</div>
                    </div>

                    {/* 剩余球数 */}
                    <LivesDisplay
                        lives={ballsRemaining}
                        maxLives={pinballConfig?.initialBalls ?? 3}
                    />
                </div>

                {/* 进度条 */}
                <div className="mt-4 h-2 bg-slate-800 rounded-full overflow-hidden">
                    <div
                        className="h-full bg-gradient-to-r from-yellow-400 to-orange-500 transition-all duration-300"
                        style={{ width: `${revealedPercent * 100}%` }}
                    />
                </div>

                {/* 计时器 */}
                {timeRemaining !== null && (
                    <div className="mt-2 text-center text-white text-sm">
                        Time: {timeRemaining}s
                    </div>
                )}
            </div>

            {/* 游戏画布 */}
            <canvas
                ref={canvasRef}
                className="w-full h-full touch-none"
                style={{ touchAction: 'none' }}
            />

            {/* 操作提示（前3关） */}
            {currentLevel.id <= 3 && !showTapPrompt && (
                <div className="absolute bottom-24 left-0 right-0 text-center text-white text-sm px-6 pointer-events-none">
                    <div className="bg-black/50 backdrop-blur-sm rounded-lg py-3 px-4 inline-block">
                        {currentLevel.id === 1 && "Slide to move paddle • Tap to launch ball"}
                        {currentLevel.id === 2 && "Break blocks to reveal the image"}
                        {currentLevel.id === 3 && "Watch out for explosive blocks!"}
                    </div>
                </div>
            )}

            {/* 激活的道具显示 */}
            {activePowerUps.length > 0 && (
                <div className="absolute top-32 right-6 z-10 space-y-2">
                    {activePowerUps.map((type, i) => (
                        <div
                            key={i}
                            className="bg-yellow-400 text-slate-900 px-3 py-1 rounded-full text-xs font-bold shadow-lg"
                        >
                            {type === 'wide_paddle' && '⬌ WIDE PADDLE'}
                            {type === 'slow_motion' && '⏱ SLOW MOTION'}
                            {type === 'multi_ball' && '● MULTI BALL'}
                        </div>
                    ))}
                </div>
            )}

            {/* TAP TO CONTINUE 提示（终极道具效果后） */}
            {showTapPrompt && (
                <div className="absolute inset-0 flex items-center justify-center z-20 pointer-events-none">
                    <div className="bg-black/70 backdrop-blur-sm rounded-xl py-4 px-8 animate-pulse">
                        <div className="text-white text-2xl font-bold">TAP TO CONTINUE</div>
                    </div>
                </div>
            )}
        </div>
    );
}
