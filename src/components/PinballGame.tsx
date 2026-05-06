/**
 * PinballGame.tsx — v1.11.2
 *
 * Bug修复（v1.11.2）：
 * 1. 修复 TAP TO CONTINUE 无响应问题（提前到 showTapHint 时即可点击）
 * 2. 修复退出按钮在移动端无响应（添加 onTouchEnd 支持）
 * 3. Canvas 添加 z-index 确保按钮在画布之上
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
    const touchStartXRef = useRef<number>(0);

    const { currentPinballLevelId } = useGame();
    const levelConfig = getPinballLevelConfig(currentPinballLevelId);
    const bgImage = BG_IMAGE_POOL[(currentPinballLevelId - 1) % BG_IMAGE_POOL.length];

    // v1.11.1: 从引擎获取生命值
    const [lives, setLives] = useState(levelConfig.initialLives);
    const [revealPercent, setRevealPercent] = useState(0);

    useEffect(() => {
        if (!canvasRef.current) return;

        const engine = new PinballEngine(canvasRef);
        engineRef.current = engine;

        // 强制设置 canvas 尺寸
        const canvas = canvasRef.current;
        const updateCanvasSize = () => {
            const rect = canvas.getBoundingClientRect();
            canvas.width = Math.round(rect.width);
            canvas.height = Math.round(rect.height);
            console.log('PinballGame: Canvas size set to', canvas.width, 'x', canvas.height);
        };

        // 延迟一点以确保 DOM 已完全渲染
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
    }, [currentPinballLevelId, bgImage, levelConfig, onWin, onLose, levelConfig.initialLives]);

    const handleTouchStart = useCallback((e: React.TouchEvent) => {
        e.preventDefault();
        touchStartXRef.current = e.touches[0].clientX;
    }, []);

    const handleTouchMove = useCallback((e: React.TouchEvent) => {
        e.preventDefault();
        if (!canvasRef.current || !engineRef.current) return;

        const rect = canvasRef.current.getBoundingClientRect();
        const x = e.touches[0].clientX - rect.left;
        engineRef.current.handleTouch(x);
    }, []);

    const handleTouchEnd = useCallback((e: React.TouchEvent) => {
        e.preventDefault();
        engineRef.current?.handleTap();
    }, []);

    const handleMouseDown = useCallback((e: React.MouseEvent) => {
        if (!canvasRef.current || !engineRef.current) return;
        const rect = canvasRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left;
        engineRef.current.handleTouch(x);
    }, []);

    const handleMouseMove = useCallback((e: React.MouseEvent) => {
        if (e.buttons !== 1 || !canvasRef.current || !engineRef.current) return;
        const rect = canvasRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left;
        engineRef.current.handleTouch(x);
    }, []);

    const handleClick = useCallback(() => {
        engineRef.current?.handleTap();
    }, []);

    // v1.11.3: 返回按钮 - 确保触摸和点击都能正确处理
    const handleBackButtonInteraction = useCallback((e: React.MouseEvent | React.TouchEvent) => {
        e.stopPropagation();
        e.preventDefault();
        console.log('[PinballGame] Back button clicked!');
        onBack();
    }, [onBack]);

    return (
        <div className="w-full h-full relative bg-black overflow-hidden">
            {/* 游戏Canvas - 设置显式尺寸以确保正确渲染 */}
            <canvas
                ref={canvasRef}
                style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none', zIndex: 1, pointerEvents: 'auto' }}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onClick={handleClick}
            />

            {/* 生命显示 - 确保在最上层 */}
            <div className="absolute top-4 right-4 z-50">
                <LivesDisplay lives={lives} maxLives={levelConfig.initialLives} />
            </div>

            {/* 解锁进度 */}
            <div className="absolute top-4 left-1/2 transform -translate-x-1/2 z-40">
                <div className="bg-black/50 rounded-full px-4 py-1">
                    <span className="text-white text-sm font-medium">
                        {Math.round(revealPercent * 100)}%
                    </span>
                </div>
            </div>

            {/* v1.11.3: 返回按钮 - pointerEvents 确保按钮在最上层 */}
            <button
                onClick={handleBackButtonInteraction}
                onTouchStart={handleBackButtonInteraction}
                onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); onBack(); }}
                className="absolute top-4 left-4 w-10 h-10 bg-black/70 rounded-full flex items-center justify-center text-white z-[100] active:bg-white/30 select-none"
                style={{ touchAction: 'manipulation', pointerEvents: 'auto' }}
            >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M15 18l-6-6 6-6" />
                </svg>
            </button>
        </div>
    );
};

export default PinballGame;
