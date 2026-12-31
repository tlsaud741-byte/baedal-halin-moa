interface LoadingViewProps {
  label?: string;
}

export function LoadingView({ label = '오늘의 할인 정보를 불러오는 중이에요' }: LoadingViewProps) {
  return (
    <section className="page-stack" aria-live="polite" data-testid="state-loading">
      <div className="skeleton-card">
        <div className="skeleton-line is-short" />
        <div className="skeleton-line is-tall" />
        <div className="skeleton-line" />
      </div>
      <div className="skeleton-card">
        <div className="skeleton-line is-short" />
        <div className="skeleton-line" />
        <div className="skeleton-line" />
      </div>
      <p className="external-note">{label}</p>
    </section>
  );
}

interface OfflineViewProps {
  onRetry: () => void;
  onUseLocal: () => void;
}

export function OfflineView({ onRetry, onUseLocal }: OfflineViewProps) {
  return (
    <section className="state-card" data-testid="state-offline">
      <h2 className="state-title">인터넷 연결이 끊어졌어요</h2>
      <p className="state-desc">
        연결을 확인한 뒤 다시 불러와 주세요. 앱 안에 저장해 둔 기본 정보로 먼저 볼 수도 있어요.
      </p>
      <div className="state-actions">
        <button type="button" className="primary-btn" onClick={onRetry}>
          다시 불러오기
        </button>
        <button type="button" className="secondary-btn" onClick={onUseLocal}>
          저장된 정보로 먼저 보기
        </button>
      </div>
    </section>
  );
}

interface EmptyViewProps {
  onRetry: () => void;
}

export function EmptyView({ onRetry }: EmptyViewProps) {
  return (
    <section className="state-card" data-testid="state-empty">
      <h2 className="state-title">비교할 할인 정보가 아직 없어요</h2>
      <p className="state-desc">
        브랜드 공식 할인 정보를 확인하고 있어요. 잠시 뒤 다시 확인해 주세요.
      </p>
      <div className="state-actions">
        <button type="button" className="primary-btn" onClick={onRetry}>
          다시 확인하기
        </button>
      </div>
    </section>
  );
}
