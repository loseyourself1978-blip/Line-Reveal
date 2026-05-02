import { Haptics, ImpactStyle } from '@capacitor/haptics';

// ─── 音频池（v1.8.0：解决 iOS 卡顿）─────────────────────────────────
// 原方案：每次 playPinballSFX 都 new Audio(url).play() → 每帧 60+ 次 Audio 对象创建
// 新方案：预创建多个 HTMLAudioElement 实例（池），复用已结束的实例
// v1.9.0 优化：减少 POOL_SIZE 降低内存占用，优化播放逻辑

const POOL_SIZE = 3;  // v1.9.0: 减少到3个以降低内存占用

class AudioPool {
    private pool: HTMLAudioElement[];
    private idx = 0;

    constructor(src: string, volume = 0.6, poolSize = POOL_SIZE) {
        this.pool = [];
        const url = new URL(src, window.location.origin).href;
        for (let i = 0; i < poolSize; i++) {
            const a = new Audio(url);
            a.volume = volume;
            a.preload = 'auto';
            this.pool.push(a);
        }
    }

    play() {
        // 优先找已播完（ended）或未开始的实例
        for (let i = 0; i < this.pool.length; i++) {
            const a = this.pool[i];
            if (a.ended || a.paused) {
                a.currentTime = 0;
                a.play().catch(() => {});
                return;
            }
        }
        // 全都在播：轮转最旧的实例
        const a = this.pool[this.idx % this.pool.length];
        this.idx++;
        a.currentTime = 0;
        a.play().catch(() => {});
    }
}

export class AudioManager {
    private static instance: AudioManager;
    private bgm: HTMLAudioElement | null = null;
    private drawSFX: HTMLAudioElement | null = null;
    private collisionSFX: HTMLAudioElement | null = null;
    private victorySFX: HTMLAudioElement | null = null;

    // v1.8.0: Pinball 音效池（预创建，避免每帧 new Audio）
    private sfxPools: Record<string, AudioPool> | null = null;
    private sfxPoolsInitialized = false;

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

    /**
     * v1.8.0: 懒初始化 Pinball 音效池
     * 延迟创建（首次调用时），避免启动时阻塞
     */
    private _ensureSfxPools() {
        if (this.sfxPoolsInitialized) return;
        this.sfxPoolsInitialized = true;
        this.sfxPools = {
            collision_light: new AudioPool('/assets/sfx_collision.mp3', 0.3, 6),
            collision_mid:   new AudioPool('/assets/sfx_collision.mp3', 0.5, 4),
            collision_hard:  new AudioPool('/assets/sfx_collision.mp3', 0.7, 2),
            match_success:   new AudioPool('/assets/sfx_match_success.mp3', 0.6, 3),
            wow:             new AudioPool('/assets/sfx_wow.mp3', 0.5, 2),
        };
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
        this.playBGM('/assets/bgm_light.mp3');
    }

    public playJigsawBGM() {
        this.playBGM('/assets/bgm_light1.mp3');
    }

    public playMatch3BGM() {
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
        this.playWowVoice();
    }

    public playWowVoice() {
        // v1.9.0 修复：使用 AudioPool 而非每次 new Audio()
        this._ensureSfxPools();
        this.sfxPools!.wow.play();
    }

    public async triggerHaptic() {
        try {
            await Haptics.impact({ style: ImpactStyle.Heavy });
        } catch (e) {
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
     * v1.8.0: Pinball 音效 — 使用音频池，避免每帧 new Audio()
     * 关键优化：brick_hit 是高频事件（每帧可能多次），必须用池化方案
     */
    public playPinballSFX(type: 'paddle_hit' | 'brick_hit' | 'brick_crack' | 'explosion' | 'spirit_release' | 'spirit_hit' | 'bonus' | 'ball_lost' | 'win' | 'lose') {
        this._ensureSfxPools();
        const pools = this.sfxPools!;

        switch (type) {
            case 'paddle_hit':
                pools.collision_light.play();
                break;
            case 'brick_hit':
                pools.collision_light.play();
                break;
            case 'brick_crack':
                pools.collision_mid.play();
                break;
            case 'explosion':
                pools.collision_hard.play();
                break;
            case 'spirit_release':
                pools.wow.play();
                break;
            case 'spirit_hit':
                pools.match_success.play();
                break;
            case 'bonus':
                pools.match_success.play();
                break;
            case 'ball_lost':
                pools.collision_hard.play();
                break;
            case 'win':
                this.playVictorySFX();
                break;
            case 'lose':
                pools.collision_hard.play();
                break;
        }
    }

    public playPinballBGM() {
        this.playBGM('/assets/bgm_light1.mp3');
    }
}

export const audioManager = AudioManager.getInstance();
