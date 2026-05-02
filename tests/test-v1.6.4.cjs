/**
 * Line Reveal v1.7.0 Automated Test Suite
 * Run: node tests/test-v1.6.4.cjs
 *
 * v1.7.0 Tests:
 * - Performance refactor: spatial partitioning, pre-computed coordinates, path caching
 * - Performance: expiresAt timestamp optimization, spirit pulsePhase pre-compute
 * - v1.6.4 Backward compat: powerup deduplication, MAX_BALLS, negative powerups
 */

const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src', 'game', 'PinballEngine.ts');
const code = fs.readFileSync(SRC, 'utf8');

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
// VERSION HEADER TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== Version Header ===');

const versionMatch = code.match(/\/\*\*\s*\n\s*\*\s*PinballEngine\.ts\s*—\s*v([\d.]+)/);
assert(versionMatch && versionMatch[1] === '1.8.0', 'Version header is v1.8.0 (found: ' + (versionMatch ? versionMatch[1] : 'none') + ')');
assert(code.includes('v1.8.0') && code.includes('2026-05-02'), 'Version header has v1.8.0 Feature note with date');

// ═══════════════════════════════════════════════════════════════
// PERFORMANCE FIX TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== Performance Fixes ===');

assert(code.includes('MAX_BALLS'), 'MAX_BALLS constant exists');
assert(code.includes('const MAX_BALLS = 6'), 'MAX_BALLS = 6');
assert(code.includes('_fireballTimer'), '_fireballTimer tracks fireball timeout');
assert(code.includes('clearTimeout(this._fireballTimer)'), 'fireball timer is cleared on re-activation');
assert(code.includes('ball.trailCount = 0'), 'ball.trail cleared on ball death (v1.8.0 circular buffer)');
assert(code.includes('this.activePowerUps = []'), 'respawnBall clears activePowerUps');
assert(code.includes('this.fallingPowerUps = []'), 'respawnBall clears fallingPowerUps');

// deduplication: check for filter + same type check in activatePowerUp section
assert(code.includes('this.activePowerUps = this.activePowerUps.filter(p =>') && code.includes('p.type ==='), 'Same-type powerups are deduplicated on activation');

// multi_ball has upper limit check
assert(code.includes('if (this.balls.filter(b => b.active).length >= MAX_BALLS) return'), 'multi_ball respects MAX_BALLS limit');

// ═══════════════════════════════════════════════════════════════
// NEGATIVE POWERUP TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== Negative Powerups ===');

assert(code.includes("'short_paddle'"), 'PowerUpType includes short_paddle');
assert(code.includes("'speed_up'"), 'PowerUpType includes speed_up');
assert(code.includes('SHORT_PADDLE_FACTOR'), 'SHORT_PADDLE_FACTOR constant exists');
assert(code.includes('SPEED_UP_FACTOR'), 'SPEED_UP_FACTOR constant exists');
assert(code.includes('const SHORT_PADDLE_FACTOR = 0.65'), 'SHORT_PADDLE_FACTOR = 0.65');
assert(code.includes('const SPEED_UP_FACTOR = 1.35'), 'SPEED_UP_FACTOR = 1.35');

// activatePowerUp handles short_paddle and speed_up cases
assert(code.includes("case 'short_paddle':"), 'activatePowerUp handles short_paddle case');
assert(code.includes("case 'speed_up':") || code.includes("case 'speed_up': {"), 'activatePowerUp handles speed_up case');

// speed_up modifies ball velocity (uses spd * factor, not velocity * factor)
assert(code.includes('spd * factor') || code.includes('velocity.x * factor') || code.includes('velocity.y * factor'), 'speed_up multiplies ball velocity');

// short_paddle uses SHORT_PADDLE_FACTOR
assert(code.includes('SHORT_PADDLE_FACTOR'), 'short_paddle uses SHORT_PADDLE_FACTOR');

// _hitBrick spawns negative powerup falling items
assert(code.includes("_spawnFallingPowerUp(brick, 'short_paddle')"), 'short_paddle brick drops short_paddle powerup');
assert(code.includes("_spawnFallingPowerUp(brick, 'speed_up')"), 'speed_up brick drops speed_up powerup');

// ═══════════════════════════════════════════════════════════════
// DIFFICULTY CURVE TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== Difficulty Curve ===');

// _generateBricks uses isAdvanced / isExpert
assert(code.includes('const isAdvanced = levelId >= 16'), '_generateBricks defines isAdvanced');
assert(code.includes('const isExpert = levelId >= 24'), '_generateBricks defines isExpert');
assert(code.includes('shortPaddleRatio:'), '_generateBricks uses shortPaddleRatio');
assert(code.includes('speedUpRatio:'), '_generateBricks uses speedUpRatio');
assert(code.includes('bonusRatio: isExpert'), 'bonus ratio reduced in expert');
assert(code.includes('isAdvanced ? 0.03'), 'bonus ratio reduced in advanced');

