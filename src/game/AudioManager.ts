import { Haptics, ImpactStyle } from '@capacitor/haptics';

export class AudioManager {
    private static instance: AudioManager;
    private bgm: HTMLAudioElement | null = null;
    private drawSFX: HTMLAudioElement | null = null;
    private collisionSFX: HTMLAudioElement | null = null;
    private victorySFX: HTMLAudioElement | null = null;

    private constructor() {
        const getUrl = (s: string) => new URL(s, window.location.origin).href;
        this.collisionSFX = new Audio(getUrl('/assets/sfx_collision.mp3'));
        this.victorySFX = new Audio(getUrl('/assets/sfx_victory.mp3'));
        this.drawSFX = new Audio(getUrl('/assets/sfx_draw.mp3'));
        if (this.drawSFX) {
            this.drawSFX.loop = true;
        }
    }

    public static getInstance(): AudioManager {
        if (!AudioManager.instance) {
            AudioManager.instance = new AudioManager();
        }
        return AudioManager.instance;
    }

    public static async resume() {
        const instance = AudioManager.getInstance();
        if (instance.bgm) {
            instance.bgm.play().catch(() => { });
        }
    }

    public playBGM(src: string) {
        if (this.bgm && this.bgm.src.includes(src)) return; // Already playing correctly

        if (this.bgm) {
            this.bgm.pause();
            this.bgm = null;
        }

        if (!src) return;

        const audioUrl = new URL(src, window.location.origin).href;
        this.bgm = new Audio(audioUrl);
        this.bgm.loop = true;
        this.bgm.volume = 0.4;
        this.bgm.play().catch(() => {
            const resume = () => {
                this.bgm?.play();
                document.removeEventListener('click', resume);
            };
            document.addEventListener('click', resume);
        });
    }

    public playClassicBGM() {
        // Line mode BGM (using a distinct one if possible, otherwise random)
        this.playBGM('/assets/bgm_light.mp3');
    }

    public playJigsawBGM() {
        // Lively and light
        this.playBGM('/assets/bgm_light1.mp3');
    }

    public playMatch3BGM() {
        // Light and happy
        this.playBGM('/assets/bgm_light.mp3');
    }

    public stopBGM() {
        if (this.bgm) {
            this.bgm.pause();
            this.bgm = null;
        }
    }

    public startDrawSFX() {
        if (this.drawSFX && this.drawSFX.paused) {
            this.drawSFX.currentTime = 0;
            this.drawSFX.play().catch(e => console.log('SFX play blocked:', e));
        }
    }

    public stopDrawSFX() {
        if (this.drawSFX && !this.drawSFX.paused) {
            this.drawSFX.pause();
        }
    }

    public playCollisionSFX() {
        if (this.collisionSFX) {
            this.collisionSFX.currentTime = 0;
            this.collisionSFX.play().catch(e => console.log('SFX play blocked:', e));
        }
        this.triggerHaptic();
    }

    public playVictorySFX() {
        if (this.victorySFX) {
            this.victorySFX.currentTime = 0;
            this.victorySFX.play().catch(() => { });
        }
        // Play the female "Wow" voice (if it was a separate file, we'd call it here)
        // Since the user says it's "missing", I'll try to find if there's a wow.mp3
        // For now, assume sfx_victory might have it or we need to add a call
        this.playWowVoice();
    }

    public playWowVoice() {
        const getUrl = (s: string) => new URL(s, window.location.origin).href;
        // v1.4.2+: 尝试播放 sfx_wow.mp3，如果不存在则使用 sfx_victory.mp3
        const wow = new Audio(getUrl('/assets/sfx_wow.mp3'));
        wow.volume = 0.8;
        wow.play().catch(() => {
            // Fallback to victory SFX if wow not found
            const victory = new Audio(getUrl('/assets/sfx_victory.mp3'));
            victory.volume = 0.8;
            victory.play().catch(() => {});
        });
    }

    public async triggerHaptic() {
        try {
            await Haptics.impact({ style: ImpactStyle.Heavy });
        } catch (e) {
            // Fallback for non-native environments
            if ('vibrate' in navigator) {
                navigator.vibrate(100);
            }
        }
    }

    public async triggerLightHaptic() {
        try {
            await Haptics.impact({ style: ImpactStyle.Light });
        } catch (e) {
            // Fallback
        }
    }

    public playMatchSFX() {
        if (this.drawSFX) {
            const clone = this.drawSFX.cloneNode() as HTMLAudioElement;
            clone.loop = false;
            clone.play().catch(() => { });
        }
        this.triggerLightHaptic();
    }

    public playMatchSuccessSFX() {
        const getUrl = (s: string) => new URL(s, window.location.origin).href;
        const bell = new Audio(getUrl('/assets/sfx_match_success.mp3'));
        bell.volume = 0.6;
        bell.play().catch(() => {
            // Fallback to standard match sfx if bell missing
            this.playMatchSFX();
        });
        this.triggerLightHaptic();
    }

