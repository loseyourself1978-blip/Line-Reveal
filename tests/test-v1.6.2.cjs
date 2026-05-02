/**
 * Line Reveal v1.6.2 自动化测试用例
 * 测试运行器（Node.js CJS）
 *
 * 运行方式：node tests/test-v1.6.2.cjs
 *
 * v1.6.2 Feature:
 * - 道具掉落与拾取机制
 * - 性能优化（简化火球渲染）
 */

const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = path.join(__dirname, '..');
const PINBALL_ENGINE_FILE = path.join(PROJECT_ROOT, 'src', 'game', 'PinballEngine.ts');
const PINBALL_GAME_FILE = path.join(PROJECT_ROOT, 'src', 'components', 'PinballGame.tsx');

let passed = 0;
let failed = 0;

function test(name, fn) {
    try {
        fn();
        console.log(`✅ ${name}`);
        passed++;
    } catch (e) {
        console.log(`❌ ${name}`);
        console.log(`   Error: ${e.message}`);
        failed++;
    }
}

function assert(condition, message) {
    if (!condition) throw new Error(message || 'Assertion failed');
}

function assertContains(content, substring, message) {
    if (!content.includes(substring)) {
        throw new Error(message || `Expected content to contain: ${substring}`);
    }
}

function assertNotContains(content, substring, message) {
    if (content.includes(substring)) {
        throw new Error(message || `Expected content NOT to contain: ${substring}`);
    }
}

// ─── 读取文件 ───────────────────────────────────────────────

const engineContent = fs.readFileSync(PINBALL_ENGINE_FILE, 'utf8');
const gameContent = fs.readFileSync(PINBALL_GAME_FILE, 'utf8');

// ─── PinballEngine.ts 测试 ──────────────────────────────────

console.log('\n=== PinballEngine.ts v1.6.2 Tests ===\n');

// Test 1: 版本声明
test('v1.6.2: 版本声明正确', () => {
    assertContains(engineContent, 'v1.6.2');
});

// Test 2: FallingPowerUp 接口存在
test('v1.6.2: FallingPowerUp 接口定义', () => {
    assertContains(engineContent, 'export interface FallingPowerUp');
    assertContains(engineContent, 'type: PowerUpType');
    assertContains(engineContent, 'x: number');
    assertContains(engineContent, 'y: number');
    assertContains(engineContent, 'vy: number');
    assertContains(engineContent, 'radius: number');
    assertContains(engineContent, 'alive: boolean');
    assertContains(engineContent, 'maxLifeMs: number');
    assertContains(engineContent, 'ageMs: number');
});

// Test 3: fallingPowerUps 数组存在
test('v1.6.2: fallingPowerUps 数组声明', () => {
    assertContains(engineContent, 'fallingPowerUps: FallingPowerUp[]');
});

// Test 4: _dropPowerUp 生成掉落道具
test('v1.6.2: _dropPowerUp 生成掉落道具而非直接激活', () => {
    // 新实现应该是创建 fallingPowerUp 而不是直接 activatePowerUp
    assertContains(engineContent, 'this.fallingPowerUps.push(falling)');
    // 旧实现会直接调用 activatePowerUp，但现在改为创建掉落道具
});

// Test 5: _spawnFallingPowerUp 辅助方法
test('v1.6.2: _spawnFallingPowerUp 方法存在', () => {
    assertContains(engineContent, '_spawnFallingPowerUp(brick: BrickDef, type: PowerUpType)');
});

// Test 6: _checkPaddlePowerUpCollision 碰撞检测
test('v1.6.2: _checkPaddlePowerUpCollision 碰撞检测方法', () => {
    assertContains(engineContent, '_checkPaddlePowerUpCollision(powerUp: FallingPowerUp)');
    assertContains(engineContent, 'activatePowerUp(powerUp.type)');
});

// Test 7: _drawFallingPowerUps 绘制方法
test('v1.6.2: _drawFallingPowerUps 绘制方法', () => {
    assertContains(engineContent, '_drawFallingPowerUps(ctx: CanvasRenderingContext2D)');
    assertContains(engineContent, '_drawFallingPowerUpIcon(ctx: CanvasRenderingContext2D');
});

