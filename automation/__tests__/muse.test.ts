import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getOpenCategories, partitionRankedBrands } from '../../src/domain/pricing';
import type { Catalog, Promotion } from '../../src/types/catalog';
import { isVipOnly, mergeMuseIntoCatalog, normalizeMuseBrands, validateMuseFile } from '../lib/muse.mjs';
import { expireEndedPromotions } from '../lib/diff.mjs';

const ROOT = resolve(process.cwd());
const read = (p: string) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const base = (): Catalog => read('src/domain/__tests__/fixtures/catalog-2027-01-01.json');
const sample = () => read('automation/__tests__/muse-sample-2027-01-01.json');
const exclusions = read('automation/muse-exclusions.json').items;
const NOW = new Date('2027-01-01T08:00:00+09:00');

const merge = (catalog: Catalog, state: unknown, muse: unknown, todayKst = '2027-01-01') =>
  mergeMuseIntoCatalog({ catalog, state, muse, exclusions, todayKst } as never) as unknown as {
    catalog: Catalog;
    state: { promotions: Record<string, unknown> };
    report: { added: string[]; updated: string[]; confirmed: string[]; removedDuplicates: string[] };
    changed: boolean;
  };
const brandOf = (c: Catalog, id: string) => c.categories.flatMap((k) => k.brands).find((b) => b.id === id)!;
const promo = (over: Record<string, unknown> = {}) => ({
  title: '시험 3,500원 할인',
  orderMethods: ['delivery'],
  discountType: 'fixed',
  discountValue: 3500,
  isUpTo: false,
  carrier: null,
  minOrderAmount: null,
  memberCondition: null,
  startDate: null,
  endDate: null,
  sourceUrl: 'https://example.com/',
  evidence: '',
  daysOfWeek: null,
  hasCondition: false,
  ...over,
});
const file = (promotions: unknown[], over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  checkedAt: '2027-01-01T06:00:00+09:00',
  brands: [{ brandId: 'bbq', categoryId: 'chicken', status: 'ok', promotions, ...over }],
});
const winner = (c: Catalog, cat: string, dateStr: string, orderMethod: 'delivery' | 'pickup', carrier: 'SKT' | null = null) =>
  partitionRankedBrands(c.categories.find((k) => k.id === cat)!.brands, { orderMethod, carrier, dateStr }).discounted;