    public playMatchFailSFX() {
        const getUrl = (s: string) => new URL(s, window.location.origin).href;
        const dud = new Audio(getUrl('/assets/sfx_match_fail.mp3'));
        dud.volume = 0.5;
        dud.play().catch(() => { });
        this.triggerHaptic();
    }

    /**
     * v1.5.0: Pinball Reveal 专属音效
     * 复用已有音效文件（无专属文件时降级处理）
     */
    // ─── Pinball SFX through Web Audio ───────────────────────────────
    // A new <audio> element per brick hit costs several ms each on iOS (one media player per sound);
    // with 30+ balls that is dozens per frame and the game drops to ~10 fps. Decoded buffers played
    // through one AudioContext are cheap, and each sound is rate-limited with a cap on overlapping voices.
    private actx: AudioContext | null = null;
    private sfxBuffers = new Map<string, AudioBuffer>();
    private sfxLoading = new Set<string>();
    private sfxLast = new Map<string, number>();
    private sfxVoices = 0;
    private static readonly SFX_MIN_GAP_MS = 60;
    private static readonly SFX_MAX_VOICES = 6;
    private lastHaptic = 0;

    private audioCtx(): AudioContext | null {
        if (this.actx) return this.actx;
        const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return null;
        try { this.actx = new Ctor(); } catch { return null; }
        // iOS starts the context suspended until a touch; resume on every touch (cheap when already running)
        const unlock = () => { if (this.actx && this.actx.state !== 'running') this.actx.resume().catch(() => {}); };
        ['touchend', 'pointerup', 'click'].forEach(ev => window.addEventListener(ev, unlock, { passive: true }));
        return this.actx;
    }

    private loadSfx(src: string) {
        if (this.sfxBuffers.has(src) || this.sfxLoading.has(src)) return;
        const ctx = this.audioCtx();
        if (!ctx) return;
        this.sfxLoading.add(src);
        fetch(new URL(src, window.location.origin).href)
            .then(r => r.arrayBuffer())
            .then(b => ctx.decodeAudioData(b))
            .then(buf => { this.sfxBuffers.set(src, buf); })
            .catch(() => {})
            .finally(() => this.sfxLoading.delete(src));
    }

    /** Decode the Pinball sounds ahead of time (called when a Pinball level starts). */
    public preloadPinballSFX() {
        ['/assets/sfx_collision.mp3', '/assets/sfx_wow.mp3', '/assets/sfx_match_success.mp3'].forEach(s => this.loadSfx(s));
    }

    private playSfx(src: string, vol: number) {
        const now = performance.now();
        const key = src + vol;
        if (now - (this.sfxLast.get(key) ?? -1e9) < AudioManager.SFX_MIN_GAP_MS) return;
        if (this.sfxVoices >= AudioManager.SFX_MAX_VOICES) return;
        const ctx = this.audioCtx();
        const buf = this.sfxBuffers.get(src);
        if (!ctx || !buf) { this.loadSfx(src); return; }
        if (ctx.state !== 'running') { ctx.resume().catch(() => {}); return; }
        this.sfxLast.set(key, now);
        const s = ctx.createBufferSource();
        const g = ctx.createGain();
        s.buffer = buf;
        g.gain.value = vol;
        s.connect(g).connect(ctx.destination);
        this.sfxVoices++;
        s.onended = () => { this.sfxVoices = Math.max(0, this.sfxVoices - 1); s.disconnect(); g.disconnect(); };
        s.start();
    }

    // ─── v1.2 synthesized pinball tones: every event has its own sound ───────
    private toneLast = new Map<string, number>();
    private toneVoices = 0;
    private noiseBuf: AudioBuffer | null = null;

    private noise(ctx: AudioContext): AudioBuffer {
        if (this.noiseBuf) return this.noiseBuf;
        const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
        const d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        this.noiseBuf = b;
        return b;
    }

