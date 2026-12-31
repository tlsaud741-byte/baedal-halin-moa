export type OrderMethod = 'delivery' | 'pickup';

export type Carrier = 'SKT' | 'KT' | 'LGU' | 'OTHER';

export type CategoryId = 'chicken' | 'pizza' | 'tteokbokki';

export type DiscountType = 'fixed' | 'percent';

export type PromotionStatus = 'draft' | 'published' | 'ended';

export type PriceSourceType = 'official' | 'reference';

export type ServingGroup = 'solo' | 'share';

export interface Promotion {
  id: string;
  title: string;
  channel: string;
  orderMethods: OrderMethod[];
  discountType: DiscountType;
  discountValue: number;
  maxDiscountAmount?: number;
  isUpTo?: boolean;
  hasCondition?: boolean; // 첫 주문·회원가입·선착순처럼 조건이 붙어 순위에서 빼는 할인
  carrier: Carrier | null;
  daysOfWeek?: number[]; // 0=일, 1=월, ..., 6=토
  minOrderAmount?: number;
  memberCondition?: string;
  membershipRequiredLabel?: string;
  startDate?: string | null; // YYYY-MM-DD
  endDate?: string | null; // YYYY-MM-DD, null이면 상시
  sourceName: string;
  sourceUrl: string;
  verifiedAt: string; // YYYY-MM-DD
  status: PromotionStatus;
  note?: string;
}

export interface Brand {
  id: string;
  name: string;
  standardMenu: string;
  basePrice: number;
  priceNote?: string;
  officialSiteUrl?: string;
  priceSourceType: PriceSourceType;
  priceSourceName: string;
  priceSourceUrl: string;
  priceVerifiedAt: string;
  servingSize?: string;
  servingGroup?: ServingGroup;
  deliveryPriceUnavailableText?: string;
  promotions: Promotion[];
}

export interface Category {
  id: CategoryId;
  label: string;
  standardMenuLabel: string;
  minBrandsToOpen: number;
  brands: Brand[];
}

export interface Catalog {
  schemaVersion: number;
  updatedAt: string;
  basisNotice: string;
  storeNotice: string;
  categories: Category[];
}

export const CARRIER_OPTIONS: { id: Carrier | 'NONE'; label: string; description: string }[] = [
  { id: 'NONE', label: '선택 안 함', description: '통신사 제휴 없이 기본 혜택만 비교해요' },
  { id: 'SKT', label: 'SKT', description: 'T 멤버십 제휴 할인을 함께 확인해요' },
  { id: 'KT', label: 'KT', description: 'KT 멤버십 제휴 할인을 함께 확인해요' },
  { id: 'LGU', label: 'LG U+', description: '유플러스 멤버십 제휴 할인을 함께 확인해요' },
  { id: 'OTHER', label: '알뜰폰 / 기타', description: '통신사 제휴 없이 기본 혜택만 비교해요' },
];

export function getCarrierLabel(carrier: Carrier | null): string {
  switch (carrier) {
    case 'SKT':
      return 'SKT';
    case 'KT':
      return 'KT';
    case 'LGU':
      return 'LG U+';
    case 'OTHER':
      return '알뜰폰 / 기타';
    default:
      return '선택 안 함';
  }
}

export function getOrderMethodLabel(method: OrderMethod): string {
  return method === 'delivery' ? '배달' : '포장';
}
