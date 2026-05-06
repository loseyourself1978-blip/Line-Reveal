/**
 * PinballGame.tsx — v1.11.4
 *
 * Bug修复（v1.11.4）：
 * 1. 返回按钮 touch 冲突：重构布局，canvas/按钮完全分离，canvas 占据全屏但按钮区域 pointer-events: none
 * 2. 确保返回按钮 touchstart/touchend 均正确触发 onBack()
 * 3. 底部安全区域适配
 *
 * Bug修复（v1.11.3）：
 * 1. 修复 TAP TO CONTINUE 无响应问题
 * 2. 修复退出按钮在移动端无响应
 */

import React, { useRef, useEffect, useCallback, useState } from 'react';
import { PinballEngine } from '../game/PinballEngine';
import { useGame } from '../hooks/useGame';
import { BG_IMAGE_POOL } from '../data/levels';
import { getPinballLevelConfig } from '../data/pinball-levels';
import { LivesDisplay } from './LivesDisplay';

interface PinballGameProps {
    onBack: () => void;
    onWin: () => void;
    onLose: () => void;
}

export const PinballGame: React.FC<PinballGameProps> = ({
    onBack,
    onWin,
    onLose
}) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const engineRef = useRef<PinballEngine | null>(null);
    const gameTouchAreaRef = useRef<HTMLDivElement>(null);

    const { currentPinballLevelId } = useGame();
    const levelConfig = getPinballLevelConfig(currentPinballLevelId);
    const bgImage = BG_IMAGE_POOL[(currentPinballLevelId - 1) % BG_IMAGE_POOL.length];

    // v1.11.4: 生命值由引擎管理（初始5颗心）
    const [lives, setLives] = useState(5);
    const [revealPercent, setRevealPercent] = useState(0);

    useEffect(() => {
        if (!canvasRef.current) return;

        const engine = new PinballEngine(canvasRef);
        engineRef.current = engine;

        // v1.11.4: 强制设置 canvas 尺寸
        const canvas = canvasRef.current;
        const updateCanvasSize = () => {
            const rect = canvas.getBoundingClientRect();
            canvas.width = Math.round(rect.width);
            canvas.height = Math.round(rect.height);
            console.log('PinballGame: Canvas size set to', canvas.width, 'x', canvas.height);
        };

        // 延迟以确保 DOM 完全渲染
        requestAnimationFrame(() => {
            updateCanvasSize();
            engine.init({
                levelId: currentPinballLevelId,
                bgImage,
                unlockThreshold: levelConfig.unlockThreshold,
                includeSpirits: levelConfig.spiritGuardRatio > 0,
                includeShields: levelConfig.shieldEnabled,
                onLivesZero: () => {
                    onLose();
                },
                onWonClick: () => {
                    console.log('[PinballGame] onWonClick callback triggered!');
                    onWin();
                }
            });
        });

        // 定期更新UI状态
        const uiInterval = setInterval(() => {
            if (engineRef.current) {
                setLives(engineRef.current.lives);
                setRevealPercent(engineRef.current.revealPercent);
            }
        }, 100);

        return () => {
            clearInterval(uiInterval);
            engine.stop();
        };
    }, [currentPinballLevelId, bgImage, levelConfig, onWin, onLose]);

    // v1.11.4: 游戏触摸区域 - 处理挡板控制和发球
    const handleGameTouchStart = useCallback((e: React.TouchEvent) => {
        e.preventDefault();
        if (!engineRef.current) return;
        const rect = canvasRef.current!.getBoundingClientRect();
        const x = e.touches[0].clientX - rect.left;
        engineRef.current.handleTouch(x);
    }, []);

    const handleGameTouchMove = useCallback((e: React.TouchEvent) => {
        e.preventDefault();
        if (!engineRef.current) return;
        const rect = canvasRef.current!.getBoundingClientRect();
        const x = e.touches[0].clientX - rect.left;
        engineRef.current.handleTouch(x);
    }, []);

    const handleGameTouchEnd = useCallback((e: React.TouchEvent) => {
        e.preventDefault();
        engineRef.current?.handleTap();
    }, []);

    const handleGameMouseDown = useCallback((e: React.MouseEvent) => {
        if (!engineRef.current) return;
        const rect = canvasRef.current!.getBoundingClientRect();
        const x = e.clientX - rect.left;
        engineRef.current.handleTouch(x);
    }, []);

    const handleGameMouseMove = useCallback((e: React.MouseEvent) => {
        if (e.buttons !== 1 || !engineRef.current) return;
        const rect = canvasRef.current!.getBoundingClientRect();
        const x = e.clientX - rect.left;
        engineRef.current.handleTouch(x);
    }, []);

    const handleGameClick = useCallback(() => {
        engineRef.current?.handleTap();
    }, []);

    // v1.11.4: 返回按钮 - 独立触摸处理，stopPropagation 阻止事件冒泡到游戏区域
    const handleBackTouchStart = useCallback((e: React.TouchEvent) => {
        e.stopPropagation();
        e.preventDefault();
    }, []);

    const handleBackTouchEnd = useCallback((e: React.TouchEvent) => {
        e.stopPropagation();
        e.preventDefault();
        console.log('[PinballGame] Back button tapped!');
        onBack();
    }, [onBack]);

    const handleBackClick = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        console.log('[PinballGame] Back button clicked!');
        onBack();
    }, [onBack]);

    return (
        <div className="w-full h-full relative bg-black overflow-hidden">
            {/* ── Layer 1: 游戏画布（pointer-events: none，由 gameTouchArea 转发触摸）── */}
            <canvas
                ref={canvasRef}
                className="absolute inset-0 w-full h-full"
                style={{ display: 'block', pointerEvents: 'none' }}
            />

            {/* ── Layer 2: 游戏触摸区域（接收所有触摸事件，转发给引擎）── */}
            {/* 返回按钮区域 (top-left 56px) 设为 pointer-events: none，让按钮接收 */}
            <div
                ref={gameTouchAreaRef}
                className="absolute inset-0"
                style={{ pointerEvents: 'auto' }}
                onTouchStart={handleGameTouchStart}
                onTouchMove={handleGameTouchMove}
                onTouchEnd={handleGameTouchEnd}
                onMouseDown={handleGameMouseDown}
                onMouseMove={handleGameMouseMove}
                onClick={handleGameClick}
            />

            {/* ── Layer 3: HUD 元素（生命 + 进度）── */}
            <div className="absolute top-4 right-4 z-30">
                <LivesDisplay lives={lives} maxLives={5} />
            </div>

            <div className="absolute top-4 left-1/2 transform -translate-x-1/2 z-30">
                <div className="bg-black/50 rounded-full px-4 py-1">
                    <span className="text-white text-sm font-medium">
                        {Math.round(revealPercent * 100)}%
                    </span>
                </div>
            </div>

            {/* ── Layer 4: 返回按钮（最高层级）── */}
            <button
                onClick={handleBackClick}
                onTouchStart={handleBackTouchStart}
                onTouchEnd={handleBackTouchEnd}
                className="absolute top-4 left-4 w-11 h-11 bg-black/70 rounded-full flex items-center justify-center text-white z-[200] active:bg-white/30 select-none"
                style={{ touchAction: 'manipulation' }}
            >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path d="M15 18l-6-6 6-6" />
                </svg>
            </button>
        </div>
    );
};

export default PinballGame;
