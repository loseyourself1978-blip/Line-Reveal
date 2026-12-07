/**
 * v1.2 变现：StoreKit 内购（@capgo/native-purchases）+ AdMob 广告（@capacitor-community/admob）
 *
 * 商品（在 App Store Connect 创建，ID 必须一致）：
 * - VIP 图鉴通行证  $4.99 非消耗：去广告 + 图鉴全部可看 + 送 10 次加命重试
 * - 去广告          $2.99 非消耗：去插屏广告
 * - 生命包          $0.99 消耗型：10 次「加命重试」
 *
 * 广告：
 * - 激励视频：失败后「看广告 +3 命重试」
 * - 插屏：每通关 2 次弹一次，前 3 次通关不弹；VIP / 去广告用户不弹
 *
 * 浏览器里（开发、录视频）所有原生调用都安全失败，不影响游戏。
 */
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { NativePurchases, PURCHASE_TYPE } from '@capgo/native-purchases';
import { AdMob, AdmobConsentStatus } from '@capacitor-community/admob';

export const PRODUCT_VIP = 'com.linereveal.game.vip';
export const PRODUCT_NO_ADS = 'com.linereveal.game.noads';
export const PRODUCT_LIVES = 'com.linereveal.game.lives10';

/** AdMob 正式广告位（hj 2026-12-07 创建）；App ID ca-app-pub-9469890002230148~6075852473 写在 Info.plist */
const AD_UNIT_REWARDED = 'ca-app-pub-9469890002230148/2253415089';
const AD_UNIT_INTERSTITIAL = 'ca-app-pub-9469890002230148/5365121597';
// Test builds for hj's phone: VITE_ADS_TEST=1 npx vite build  → Google test ads (never click real ads on own device)
const ADS_ARE_TEST = import.meta.env.VITE_ADS_TEST === '1';

const KEY = 'line_reveal_shop_v1';

export interface ShopState {
    vip: boolean;
    noAds: boolean;
    reviveTokens: number;   // 生命包余额
    winsSinceAd: number;
    totalWins: number;
    prices: Record<string, string>;
}

let state: ShopState = { vip: false, noAds: false, reviveTokens: 0, winsSinceAd: 0, totalWins: 0, prices: {} };
const listeners = new Set<(s: ShopState) => void>();

function emit() {
    listeners.forEach(l => l(state));
    const { prices: _p, ...persist } = state;
    void _p;
    Preferences.set({ key: KEY, value: JSON.stringify(persist) }).catch(() => {});
}

export function subscribeShop(fn: (s: ShopState) => void): () => void {
    listeners.add(fn);
    fn(state);
    return () => { listeners.delete(fn); };
}

export function getShop(): ShopState { return state; }

const isNative = () => Capacitor.isNativePlatform();

export async function initMonetization() {
    try {
        const { value } = await Preferences.get({ key: KEY });
        if (value) state = { ...state, ...JSON.parse(value) };
    } catch { /* ignore */ }
    emit();
    if (!isNative()) return;

    try {
        const { products } = await NativePurchases.getProducts({
            productIdentifiers: [PRODUCT_VIP, PRODUCT_NO_ADS, PRODUCT_LIVES],
            productType: PURCHASE_TYPE.INAPP,
        });
        const prices: Record<string, string> = {};
        products.forEach(p => { if (p.identifier && p.priceString) prices[p.identifier] = p.priceString; });
        state = { ...state, prices };
        emit();
    } catch (e) { console.warn('[shop] getProducts failed', e); }

    await refreshEntitlements();

    try {
        // GDPR / UMP 同意表单（欧洲等地区需要；Google 要求在 ATT 之前）
        try {
            const info = await AdMob.requestConsentInfo();
            if (info.isConsentFormAvailable && info.status === AdmobConsentStatus.REQUIRED) await AdMob.showConsentForm();
        } catch (e) { console.warn('[ads] consent failed', e); }
        // ATT 授权弹窗（拒绝也照常出非个性化广告）
        try {
            const { status } = await AdMob.trackingAuthorizationStatus();
            if (status === 'notDetermined') await AdMob.requestTrackingAuthorization();
        } catch { /* iOS < 14 或非 iOS */ }
        await AdMob.initialize({ initializeForTesting: ADS_ARE_TEST });
        void preloadAds();
    } catch (e) { console.warn('[ads] init failed', e); }
}