// _dropPowerUp uses difficulty-based pool
assert(code.includes('const isAdvanced = levelId >= 16'), '_dropPowerUp uses isAdvanced for difficulty');
assert(code.includes('const isExpert = levelId >= 24'), '_dropPowerUp uses isExpert for difficulty');
assert(code.includes('negativeTypes:'), '_dropPowerUp has negativeTypes array');
assert(code.includes('useNegative'), '_dropPowerUp has useNegative flag');
assert(code.includes('short_paddle'), '_dropPowerUp includes short_paddle in pool');
assert(code.includes('speed_up'), '_dropPowerUp includes speed_up in pool');

// ═══════════════════════════════════════════════════════════════
// BRICK LAYOUT TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== BrickLayout Integration ===');

const layoutCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'game', 'BrickLayout.ts'), 'utf8');
assert(layoutCode.includes("'short_paddle'"), "BrickType includes 'short_paddle'");
assert(layoutCode.includes("'speed_up'"), "BrickType includes 'speed_up'");
assert(layoutCode.includes('shortPaddleRatio'), 'BrickLayoutConfig includes shortPaddleRatio');
assert(layoutCode.includes('speedUpRatio'), 'BrickLayoutConfig includes speedUpRatio');
assert(layoutCode.includes("['short_paddle',"), 'specialTypes includes short_paddle');
assert(layoutCode.includes("['speed_up',"), 'specialTypes includes speed_up');
assert(layoutCode.includes("type = 'short_paddle'"), "Brick type assignment includes 'short_paddle'");
assert(layoutCode.includes("type = 'speed_up'"), "Brick type assignment includes 'speed_up'");

// BrickLayout version header
const layoutVersionMatch = layoutCode.match(/\/\*\*\s*\n\s*\*\s*BrickLayout\.ts\s*—\s*v([\d.]+)/);
assert(layoutVersionMatch && layoutVersionMatch[1] === '1.6.4', 'BrickLayout version is v1.6.4 (found: ' + (layoutVersionMatch ? layoutVersionMatch[1] : 'none') + ')');

// ═══════════════════════════════════════════════════════════════
// v1.7.0 PERFORMANCE OPTIMIZATION TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== v1.7.0 Performance Optimizations ===');

// Brick pixel coordinate pre-computation (Int32Array)
assert(code.includes('brickPixelX: Int32Array'), 'brickPixelX pre-computed as Int32Array');
assert(code.includes('brickPixelY: Int32Array'), 'brickPixelY pre-computed as Int32Array');
assert(code.includes('brickPixelRight: Int32Array'), 'brickPixelRight pre-computed as Int32Array');
assert(code.includes('brickPixelBottom: Int32Array'), 'brickPixelBottom pre-computed as Int32Array');
assert(code.includes('_initBrickSpatialData()'), '_initBrickSpatialData() initializes pre-computed data');

// Spatial partitioning for collision detection
assert(code.includes('spatialGrid: BrickSpatialCell[][]'), 'spatialGrid spatial partitioning exists');
assert(code.includes('SPACE_GRID_COLS = 4'), 'SPACE_GRID_COLS = 4');
assert(code.includes('SPACE_GRID_ROWS = 6'), 'SPACE_GRID_ROWS = 6');
assert(code.includes('_getCandidateBrickIndices('), '_getCandidateBrickIndices() for spatial lookup');
assert(code.includes('_checkBrickCollisionsSpatial('), '_checkBrickCollisionsSpatial() uses space partition');

// Paddle cache values
assert(code.includes('_paddleHalfW = 0'), '_paddleHalfW cache field exists');
assert(code.includes('_paddleTop = 0'), '_paddleTop cache field exists');
assert(code.includes('_updatePaddleCache()'), '_updatePaddleCache() updates cached values');
assert(code.includes('this._paddleHalfW - ball.radius'), 'Collision uses cached _paddleHalfW');
assert(code.includes('this._paddleTop'), 'Collision uses cached _paddleTop');

// expiresAt timestamp optimization (vs remainingMs)
assert(code.includes('expiresAt: number'), 'ActivePowerUp uses expiresAt timestamp');
assert(code.includes('expiresAt: now + '), 'expiresAt uses now + duration pattern');
assert(code.includes('expiresAt: Infinity'), 'ball_saver uses expiresAt: Infinity');
assert(code.includes('now >= p.expiresAt'), 'Expiration check uses now >= expiresAt');

