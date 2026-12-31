import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPendingCandidates, classifyLikelyDiscount, expireEndedPromotions } from '../lib/diff.mjs';
import { extractPromoItems } from '../lib/parser.mjs';
import {
  detectBlockOrCaptcha,
  isBlockedDeliveryAppUrl,
  isPathAllowedByRobots,
} from '../lib/policy.mjs';

const ROOT = resolve(process.cwd());

describe('외부 자동 확인 프로그램 정책 및 검토함 테스트', () => {
  it('할인 금액/할인율이 안 보이는 행사는 "할인 아닐 수 있음"(likelyDiscount=false)으로 분류한다', () => {
    expect(
      classifyLikelyDiscount({
        type: 'new_candidate',
        title: '교촌 앤 밀스 1호점 오픈 이벤트',
        discountHint: '',
        detectedSummary: '2026-12-30 ~ 2027-01-31',
      }),
    ).toBe(false);
    expect(
      classifyLikelyDiscount({
        type: 'new_candidate',
        title: "EVENT 뮤지컬 '레베카' 초청 문화 이벤트",
        discountHint: '',
        detectedSummary: '2026-12-28 ~ 2027-01-10',
      }),
    ).toBe(false);
    expect(
      classifyLikelyDiscount({
        type: 'new_candidate',
        title: 'EVENT 산리오 한교동 한정판 굿즈 프로모션',
        discountHint: '',
        detectedSummary: '2026-11-16 ~ 2027-03-31',
      }),
    ).toBe(false);
    expect(
      classifyLikelyDiscount({
        type: 'new_candidate',
        title: '굽네 온라인 주문하기 멤버십 쿠폰 사용 가이드',
        discountHint: '',
        detectedSummary: '2025-09-29 ~ 2099-12-31',
      }),
    ).toBe(false);
    expect(
      classifyLikelyDiscount({
        type: 'new_candidate',
        title: 'EVENT 크루아상 1만원 할인',
        discountHint: '1만원 할인',
        detectedSummary: '2026-03-30 ~ 2027-01-08 / 1만원 할인',
      }),
    ).toBe(true);
    expect(
      classifyLikelyDiscount({
        type: 'new_candidate',
        title: 'EVENT 신규 회원 25% 할인쿠폰',
        discountHint: '25% 할인',
        detectedSummary: '25% 할인',
      }),
    ).toBe(true);
    expect(
      classifyLikelyDiscount({
        type: 'missing_candidate',
        title: '기존 행사',
        discountHint: '',
        detectedSummary: '',
      }),
    ).toBe(true);
  });

  it('배민·쿠팡이츠·요기요 주소는 서브도메인 포함 원천 차단한다', () => {
    expect(isBlockedDeliveryAppUrl('https://www.baemin.com/event')).toBe(true);
    expect(isBlockedDeliveryAppUrl('https://ceo.baemin.com/')).toBe(true);
    expect(isBlockedDeliveryAppUrl('https://www.woowahan.com/')).toBe(true);
    expect(isBlockedDeliveryAppUrl('https://www.coupangeats.com/')).toBe(true);
    expect(isBlockedDeliveryAppUrl('https://www.yogiyo.co.kr/')).toBe(true);
    expect(isBlockedDeliveryAppUrl('https://www.kyochon.com/event/ing.asp')).toBe(false);
    expect(isBlockedDeliveryAppUrl('https://puradakchicken.com/news/event.asp')).toBe(false);
  });

  it('robots.txt 규칙을 엄격히 해석한다', () => {
    const disallowAll = 'User-agent: *\nDisallow: /\nUser-agent: Googlebot\nAllow: /\n';
    expect(isPathAllowedByRobots(disallowAll, 'https://example.com/event', 'BaedalHalinPromoChecker/1.0')).toBe(false);

    const partial = 'User-agent: *\nAllow: /\nDisallow: /private/\n';
    expect(isPathAllowedByRobots(partial, 'https://example.com/event', 'BaedalHalinPromoChecker/1.0')).toBe(true);
    expect(isPathAllowedByRobots(partial, 'https://example.com/private/secret', 'BaedalHalinPromoChecker/1.0')).toBe(false);
  });

  it('HTTP 403 또는 보안문자 문구 감지 시 즉시 차단 판정한다', () => {
    expect(detectBlockOrCaptcha(403, '').blocked).toBe(true);
    expect(detectBlockOrCaptcha(429, '').blocked).toBe(true);
    expect(detectBlockOrCaptcha(200, '자동등록방지를 위해 보안절차를 거치고 있습니다.').blocked).toBe(true);
    expect(detectBlockOrCaptcha(200, '<div>Please prove that you are human</div>').blocked).toBe(true);
    expect(detectBlockOrCaptcha(200, '<div>진행중인 이벤트 3,000원 할인</div>').blocked).toBe(false);
  });

  it('새 할인·변경·누락은 확인 대기 후보로만 쌓이고 라이브 catalog는 자동 추가되지 않는다', () => {
    const sampleHtml = `
      <ul>
        <li><a href="/event/100">신년 자사앱 4,000원 할인 이벤트</a> 2027.01.01 ~ 2027.01.31</li>
      </ul>
    `;
    const parsed = extractPromoItems(sampleHtml, 'https://brand.example.com/event/list');
    expect(parsed.items.length).toBeGreaterThanOrEqual(1);

    const catalogBrand = {
      id: 'sample',
      name: '샘플치킨',
      promotions: [
        {
          id: 'old-promo',
          title: '사라진 겨울 5,000원 할인',
          status: 'published',
          endDate: '2027-02-01',
          sourceUrl: 'https://brand.example.com/event/old',
        },
      ],
    };

    const cands = buildPendingCandidates({
      sourceBrand: {
        categoryId: 'chicken',
        brandId: 'sample',
        name: '샘플치킨',
        eventUrls: ['https://brand.example.com/event/list'],
        manualCheckUrl: 'https://brand.example.com/event/list',
      },
      catalogBrand,
      extractedItems: parsed.items,
      pageTextSample: parsed.pageTextSample,
      previousSnapshotItems: [],
      existingPendingItems: [],
      todayKst: '2027-01-01',
    });

    expect(cands.some((c) => c.type === 'new_candidate' && c.status === 'pending')).toBe(true);
    expect(cands.some((c) => c.type === 'missing_candidate' && c.promoId === 'old-promo')).toBe(true);
    // 라이브 catalogBrand.promotions에는 새 할인이 자동 추가되지 않음!
    expect(catalogBrand.promotions).toHaveLength(1);
  });

  it('끝나는 날이 지난 할인만 자동 종료(status=ended)된다', () => {
    const mockCatalog = {
      updatedAt: '2027-01-01',
      categories: [
        {
          id: 'chicken',
          brands: [
            {
              id: 'b1',
              name: '테스트',
              promotions: [
                { id: 'p-expired', title: '만료됨', status: 'published', endDate: '2026-12-31' },
                { id: 'p-today', title: '오늘까지', status: 'published', endDate: '2027-01-01' },
                { id: 'p-always', title: '상시', status: 'published', endDate: null },
              ],
            },
          ],
        },
      ],
    };

    const expired = expireEndedPromotions(mockCatalog, '2027-01-01');
    expect(expired).toHaveLength(1);
    expect(expired[0].promoId).toBe('p-expired');
    expect(mockCatalog.categories[0].brands[0].promotions[0].status).toBe('ended');
    expect(mockCatalog.categories[0].brands[0].promotions[1].status).toBe('published');
    expect(mockCatalog.categories[0].brands[0].promotions[2].status).toBe('published');
  });

  it('brand-sources.json에 30개 브랜드가 모두 들어 있고 약관 금지/robots 차단/보안문자 브랜드가 꺼져 있다', () => {
    const sources = JSON.parse(readFileSync(join(ROOT, 'automation', 'brand-sources.json'), 'utf8'));
    expect(sources.brands).toHaveLength(30);
    const byId = new Map(sources.brands.map((b: { brandId: string; autoEnabled: boolean }) => [b.brandId, b]));
    expect((byId.get('dominos') as { autoEnabled: boolean }).autoEnabled).toBe(false);
    expect((byId.get('yupdduk') as { autoEnabled: boolean }).autoEnabled).toBe(false);
    expect((byId.get('bhc') as { autoEnabled: boolean }).autoEnabled).toBe(false);
    expect((byId.get('cheogajip') as { autoEnabled: boolean }).autoEnabled).toBe(false);
    const enabledCount = sources.brands.filter((b: { autoEnabled: boolean }) => b.autoEnabled).length;
    expect(enabledCount).toBe(7);
  });
});