/** 从 StoreKit 读已购非消耗商品（重装 / 换机后自动恢复） */
async function refreshEntitlements() {
    try {
        const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.INAPP });
        const ids = new Set(purchases.map(p => p.productIdentifier));
        state = { ...state, vip: state.vip || ids.has(PRODUCT_VIP), noAds: state.noAds || ids.has(PRODUCT_NO_ADS) };
        emit();
    } catch (e) { console.warn('[shop] getPurchases failed', e); }
}

export async function restorePurchases(): Promise<boolean> {
    if (!isNative()) return false;
    try {
        await NativePurchases.restorePurchases();
        await refreshEntitlements();
        return state.vip || state.noAds;
    } catch { return false; }
}

export async function buy(productId: string): Promise<boolean> {
    if (!isNative()) return false;
    try {
        const consumable = productId === PRODUCT_LIVES;
        await NativePurchases.purchaseProduct({
            productIdentifier: productId,
            productType: PURCHASE_TYPE.INAPP,
            quantity: 1,
            isConsumable: consumable,
        });
        if (productId === PRODUCT_VIP) state = { ...state, vip: true, reviveTokens: state.reviveTokens + 10 };
        else if (productId === PRODUCT_NO_ADS) state = { ...state, noAds: true };
        else if (productId === PRODUCT_LIVES) state = { ...state, reviveTokens: state.reviveTokens + 10 };
        emit();
        return true;
    } catch (e) {
        console.warn('[shop] purchase failed/cancelled', e);
        return false;
    }
}

export function consumeReviveToken(): boolean {
    if (state.reviveTokens <= 0) return false;
    state = { ...state, reviveTokens: state.reviveTokens - 1 };
    emit();
    return true;
}

export const adsRemoved = () => state.vip || state.noAds;

// ─── 广告 ────────────────────────────────────────────────

let rewardedReady = false;
let interstitialReady = false;

async function preloadAds() {
    if (!isNative()) return;
    if (!rewardedReady) {
        try { await AdMob.prepareRewardVideoAd({ adId: AD_UNIT_REWARDED, isTesting: ADS_ARE_TEST }); rewardedReady = true; }
        catch (e) { console.warn('[ads] rewarded load failed', e); }
    }
    if (!interstitialReady && !adsRemoved()) {
        try { await AdMob.prepareInterstitial({ adId: AD_UNIT_INTERSTITIAL, isTesting: ADS_ARE_TEST }); interstitialReady = true; }
        catch (e) { console.warn('[ads] interstitial load failed', e); }
    }
}

/** 看激励视频；看完返回 true */
export async function showRewarded(): Promise<boolean> {
    if (!isNative()) return false;
    try {
        if (!rewardedReady) await AdMob.prepareRewardVideoAd({ adId: AD_UNIT_REWARDED, isTesting: ADS_ARE_TEST });
        rewardedReady = false;
        const reward = await AdMob.showRewardVideoAd();
        void preloadAds();
        return !!reward;
    } catch (e) {
        console.warn('[ads] rewarded failed', e);
        void preloadAds();
        return false;
    }
}

/** 每次通关调用：按规则决定是否弹插屏 */
export async function onLevelWon() {
    state = { ...state, totalWins: state.totalWins + 1, winsSinceAd: state.winsSinceAd + 1 };
    emit();
    if (!isNative() || adsRemoved()) return;
    if (state.totalWins <= 3 || state.winsSinceAd < 2) return;
    try {
        if (!interstitialReady) return void preloadAds();
        interstitialReady = false;
        await AdMob.showInterstitial();
        state = { ...state, winsSinceAd: 0 };
        emit();
    } catch (e) { console.warn('[ads] interstitial failed', e); }
    void preloadAds();
}

export function priceOf(id: string, fallback: string): string {
    return state.prices[id] || fallback;
}
