import { useEffect, useState } from 'react';
import { BannerAdSlot } from '../components/BannerAdSlot';
import {
  evaluateBrandDeals,
  formatDaysOfWeek,
  formatDiscountBadge,
  formatDiscountRate,
  formatPromotionPeriod,
  formatWon,
  type EvaluatedPromotion,
} from '../domain/pricing';
import { openOfficialInfoUrl } from '../toss/externalLink';
import { preloadDetailReturnInterstitial } from '../toss/interstitial';
import {
  getCarrierLabel,
  getOrderMethodLabel,
  type Brand,
  type Carrier,
  type OrderMethod,
} from '../types/catalog';

interface BrandDetailPageProps {
  brand: Brand;
  standardMenuLabel?: string;
  orderMethod: OrderMethod;
  carrier: Carrier | null;
  dateStr: string;
  storeNotice: string;
}

export function BrandDetailPage({
  brand,
  standardMenuLabel,
  orderMethod,
  carrier,
  dateStr,
  storeNotice,
}: BrandDetailPageProps) {
  const [linkError, setLinkError] = useState<string | null>(null);
  const evaluated = evaluateBrandDeals(brand, { orderMethod, carrier, dateStr });

  // 배너 부착 뒤 순차적으로 전면 광고를 미리 불러옵니다 (Android 5.266 동시 로드 회피)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      preloadDetailReturnInterstitial();
    }, 300);
    return () => window.clearTimeout(timer);
  }, [brand.id]);

  const handleOpenOfficialSite = async () => {
    if (!brand.officialSiteUrl) return;
    setLinkError(null);
    const res = await openOfficialInfoUrl(brand.officialSiteUrl);
    if (!res.ok) {
      setLinkError(res.error ?? '페이지를 열지 못했어요.');
    }
  };

  const renderPromoCard = (item: EvaluatedPromotion, variant: 'confirmed' | 'conditional' | 'muted') => {
    const p = item.promotion;
    return (
      <article
        key={p.id}
        className={`promo-card${variant === 'conditional' ? ' is-conditional' : ''}${variant === 'muted' ? ' is-muted' : ''}`}
        data-testid={`promo-card-${p.id}`}
      >
        <div className="promo-header">
          <div className="promo-header-left">
            <span className="promo-discount-badge">{formatDiscountBadge(p)}</span>
            {item.isStale && (
              <span className="stale-badge" data-testid="stale-badge">
                확인한 지 오래됐어요
              </span>
            )}
          </div>
          <span className="promo-channel-badge">{p.channel}</span>
        </div>
        <h3 className="promo-title">{p.title}</h3>
        {variant === 'muted' && item.ineligibleReason && (
          <div className="promo-ineligible">{item.ineligibleReason}</div>
        )}
        <div className="promo-meta-grid">
          <span className="promo-meta-key">적용 방식</span>
          <span className="promo-meta-val">
            {p.orderMethods.map(getOrderMethodLabel).join(' · ')}
          </span>
          {variant !== 'muted' && (
            <>
              <span className="promo-meta-key">적용 후</span>
              <span className="promo-meta-val">
                {variant === 'conditional' ? '조건 충족 시 ' : ''}
                {formatWon(item.finalPrice)} ({formatWon(item.discountAmount)} ·{' '}
                {formatDiscountRate(item.discountRate)} 할인)
              </span>
            </>
          )}
          <span className="promo-meta-key">조건</span>
          <span className="promo-meta-val">
            {[
              p.carrier ? `${getCarrierLabel(p.carrier)} 멤버십` : null,
              p.minOrderAmount ? `최소 ${formatWon(p.minOrderAmount)} 이상` : null,
              p.memberCondition ?? null,
            ]
              .filter(Boolean)
              .join(' · ') || '별도 조건 안내 없음'}
          </span>
          {p.daysOfWeek && p.daysOfWeek.length > 0 && (
            <>
              <span className="promo-meta-key">되는 요일</span>
              <span className="promo-meta-val">{formatDaysOfWeek(p.daysOfWeek)}</span>
            </>
          )}
          <span className="promo-meta-key">행사 기간</span>
          <span className="promo-meta-val">{formatPromotionPeriod(p)}</span>
          <span className="promo-meta-key">출처</span>
          <span className="promo-meta-val">{p.sourceName}</span>
          <span className="promo-meta-key">확인한 날</span>
          <span className="promo-meta-val">{p.verifiedAt}</span>
        </div>
        {p.note && <p className="promo-note">{p.note}</p>}
      </article>
    );
  };

  return (
    <div className="page-stack" data-testid="page-detail">
      <section className="detail-hero">
        <span className="eyebrow">
          {getOrderMethodLabel(orderMethod)} · 통신사 {getCarrierLabel(carrier)}
        </span>
        <h1 className="detail-brand-name" data-testid="detail-brand-name">
          {brand.name}
        </h1>
        <div className="menu-with-serving is-hero">
          <span className="detail-menu-line">
            기준 메뉴: <strong>{brand.standardMenu}</strong>
          </span>
          {brand.servingSize && (
            <span
              className={`serving-badge is-large${brand.servingGroup === 'share' ? ' is-share' : ''}`}
              data-testid={`serving-badge-${brand.id}`}
            >
              {brand.servingSize}
            </span>
          )}
        </div>
        {brand.priceSourceType === 'reference' && (
          <div className="inline-badge-row">
            <span className="ref-price-badge">참고 가격</span>
          </div>
        )}
        {!evaluated.isPriceUnavailable && (
          <div className="detail-menu-line">정가 {formatWon(brand.basePrice)}</div>
        )}
        {brand.priceNote && <div className="brand-row-menu">{brand.priceNote}</div>}

        <div className="detail-price-box">
          {evaluated.isPriceUnavailable ? (
            <>
              <span className="detail-price-label">현재 조건 가격 안내</span>
              <span className="detail-unavailable-hero" data-testid="detail-price-unavailable">
                {evaluated.priceUnavailableText}
              </span>
              <span className="brand-row-reason">
                매장 포장 가격은 확인됐어요. 상단 주문 방식을 포장으로 바꾸면 볼 수 있어요.
              </span>
            </>
          ) : evaluated.discountAmount > 0 && evaluated.finalPrice !== null ? (
            <>
              <span className="detail-price-label">확정 공식 할인 적용 기준 (배달비 제외)</span>
              <div className="winner-discount-row">
                <span className="winner-discount-hero" data-testid="detail-discount-amount">
                  {formatWon(evaluated.discountAmount)} 할인
                </span>
                <span className="winner-rate-pill">
                  {formatDiscountRate(evaluated.discountRate)}
                </span>
              </div>
              <div className="winner-final-sub">
                <span>할인 뒤</span>
                <span className="price-strike">{formatWon(brand.basePrice)}</span>
                <span className="winner-final-arrow">→</span>
                <strong className="winner-final-price" data-testid="detail-final-price">
                  {formatWon(evaluated.finalPrice)}
                </strong>
              </div>
              <span className="brand-row-reason is-discounted">{evaluated.reasonLine}</span>
            </>
          ) : (
            <>
              <span className="detail-price-label">현재 조건 예상 음식값 (배달비 제외)</span>
              <span className="winner-final-price is-plain" data-testid="detail-final-price">
                {formatWon(brand.basePrice)}
              </span>
              <span className="brand-row-reason">{evaluated.reasonLine}</span>
            </>
          )}
        </div>
      </section>

      <section
        className="page-stack"
        aria-label="지금 확정으로 받는 공식 할인"
        data-testid="confirmed-promo-section"
      >
        <h2 className="section-heading">
          지금 확정으로 받는 공식 할인 ({evaluated.confirmedPromotions.length}건)
        </h2>

        {evaluated.confirmedPromotions.length === 0 ? (
          <div className="empty-promo-box" data-testid="detail-no-promo">
            {evaluated.isPriceUnavailable
              ? '배달 가격이 매장마다 달라 할인 금액을 계산하지 않았어요.'
              : `오늘(${dateStr}) 등급 상관없이 받는 확정 공식 할인이 없어요.`}
            <br />
            {evaluated.isPriceUnavailable
              ? '포장 화면에서 매장 포장 기본가를 확인해 주세요.'
              : `${standardMenuLabel ?? '대표 메뉴'} 정가 기준으로 안내했어요.`}
          </div>
        ) : (
          evaluated.confirmedPromotions.map((item) => renderPromoCard(item, 'confirmed'))
        )}
      </section>

      {evaluated.conditionalPromotions.length > 0 && (
        <section
          className="page-stack"
          aria-label="조건이 맞으면 더 받을 수 있는 할인"
          data-testid="conditional-promo-section"
        >
          <h2 className="section-heading">
            조건이 맞으면 더 받을 수 있어요 ({evaluated.conditionalPromotions.length}건)
          </h2>
          <p className="section-subnote">
            '최대' 할인이나 VIP 전용, 첫 주문·선착순처럼 조건이 붙은 혜택은 사람마다 달라서 1위 순위에는 넣지 않았어요.
          </p>
          {evaluated.conditionalPromotions.map((item) => renderPromoCard(item, 'conditional'))}
        </section>
      )}

      {evaluated.otherActivePromotions.length > 0 && (
        <section
          className="page-stack"
          aria-label="조건을 바꾸면 받을 수 있는 할인"
          data-testid="other-promo-section"
        >
          <h2 className="section-heading">
            조건을 바꾸면 받을 수 있어요 ({evaluated.otherActivePromotions.length}건)
          </h2>
          {evaluated.otherActivePromotions.map((item) => renderPromoCard(item, 'muted'))}
        </section>
      )}

      <div className="notice-box" data-testid="detail-source-box">
        <strong>가격 출처 및 안내</strong>
        <div>
          {brand.priceSourceType === 'reference' ? (
            <>
              참고 가격 출처: {brand.priceSourceName} (확인일 {brand.priceVerifiedAt}) · 브랜드
              공식 사이트가 아닌 외부 참고 자료예요.
            </>
          ) : (
            <>
              공식 정가 출처: {brand.priceSourceName} (확인일 {brand.priceVerifiedAt})
            </>
          )}
        </div>
        <div>{storeNotice}</div>
      </div>

      {brand.officialSiteUrl && (
        <div>
          <button type="button" className="secondary-btn" onClick={handleOpenOfficialSite}>
            브랜드 공식 행사 페이지 보기
          </button>
          <p className="external-note">
            할인 조건을 직접 더 확인하고 싶을 때만 눌러 주세요. 외부 웹페이지가 열려요.
          </p>
          {linkError && <p className="external-note">{linkError}</p>}
        </div>
      )}

      <BannerAdSlot placement="detail_bottom" />
    </div>
  );
}