// Test 8: 特殊砖块改为掉落道具（而非直接激活）
test('v1.6.2: fireball/laser/multiball 砖块改为掉落道具', () => {
    // fireball 砖块现在应该调用 _spawnFallingPowerUp
    assertContains(engineContent, "_spawnFallingPowerUp(brick, 'fireball')");
    assertContains(engineContent, "_spawnFallingPowerUp(brick, 'laser_beam')");
    assertContains(engineContent, "_spawnFallingPowerUp(brick, 'multi_ball')");
    // _hitBrick 中 fireball 砖块不应再直接设置 ball.isFireball
    // 注意：activatePowerUp 中设置 ball.isFireball 是正确的（玩家拾取火球道具时）
});

// Test 9: 性能优化：简化火球渲染
test('v1.6.2: 简化火球渲染（移除每帧 gradient/shadowBlur）', () => {
    // _drawBall 中的 fireball 部分不应有大 shadowBlur
    // 检查是否移除了 fireGrad createRadialGradient
    assertNotContains(engineContent, 'createRadialGradient(');
    // 检查新实现使用简单 fillStyle
    assertContains(engineContent, "rgba(255,100,0,0.6)");
});

// Test 10: 性能优化：简化球体渲染
test('v1.6.2: 简化普通球渲染', () => {
    // 不应该每帧创建 RadialGradient
    assertNotContains(engineContent, 'createRadialGradient(');
});

// Test 11: 性能优化：简化 trail 渲染
test('v1.6.2: 简化 trail 渲染（移除 shadowBlur 代码）', () => {
    // _drawBallTrail 中不应有 shadowBlur 代码（每个 trail 节点都调用）
    // 注意：shadowBlur 在注释中是可以的
    const trailStart = engineContent.indexOf('private _drawBallTrail(ctx: CanvasRenderingContext2D, ball: Ball)');
    // 找到方法结束位置（匹配大括号）
    let braceCount = 0;
    let inMethod = false;
    let methodEnd = trailStart;
    for (let i = trailStart; i < engineContent.length; i++) {
        if (engineContent[i] === '{') {
            braceCount++;
            inMethod = true;
        } else if (engineContent[i] === '}') {
            braceCount--;
            if (inMethod && braceCount === 0) {
                methodEnd = i + 1;
                break;
            }
        }
    }
    if (trailStart >= 0 && methodEnd > trailStart) {
        const trailMethod = engineContent.substring(trailStart, methodEnd);
        // 移除所有注释行
        const codeWithoutComments = trailMethod
            .split('\n')
            .filter(line => !line.trim().startsWith('//'))
            .join('\n');
        // 检查清理后的代码中是否有 shadowBlur
        assert(!codeWithoutComments.includes('shadowBlur'), '_drawBallTrail 不应有 shadowBlur 代码');
    }
});

// Test 12: 更新方法包含掉落道具逻辑
test('v1.6.2: _update 包含掉落道具更新', () => {
    assertContains(engineContent, 'this.fallingPowerUps.forEach(p => {');
    assertContains(engineContent, 'p.y += p.vy * effectiveDt');
    assertContains(engineContent, 'p.ageMs += dt * 1000');
    assertContains(engineContent, 'this.fallingPowerUps = this.fallingPowerUps.filter(p => p.alive)');
});

// Test 13: 掉落道具被接住时激活
test('v1.6.2: 掉落道具被挡板接住时激活', () => {
    assertContains(engineContent, 'powerUp.alive = false');
    assertContains(engineContent, 'this.activatePowerUp(powerUp.type)');
    assertContains(engineContent, "audioManager.playPinballSFX('bonus')");
});

// Test 14: laser_beam 在掉落道具类型中
test('v1.6.2: laser_beam 是有效的掉落道具类型', () => {
    assertContains(engineContent, "'laser_beam'");
});

// Test 15: PowerUpType 包含 laser_beam
test('v1.6.2: PowerUpType 包含 laser_beam', () => {
    assertContains(engineContent, "'laser_beam'");
});

// ─── PinballGame.tsx 测试 ───────────────────────────────────

console.log('\n=== PinballGame.tsx v1.6.2 Tests ===\n');

// Test 16: 版本声明
test('v1.6.2: PinballGame 版本声明正确', () => {
    assertContains(gameContent, 'v1.6.2');
});

// ─── 汇总结果 ───────────────────────────────────────────────

console.log('\n=== 测试结果汇总 ===');
console.log(`✅ 通过: ${passed}`);
console.log(`❌ 失败: ${failed}`);
console.log(`总计: ${passed + failed} 个测试`);

if (failed > 0) {
    console.log('\n❌ 有测试失败！');
    process.exit(1);
} else {
    console.log('\n✅ 所有测试通过！');
    process.exit(0);
}
