import { BannerAdSlot } from '../components/BannerAdSlot';
import { formatDiscountRate, formatWon, partitionRankedBrands } from '../domain/pricing';
import {
  getCarrierLabel,
  type Carrier,
  type Category,
  type CategoryId,
  type OrderMethod,
} from '../types/catalog';

interface HomePageProps {
  openCategories: Category[];
  orderMethod: OrderMethod;
  carrier: Carrier | null;
  dateStr: string;
  basisNotice: string;
  storeNotice: string;
  loadNotice?: string;
  onChangeOrderMethod: (method: OrderMethod) => void;
  onOpenCarrierSheet: () => void;
  onSelectCategory: (categoryId: CategoryId) => void;
}

export function HomePage({
  openCategories,
  orderMethod,
  carrier,
  dateStr,
  basisNotice,
  storeNotice,
  loadNotice,
  onChangeOrderMethod,
  onOpenCarrierSheet,
  onSelectCategory,
}: HomePageProps) {
  return (
    <div className="page-stack" data-testid="page-home">
      <header className="hero-header">
        <span className="eyebrow">오늘 기준 · {dateStr}</span>
        <h1 className="page-title">오늘 어디가 제일 많이 깎아 줄까?</h1>
        <p className="page-subtitle">확정 공식 할인 금액이 큰 순 · 배달비 제외</p>
      </header>

      {loadNotice && <div className="inline-banner-notice">{loadNotice}</div>}

      <div className="segmented-control" role="tablist" aria-label="주문 방법 선택">
        <button
          type="button"
          role="tab"
          aria-selected={orderMethod === 'delivery'}
          className={`segmented-btn${orderMethod === 'delivery' ? ' is-active' : ''}`}
          data-testid="toggle-delivery"
          onClick={() => onChangeOrderMethod('delivery')}
        >
          배달
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={orderMethod === 'pickup'}
          className={`segmented-btn${orderMethod === 'pickup' ? ' is-active' : ''}`}
          data-testid="toggle-pickup"
          onClick={() => onChangeOrderMethod('pickup')}
        >
          포장
        </button>
      </div>

      <section className="carrier-bar" aria-label="통신사 설정">
        <div className="carrier-bar-text">
          <span className="carrier-bar-label">내 통신사</span>
          <span className="carrier-bar-value" data-testid="home-carrier-value">
            {getCarrierLabel(carrier)}
          </span>
        </div>
        <button
          type="button"
          className="carrier-bar-btn"
          data-testid="open-carrier-btn"
          onClick={onOpenCarrierSheet}
        >
          {carrier ? '바꾸기' : '통신사 고르기'}
        </button>
      </section>

      {openCategories.map((category) => {
        const { discounted } = partitionRankedBrands(category.brands, {
          orderMethod,
          carrier,
          dateStr,
        });
        const best = discounted[0] ?? null;

        return (
          <section
            key={category.id}
            className="category-card"
            data-testid={`category-card-${category.id}`}
          >
            <div className="category-top">
              <div>
                <h2 className="category-name">{category.label}</h2>
                <p className="category-meta">{category.standardMenuLabel} 기준 비교</p>
              </div>
              <span className="count-pill">{category.brands.length}개 브랜드</span>
            </div>

            {best && best.finalPrice !== null ? (
              <div className="preview-box" data-testid={`home-preview-${category.id}`}>
                <div className="preview-label-row">
                  <span className="preview-label">오늘 제일 많이 깎아 주는 곳</span>
                  {best.hasStaleBestPromotion && (
                    <span className="stale-badge" data-testid="stale-badge">
                      확인한 지 오래됐어요
                    </span>
                  )}
                </div>
                <div className="preview-row">
                  <div className="preview-brand-wrap">
                    <span className="preview-brand">{best.brand.name}</span>
                    {best.brand.servingSize && (
                      <span
                        className={`serving-badge${best.brand.servingGroup === 'share' ? ' is-share' : ''}`}
                      >
                        {best.brand.servingSize}
                      </span>
                    )}
                  </div>
                  <div className="preview-discount-wrap">
                    <span className="preview-discount">{formatWon(best.discountAmount)} 할인</span>
                    <span className="rate-pill">{formatDiscountRate(best.discountRate)}</span>
                  </div>
                </div>
                <div className="preview-final-line">
                  <span className="price-strike">{formatWon(best.brand.basePrice)}</span>
                  <span className="preview-final-arrow">→</span>
                  <span className="preview-final-price">{formatWon(best.finalPrice)}</span>
                  {best.bestPromotion?.membershipRequiredLabel && (
                    <span className="member-req-badge">
                      {best.bestPromotion.membershipRequiredLabel}
                    </span>
                  )}
                </div>
                <span className="preview-reason">{best.reasonLine}</span>
              </div>
            ) : (
              <div className="preview-box is-empty" data-testid={`home-empty-${category.id}`}>
                <span className="preview-empty-title">오늘 확인된 할인이 없어요</span>
                <span className="preview-reason">
                  선택한 조건에서 등급 상관없이 받는 확정 공식 할인이 없어요.
                </span>
              </div>
            )}

            <button
              type="button"
              className="primary-btn"
              data-testid={`open-category-${category.id}`}
              onClick={() => onSelectCategory(category.id)}
            >
              {category.label} {category.brands.length}개 브랜드 비교하기
            </button>
          </section>
        );
      })}

      <div className="notice-box">
        <strong>비교 기준 안내</strong>
        <div>{basisNotice}</div>
        <div>{storeNotice}</div>
        <p className="brand-contact-note" data-testid="brand-contact-note">
          할인 정보가 실리는 걸 원하지 않는 브랜드는 연락 주세요. 바로 빼드릴게요. 문의:{' '}
          <span className="brand-contact-mail">team.roadpixel@gmail.com</span>
        </p>
      </div>

      <BannerAdSlot placement="home_bottom" />
    </div>
  );
}