// Spirit pulsePhase pre-computation
assert(code.includes('pulsePhase: number'), 'FloatingSpirit has pulsePhase field');
assert(code.includes('s.pulsePhase = 0.7'), 'pulsePhase initialized to 0.7');
assert(code.includes('s.pulsePhase = 0.7 + 0.3 * Math.sin'), 'pulsePhase pre-computed each frame');

// FallingPowerUp path caching
assert(code.includes('pathSize: number'), 'FallingPowerUp has pathSize field');
assert(code.includes('pathX: number'), 'FallingPowerUp has pathX field');
assert(code.includes('pathY: number'), 'FallingPowerUp has pathY field');
assert(code.includes('p.pathSize = r * 1.6'), 'pathSize updated each frame in _update');

// _drawFallingPowerUps uses pre-computed path
assert(code.includes('const x = p.pathX'), '_drawFallingPowerUps uses pre-computed pathX');
assert(code.includes('const y = p.pathY'), '_drawFallingPowerUps uses pre-computed pathY');
assert(code.includes('const size = p.pathSize'), '_drawFallingPowerUps uses pre-computed pathSize');

// Constants moved to module level
assert(code.includes('const POWERUP_LIFETIME_MS = 8000'), 'POWERUP_LIFETIME_MS constant');
assert(code.includes('const SPEEDUP_LIFETIME_MS = 10000'), 'SPEEDUP_LIFETIME_MS constant');
assert(code.includes('const FIREBALL_LIFETIME_MS = 5000'), 'FIREBALL_LIFETIME_MS constant');

// for-loop iteration (vs forEach)
assert(!code.includes('this.bricks.forEach(b => {'), 'No bricks.forEach in performance-critical code');
// balls.forEach is acceptable in activatePowerUp (called rarely, not hot path)
// but _update/_draw hot path must use for-loop
const hotPathCode = code.match(/_update\([\s\S]*?^    \}/m)?.[0] || '';
const drawPathCode = code.match(/_draw\([\s\S]*?^    \}/m)?.[0] || '';
assert(!hotPathCode.includes('balls.forEach') && !hotPathCode.includes('.forEach'), 'Hot path _update has no forEach');

// _drawBricks uses for-loop
const drawBricksMatch = code.match(/_drawBricks\(ctx[^{]*\{([\s\S]*?)^    \}/m);
if (drawBricksMatch) {
    assert(drawBricksMatch[1].includes('for (let i = 0'), '_drawBricks uses for-loop');
} else {
    assert(false, '_drawBricks uses for-loop');
}

// ═══════════════════════════════════════════════════════════════
// ICON DRAWING TESTS
// ═══════════════════════════════════════════════════════════════

console.log('\n=== Icon Drawing ===');

// _drawPowerUpIcon handles negative brick types
assert(code.includes("case 'short_paddle':"), '_drawPowerUpIcon handles short_paddle');
assert(code.includes("case 'speed_up':"), '_drawPowerUpIcon handles speed_up');

// border colors for negative bricks
assert(code.includes('case \'short_paddle\':'), '_brickBorderColor handles short_paddle');
assert(code.includes('case \'speed_up\':'), '_brickBorderColor handles speed_up');
assert(code.includes('rgba(239,68,68'), 'short_paddle border is red (warning)');
assert(code.includes('rgba(249,115,22'), 'speed_up border is orange (warning)');

// fill colors for negative bricks
assert(code.includes('case \'short_paddle\':'), '_drawBricks handles short_paddle fill color');
assert(code.includes('case \'speed_up\':'), '_drawBricks handles speed_up fill color');

// ═══════════════════════════════════════════════════════════════
// PERFORMANCE: shadowBlur STILL REMOVED
// ═══════════════════════════════════════════════════════════════

console.log('\n=== Performance: shadowBlur Removed ===');

// Strip all comments
const codeNoComment = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/^\s*\*.*$/gm, '');
assert(!codeNoComment.includes('ctx.shadowBlur'), 'Overall code has no ctx.shadowBlur');
assert(!codeNoComment.includes('ctx.shadowColor'), 'Overall code has no ctx.shadowColor');
assert(!codeNoComment.includes('createLinearGradient'), 'Overall code has no createLinearGradient');

// ═══════════════════════════════════════════════════════════════
// SUMMARY
// ═══════════════════════════════════════════════════════════════

console.log('\n========================================');
console.log('Results: ' + passed + ' PASS / ' + failed + ' FAIL');
if (failed === 0) {
    console.log('All tests passed! v1.7.0 feature verification complete.');
} else {
    console.error(failed + ' test(s) failed. Please review.');
    process.exit(1);
}
console.log('========================================\n');