import { describe, expect, it, vi, afterEach } from 'vitest';
// 앱 할인 정보는 매일 자동으로 바뀌므로, 계산 규칙은 고정해 둔 2027-01-01 자료로 검사합니다.
import bundledCatalogRaw from './fixtures/catalog-2027-01-01.json';
import { isValidCatalog, loadCatalog } from '../../data/catalogLoader';
import type { Brand, Carrier, Catalog, OrderMethod } from '../../types/catalog';
import {
  evaluateBrandDeals,
  formatDiscountRate,
  getOpenCategories,
  isPromotionActiveOnDate,
  isPromotionStale,
  partitionRankedBrands,
} from '../pricing';

const catalog = bundledCatalogRaw as Catalog;
const chickenBrands = catalog.categories.find((c) => c.id === 'chicken')!.brands;
const pizzaBrands = catalog.categories.find((c) => c.id === 'pizza')!.brands;
const tteokbokkiBrands = catalog.categories.find((c) => c.id === 'tteokbokki')!.brands;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('2027-01 개편: 순위 기준 · 출처 검증 · 조건부 분리 · 7일 경과', () => {
  it('치킨·피자·떡볶이 30개 브랜드 모두 출처 유형이 지정되어 있고 비공식 사이트에 "공식" 표기가 없다', () => {
    const open = getOpenCategories(catalog);
    expect(open.map((c) => c.id)).toEqual(['chicken', 'pizza', 'tteokbokki']);
    expect(chickenBrands).toHaveLength(10);
    expect(pizzaBrands).toHaveLength(10);
    expect(tteokbokkiBrands).toHaveLength(10);

    const nonOfficialHosts = ['chimmelier.org', 'shuttledelivery.co.kr', 'pocketo.co.kr'];

    for (const category of open) {
      for (const brand of category.brands) {
        expect(['official', 'reference']).toContain(brand.priceSourceType);
        expect(brand.priceSourceName.trim().length).toBeGreaterThan(0);
        expect(brand.priceSourceUrl.trim().length).toBeGreaterThan(0);
        expect(brand.priceVerifiedAt.trim().length).toBeGreaterThan(0);

        for (const host of nonOfficialHosts) {
          if (brand.priceSourceUrl.includes(host)) {
            expect(brand.priceSourceType).toBe('reference');
            expect(brand.priceSourceName).not.toContain('공식');
          }
        }
      }
    }

    // 푸라닭·멕시카나 공식, 페리카나 참고 확인
    const puradak = chickenBrands.find((b) => b.id === 'puradak')!;
    expect(puradak.priceSourceType).toBe('official');
    expect(puradak.basePrice).toBe(19900);
    expect(puradak.priceSourceUrl).toContain('puradakchicken.com/menu/view.asp?idx=8');

    const mexicana = chickenBrands.find((b) => b.id === 'mexicana')!;
    expect(mexicana.priceSourceType).toBe('official');
    expect(mexicana.basePrice).toBe(19000);
    expect(mexicana.priceSourceUrl).toContain('mexicana.co.kr/mobile/menu/product.asp');

    const pelicana = chickenBrands.find((b) => b.id === 'pelicana')!;
    expect(pelicana.priceSourceType).toBe('reference');
    expect(pelicana.priceSourceName).not.toContain('공식');
  });

  it('피자스쿨은 배달 화면에서 가격 미확인 문구를 반환하고 포장 화면에서만 10,900원을 보여 준다', () => {
    const pizzaschool = pizzaBrands.find((b) => b.id === 'pizzaschool')!;
    const delivery = evaluateBrandDeals(pizzaschool, {
      orderMethod: 'delivery',
      carrier: null,
      dateStr: '2027-01-01',
    });
    expect(delivery.isPriceUnavailable).toBe(true);
    expect(delivery.finalPrice).toBeNull();
    expect(delivery.priceUnavailableText).toBe('배달 가격은 매장마다 달라요');

    const pickup = evaluateBrandDeals(pizzaschool, {
      orderMethod: 'pickup',
      carrier: null,
      dateStr: '2027-01-01',
    });
    expect(pickup.isPriceUnavailable).toBe(false);
    expect(pickup.finalPrice).toBe(10900);
  });

  it('굽네치킨 LG U+ 2,500원 할인은 무근거 조건이 빠지고 2027-01-01 종료 공지가 반영되어 자동 숨겨진다', () => {
    const goobne = chickenBrands.find((b) => b.id === 'goobne')!;
    const promo = goobne.promotions.find((p) => p.id === 'goobne-lgu-2500')!;
    expect(promo.minOrderAmount).toBe(17000);
    expect(promo.endDate).toBe('2026-12-31');
    expect(promo.memberCondition).not.toContain('VVIP');
    expect(promo.memberCondition).not.toContain('월 1회');
    expect(isPromotionActiveOnDate(promo, '2026-12-31')).toBe(promo.status === 'published');
    expect(isPromotionActiveOnDate(promo, '2027-01-01')).toBe(false);
    expect(isPromotionActiveOnDate(promo, '2027-01-04')).toBe(false);
  });

  it('피자헛 LG U+ 프리미엄 제외 삭제, 알볼로 SKT 20,000원 조건, 반올림 3건이 반영되어 있다', () => {
    const pizzahut = pizzaBrands.find((b) => b.id === 'pizzahut')!;
    expect(pizzahut.promotions).toHaveLength(5);
    expect(pizzahut.promotions.some((p) => p.carrier === 'LGU')).toBe(false);
    const hutKt = pizzahut.promotions.find((p) => p.id === 'pizzahut-kt-15')!;
    expect(hutKt.sourceUrl).toContain('C21/99/PartnerDetail.do');
    const hutDel = pizzahut.promotions.find((p) => p.id === 'pizzahut-online-delivery-8000')!;
    const hutPick = pizzahut.promotions.find((p) => p.id === 'pizzahut-online-pickup-10000')!;
    expect(hutDel.memberCondition).toContain('피자헛 회원 로그인 필요');
    expect(hutPick.memberCondition).toContain('피자헛 회원 로그인 필요');
    expect(hutDel.membershipRequiredLabel).toBe('회원 로그인 필요');
    expect(hutPick.membershipRequiredLabel).toBe('회원 로그인 필요');
    expect(catalog.basisNotice).not.toContain('누구나 받는');
    expect(catalog.basisNotice).toContain('등급 상관없이 받는');

    const alvolo = pizzaBrands.find((b) => b.id === 'alvolo')!;
    const sktDel = alvolo.promotions.find((p) => p.id === 'alvolo-skt-delivery-15')!;
    const sktPick = alvolo.promotions.find((p) => p.id === 'alvolo-skt-pickup-20')!;
    expect(sktDel.minOrderAmount).toBe(20000);
    expect(sktPick.minOrderAmount).toBe(20000);
    expect(alvolo.promotions.find((p) => p.id === 'alvolo-kt-15')!.sourceUrl).toContain('C21/95/PartnerDetail.do');

    // 19,000원 가상 가격이면 알볼로 SKT 20,000원 이상 조건에 걸려 미적용
    const lowAlvolo: Brand = { ...alvolo, basePrice: 19000 };
    const lowEval = evaluateBrandDeals(lowAlvolo, {
      orderMethod: 'delivery',
      carrier: 'SKT',
      dateStr: '2027-01-01',
    });
    expect(lowEval.confirmedPromotions).toHaveLength(0);
    expect(lowEval.otherActivePromotions.some((p) => p.ineligibleReason?.includes('20,000원'))).toBe(true);

    const banolim = pizzaBrands.find((b) => b.id === 'banolim')!;
    expect(banolim.promotions).toHaveLength(3);
    expect(banolim.promotions.find((p) => p.id === 'banolim-kt-20')!.minOrderAmount).toBe(15900);
    expect(banolim.promotions.find((p) => p.id === 'banolim-lgu-20')!.endDate).toBe('2027-08-03');
  });

  it('오늘 할인받는 금액이 큰 순으로 정렬되고, 금액이 같으면 할인율이 큰 순으로 정렬된다', () => {
    const groups = partitionRankedBrands(chickenBrands, {
      orderMethod: 'delivery',
      carrier: 'SKT',
      dateStr: '2027-01-01',
    });
    expect(groups.discounted.map((g) => g.brand.id)).toEqual(['bhc', 'mexicana', 'puradak']);
    expect(groups.discounted[0].discountAmount).toBe(4000);
    // 멕시카나(3,000 / 19,000 = 15.8%) > 푸라닭(3,000 / 19,900 = 15.1%)
    expect(groups.discounted[1].discountAmount).toBe(3000);
    expect(groups.discounted[2].discountAmount).toBe(3000);
    expect(groups.discounted[1].discountRate).toBeGreaterThan(groups.discounted[2].discountRate);
    expect(formatDiscountRate(groups.discounted[1].discountRate)).toBe('15.8%');
    expect(groups.unranked).toHaveLength(7);
  });

  it('"최대" 할인과 VIP 전용 할인은 1위 순위에 오르지 않고 conditionalPromotions로 분리된다', () => {
    const puradakGroups = partitionRankedBrands(chickenBrands, {
      orderMethod: 'delivery',
      carrier: null,
      dateStr: '2027-01-01',
    });
    const winner = puradakGroups.discounted[0];
    expect(winner.brand.id).toBe('puradak');
    expect(winner.discountAmount).toBe(3000); // 쿠팡이츠 최대 7,000원 아님!
    expect(winner.finalPrice).toBe(16900);
    expect(winner.isUpTo).toBe(false);
    expect(winner.conditionalPromotions).toHaveLength(1);
    expect(winner.conditionalPromotions[0].discountAmount).toBe(7000);

    const dominos = pizzaBrands.find((b) => b.id === 'dominos')!;
    const domSkt = evaluateBrandDeals(dominos, {
      orderMethod: 'delivery',
      carrier: 'SKT',
      dateStr: '2027-01-01',
    });
    expect(domSkt.discountAmount).toBe(5880); // Gold/Silver 20% 확정
    expect(domSkt.conditionalPromotions).toHaveLength(1); // VIP 30% 분리
    expect(domSkt.conditionalPromotions[0].promotion.discountValue).toBe(30);
  });

  it('할인하는 곳이 0곳이면 discounted가 빈 배열이 되고 1위를 만들지 않는다', () => {
    const groups = partitionRankedBrands(chickenBrands, {
      orderMethod: 'delivery',
      carrier: null,
      dateStr: '2027-01-04',
    });
    expect(groups.discounted).toHaveLength(0);
    expect(groups.unranked).toHaveLength(10);
  });

  it('확인한 지 7일을 넘긴 할인만 오래된 정보(isStale=true)로 표시된다', () => {
    const sample = { verifiedAt: '2027-01-01' };
    expect(isPromotionStale(sample, '2027-01-01')).toBe(false);
    expect(isPromotionStale(sample, '2027-01-08')).toBe(false);
    expect(isPromotionStale(sample, '2027-01-09')).toBe(true);
  });

  it('떡볶이 10개 모두 인분과 소용량/대용량 그룹이 지정되어 있고 전 조건에서 엽떡 3,000원 할인이 1위다', () => {
    expect(tteokbokkiBrands.filter((b) => b.servingGroup === 'solo')).toHaveLength(7);
    expect(tteokbokkiBrands.filter((b) => b.servingGroup === 'share')).toHaveLength(3);
    for (const brand of tteokbokkiBrands) {
      expect(brand.servingSize).toContain('인분');
    }

    const groups = partitionRankedBrands(tteokbokkiBrands, {
      orderMethod: 'delivery',
      carrier: null,
      dateStr: '2027-01-01',
    });
    expect(groups.discounted).toHaveLength(1);
    expect(groups.discounted[0].brand.id).toBe('yupdduk');
    expect(groups.discounted[0].discountAmount).toBe(3000);
    expect(groups.unranked).toHaveLength(9);
  });

  it('통신사 5가지 × 배달/포장 × 음식 3종 × 날짜 2개(60개 조합)의 1위 결과가 모두 기대와 일치한다', () => {
    const carriers: (Carrier | null)[] = [null, 'SKT', 'KT', 'LGU', 'OTHER'];
    const methods: OrderMethod[] = ['delivery', 'pickup'];

    const expectedWinner = (
      dateStr: string,
      catId: string,
      method: OrderMethod,
      carrier: Carrier | null,
    ): { id: string | null; discount: number } => {
      if (catId === 'tteokbokki') {
        return { id: 'yupdduk', discount: 3000 };
      }
      if (catId === 'chicken') {
        if (carrier === 'SKT') {
          return { id: 'bhc', discount: 4000 };
        }
        if (dateStr === '2027-01-01') {
          return { id: 'puradak', discount: 3000 };
        }
        return { id: null, discount: 0 };
      }
      // pizza
      if (method === 'pickup') {
        return { id: 'pizzahut', discount: 10000 };
      }
      return { id: 'pizzahut', discount: 8000 };
    };

    let checked = 0;
    for (const dateStr of ['2027-01-01', '2027-01-04']) {
      for (const cat of catalog.categories) {
        for (const method of methods) {
          for (const carrier of carriers) {
            const { discounted } = partitionRankedBrands(cat.brands, {
              orderMethod: method,
              carrier,
              dateStr,
            });
            const exp = expectedWinner(dateStr, cat.id, method, carrier);
            const actualId = discounted[0]?.brand.id ?? null;
            const actualDiscount = discounted[0]?.discountAmount ?? 0;
            expect(actualId, `${dateStr} ${cat.id} ${method} ${carrier}`).toBe(exp.id);
            expect(actualDiscount, `${dateStr} ${cat.id} ${method} ${carrier}`).toBe(exp.discount);
            checked += 1;
          }
        }
      }
    }
    expect(checked).toBe(60);
  });

  it('원격 remoteDataUrl 실패 시 저장된 캐시 → 기본 정보 순으로 안전하게 폴백한다', async () => {
    expect(isValidCatalog(catalog)).toBe(true);
    expect(isValidCatalog({ schemaVersion: 1 })).toBe(false);

    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => void store.clear(),
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('network down')),
    );
    const fallback = await loadCatalog({
      remoteUrlOverride: 'https://example.github.io/test/catalog.json',
    });
    expect(fallback.status).toBe('ready');
    expect(fallback.source).toBe('bundled');
    expect(fallback.catalog?.categories).toHaveLength(3);

    const remoteCatalog: Catalog = structuredClone(catalog);
    remoteCatalog.updatedAt = '2027-02-01';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => remoteCatalog,
      }),
    );
    const remoteRes = await loadCatalog({
      remoteUrlOverride: 'https://example.github.io/test/catalog.json',
    });
    expect(remoteRes.status).toBe('ready');
    expect(remoteRes.source).toBe('remote');
    expect(remoteRes.catalog?.updatedAt).toBe('2027-02-01');

    // 저장된 캐시가 있는 상태에서 원격 실패 시 캐시 정보로 폴백
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('network down again')),
    );
    const cachedRes = await loadCatalog({
      remoteUrlOverride: 'https://example.github.io/test/catalog.json',
    });
    expect(cachedRes.status).toBe('ready');
    expect(cachedRes.source).toBe('cache');
    expect(cachedRes.catalog?.updatedAt).toBe('2027-02-01');
  });
});