    private osc(ctx: AudioContext, out: AudioNode, type: OscillatorType, f0: number, f1: number, t0: number, dur: number, vol: number) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f0, t0);
        if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(vol, t0 + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        o.connect(g).connect(out);
        o.start(t0); o.stop(t0 + dur + 0.02);
        return o;
    }

    private burst(ctx: AudioContext, out: AudioNode, freq: number, t0: number, dur: number, vol: number) {
        const n = ctx.createBufferSource();
        n.buffer = this.noise(ctx);
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t0);
        f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.2), t0 + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(vol, t0);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        n.connect(f).connect(g).connect(out);
        n.start(t0); n.stop(t0 + dur + 0.02);
        return n;
    }

    /**
     * ding  = ball bounces off the paddle (clear bell)
     * pop   = LV1 ball breaks a brick (light, random pitch)   tier 2 = lower, rounder pop
     * thud  = LV3 ball pierces bricks
     * boom  = LV4 / explosive brick (punchy boom)
     * split = ball splits (rising blip)      merge = balls merge (two-note chime, higher per tier)
     * lost  = ball falls out (falling tone)
     */
    public pinballTone(kind: 'ding' | 'pop' | 'thud' | 'boom' | 'split' | 'merge' | 'lost', tier = 1) {
        const gap: Record<string, number> = { ding: 70, pop: 45, thud: 60, boom: 110, split: 80, merge: 90, lost: 200 };
        const key = kind + (kind === 'pop' ? tier : '');
        const now = performance.now();
        if (now - (this.toneLast.get(key) ?? -1e9) < gap[kind]) return;
        if (this.toneVoices >= 8) return;
        const ctx = this.audioCtx();
        if (!ctx) return;
        if (ctx.state !== 'running') { ctx.resume().catch(() => {}); return; }
        this.toneLast.set(key, now);
        const t = ctx.currentTime + 0.002;
        const out = ctx.createGain();
        out.gain.value = 0.5;
        out.connect(ctx.destination);
        let last: AudioScheduledSourceNode;
        const j = 1 + (Math.random() - 0.5) * 0.12;
        switch (kind) {
            case 'ding':
                this.osc(ctx, out, 'sine', 1568 * j, 1568 * j, t, 0.35, 0.35);
                last = this.osc(ctx, out, 'sine', 3136 * j, 3136 * j, t, 0.18, 0.12);
                break;
            case 'pop':
                if (tier <= 1) last = this.osc(ctx, out, 'triangle', 1100 * j, 700 * j, t, 0.07, 0.3);
                else last = this.osc(ctx, out, 'triangle', 620 * j, 330 * j, t, 0.11, 0.38);
                break;
            case 'thud':
                this.osc(ctx, out, 'sine', 220 * j, 90, t, 0.16, 0.55);
                last = this.burst(ctx, out, 1800, t, 0.09, 0.25);
                break;
            case 'boom':
                this.osc(ctx, out, 'sine', 140, 45, t, 0.38, 0.8);
                last = this.burst(ctx, out, 2500, t, 0.32, 0.6);
                break;
            case 'split':
                last = this.osc(ctx, out, 'square', 520 * j, 1250 * j, t, 0.09, 0.12);
                break;
            case 'merge': {
                const base = [523, 659, 784, 1047][Math.min(3, Math.max(0, tier - 1))];
                this.osc(ctx, out, 'triangle', base, base, t, 0.18, 0.35);
                last = this.osc(ctx, out, 'triangle', base * 1.5, base * 1.5, t + 0.08, 0.28, 0.35);
                break;
            }
            case 'lost':
            default:
                last = this.osc(ctx, out, 'sawtooth', 420, 110, t, 0.35, 0.18);
                break;
        }
        this.toneVoices++;
        last.onended = () => { this.toneVoices = Math.max(0, this.toneVoices - 1); out.disconnect(); };
    }

    /** Haptics go over the native bridge; at most one every 90 ms. */
    public hapticThrottled(style: ImpactStyle) {
        const now = performance.now();
        if (now - this.lastHaptic < 90) return;
        this.lastHaptic = now;
        Haptics.impact({ style }).catch(() => {});
    }

    public playPinballSFX(type: 'paddle_hit' | 'brick_hit' | 'brick_crack' | 'explosion' | 'spirit_release' | 'spirit_hit' | 'bonus' | 'ball_lost' | 'win' | 'lose') {
        const play = (src: string, vol = 0.6) => this.playSfx(src, vol);

        switch (type) {
            case 'paddle_hit':
                play('/assets/sfx_collision.mp3', 0.4);
                break;
            case 'brick_hit':
                play('/assets/sfx_collision.mp3', 0.3);
                break;
            case 'brick_crack':
                play('/assets/sfx_collision.mp3', 0.5);
                break;
            case 'explosion':
                play('/assets/sfx_collision.mp3', 0.8);
                this.hapticThrottled(ImpactStyle.Heavy);
                break;
            case 'spirit_release':
                play('/assets/sfx_wow.mp3', 0.5);
                break;
            case 'spirit_hit':
                play('/assets/sfx_match_success.mp3', 0.6);
                break;
            case 'bonus':
                play('/assets/sfx_match_success.mp3', 0.7);
                break;
            case 'ball_lost':
                play('/assets/sfx_collision.mp3', 0.7);
                break;
            case 'win':
                this.playVictorySFX();
                break;
            case 'lose':
                play('/assets/sfx_collision.mp3', 0.8);
                break;
        }
    }

    public playPinballBGM() {
        // Pinball 使用相同的轻音乐背景，后续可替换为专属轨道
        this.playBGM('/assets/bgm_light1.mp3');
    }
}

export const audioManager = AudioManager.getInstance();
