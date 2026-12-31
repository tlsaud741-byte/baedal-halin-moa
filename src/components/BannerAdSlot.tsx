import { useEffect, useRef, useState } from 'react';
import { readDevOverrides } from '../config/devOverrides';
import {
  attachBannerSafely,
  getBannerInitStatus,
  isAdsEnabledForRuntime,
  isBannerPlacementRestricted,
  subscribeBannerInitStatus,
  type BannerPlacement,
} from '../toss/ads';

interface BannerAdSlotProps {
  placement: BannerPlacement;
}

/**
 * 토스 인앱 배너 광고 자리 컴포넌트
 * - 광고 스위치가 꺼져 있거나, 지원하지 않거나, 광고가 안 오면 빈칸 없이(0px) 접힙니다.
 * - 높이를 고정하지 않고 너비 100%로 두어 토스 배너가 비율에 맞게 그려지게 합니다.
 * - 임의로 새로고침하지 않으며, 화면을 떠날 때 배너를 정리합니다.
 */
export function BannerAdSlot({ placement }: BannerAdSlotProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(false);
  const [initStatus, setInitStatus] = useState(getBannerInitStatus);
  const dev = readDevOverrides();
  const adsEnabled = isAdsEnabledForRuntime();

  useEffect(() => {
    return subscribeBannerInitStatus(setInitStatus);
  }, []);

  useEffect(() => {
    if (!adsEnabled) return;
    if (dev.adSim === 'loaded' || dev.adSim === 'nofill') return;
    if (isBannerPlacementRestricted(placement)) {
      setHidden(true);
      return;
    }
    if (initStatus === 'failed') {
      setHidden(true);
      return;
    }
    if (initStatus !== 'ready' || !containerRef.current) return;

    const attached = attachBannerSafely(placement, containerRef.current, {
      onHide: () => setHidden(true),
    });

    return () => {
      try {
        attached?.destroy();
      } catch {
        // 정리 오류 무시
      }
    };
  }, [adsEnabled, dev.adSim, initStatus, placement]);

  // 광고가 꺼졌거나 안 왔을 때 빈칸 없이 접기
  if (!adsEnabled || hidden || dev.adSim === 'nofill' || dev.adSim === 'off') {
    return null;
  }

  const wrapperClass =
    placement === 'home_bottom'
      ? 'ad-slot-wrapper is-home-bottom'
      : placement === 'detail_bottom'
        ? 'ad-slot-wrapper is-detail-bottom'
        : 'ad-slot-wrapper';

  // 개발 모드 시험용 배너 미리보기 (출시 빌드에서는 import.meta.env.DEV가 false라 포함되지 않음)
  if (import.meta.env.DEV && dev.adSim === 'loaded') {
    return (
      <aside className={wrapperClass} aria-label="광고" data-testid={`banner-ad-${placement}`}>
        <div className="ad-sim-card">
          <div className="ad-sim-header">
            <span className="ad-badge">Ad</span>
            <span className="ad-sim-caption">토스 시험용 배너 자리 (화면 확인용)</span>
          </div>
          <div>
            <div className="ad-sim-body">실제 출시 뒤 토스 배너 광고가 나오는 자리예요</div>
            <div className="ad-sim-sub">자리가 비면 빈칸 없이 저절로 접혀요</div>
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside className={wrapperClass} aria-label="광고" data-testid={`banner-ad-${placement}`}>
      <div ref={containerRef} className="ad-slot-container" />
    </aside>
  );
}
