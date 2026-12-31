import { Ads, Environment } from '@apps-in-toss/web-framework';
import { APP_IDENTITY } from '../config/identity';
import { readDevOverrides } from '../config/devOverrides';
import { loadLastInterstitialAt, saveLastInterstitialAt } from './storage';
import { isAdsEnabledForRuntime } from './ads';

let isLoaded = false;
let isLoading = false;
let isRestricted = false;
let unregisterLoad: (() => void) | null = null;
let cachedLastShownAt = 0;
let lastShownLoaded = false;

export function isInterstitialCooldownPassed(
  lastShownAtMs: number,
  nowMs: number,
  cooldownMinutes: number,
): boolean {
  if (!Number.isFinite(cooldownMinutes) || cooldownMinutes <= 0) return true;
  if (!lastShownAtMs || lastShownAtMs <= 0) return true;
  return nowMs - lastShownAtMs >= cooldownMinutes * 60 * 1000;
}

export async function hydrateInterstitialState(): Promise<void> {
  if (lastShownLoaded) return;
  cachedLastShownAt = await loadLastInterstitialAt();
  lastShownLoaded = true;
}

function isFullScreenSdkSupported(): boolean {
  try {
    if (!Ads.loadFullScreenAd.isSupported() || !Ads.showFullScreenAd.isSupported()) {
      return false;
    }
    return Environment.isMinVersionSupported({
      android: '5.227.0',
      ios: '5.227.0',
    });
  } catch {
    return false;
  }
}

/**
 * 브랜드 자세히 보기 화면에 들어왔을 때 미리 불러둡니다.
 * 토스 공식 안내(load -> show)와 Android 5.266 동시 로드 주의사항을 지킵니다.
 */
export function preloadDetailReturnInterstitial(): void {
  if (!isAdsEnabledForRuntime() || isRestricted) return;

  const dev = readDevOverrides();
  if (dev.adSim === 'loaded') {
    isLoaded = true;
    isLoading = false;
    return;
  }
  if (dev.adSim === 'nofill' || dev.adSim === 'off') {
    isLoaded = false;
    isLoading = false;
    return;
  }

  const adGroupId = APP_IDENTITY.ads.unitIds.interstitialDetailReturn;
  if (!adGroupId || !APP_IDENTITY.ads.enabled) return;
  if (isLoaded || isLoading || !isFullScreenSdkSupported()) return;

  isLoading = true;
  try {
    unregisterLoad = Ads.loadFullScreenAd({
      options: { adGroupId },
      onEvent: (event) => {
        if (event.type === 'loaded') {
          isLoaded = true;
          isLoading = false;
        }
      },
      onError: (error) => {
        isLoaded = false;
        isLoading = false;
        const code = (error as { code?: number })?.code;
        if (code === 1005) {
          isRestricted = true;
        }
      },
    });
  } catch {
    isLoaded = false;
    isLoading = false;
  }
}

export function disposeInterstitialLoader(): void {
  if (unregisterLoad) {
    try {
      unregisterLoad();
    } catch {
      // 무시
    }
    unregisterLoad = null;
  }
}

/**
 * 브랜드 자세히 보기를 다 보고 비교 결과로 돌아온 뒤(비차단) 호출합니다.
 * 뒤로가기 자체를 막거나 늦추지 않으며, 30분 쿨다운을 통과하고 이미 준비된 경우에만 표시합니다.
 */
export async function maybeShowInterstitialAfterDetailReturn(
  onSimulatedShow?: (onClose: () => void) => void,
): Promise<boolean> {
  if (!isAdsEnabledForRuntime() || isRestricted) return false;

  await hydrateInterstitialState();
  const now = Date.now();
  const cooldownMinutes = APP_IDENTITY.ads.interstitialCooldownMinutes;
  if (!isInterstitialCooldownPassed(cachedLastShownAt, now, cooldownMinutes)) {
    return false;
  }

  const dev = readDevOverrides();
  if (dev.adSim === 'loaded' && isLoaded) {
    isLoaded = false;
    cachedLastShownAt = now;
    await saveLastInterstitialAt(now);
    onSimulatedShow?.(() => {
      // 시뮬레이션 닫기 완료
    });
    return true;
  }
  if (dev.adSim === 'nofill' || dev.adSim === 'off') {
    return false;
  }

  const adGroupId = APP_IDENTITY.ads.unitIds.interstitialDetailReturn;
  if (!adGroupId || !APP_IDENTITY.ads.enabled || !isLoaded || !isFullScreenSdkSupported()) {
    return false;
  }

  isLoaded = false;
  try {
    Ads.showFullScreenAd({
      options: { adGroupId },
      onEvent: (event) => {
        if (event.type === 'show' || event.type === 'impression') {
          cachedLastShownAt = Date.now();
          void saveLastInterstitialAt(cachedLastShownAt);
        }
      },
      onError: (error) => {
        const code = (error as { code?: number })?.code;
        if (code === 1005) {
          isRestricted = true;
        }
      },
    });
    cachedLastShownAt = now;
    await saveLastInterstitialAt(now);
    return true;
  } catch {
    return false;
  }
}
