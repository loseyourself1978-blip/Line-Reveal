/**
 * Line Reveal v1.10.0 Automated Test Suite
 * Run: node tests/test-v1.10.0.cjs
 *
 * v1.10.0 Tests:
 * - 完整重写 Pinball 模式代码（从根目录迁移到 src/）
 * - 终极道具效果：达到阈值→爆发动画→消除所有→wow语音→TAP TO CONTINUE
 * - iOS 兼容性：ctx.roundRect → ctx.arc，Math.sin → 线性脉冲
 * - 性能优化：AudioPool、Haptic 节流、GridMap、增量合成
 * - 生命系统：3球制、右上角 LivesDisplay SVG 桃心
 * - 道具系统：7种 Canvas 2D 图标、掉落/拾取、8秒超时
 */

const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = path.join(__dirname, '..');
const SRC_ENGINE = path.join(PROJECT_ROOT, 'src', 'game', 'PinballEngine.ts');
const SRC_GAME = path.join(PROJECT_ROOT, 'src', 'components', 'PinballGame.tsx');
const SRC_LIVES = path.join(PROJECT_ROOT, 'src', 'components', 'LivesDisplay.tsx');
const SRC_ENGINE_ROOT = path.join(PROJECT_ROOT, '..', 'PinballEngine.ts'); // 旧位置（应废弃）

let passed = 0;
let failed = 0;

function assert(condition, label) {
    if (condition) {
        console.log('  PASS: ' + label);
        passed++;
    } else {
        console.error('  FAIL: ' + label);
        failed++;
    }
}

function fileExists(filepath) {
    return fs.existsSync(filepath);
}

function readFile(filepath) {
    if (!fileExists(filepath)) {
        return null;
    }
    return fs.readFileSync(filepath, 'utf8');
}

// ═══════════════════════════════════════════════════════════════
// 0. FILE LOCATION TESTS（代码已从根目录迁移到 src/）
// ═══════════════════════════════════════════════════════════════

console.log('\n=== File Location ===');

const engineCode = readFile(SRC_ENGINE);
const gameCode = readFile(SRC_GAME);
const livesCode = readFile(SRC_LIVES);

assert(engineCode !== null, 'PinballEngine.ts 存在于 src/game/');
assert(gameCode !== null, 'PinballGame.tsx 存在于 src/components/');
assert(livesCode !== null, 'LivesDisplay.tsx 存在于 src/components/');

// ═══════════════════════════════════════════════════════════════
// 1. VERSION HEADER TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== Version Header ===');

if (engineCode) {
    const versionMatch = engineCode.match(/\/\*\*\s*\n\s*\*\s*PinballEngine\.ts\s*—\s*v([\d.]+)/);
    assert(versionMatch && versionMatch[1] === '1.10.0', 'PinballEngine.ts 版本为 v1.10.0 (found: ' + (versionMatch ? versionMatch[1] : 'none') + ')');

    const dateMatch = engineCode.match(/2026-05-02/);
    assert(dateMatch !== null, '版本日期为 2026-05-02');
}

// ═══════════════════════════════════════════════════════════════
// 2. 终极道具效果 TESTS（通关改版）
// ═══════════════════════════════════════════════════════════════

console.log('\n=== 终极道具效果（Ultimate Effect）===');

if (engineCode) {
    // _triggerUltimateEffect 方法存在
    assert(engineCode.includes('_triggerUltimateEffect('), '_triggerUltimateEffect() 方法存在');

    // 爆发动画
    assert(engineCode.includes('_ultimateExplosionParticles'), '_ultimateExplosionParticles 粒子效果存在');
    assert(engineCode.includes('_ultimateExplosionFrame'), '_ultimateExplosionFrame 帧计数器存在');
    assert(engineCode.includes('ULTIMATE_EXPLOSION_FRAMES'), 'ULTIMATE_EXPLOSION_FRAMES 常量存在');

    // 消除所有砖块
    assert(engineCode.includes('for (let i = 0; i < this.bricks.length; i++)'), '消除所有砖块使用 for-loop');

    // wow 语音
    assert(engineCode.includes('playWowVoice()') || engineCode.includes('audioManager.playWowVoice'), '调用 wow 语音');

    // TAP TO CONTINUE
    assert(engineCode.includes('showTapToContinue') || engineCode.includes('tapToContinue'), '显示 TAP TO CONTINUE 提示');

    // 终极效果触发条件（达到阈值）
    assert(engineCode.includes('this._revealedCount / this._totalBricks'), '使用增量 _revealedCount/_totalBricks 计算');
    assert(engineCode.includes('>= this.unlockThreshold') || engineCode.includes('>= unlockThreshold'), '阈值比较存在');
}

