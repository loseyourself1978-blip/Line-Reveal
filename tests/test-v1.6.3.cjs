/**
 * Line Reveal v1.6.3 Automated Test Suite
 * Run: node tests/test-v1.6.3.cjs
 */

const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src', 'game', 'PinballEngine.ts');
const code = fs.readFileSync(SRC, 'utf8');

// Strip all comments (//, /* */, JSDoc *)
const codeWithoutComments = code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/^\s*\*.*$/gm, '')
    .replace(/^\s*\*\/.*$/gm, '');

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

// ═══════════════════════════════════════════════════════════════
// PERFORMANCE OPTIMIZATION TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== Performance: shadowBlur Removal ===');

// Each draw method must not contain shadowBlur (stripped of comments)
function getMethodNoComment(code, name) {
    const m = code.match(new RegExp(name + '[\\s\\S]*?(?=\\n    private _|\\n    \\/\\/ ===|\\n}$)'));
    return m ? m[0].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/^\s*\*.*$/gm, '') : '';
}

const iconMethod = getMethodNoComment(code, '_drawPowerUpIcon');
const spiritMethod = getMethodNoComment(code, '_drawSpirits');
const paddleMethod = getMethodNoComment(code, '_drawPaddle');
const laserMethod = getMethodNoComment(code, '_drawLaserBeam');

assert(!iconMethod.includes('shadowBlur'), '_drawPowerUpIcon has no shadowBlur');
assert(!spiritMethod.includes('shadowBlur'), '_drawSpirits has no shadowBlur');
assert(!paddleMethod.includes('shadowBlur'), '_drawPaddle has no shadowBlur');
assert(!laserMethod.includes('shadowBlur'), '_drawLaserBeam has no shadowBlur');
assert(!codeWithoutComments.includes('ctx.shadowBlur'), 'Overall code has no ctx.shadowBlur');
assert(!codeWithoutComments.includes('ctx.shadowColor'), 'Overall code has no ctx.shadowColor');
assert(!codeWithoutComments.includes('createLinearGradient'), 'Overall code has no createLinearGradient');
assert(!codeWithoutComments.includes('ctx.ellipse('), '_drawPowerUpIcon has no ctx.ellipse');
assert(!codeWithoutComments.includes('bezierCurveTo'), '_drawPowerUpIcon has no bezierCurveTo');

// Falling powerups: no glow arc, no emoji, no fillText
const fallingMethod = code.match(/_drawFallingPowerUps[\s\S]*?(?=\n    private _|\n    \/\/ ===|\n}$)/)?.[0] || '';
const fallingMethodNoComment = fallingMethod.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const fallingIconMethod = code.match(/_drawFallingPowerUpIcon[\s\S]*?(?=\n    private _|\n    \/\/ ===|\n}$)/)?.[0] || '';
const fallingIconNoComment = fallingIconMethod.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
assert(!fallingMethodNoComment.includes('ctx.arc(p.x, p.y, r * 1.5'), '_drawFallingPowerUps: removed outer glow arc');
assert(!fallingIconNoComment.includes('\uD83D'), '_drawFallingPowerUpIcon: no emoji chars');
assert(!fallingIconNoComment.includes('fillText'), '_drawFallingPowerUpIcon: no text rendering (fillText)');
assert(!fallingIconNoComment.includes('ctx.ellipse'), '_drawFallingPowerUpIcon: no ellipse');
assert(!fallingIconNoComment.includes('shadowBlur'), '_drawFallingPowerUpIcon: no shadowBlur');

// ═══════════════════════════════════════════════════════════════
// VERSION HEADER TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== Version Header ===');

const versionMatch = code.match(/\/\*\*\s*\n\s*\*\s*PinballEngine\.ts\s*—\s*v([\d.]+)/);
assert(versionMatch && versionMatch[1] === '1.6.3', 'Version header is v1.6.3 (found: ' + (versionMatch ? versionMatch[1] : 'none') + ')');
assert(code.includes('v1.6.3 Feature') && code.includes('2026-04-30'), 'Version header has v1.6.3 Feature note with date');

// ═══════════════════════════════════════════════════════════════
// FUNCTIONAL INTEGRITY TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== Functional Integrity ===');

assert(code.includes('interface FallingPowerUp'), 'FallingPowerUp interface exists');
assert(code.includes('fallingPowerUps: FallingPowerUp[]'), 'fallingPowerUps array exists');
assert(code.includes('_spawnFallingPowerUp('), '_spawnFallingPowerUp method exists');
assert(code.includes('_drawFallingPowerUps('), '_drawFallingPowerUps method exists');
assert(code.includes('_checkPaddlePowerUpCollision('), '_checkPaddlePowerUpCollision exists');
assert(code.includes("'fireball': {"), 'fireball powerup case exists');
assert(code.includes("'multi_ball':"), 'multi_ball powerup exists');
assert(code.includes("'wide_paddle':"), 'wide_paddle powerup exists');
assert(code.includes("'slow_motion':"), 'slow_motion powerup exists');
assert(code.includes("'laser_beam':"), 'laser_beam powerup exists');
assert(code.includes("'ball_saver':"), 'ball_saver powerup exists');

// Powerup drops from bricks (in _hitBrick)
assert(code.includes("_spawnFallingPowerUp(brick, 'fireball')"), 'fireball brick drops fireball powerup');
assert(code.includes("_spawnFallingPowerUp(brick, 'laser_beam')"), 'laser brick drops laser_beam powerup');
assert(code.includes("_spawnFallingPowerUp(brick, 'multi_ball')"), 'multiball brick drops multi_ball powerup');

// _hitBrick does NOT set ball.isFireball (should be set by activatePowerUp only)
const hitBrickMethod = code.match(/_hitBrick\(brick[\s\S]*?(?=\n    private _|\n    \/\/ ===|\n}$)/)?.[0] || '';
const hitBrickNoComment = hitBrickMethod.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
assert(!hitBrickNoComment.includes('ball.isFireball = true'), '_hitBrick does NOT set ball.isFireball directly');

// activatePowerUp correctly sets fireball
const activateMethod = code.match(/activatePowerUp\(type[\s\S]*?(?=\n    private _|\n    \/\/ ===|\n}$)/)?.[0] || '';
const activateNoComment = activateMethod.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
assert(activateNoComment.includes("case 'fireball':"), 'activatePowerUp has fireball case');
assert(activateNoComment.includes('ball.isFireball = true'), 'activatePowerUp sets ball.isFireball = true');

// ═══════════════════════════════════════════════════════════════
// SUMMARY
// ═══════════════════════════════════════════════════════════════

console.log('\n========================================');
console.log('Results: ' + passed + ' PASS / ' + failed + ' FAIL');
if (failed === 0) {
    console.log('All tests passed! v1.6.3 performance optimizations verified.');
} else {
    console.error(failed + ' test(s) failed. Please review.');
    process.exit(1);
}
console.log('========================================\n');
