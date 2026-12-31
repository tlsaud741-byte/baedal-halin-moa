import type { Brand, Carrier, Catalog, Category, OrderMethod, Promotion } from '../types/catalog';

export const STALE_PROMOTION_DAYS = 7;

export interface DealEvaluationOptions {
  orderMethod: OrderMethod;
  carrier: Carrier | null;
  dateStr: string; // YYYY-MM-DD (KST)
}

export interface EvaluatedPromotion {
  promotion: Promotion;
  discountAmount: number;
  discountRate: number; // 0 ~ 1
  finalPrice: number;
  isApplicable: boolean;
  isStale: boolean;
  ineligibleReason?: string;
}

export interface EvaluatedBrand {
  brand: Brand;
  finalPrice: number | null;
  isPriceUnavailable: boolean;
  priceUnavailableText?: string;
  discountAmount: number;
  discountRate: number; // 0 ~ 1
  bestPromotion: Promotion | null;
  isUpTo: boolean;
  hasStaleBestPromotion: boolean;
  reasonLine: string;
  confirmedPromotions: EvaluatedPromotion[];
  conditionalPromotions: EvaluatedPromotion[];
  otherActivePromotions: EvaluatedPromotion[];
}

export interface RankedBrandGroups {
  discounted: EvaluatedBrand[];
  unranked: EvaluatedBrand[];
}

