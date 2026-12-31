interface SimulatedInterstitialProps {
  open: boolean;
  onClose: () => void;
}

/**
 * 개발 모드(?adSim=loaded)에서만 전면 광고 노출 타이밍과 쿨다운을 눈으로 확인하기 위한 화면입니다.
 * 출시 빌드에서는 절대 표시되지 않습니다.
 */
export function SimulatedInterstitial({ open, onClose }: SimulatedInterstitialProps) {
  if (!import.meta.env.DEV || !open) return null;

  return (
    <div
      className="interstitial-sim-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="시험용 전면 광고"
      data-testid="interstitial-sim-modal"
    >
      <div className="interstitial-sim-card">
        <span className="ad-badge" style={{ alignSelf: 'center' }}>
          Ad
        </span>
        <h2 className="interstitial-sim-title">토스 시험용 전면 광고 자리</h2>
        <p className="interstitial-sim-desc">
          자세히 보기를 다 보고 비교 결과로 돌아올 때만, 30분에 한 번까지 나와요.
          실제 출시 뒤에는 토스가 주는 전면 광고가 표시돼요.
        </p>
        <button type="button" className="primary-btn" onClick={onClose}>
          광고 닫고 계속 보기
        </button>
      </div>
    </div>
  );
}