describe('뮤즈 할인 반영', () => {
  it('실제 파일이 검사를 통과하고, 이미 있는 할인은 두 번 넣지 않으며, 다시 돌려도 그대로다', () => {
    expect(validateMuseFile(sample(), base(), NOW)).toEqual([]);
    const first = merge(base(), null, sample());
    expect(first.report.added).toHaveLength(16);
    const hut = brandOf(first.catalog, 'pizzahut').promotions;
    expect(hut.filter((p) => p.discountValue === 8000)).toHaveLength(1);
    expect(hut.some((p) => p.carrier === 'LGU')).toBe(false);
    for (const b of base().categories.flatMap((c) => c.brands)) {
      for (const p of b.promotions) expect(brandOf(first.catalog, b.id).promotions).toContainEqual(p);
    }
    const second = merge(first.catalog, first.state, sample());
    expect(second.changed).toBe(false);
    expect(second.report.added).toHaveLength(0);
  });

  it('조건부·최대·OK캐쉬백은 보이지만 순위에 안 들어가고 조건 글이 남는다', () => {
    const { catalog } = merge(base(), null, sample());
    expect(winner(catalog, 'chicken', '2027-01-01', 'delivery').map((g) => g.brand.id)).toEqual(['puradak']);
    const pizza = partitionRankedBrands(catalog.categories.find((c) => c.id === 'pizza')!.brands, {
      orderMethod: 'pickup',
      carrier: null,
      dateStr: '2027-01-01',
    });
    const hut = pizza.discounted[0];
    expect(hut.brand.id).toBe('pizzahut');
    expect(hut.discountAmount).toBe(10000);
    const cond = hut.conditionalPromotions.map((p) => p.promotion);
    expect(cond.map((p) => p.discountValue).sort()).toEqual([30, 50]);
    expect(cond.every((p) => p.memberCondition)).toBe(true);
  });

  it('요일 할인은 한국 날짜의 그 요일에만, 시작 전 할인은 시작일부터 나온다', () => {
    const { catalog } = merge(base(), null, sample());
    const seen = (date: string, id: string) => {
      const g = partitionRankedBrands(catalog.categories.find((c) => c.id === 'pizza')!.brands, {
        orderMethod: 'delivery',
        carrier: null,
        dateStr: date,
      });
      const b = [...g.discounted, ...g.unranked].find((x) => x.brand.id === id)!;
      return [...b.confirmedPromotions, ...b.conditionalPromotions, ...b.otherActivePromotions].map((p) => p.promotion.title);
    };
    const wed = '매주 수요일은 반올림데이 배달 할인';
    expect(seen('2027-01-05', 'banolim')).not.toContain(wed);
    expect(seen('2027-01-06', 'banolim')).toContain(wed);
    expect(seen('2027-01-02', 'pizzahut')).not.toContain('반값다 피자헛 평일 배달 할인');
    expect(seen('2027-01-03', 'youngman')).not.toContain('1월 쿠팡이츠 할인 안내');
    expect(seen('2027-01-04', 'youngman')).toContain('1월 쿠팡이츠 할인 안내');
  });

  it('뮤즈가 못 찾거나 막혀도 지우지 않고, 끝난 날이 지난 것만 내려간다', () => {
    const first = merge(base(), null, file([promo({ endDate: '2027-01-02' }), promo({ title: '상시', discountValue: 2000 })]));
    for (const over of [{ status: 'blocked' }, { status: 'no_discount' }, {}]) {
      const next = merge(first.catalog, first.state, { ...file([], over), checkedAt: '2027-01-02T06:00:00+09:00' }, '2027-01-02');
      expect(brandOf(next.catalog, 'bbq').promotions).toHaveLength(2);
    }
    expireEndedPromotions(first.catalog, '2027-01-03');
    expect(brandOf(first.catalog, 'bbq').promotions.map((p) => p.status)).toEqual(['ended', 'published']);
    // 같은 행사가 새 기간으로 다시 열리면 다시 보인다
    const again = merge(
      first.catalog,
      first.state,
      { ...file([promo({ startDate: '2027-01-03', endDate: '2027-01-20' })]), checkedAt: '2027-01-03T06:00:00+09:00' },
      '2027-01-03',
    );
    expect(brandOf(again.catalog, 'bbq').promotions[0]).toMatchObject({ status: 'published', endDate: '2027-01-20' });
    expect(brandOf(again.catalog, 'bbq').promotions).toHaveLength(2);
  });

  it('직접 고치거나 끝내거나 지운 할인은 되돌리지 않는다', () => {
    const first = merge(base(), null, file([promo(), promo({ title: '둘째', discountValue: 1000 }), promo({ title: '셋째', discountValue: 1500 })]));
    const promos = brandOf(first.catalog, 'bbq').promotions as Promotion[];
    promos[0].title = '내가 고친 제목';
    promos[1].status = 'ended';
    promos.splice(2, 1);
    const next = merge(first.catalog, first.state, {
      ...file([promo(), promo({ title: '둘째', discountValue: 1000 }), promo({ title: '셋째', discountValue: 1500 })]),
      checkedAt: '2027-01-02T06:00:00+09:00',
    });
    expect(brandOf(next.catalog, 'bbq').promotions).toEqual(promos);
  });

  it('금액이나 문구가 바뀌면 새로 늘리지 않고 고쳐 쓰고, 날마다 확인한 날을 새로 적는다', () => {
    const first = merge(base(), null, file([promo()]));
    const same = merge(first.catalog, first.state, { ...file([promo()]), checkedAt: '2027-01-02T06:00:00+09:00' }, '2027-01-02');
    expect(brandOf(same.catalog, 'bbq').promotions[0].verifiedAt).toBe('2027-01-02');
    const changed = merge(same.catalog, same.state, {
      ...file([promo({ title: '시험 4,000원 할인', discountValue: 4000 })]),
      checkedAt: '2027-01-03T06:00:00+09:00',
    }, '2027-01-03');
    expect(brandOf(changed.catalog, 'bbq').promotions).toHaveLength(1);
    expect(brandOf(changed.catalog, 'bbq').promotions[0].discountValue).toBe(4000);
  });

  it('같은 할인을 나중에 직접 넣으면 직접 넣은 것만 남는다', () => {
    const first = merge(base(), null, file([promo()]));
    const bbq = brandOf(first.catalog, 'bbq');
    bbq.promotions.push({ ...bbq.promotions[0], id: 'bbq-123', title: '직접 넣음' });
    const next = merge(first.catalog, first.state, file([promo()]));
    expect(brandOf(next.catalog, 'bbq').promotions.map((p) => p.id)).toEqual(['bbq-123']);
  });

  it('값이 하나라도 이상하면 파일 전체를 거절한다', () => {
    const bads = [
      promo({ discountType: 'percent', discountValue: 101 }),
      promo({ discountValue: -1 }),
      promo({ discountValue: '3000' }),
      promo({ sourceUrl: 'http://example.com' }),
      promo({ sourceUrl: 'javascript:alert(1)' }),
      promo({ carrier: 'ABC' }),
      promo({ daysOfWeek: ['수'] }),
      promo({ endDate: '2027-02-30' }),
      promo({ hasCondition: undefined }),
      promo({ orderMethods: [] }),
    ];
    for (const b of bads) expect(validateMuseFile(file([promo(), b]), base(), NOW), JSON.stringify(b)).not.toEqual([]);
    for (const f of [null, [], {}, { ...file([]), schemaVersion: 2 }, { ...file([]), checkedAt: '어제' }, file([], { brandId: 'nobody' })]) {
      expect(validateMuseFile(f, base(), NOW)).not.toEqual([]);
    }
    expect(validateMuseFile(file([promo()]), base(), NOW)).toEqual([]);
  });

  it('VIP 전용과 기준 메뉴가 공짜가 되는 할인은 순위에서 빠지고, 통신사 일반 할인은 들어간다', () => {
    expect(isVipOnly({ memberCondition: 'SKT 멤버십 VIP' })).toBe(true);
    expect(isVipOnly({ memberCondition: 'VIP/GOLD/SILVER, 일 1회' })).toBe(false);
    const { catalog } = merge(base(), null, file([
      promo({ carrier: 'SKT', discountValue: 9000, memberCondition: 'SKT VIP' }),
      promo({ carrier: 'SKT', discountValue: 5000, memberCondition: 'SKT 고객' }),
      promo({ discountValue: 30000 }),
    ]));
    const top = winner(catalog, 'chicken', '2027-01-01', 'delivery', 'SKT')[0];
    expect(top.brand.id).toBe('bbq');
    expect(top.discountAmount).toBe(5000);
  });

  it('23곳 파일: 이름이 다른 도미노·엽떡을 맞춰 읽고, 도미노 VIP 할인은 순위에서 빼며, 엽떡 3,000원은 남긴다', () => {
    const raw = read('automation/__tests__/muse-sample-23brands.json');
    expect(validateMuseFile(raw, base(), NOW)).toHaveLength(2);
    const muse = normalizeMuseBrands(raw);
    expect(validateMuseFile(muse, base(), NOW)).toEqual([]);
    const first = merge(base(), null, sample());
    const next = merge(first.catalog, first.state, muse);
    expect(next.report.added).toEqual(['도미노피자 · KT 멤버십 VVIP 초이스혜택', '도미노피자 · KT 멤버십 생일혜택']);
    expect(brandOf(next.catalog, 'bhc').promotions).toHaveLength(1);
    const rank = (cat: string, carrier: 'KT' | null) =>
      partitionRankedBrands(next.catalog.categories.find((c) => c.id === cat)!.brands, {
        orderMethod: 'pickup',
        carrier,
        dateStr: '2027-01-01',
      }).discounted;
    const dominos = rank('pizza', 'KT').find((g) => g.brand.id === 'dominos')!;
    expect(dominos.bestPromotion!.discountValue).toBe(15);
    // 기준 메뉴(29,400원)가 3만원 이상 조건에 못 미쳐 '조건을 바꾸면' 칸에 보입니다.
    const vvip = dominos.otherActivePromotions.find((p) => p.promotion.discountValue === 20000)!;
    expect(vvip.ineligibleReason).toContain('30,000원');
    expect(vvip.promotion.hasCondition).toBe(true);
    expect(rank('tteokbokki', null)[0]).toMatchObject({ discountAmount: 3000, brand: { id: 'yupdduk' } });
  });

  it('브랜드 요청으로 앱에서 빼도 나머지는 계속 반영되고, 5곳까지는 메뉴가 열려 있다', () => {
    const catalog = base();
    const chicken = catalog.categories.find((c) => c.id === 'chicken')!;
    chicken.minBrandsToOpen = 5;
    chicken.brands = chicken.brands.filter((b) => b.id !== 'mexicana');
    expect(validateMuseFile(normalizeMuseBrands(sample()), catalog, NOW)).not.toEqual([]);
    const muse = normalizeMuseBrands(sample(), ['mexicana']);
    expect(validateMuseFile(muse, catalog, NOW)).toEqual([]);
    expect(merge(catalog, null, muse).report.added).toHaveLength(15);
    chicken.brands = chicken.brands.slice(0, 5);
    expect(getOpenCategories(catalog).map((c) => c.id)).toContain('chicken');
    chicken.brands = chicken.brands.slice(0, 4);
    expect(getOpenCategories(catalog).map((c) => c.id)).not.toContain('chicken');
  });

  it('지금 앱이 쓰는 할인 정보도 열리는 기준 5곳, 겹치지 않는 id, 똑같은 파일 3개를 지킨다', () => {
    const texts = ['docs/catalog.json', 'public/catalog.json', 'src/data/bundledCatalog.json'].map((p) => readFileSync(join(ROOT, p), 'utf8'));
    expect(new Set(texts).size).toBe(1);
    const live: Catalog = JSON.parse(texts[0]);
    expect(live.categories.map((c) => c.minBrandsToOpen)).toEqual([5, 5, 5]);
    expect(getOpenCategories(live)).toHaveLength(3);
    const ids = live.categories.flatMap((c) => c.brands.flatMap((b) => b.promotions.map((p) => p.id)));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