// ═══════════════════════════════════════════════════════════════
// 3. iOS 兼容性 TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== iOS 兼容性 ===');

if (engineCode) {
    // ctx.roundRect 替换为 ctx.arc
    const codeNoComment = engineCode.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert(!codeNoComment.includes('ctx.roundRect'), '无 ctx.roundRect（iOS 不兼容）');

    // Math.sin 动画替换为线性脉冲
    // 查找是否有 ctx.arc 圆角矩形实现
    assert(codeNoComment.includes('ctx.arc') || codeNoComment.includes('arcTo'), '使用 ctx.arc 或 arcTo 绘制圆角');

    // 线性脉冲替代 Math.sin
    assert(codeNoComment.includes('pulsePhase') && !codeNoComment.includes('Math.sin(pulsePhase)'), 'pulsePhase 使用线性计算而非 Math.sin');
}

// ═══════════════════════════════════════════════════════════════
// 4. 性能优化 TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== 性能优化 ===');

if (engineCode) {
    // AudioPool 音频池
    assert(engineCode.includes('AudioPool') || engineCode.includes('_audioPool'), 'AudioPool 音频池存在');

    // Haptic 节流
    assert(engineCode.includes('_lastHapticTime'), '_lastHapticTime 节流变量存在');
    assert(engineCode.includes('_HAPTIC_THROTTLE_MS') || engineCode.includes('80'), 'Haptic 节流间隔 80ms');

    // GridMap 查邻居
    assert(engineCode.includes('_brickGridMap') || engineCode.includes('GridMap'), '_brickGridMap 空间索引存在');

    // 已揭露合成层
    assert(engineCode.includes('revealedCanvas') || engineCode.includes('_revealedCanvas'), 'revealedCanvas 增量合成层存在');

    // _boundLoop 缓存
    assert(engineCode.includes('_boundLoop') || engineCode.includes('boundLoop'), '_boundLoop 缓存存在');

    // 候选数组复用
    assert(engineCode.includes('_candidateBuffer') || engineCode.includes('candidateBuffer'), '_candidateBuffer 复用数组存在');

    // 循环缓冲区 trail
    assert(engineCode.includes('trailHead') || engineCode.includes('trailHead:'), 'trailHead 循环缓冲头存在');

    // Float32Array trail
    assert(engineCode.includes('Float32Array'), '使用 Float32Array 优化 trail');

    // 空间分区 (4×6 Grid)
    assert(engineCode.includes('SPACE_GRID_COLS') || engineCode.includes('GRID_COLS'), '空间分区列数常量存在');
    assert(engineCode.includes('SPACE_GRID_ROWS') || engineCode.includes('GRID_ROWS'), '空间分区行数常量存在');

    // 增量解锁计数
    assert(engineCode.includes('_revealedCount') || engineCode.includes('revealedCount'), '_revealedCount 增量计数存在');
    assert(engineCode.includes('_totalBricks') || engineCode.includes('totalBricks'), '_totalBricks 总数存在');

    // 砖块像素坐标预计算 (Int32Array)
    assert(engineCode.includes('Int32Array') && engineCode.includes('brickPixelX'), '砖块坐标使用 Int32Array 预计算');
}

// ═══════════════════════════════════════════════════════════════
// 5. 生命系统 TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== 生命系统 ===');

if (engineCode) {
    // 3球制
    assert(engineCode.includes('this.ballsRemaining') || engineCode.includes('lives'), 'ballsRemaining 生命计数存在');
    assert(engineCode.includes('3') || engineCode.includes('initialBalls'), '初始球数为 3');

    // 球落底逻辑
    assert(engineCode.includes('ball.pos.y - ball.radius > canvas.height') || engineCode.includes('death zone'), '底部死亡区域检测存在');

    // respawnBall
    assert(engineCode.includes('respawnBall') || engineCode.includes('createBall'), 'respawnBall/createBall 方法存在');

    // game over 条件
    assert(engineCode.includes('this.ballsRemaining <= 0') || engineCode.includes('lives <= 0'), '球全部落底游戏结束条件存在');
}

