const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const errors = [];

function test(name, fn) {
    try { fn(); console.log('  OK: ' + name); pass++; }
    catch (e) { console.log('  FAIL: ' + name); console.log('    ' + e.message); errors.push({name, error:e.message}); fail++; }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'Assertion failed'); }
function readFile(rel) {
    const f = path.join(__dirname, '..', rel);
    if (!fs.existsSync(f)) throw new Error('File not found: ' + rel);
    return fs.readFileSync(f, 'utf8');
}

console.log('');
console.log('v1.9.0 auto test');
console.log('='.repeat(50));

let src = '', audioSrc = '', tsxSrc = '';
try { src = readFile('src/game/PinballEngine.ts'); console.log('  OK: PinballEngine.ts'); pass++; }
catch(e) { console.log('  FAIL: ' + e.message); errors.push({name:'Read',error:e.message}); fail++; }
try { audioSrc = readFile('src/game/AudioManager.ts'); console.log('  OK: AudioManager.ts'); pass++; }
catch(e) { console.log('  FAIL: ' + e.message); errors.push({name:'Read',error:e.message}); fail++; }
try { tsxSrc = readFile('src/components/PinballGame.tsx'); console.log('  OK: PinballGame.tsx'); pass++; }
catch(e) { console.log('  FAIL: ' + e.message); errors.push({name:'Read',error:e.message}); fail++; }

// 1. 终极道具变量
console.log(''); console.log('[1] Ultimate mode variables');
test('PinballEngine export',        () => { assert(src.includes('export class PinballEngine')); });
test('_ultimateMode exists',        () => { assert(src.includes('private _ultimateMode')); });
test('_ultimateProgress exists',    () => { assert(src.includes('private _ultimateProgress')); });
test('_ultimateWonFired exists',   () => { assert(src.includes('private _ultimateWonFired')); });
test('_ultimateHintVisible exists', () => { assert(src.includes('private _ultimateHintVisible')); });
test('_ultimateReady exists',       () => { assert(src.includes('private _ultimateReady')); });

// 2. _triggerWon
console.log(''); console.log('[2] _triggerWon');
test('_triggerWon exists',          () => { assert(src.includes('private _triggerWon()')); });
test('_triggerWon sets _ultimateMode', () => { assert(src.includes('_ultimateMode = true')); });
test('_triggerWon clears bricks',      () => { assert(src.includes("bricks[i].revealed = true")); });
test('_triggerWon sets dirty',        () => { assert(src.includes('_revealedDirty = true')); });
test('_triggerWon calls haptic',     () => { assert(src.includes('_tryHaptic')); });
test('_triggerWon starts anim',       () => { assert(src.includes('requestAnimationFrame')); });

// 3. _updateUltimate
console.log(''); console.log('[3] _updateUltimate');
test('_updateUltimate exists',            () => { assert(src.includes('private _updateUltimate(')); });
test('_updateUltimate progress',          () => { assert(src.includes('_ultimateProgress = Math.min(1')); });
test('_updateUltimate plays wow',        () => { assert(src.includes('playWowVoice()')); });
test('_updateUltimate shows hint',      () => { assert(src.includes('_ultimateHintVisible = true')); });
test('_updateUltimate sets ready',     () => { assert(src.includes('_ultimateReady = true')); });

// 4. confirmUltimateWin
console.log(''); console.log('[4] confirmUltimateWin');
test('confirmUltimateWin exists',      () => { assert(src.includes('public confirmUltimateWin()')); });
test('confirmUltimateWin checks ready', () => { assert(src.includes('if (!this._ultimateReady) return')); });
test('confirmUltimateWin calls onGameWon', () => { assert(src.includes('this.onGameWon')); });
test('confirmUltimateWin plays win SFX', () => { assert(src.includes("playPinballSFX('win'")); });

// 5. _loop
console.log(''); console.log('[5] _loop');
test('_loop checks _ultimateMode',  () => { assert(src.includes('if (this._ultimateMode)')); });
test('_loop calls _updateUltimate', () => { assert(src.includes('this._updateUltimate')); });

// 6. iOS compat
console.log(''); console.log('[6] iOS compatibility');
test('no roundRect calls',      () => { assert((src.match(/\.roundRect\(/g) || []).length === 0); });
test('uses arc for brick icons',  () => { assert(src.includes('ctx.arc(x + size / 2')); });
test('uses arcTo for ball_saver', () => { assert(src.includes('ctx.arcTo(')); });

// 7. Background display in ultimate mode
console.log(''); console.log('[7] Background display');
test('_draw checks _ultimateMode',  () => { assert(src.includes('if (this._ultimateMode && this.bgImage')); });
test('_draw draws bgImage',         () => { assert(src.includes('ctx.drawImage(this.bgImage,')); });
test('_draw uses globalAlpha',       () => { assert(src.includes('ctx.globalAlpha = this._ultimateProgress')); });
test('_draw fades blurred bg',    () => { assert(src.includes('ctx.globalAlpha = 1 - this._ultimateProgress')); });

// 8. AudioManager
console.log(''); console.log('[8] AudioManager');
if (audioSrc) {
    test('playWowVoice uses pool',      () => { assert(audioSrc.includes('this.sfxPools!.wow.play()')); });
        assert(audioSrc.includes('wow: new AudioPool('), "_ensureSfxPools 未包含 wow 池");
    test('playPinballSFX uses pool',  () => { assert(audioSrc.includes('pools.collision_light.play()')); });
}

// 9. PinballGame.tsx
console.log(''); console.log('[9] PinballGame.tsx');
if (tsxSrc) {
    test('handleUltimateTap checks ready', () => { assert(tsxSrc.includes('_ultimateReady')); });
    test('handleUltimateTap calls confirm', () => { assert(tsxSrc.includes('confirmUltimateWin()')); });
    test('canvas has onClick',             () => { assert(tsxSrc.includes('onClick={handleUltimateTap}')); });
    test('canvas has onTouchEnd',         () => { assert(tsxSrc.includes('onTouchEnd={handleUltimateTap}')); });
}

// 10. Performance
console.log(''); console.log('[10] Performance');
test('AudioPool class exists', () => { assert(src.includes('class AudioPool') || (audioSrc && audioSrc.includes('class AudioPool'))); });
test('_tryHaptic exists',      () => { assert(src.includes('_tryHaptic(')); });
test('trail buffer exists',     () => { assert(src.includes('Float32Array')); });
test('GridMap exists',         () => { assert(src.includes('_brickGridMap')); });

console.log('');
console.log('='.repeat(50));
console.log('Result: ' + pass + ' pass, ' + fail + ' fail');
if (errors.length > 0) {
    console.log('');
    console.log('Failures:');
    errors.forEach(e => console.log('  - ' + e.name + ': ' + e.error));
}
console.log('='.repeat(50));
process.exit(fail > 0 ? 1 : 0);