export function getKstTodayDateString(overrideDate?: string | null): string {
  if (overrideDate && /^\d{4}-\d{2}-\d{2}$/.test(overrideDate)) {
    return overrideDate;
  }
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const year = kst.getUTCFullYear();
  const month = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const day = String(kst.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDayOfWeekFromDateString(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function daysBetweenDates(fromDateStr: string, toDateStr: string): number {
  const [fy, fm, fd] = fromDateStr.split('-').map(Number);
  const [ty, tm, td] = toDateStr.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  const fromMs = Date.UTC(fy, fm - 1, fd);
  const toMs = Date.UTC(ty, tm - 1, td);
  return Math.round((toMs - fromMs) / 86_400_000);
}

/**
 * 확인한 날짜로부터 기준일(dateStr)이 7일(maxAgeDays)을 초과하면 오래된 정보로 판단합니다.
 * 예: verifiedAt='2027-01-01'이면 2027-01-08은 7일로 false, 2027-01-09는 8일로 true.
 */
export function isPromotionStale(
  promo: Pick<Promotion, 'verifiedAt'>,
  dateStr: string,
  maxAgeDays = STALE_PROMOTION_DAYS,
): boolean {
  if (!promo.verifiedAt || !/^\d{4}-\d{2}-\d{2}$/.test(promo.verifiedAt)) {
    return true;
  }
  return daysBetweenDates(promo.verifiedAt, dateStr) > maxAgeDays;
}

export function formatWon(amount: number): string {
  return `${Math.max(0, Math.round(amount)).toLocaleString('ko-KR')}원`;
}

export function formatDiscountRate(rate: number): string {
  const pct = Math.max(0, rate * 100);
  const rounded = Math.round(pct * 10) / 10;
  if (Math.abs(rounded - Math.round(rounded)) < 0.05) {
    return `${Math.round(rounded)}%`;
  }
  return `${rounded.toFixed(1)}%`;
}

export function formatShortDate(dateStr: string): string {
  const [, m, d] = dateStr.split('-').map(Number);
  if (!m || !d) return dateStr;
  return `${m}월 ${d}일`;
}

export function formatPromotionPeriod(promo: Promotion): string {
  if (promo.startDate && promo.endDate) {
    return `${promo.startDate} ~ ${promo.endDate}`;
  }
  if (!promo.startDate && promo.endDate) {
    return `${promo.endDate}까지`;
  }
  if (promo.startDate && !promo.endDate) {
    return `${promo.startDate}부터 (상시)`;
  }
  return '상시 (종료일 별도 공지)';
}

export function formatDiscountBadge(promo: Promotion): string {
  const prefix = promo.isUpTo ? '최대 ' : '';
  if (promo.discountType === 'fixed') {
    return `${prefix}${formatWon(promo.discountValue)} 할인`;
  }
  const maxText = promo.maxDiscountAmount ? ` (최대 ${formatWon(promo.maxDiscountAmount)})` : '';
  return `${prefix}${promo.discountValue}% 할인${maxText}`;
}

/**
 * 기준 날짜에 공개 중이며 아직 끝나지 않은 행사인지 검사합니다.
 */
export function isPromotionActiveOnDate(promo: Promotion, dateStr: string): boolean {
  if (promo.status !== 'published') return false;
  if (promo.startDate && promo.startDate > dateStr) return false;
  if (promo.endDate !== null && promo.endDate !== undefined && promo.endDate < dateStr) {
    return false;
  }
  return true;
}

export function calculateDiscountAmount(basePrice: number, promo: Promotion): number {
  let raw = 0;
  if (promo.discountType === 'fixed') {
    raw = promo.discountValue;
  } else {
    raw = Math.floor((basePrice * promo.discountValue) / 100);
    if (promo.maxDiscountAmount && promo.maxDiscountAmount > 0) {
      raw = Math.min(raw, promo.maxDiscountAmount);
    }
  }
  return Math.max(0, Math.min(basePrice, raw));
}

function getCarrierDisplayShort(carrier: Carrier): string {
  if (carrier === 'LGU') return 'LG U+';
  if (carrier === 'OTHER') return '기타 통신사';
  return carrier;
}

function buildDayMismatchText(days: number[]): string {
  const names = ['일', '월', '화', '수', '목', '금', '토'];
  return `${days.map((d) => names[d] ?? '').filter(Boolean).join('·')}요일만 적용`;
}

export function checkPromotionEligibility(
  brand: Brand,
  promo: Promotion,
  options: DealEvaluationOptions,
): { eligible: boolean; reason?: string } {
  if (!promo.orderMethods.includes(options.orderMethod)) {
    return {
      eligible: false,
      reason: promo.orderMethods.includes('pickup') ? '포장 주문만 적용돼요' : '배달 주문만 적용돼요',
    };
  }

  if (promo.carrier) {
    if (options.carrier !== promo.carrier) {
      return {
        eligible: false,
        reason: `${getCarrierDisplayShort(promo.carrier)} 멤버십 선택 시 적용돼요`,
      };
    }
  }

  if (promo.daysOfWeek && promo.daysOfWeek.length > 0) {
    const todayDow = getDayOfWeekFromDateString(options.dateStr);
    if (!promo.daysOfWeek.includes(todayDow)) {
      return {
        eligible: false,
        reason: buildDayMismatchText(promo.daysOfWeek),
      };
    }
  }

  if (promo.minOrderAmount && brand.basePrice < promo.minOrderAmount) {
    return {
      eligible: false,
      reason: `최소 ${formatWon(promo.minOrderAmount)} 이상 주문 시 적용돼요`,
    };
  }

  return { eligible: true };
}

export function buildReasonLine(promo: Promotion | null, hasConditional = false): string {
  if (!promo) {
    return hasConditional ? '확정 할인 없음 · 조건부 추가 혜택 있음' : '확인된 할인 없음';
  }

  const periodPart = promo.endDate ? `${formatShortDate(promo.endDate)}까지 ` : '상시 ';
  const carrierPart = promo.carrier ? `${getCarrierDisplayShort(promo.carrier)} 멤버십 ` : '';
  const channelPart = promo.carrier ? '' : `${promo.channel} `;
  const discountPart = formatDiscountBadge(promo);

  if (promo.carrier) {
    return `${carrierPart}${periodPart}${discountPart}`;
  }
  return `${periodPart}${channelPart}${discountPart}`;
}

export function evaluateBrandDeals(brand: Brand, options: DealEvaluationOptions): EvaluatedBrand {
  const isPriceUnavailable =
    options.orderMethod === 'delivery' && Boolean(brand.deliveryPriceUnavailableText);

  if (isPriceUnavailable) {
    const msg = brand.deliveryPriceUnavailableText!;
    return {
      brand,
      finalPrice: null,
      isPriceUnavailable: true,
      priceUnavailableText: msg,
      discountAmount: 0,
      discountRate: 0,
      bestPromotion: null,
      isUpTo: false,
      hasStaleBestPromotion: false,
      reasonLine: msg,
      confirmedPromotions: [],
      conditionalPromotions: [],
      otherActivePromotions: [],
    };
  }

  const activePromos = brand.promotions.filter((promo) =>
    isPromotionActiveOnDate(promo, options.dateStr),
  );

  const confirmedPromotions: EvaluatedPromotion[] = [];
  const conditionalPromotions: EvaluatedPromotion[] = [];
  const otherActivePromotions: EvaluatedPromotion[] = [];

  for (const promo of activePromos) {
    const discountAmount = calculateDiscountAmount(brand.basePrice, promo);
    const discountRate = brand.basePrice > 0 ? discountAmount / brand.basePrice : 0;
    const finalPrice = Math.max(0, brand.basePrice - discountAmount);
    const isStale = isPromotionStale(promo, options.dateStr);
    const eligibility = checkPromotionEligibility(brand, promo, options);

    const item: EvaluatedPromotion = {
      promotion: promo,
      discountAmount,
      discountRate,
      finalPrice,
      isApplicable: eligibility.eligible,
      isStale,
      ineligibleReason: eligibility.reason,
    };

    if (eligibility.eligible) {
      if (promo.isUpTo) {
        conditionalPromotions.push(item);
      } else {
        confirmedPromotions.push(item);
      }
    } else {
      otherActivePromotions.push(item);
    }
  }

  // 확정 할인: 할인 금액 큰 순 → 할인율 큰 순 → 낮은 최종 가격 순
  confirmedPromotions.sort((a, b) => {
    if (b.discountAmount !== a.discountAmount) return b.discountAmount - a.discountAmount;
    if (Math.abs(b.discountRate - a.discountRate) > 1e-9) return b.discountRate - a.discountRate;
    return a.finalPrice - b.finalPrice;
  });

  conditionalPromotions.sort((a, b) => {
    if (b.discountAmount !== a.discountAmount) return b.discountAmount - a.discountAmount;
    return b.discountRate - a.discountRate;
  });

  otherActivePromotions.sort((a, b) => {
    if (b.discountAmount !== a.discountAmount) return b.discountAmount - a.discountAmount;
    return a.finalPrice - b.finalPrice;
  });

  const best = confirmedPromotions[0] ?? null;

  return {
    brand,
    finalPrice: best ? best.finalPrice : brand.basePrice,
    isPriceUnavailable: false,
    discountAmount: best ? best.discountAmount : 0,
    discountRate: best ? best.discountRate : 0,
    bestPromotion: best ? best.promotion : null,
    isUpTo: false,
    hasStaleBestPromotion: best ? best.isStale : false,
    reasonLine: buildReasonLine(
      best ? best.promotion : null,
      conditionalPromotions.length > 0,
    ),
    confirmedPromotions,
    conditionalPromotions,
    otherActivePromotions,
  };
}

/**
 * 확정 할인(discountAmount > 0)이 있는 브랜드만 순위에 올리고,
 * 할인 금액 큰 순 → 할인율 큰 순 → 최종가 낮은 순 → 이름순으로 정렬합니다.
 * 할인이 없거나 배달가를 알 수 없는 브랜드는 unranked로 따로 모읍니다.
 */
export function partitionRankedBrands(
  brands: Brand[],
  options: DealEvaluationOptions,
): RankedBrandGroups {
  const evaluated = brands.map((brand) => evaluateBrandDeals(brand, options));
  const discounted: EvaluatedBrand[] = [];
  const unranked: EvaluatedBrand[] = [];

  for (const item of evaluated) {
    if (!item.isPriceUnavailable && item.discountAmount > 0) {
      discounted.push(item);
    } else {
      unranked.push(item);
    }
  }

  discounted.sort((a, b) => {
    if (b.discountAmount !== a.discountAmount) return b.discountAmount - a.discountAmount;
    if (Math.abs(b.discountRate - a.discountRate) > 1e-9) return b.discountRate - a.discountRate;
    const aFinal = a.finalPrice ?? Number.POSITIVE_INFINITY;
    const bFinal = b.finalPrice ?? Number.POSITIVE_INFINITY;
    if (aFinal !== bFinal) return aFinal - bFinal;
    return a.brand.name.localeCompare(b.brand.name, 'ko-KR');
  });

  unranked.sort((a, b) => {
    if (a.isPriceUnavailable !== b.isPriceUnavailable) {
      return a.isPriceUnavailable ? 1 : -1;
    }
    const aCond = a.conditionalPromotions.length > 0 ? 1 : 0;
    const bCond = b.conditionalPromotions.length > 0 ? 1 : 0;
    if (bCond !== aCond) return bCond - aCond;
    return a.brand.name.localeCompare(b.brand.name, 'ko-KR');
  });

  return { discounted, unranked };
}

export function rankBrands(brands: Brand[], options: DealEvaluationOptions): EvaluatedBrand[] {
  const { discounted, unranked } = partitionRankedBrands(brands, options);
  return [...discounted, ...unranked];
}

/**
 * 브랜드가 10개(minBrandsToOpen) 이상 채워진 음식 종류만 화면에 엽니다.
 */
export function getOpenCategories(catalog: Catalog): Category[] {
  return catalog.categories.filter((cat) => cat.brands.length >= cat.minBrandsToOpen);
}