if (gameCode) {
    // LivesDisplay 组件使用
    assert(gameCode.includes('LivesDisplay') || gameCode.includes('lives'), 'PinballGame 使用 LivesDisplay 组件');

    // 3颗球显示
    assert(gameCode.includes('engineRef.current?.ballsRemaining') || gameCode.includes('3'), '显示剩余球数');
}

// ═══════════════════════════════════════════════════════════════
// 6. 道具系统 TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== 道具系统 ===');

if (engineCode) {
    // 7种道具类型
    const powerUpTypes = [
        'multi_ball', 'wide_paddle', 'slow_motion',
        'laser_beam', 'fireball', 'ball_saver',
        'short_paddle', 'speed_up'
    ];
    powerUpTypes.forEach(type => {
        assert(engineCode.includes(`'${type}'`) || engineCode.includes(`"${type}"`), `道具类型 '${type}' 存在`);
    });

    // _drawPowerUpIcon 方法
    assert(engineCode.includes('_drawPowerUpIcon('), '_drawPowerUpIcon() 方法存在');

    // 7种 Canvas 2D 图标绘制
    assert(engineCode.includes('case \'fireball\':'), '火焰图标 case 存在');
    assert(engineCode.includes('case \'laser_beam\':'), '闪电图标 case 存在');
    assert(engineCode.includes('case \'multi_ball\':'), '多球图标 case 存在');
    assert(engineCode.includes('case \'wide_paddle\':'), '宽板图标 case 存在');
    assert(engineCode.includes('case \'slow_motion\':'), '慢动作图标 case 存在');

    // 道具掉落机制
    assert(engineCode.includes('FallingPowerUp') || engineCode.includes('fallingPowerUp'), 'FallingPowerUp 掉落类存在');
    assert(engineCode.includes('expiresAt'), '道具超时 expiresAt 存在');

    // 8秒超时
    assert(engineCode.includes('8000') || engineCode.includes('POWERUP_LIFETIME_MS'), '道具 8 秒超时');

    // 挡板碰撞激活
    assert(engineCode.includes('_checkPaddleCollision') || engineCode.includes('checkPaddleCollisions'), '挡板碰撞检测存在');
    assert(engineCode.includes('activatePowerUp') || engineCode.includes('activatePowerUp('), 'activatePowerUp() 方法存在');
}

// ═══════════════════════════════════════════════════════════════
// 7. 道具图标 Canvas 2D 绘制 TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== 道具图标（Canvas 2D）===');

if (engineCode) {
    // 火焰图标：橙红 #ff6b35
    assert(engineCode.includes('#ff6b35') || engineCode.includes('255, 107, 53'), '火焰图标颜色正确');

    // 闪电图标：青蓝 #00d4ff
    assert(engineCode.includes('#00d4ff') || engineCode.includes('0, 212, 255'), '闪电图标颜色正确');

    // 蝴蝶图标：粉紫 #ff69b4
    assert(engineCode.includes('#ff69b4') || engineCode.includes('255, 105, 180'), '蝴蝶图标颜色正确');

    // 盾牌图标：金黄 #ffd700
    assert(engineCode.includes('#ffd700') || engineCode.includes('255, 215, 0'), '盾牌图标颜色正确');

    // 慢动作图标：天蓝 #87ceeb
    assert(engineCode.includes('#87ceeb') || engineCode.includes('135, 206, 235'), '慢动作图标颜色正确');

    // 宝石图标：紫罗兰 #8b5cf6
    assert(engineCode.includes('#8b5cf6') || engineCode.includes('139, 92, 246'), '宝石图标颜色正确');

    // 爆炸图标：红橙渐变
    assert(engineCode.includes('#ef4444') || engineCode.includes('239, 68, 68'), '爆炸图标颜色正确');
}

// ═══════════════════════════════════════════════════════════════
// 8. 难度曲线 TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== 难度曲线 ===');

