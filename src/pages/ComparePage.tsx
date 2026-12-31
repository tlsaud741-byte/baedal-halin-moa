import { BannerAdSlot } from '../components/BannerAdSlot';
import {
  formatDiscountRate,
  formatWon,
  partitionRankedBrands,
  type EvaluatedBrand,
} from '../domain/pricing';
import {
  getCarrierLabel,
  getOrderMethodLabel,
  type Carrier,
  type Category,
  type OrderMethod,
} from '../types/catalog';

interface ComparePageProps {
  category: Category;
  orderMethod: OrderMethod;
  carrier: Carrier | null;
  dateStr: string;
  basisNotice: string;
  storeNotice: string;
  onChangeOrderMethod: (method: OrderMethod) => void;
  onOpenCarrierSheet: () => void;
  onSelectBrand: (brandId: string) => void;
  onRefresh: () => void;
}

function renderBrandBadges(item: EvaluatedBrand, isWinner = false) {
  const memberLabel = item.bestPromotion?.membershipRequiredLabel;
  return (
    <div className="inline-badge-row">
      {memberLabel && (
        <span
          className="member-req-badge"
          data-testid={isWinner ? 'winner-member-req' : `member-req-${item.brand.id}`}
        >
          {memberLabel}
        </span>
      )}
      {item.brand.servingSize && (
        <span
          className={`serving-badge${item.brand.servingGroup === 'share' ? ' is-share' : ''}`}
          data-testid={`serving-badge-${item.brand.id}`}
        >
          {item.brand.servingSize}
        </span>
      )}
      {item.brand.priceSourceType === 'reference' && (
        <span className="ref-price-badge" data-testid={`ref-badge-${item.brand.id}`}>
          참고 가격
        </span>
      )}
      {item.hasStaleBestPromotion && (
        <span className="stale-badge" data-testid="stale-badge">
          확인한 지 오래됐어요
        </span>
      )}
      {item.conditionalPromotions.length > 0 && (
        <span className="conditional-hint-badge">조건이 맞으면 더 받을 수 있어요</span>
      )}
    </div>
  );
}

