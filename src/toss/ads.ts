import { Ads, Environment, type AttachBannerResult } from '@apps-in-toss/web-framework';
import { APP_IDENTITY } from '../config/identity';
import { readDevOverrides } from '../config/devOverrides';

export type BannerPlacement = 'home_bottom' | 'compare_mid' | 'detail_bottom';

type InitStatus = 'idle' | 'initializing' | 'ready' | 'failed';

let bannerInitStatus: InitStatus = 'idle';
const initListeners = new Set<(status: InitStatus) => void>();
const restrictedBannerPlacements = new Set<BannerPlacement>();

function notifyInitListeners(): void {
  for (const listener of initListeners) {
    listener(bannerInitStatus);
  }
}

export function isAdsEnabledForRuntime(): boolean {
  const dev = readDevOverrides();
  if (dev.adSim === 'off') return false;
  if (dev.adSim === 'loaded' || dev.adSim === 'nofill') return true;
  return APP_IDENTITY.ads.enabled;
}

export function getBannerUnitId(placement: BannerPlacement): string {
  switch (placement) {
    case 'home_bottom':
      return APP_IDENTITY.ads.unitIds.bannerHome;
    case 'compare_mid':
      return APP_IDENTITY.ads.unitIds.bannerCompare;
    case 'detail_bottom':
      return APP_IDENTITY.ads.unitIds.bannerDetail;
  }
}

export function isBannerPlacementRestricted(placement: BannerPlacement): boolean {
  return restrictedBannerPlacements.has(placement);
}

export function markBannerPlacementRestricted(placement: BannerPlacement): void {
  restrictedBannerPlacements.add(placement);
}

export function isBannerSdkSupported(): boolean {
  try {
    if (!Ads.initializeBanner.isSupported() || !Ads.attachBanner.isSupported()) {
      return false;
    }
    return Environment.isMinVersionSupported({
      android: '5.241.0',
      ios: '5.241.0',
    });
  } catch {
    return false;
  }
}

export function getBannerInitStatus(): InitStatus {
  return bannerInitStatus;
}

export function subscribeBannerInitStatus(listener: (status: InitStatus) => void): () => void {
  initListeners.add(listener);
  return () => {
    initListeners.delete(listener);
  };
}

/**
 * 앱을 켤 때 광고 스위치가 켜져 있을 때만 딱 한 번 초기화합니다.
 */
export function initializeBannerAdsOnce(): void {
  if (!APP_IDENTITY.ads.enabled) return;
  if (bannerInitStatus !== 'idle') return;
  if (!isBannerSdkSupported()) {
    bannerInitStatus = 'failed';
    notifyInitListeners();
    return;
  }

  bannerInitStatus = 'initializing';
  notifyInitListeners();

  try {
    Ads.initializeBanner({
      callbacks: {
        onInitialized: () => {
          bannerInitStatus = 'ready';
          notifyInitListeners();
        },
        onInitializationFailed: () => {
          bannerInitStatus = 'failed';
          notifyInitListeners();
        },
      },
    });
  } catch {
    bannerInitStatus = 'failed';
    notifyInitListeners();
  }
}

export function attachBannerSafely(
  placement: BannerPlacement,
  element: HTMLElement,
  callbacks: {
    onRendered?: () => void;
    onHide: () => void;
  },
): AttachBannerResult | null {
  const adGroupId = getBannerUnitId(placement);
  if (!adGroupId || bannerInitStatus !== 'ready' || restrictedBannerPlacements.has(placement)) {
    callbacks.onHide();
    return null;
  }

  try {
    return Ads.attachBanner(adGroupId, element, {
      theme: 'light',
      tone: 'grey',
      variant: 'card',
      callbacks: {
        onAdRendered: () => {
          callbacks.onRendered?.();
        },
        onNoFill: () => {
          callbacks.onHide();
        },
        onAdFailedToRender: (payload) => {
          if (payload?.error?.code === 1005) {
            markBannerPlacementRestricted(placement);
          }
          callbacks.onHide();
        },
      },
    });
  } catch {
    callbacks.onHide();
    return null;
  }
}

export function destroyAllBannerAdsSafely(): void {
  try {
    if (Ads.destroyAllBanners.isSupported()) {
      Ads.destroyAllBanners();
    }
  } catch {
    // 무시
  }
}