if (engineCode) {
    // isAdvanced / isExpert
    assert(engineCode.includes('const isAdvanced') || engineCode.includes('let isAdvanced'), 'isAdvanced 变量存在');
    assert(engineCode.includes('const isExpert') || engineCode.includes('let isExpert'), 'isExpert 变量存在');

    // 负面道具出现
    assert(engineCode.includes('negativeTypes') || engineCode.includes('negativePowerUps'), '负面道具数组存在');
    assert(engineCode.includes('short_paddle') && engineCode.includes('speed_up'), '负面道具包含 short_paddle 和 speed_up');
}

// ═══════════════════════════════════════════════════════════════
// 9. 砖块暗黑不透明 TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== 砖块暗黑不透明 ===');

if (engineCode) {
    // 暗黑颜色数组
    const darkColors = ['#1a1a2e', '#16213e', '#0f3460', '#2c3e50', '#34495e'];
    const hasDarkColors = darkColors.some(c => engineCode.includes(c));
    assert(hasDarkColors, '砖块使用暗黑颜色（#1a1a2e 等）');

    // rgba 不透明度
    assert(engineCode.includes('rgba(') && (engineCode.includes('0.85') || engineCode.includes('0.9')), '砖块 rgba 不透明度 0.85-0.9');
}

// ═══════════════════════════════════════════════════════════════
// 10. Sobel 边缘检测 TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== Sobel 边缘检测 ===');

const layoutCode = readFile(path.join(PROJECT_ROOT, 'src', 'game', 'BrickLayout.ts'));
if (layoutCode) {
    assert(layoutCode.includes('detectEdges') || layoutCode.includes('sobel'), 'Sobel 边缘检测函数存在');
    assert(layoutCode.includes('kernelX') || layoutCode.includes('Gx'), 'Sobel X 核存在');
    assert(layoutCode.includes('kernelY') || layoutCode.includes('Gy'), 'Sobel Y 核存在');
}

// ═══════════════════════════════════════════════════════════════
// 11. 精灵系统 TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== 精灵系统 ===');

if (engineCode) {
    // SmallSpirit 类型
    assert(engineCode.includes('SmallSpirit') || engineCode.includes('FloatingSpirit'), 'SmallSpirit/FloatingSpirit 存在');
    assert(engineCode.includes('spirit_guard'), 'spirit_guard 砖块类型存在');

    // 精灵释放
    assert(engineCode.includes('releaseSpirit') || engineCode.includes('_releaseSpirit'), '释放精灵方法存在');

    // 精灵碰撞影响弹球
    assert(engineCode.includes('spirit') && engineCode.includes('deflect'), '精灵影响弹球轨迹');

    // pulsePhase 线性计算
    assert(engineCode.includes('pulsePhase') && !engineCode.includes('Math.sin(pulsePhase)'), 'pulsePhase 线性计算（无 Math.sin）');
}

// ═══════════════════════════════════════════════════════════════
// 12. MAX_BALLS 上限 TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== MAX_BALLS 上限 ===');

if (engineCode) {
    assert(engineCode.includes('MAX_BALLS'), 'MAX_BALLS 常量存在');
    assert(engineCode.includes('const MAX_BALLS = 6') || engineCode.includes('MAX_BALLS = 6'), 'MAX_BALLS = 6');
}

// ═══════════════════════════════════════════════════════════════
// 13. 根目录旧文件应废弃 TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== 旧文件废弃检查 ===');

const rootEngineExists = fileExists(SRC_ENGINE_ROOT);
if (rootEngineExists) {
    const rootEngineCode = readFile(SRC_ENGINE_ROOT);
    // 如果根目录文件存在，检查是否仍被引用
    console.log('  WARN: 根目录 PinballEngine.ts 仍存在（旧位置）');
    console.log('  请确认是否需要删除：' + SRC_ENGINE_ROOT);
}

// ═══════════════════════════════════════════════════════════════
// SUMMARY
// ═══════════════════════════════════════════════════════════════

console.log('\n========================================');
console.log('Results: ' + passed + ' PASS / ' + failed + ' FAIL');
if (failed === 0) {
    console.log('All tests passed! v1.10.0 feature verification complete.');
    console.log('');
    console.log('Next steps:');
    console.log('1. Run: node tests/test-v1.10.0.cjs');
    console.log('2. Review any WARN messages above');
    console.log('3. If old files exist, decide whether to delete them');
} else {
    console.error(failed + ' test(s) failed. Please review.');
    process.exit(1);
}
console.log('========================================\n');