export function ComparePage({
  category,
  orderMethod,
  carrier,
  dateStr,
  basisNotice,
  storeNotice,
  onChangeOrderMethod,
  onOpenCarrierSheet,
  onSelectBrand,
  onRefresh,
}: ComparePageProps) {
  const { discounted, unranked } = partitionRankedBrands(category.brands, {
    orderMethod,
    carrier,
    dateStr,
  });
  const winner = discounted[0] ?? null;
  const otherDiscounted = discounted.slice(1);

  const soloUnranked =
    category.id === 'tteokbokki'
      ? unranked.filter((item) => item.brand.servingGroup !== 'share')
      : [];
  const shareUnranked =
    category.id === 'tteokbokki'
      ? unranked.filter((item) => item.brand.servingGroup === 'share')
      : [];

  const renderUnrankedRow = (item: EvaluatedBrand) => {
    const isRef = item.brand.priceSourceType === 'reference';
    return (
      <button
        key={item.brand.id}
        type="button"
        className="brand-row is-unranked"
        data-testid={`brand-row-${item.brand.id}`}
        onClick={() => onSelectBrand(item.brand.id)}
      >
        <div className="brand-row-left">
          <div className="brand-row-info">
            <span className="brand-row-name">{item.brand.name}</span>
            <div className="menu-with-serving">
              <span className="brand-row-menu">{item.brand.standardMenu}</span>
              {item.brand.servingSize && (
                <span
                  className={`serving-badge${item.brand.servingGroup === 'share' ? ' is-share' : ''}`}
                  data-testid={`serving-badge-${item.brand.id}`}
                >
                  {item.brand.servingSize}
                </span>
              )}
            </div>
            <div className="inline-badge-row">
              {isRef && (
                <span className="ref-price-badge" data-testid={`ref-badge-${item.brand.id}`}>
                  참고 가격
                </span>
              )}
              {item.conditionalPromotions.length > 0 && (
                <span className="conditional-hint-badge">조건이 맞으면 더 받을 수 있어요</span>
              )}
            </div>
            <span className="brand-row-reason">{item.reasonLine}</span>
          </div>
        </div>
        <div className="brand-row-right">
          {item.isPriceUnavailable ? (
            <span
              className="brand-row-unavailable"
              data-testid={`price-unavailable-${item.brand.id}`}
            >
              {item.priceUnavailableText}
            </span>
          ) : (
            <>
              <span className="brand-row-price-label">정가</span>
              <span className="brand-row-price">{formatWon(item.brand.basePrice)}</span>
            </>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="page-stack" data-testid="page-compare">
      <div className="filter-toolbar">
        <div className="segmented-control" role="tablist" aria-label="주문 방법 선택">
          <button
            type="button"
            role="tab"
            aria-selected={orderMethod === 'delivery'}
            className={`segmented-btn${orderMethod === 'delivery' ? ' is-active' : ''}`}
            data-testid="compare-toggle-delivery"
            onClick={() => onChangeOrderMethod('delivery')}
          >
            배달
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={orderMethod === 'pickup'}
            className={`segmented-btn${orderMethod === 'pickup' ? ' is-active' : ''}`}
            data-testid="compare-toggle-pickup"
            onClick={() => onChangeOrderMethod('pickup')}
          >
            포장
          </button>
        </div>

        <div className="toolbar-meta-row">
          <button
            type="button"
            className={`carrier-chip-btn${carrier ? ' has-carrier' : ''}`}
            data-testid="compare-carrier-btn"
            onClick={onOpenCarrierSheet}
          >
            통신사: {getCarrierLabel(carrier)}
          </button>
          <button type="button" className="subtle-btn" onClick={onRefresh}>
            새로 보기
          </button>
        </div>
        <div className="toolbar-date-line">
          {dateStr} · {category.label}({category.standardMenuLabel}) ·{' '}
          {getOrderMethodLabel(orderMethod)} 기준
        </div>
      </div>

      {winner && winner.finalPrice !== null ? (
        <section className="winner-card" data-testid="winner-card">
          <span className="winner-badge">오늘 제일 많이 깎아 주는 곳 · 1위</span>
          <h1 className="winner-brand" data-testid="winner-brand">
            {winner.brand.name}
          </h1>
          <div className="menu-with-serving is-hero">
            <span className="winner-menu">{winner.brand.standardMenu}</span>
            {winner.brand.servingSize && (
              <span
                className={`serving-badge is-large${winner.brand.servingGroup === 'share' ? ' is-share' : ''}`}
                data-testid={`serving-badge-${winner.brand.id}`}
              >
                {winner.brand.servingSize}
              </span>
            )}
          </div>

          <div className="winner-discount-row">
            <span className="winner-discount-hero" data-testid="winner-discount">
              {formatWon(winner.discountAmount)} 할인
            </span>
            <span className="winner-rate-pill" data-testid="winner-rate">
              {formatDiscountRate(winner.discountRate)}
            </span>
          </div>

          <div className="winner-final-sub">
            <span>할인 뒤</span>
            <span className="price-strike">{formatWon(winner.brand.basePrice)}</span>
            <span className="winner-final-arrow">→</span>
            <strong className="winner-final-price" data-testid="winner-price">
              {formatWon(winner.finalPrice)}
            </strong>
          </div>

          {renderBrandBadges(
            {
              ...winner,
              brand: { ...winner.brand, servingSize: undefined },
            },
            true,
          )}

          <p className="winner-reason" data-testid="winner-reason">
            {winner.reasonLine}
          </p>

          <button
            type="button"
            className="primary-btn"
            data-testid="winner-detail-btn"
            onClick={() => onSelectBrand(winner.brand.id)}
          >
            할인 조건 자세히 보기
          </button>
        </section>
      ) : (
        <section className="no-discount-card" data-testid="no-discount-card">
          <h1 className="no-discount-title">오늘 확인된 할인이 없어요</h1>
          <p className="no-discount-desc">
            선택한 조건에서 등급 상관없이 받는 확정 공식 할인이 없어요.
            <br />
            아래에서 브랜드별 정가와 조건부 혜택을 확인해 보세요.
          </p>
        </section>
      )}

      {/* 1등 답(또는 할인 없음 안내)과 목록 사이 배너 자리 */}
      <BannerAdSlot placement="compare_mid" />

      {otherDiscounted.length > 0 && (
        <section className="list-section" aria-label="할인되는 다른 브랜드">
          <h2 className="section-heading">
            할인되는 다른 브랜드 ({otherDiscounted.length}곳)
          </h2>
          <div className="brand-list" data-testid="discounted-list">
            {otherDiscounted.map((item, idx) => {
              const rank = idx + 2;
              return (
                <button
                  key={item.brand.id}
                  type="button"
                  className="brand-row"
                  data-testid={`brand-row-${item.brand.id}`}
                  onClick={() => onSelectBrand(item.brand.id)}
                >
                  <div className="brand-row-left">
                    <span className="rank-num">{rank}</span>
                    <div className="brand-row-info">
                      <span className="brand-row-name">{item.brand.name}</span>
                      <div className="menu-with-serving">
                        <span className="brand-row-menu">{item.brand.standardMenu}</span>
                        {item.brand.servingSize && (
                          <span
                            className={`serving-badge${item.brand.servingGroup === 'share' ? ' is-share' : ''}`}
                            data-testid={`serving-badge-${item.brand.id}`}
                          >
                            {item.brand.servingSize}
                          </span>
                        )}
                      </div>
                      {renderBrandBadges({
                        ...item,
                        brand: { ...item.brand, servingSize: undefined },
                      })}
                      <span className="brand-row-reason is-discounted">{item.reasonLine}</span>
                    </div>
                  </div>
                  <div className="brand-row-right">
                    <span className="brand-row-discount">
                      -{formatWon(item.discountAmount)}
                    </span>
                    <span className="rate-pill is-compact">
                      {formatDiscountRate(item.discountRate)}
                    </span>
                    {item.finalPrice !== null && (
                      <span className="brand-row-final-sub">{formatWon(item.finalPrice)}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {unranked.length > 0 && (
        <section
          className="list-section"
          aria-label="확인된 할인 없음"
          data-testid="unranked-section"
        >
          <h2 className="section-heading">확인된 할인 없음 ({unranked.length}곳)</h2>

          {category.id === 'tteokbokki' ? (
            <div className="serving-groups">
              {soloUnranked.length > 0 && (
                <div className="serving-group-block" data-testid="serving-group-solo">
                  <h3 className="serving-group-heading">
                    1인 ~ 1~2인분 (소용량 · {soloUnranked.length}곳)
                  </h3>
                  <div className="brand-list">{soloUnranked.map(renderUnrankedRow)}</div>
                </div>
              )}
              {shareUnranked.length > 0 && (
                <div className="serving-group-block" data-testid="serving-group-share">
                  <h3 className="serving-group-heading">
                    2~3인 ~ 3~4인분 (대용량 · {shareUnranked.length}곳)
                  </h3>
                  <div className="brand-list">{shareUnranked.map(renderUnrankedRow)}</div>
                </div>
              )}
            </div>
          ) : (
            <div className="brand-list" data-testid="brand-list">
              {unranked.map(renderUnrankedRow)}
            </div>
          )}
        </section>
      )}

      <div className="notice-box">
        <strong>비교 기준 안내</strong>
        <div>{basisNotice}</div>
        {category.id === 'tteokbokki' && (
          <div>
            떡볶이는 1인분(소용량)과 2~4인분(대용량) 가격을 섞어 비교하지 않도록 따로 나눴어요.
            메뉴 이름 옆 인분 표기를 꼭 확인해 주세요.
          </div>
        )}
        <div>{storeNotice}</div>
      </div>
    </div>
  );
}
