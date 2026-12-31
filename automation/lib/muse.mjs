import { createHash } from 'node:crypto';

const DAY_NUMBERS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const CARRIERS = ['SKT', 'KT', 'LGU'];
const MAX_FIXED_WON = 50_000;
const DELIVERY_APPS = [
  ['배달의민족', /배달의\s*민족|배민/],
  ['쿠팡이츠', /쿠팡\s*이츠/],
  ['요기요', /요기요/],
  ['땡겨요', /땡겨요/],
];
// 뮤즈 파일과 앱이 다르게 부르는 브랜드 (뮤즈 이름: 앱 이름)
const BRAND_ALIASES = { domino: 'dominos', yeopdduk: 'yupdduk' };
const METHOD_UNKNOWN_RE = /배달\s*\/\s*포장 안 적혀 있음/;

export function toKstDate(value) {
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  return new Date(ms + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function isRealDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function isHttpsUrl(value) {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/** 뮤즈가 쓰는 브랜드 이름을 앱 이름으로 맞추고, 요청으로 앱에서 뺀 브랜드는 걸러 냅니다. */
export function normalizeMuseBrands(data, removedBrands = []) {
  if (!Array.isArray(data?.brands)) return data;
  return {
    ...data,
    brands: data.brands
      .map((b) => (Object.hasOwn(BRAND_ALIASES, b?.brandId) ? { ...b, brandId: BRAND_ALIASES[b.brandId] } : b))
      .filter((b) => !removedBrands.includes(b?.brandId)),
  };
}

/** 문제가 하나라도 있으면 파일 전체를 반영하지 않습니다. 빈 배열이면 정상입니다. */
export function validateMuseFile(data, catalog, now = new Date()) {
  const errors = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) return ['파일 모양이 올바르지 않아요.'];
  if (data.schemaVersion !== 1) errors.push(`모르는 schemaVersion: ${data.schemaVersion}`);
  const checkedMs = typeof data.checkedAt === 'string' ? Date.parse(data.checkedAt) : NaN;
  if (Number.isNaN(checkedMs)) errors.push('checkedAt 시각이 올바르지 않아요.');
  else if (checkedMs > now.getTime() + 60 * 60 * 1000) errors.push('checkedAt이 미래 시각이에요.');
  if (!Array.isArray(data.brands) || data.brands.length === 0) return [...errors, 'brands 목록이 비어 있어요.'];

  const known = new Set(catalog.categories.flatMap((c) => c.brands.map((b) => `${c.id}:${b.id}`)));
  const seen = new Set();
  for (const brand of data.brands) {
    const key = `${brand?.categoryId}:${brand?.brandId}`;
    if (!known.has(key)) {
      errors.push(`모르는 브랜드: ${key}`);
      continue;
    }
    if (seen.has(key)) errors.push(`브랜드가 두 번 나와요: ${key}`);
    seen.add(key);
    if (typeof brand.status !== 'string') errors.push(`${key}: status가 없어요.`);
    if (!Array.isArray(brand.promotions)) {
      errors.push(`${key}: promotions 목록이 없어요.`);
      continue;
    }
    brand.promotions.forEach((p, i) => {
      const bad = (msg) => errors.push(`${key} ${i + 1}번째 할인: ${msg}`);
      if (!p || typeof p !== 'object') return bad('모양이 올바르지 않아요.');
      if (typeof p.title !== 'string' || !p.title.trim() || p.title.length > 120) bad('제목이 이상해요.');
      if (
        !Array.isArray(p.orderMethods) ||
        p.orderMethods.length === 0 ||
        p.orderMethods.some((m) => m !== 'delivery' && m !== 'pickup')
      ) {
        bad('주문 방법이 이상해요.');
      }
      const max = p.discountType === 'percent' ? 100 : p.discountType === 'fixed' ? MAX_FIXED_WON : 0;
      if (!Number.isFinite(p.discountValue) || p.discountValue <= 0 || p.discountValue > max) {
        bad(`할인 값이 이상해요(${p.discountType} ${p.discountValue}).`);
      }
      if (typeof p.isUpTo !== 'boolean' || typeof p.hasCondition !== 'boolean') {
        bad('isUpTo/hasCondition은 true나 false여야 해요.');
      }
      if (p.carrier !== null && !CARRIERS.includes(p.carrier)) bad(`모르는 통신사: ${p.carrier}`);
      if (p.minOrderAmount !== null && !(Number.isFinite(p.minOrderAmount) && p.minOrderAmount >= 0)) {
        bad('최소 주문 금액이 이상해요.');
      }
      if (p.memberCondition !== null && (typeof p.memberCondition !== 'string' || p.memberCondition.length > 500)) {
        bad('조건 글이 이상해요.');
      }
      for (const f of ['startDate', 'endDate']) {
        if (p[f] !== null && !isRealDate(p[f])) bad(`${f} 날짜가 이상해요.`);
      }
      if (p.startDate && p.endDate && p.startDate > p.endDate) bad('시작일이 종료일보다 늦어요.');
      if (!isHttpsUrl(p.sourceUrl)) bad('https 주소가 아니에요.');
      if (
        p.daysOfWeek !== null &&
        (!Array.isArray(p.daysOfWeek) || p.daysOfWeek.length === 0 || p.daysOfWeek.some((d) => !Object.hasOwn(DAY_NUMBERS, d)))
      ) {
        bad('요일이 이상해요.');
      }
    });
  }
  return errors;
}

function textOf(p) {
  return `${p.title ?? ''} ${p.channel ?? ''} ${p.memberCondition ?? ''}`;
}

function deliveryAppOf(p) {
  // 직접 넣은 할인의 조건 글에는 "배달앱 불가" 같은 말이 있을 수 있어 제목과 채널을 먼저 봅니다.
  const main = `${p.title ?? ''} ${p.channel ?? ''}`;
  const found =
    DELIVERY_APPS.find(([, re]) => re.test(main)) ??
    DELIVERY_APPS.find(([name]) => new RegExp(`${name}[^,·]*주문`).test(p.memberCondition ?? ''));
  return found?.[0] ?? '';
}

/** VIP만 받는 할인인지. "VIP/GOLD/SILVER"처럼 일반 등급도 적혀 있으면 전용이 아닙니다. */
export function isVipOnly(p) {
  const text = textOf(p);
  if (!/VIP/i.test(text)) return false;
  if (/VIP[^,·]*전용/i.test(text)) return true;
  return !/GOLD|SILVER|골드|실버|일반|우수|전\s*등급|모든 등급|VGS/i.test(text);
}

function squash(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

export function convertMusePromo(p, brand, verifiedAt) {
  const app = deliveryAppOf(p);
  const rawCondition = squash(p.memberCondition);
  const methodUnknown = METHOD_UNKNOWN_RE.test(rawCondition);
  const memberCondition = rawCondition
    .split(/,\s+/)
    .filter((part) => !METHOD_UNKNOWN_RE.test(part))
    .join(', ');
  const statedMin = rawCondition.match(/(\d{1,3}(?:,\d{3})+)원 이상/);
  const minOrderAmount = p.minOrderAmount || (statedMin ? Number(statedMin[1].replaceAll(',', '')) : 0);
  const isCashbag = /(OK|오케이)\s*캐[쉬시]백/i.test(textOf(p));
  // 최소 주문 금액 없이 기준 메뉴가 공짜가 되는 할인은 빠진 조건이 있다고 보고 순위에서 뺍니다.
  const coversWholePrice =
    !minOrderAmount && (p.discountType === 'fixed' ? p.discountValue >= brand.basePrice : p.discountValue >= 100);

  let channel = '공식 홈페이지/앱';
  if (app) channel = app;
  else if (p.carrier) channel = `${p.carrier === 'LGU' ? 'LG U+' : p.carrier} 멤버십`;
  else if (isCashbag) channel = 'OK캐쉬백';

  const promo = {
    title: squash(p.title),
    channel,
    orderMethods: ['delivery', 'pickup'].filter((m) => p.orderMethods.includes(m)),
    discountType: p.discountType,
    discountValue: p.discountValue,
    isUpTo: p.isUpTo,
    hasCondition: p.hasCondition || isCashbag || isVipOnly(p) || coversWholePrice,
    carrier: p.carrier,
  };
  if (p.daysOfWeek) {
    promo.daysOfWeek = [...new Set(p.daysOfWeek.map((d) => DAY_NUMBERS[d]))].sort((a, b) => a - b);
  }
  if (minOrderAmount) promo.minOrderAmount = minOrderAmount;
  if (memberCondition) promo.memberCondition = memberCondition;
  Object.assign(promo, {
    startDate: p.startDate,
    endDate: p.endDate,
    sourceName: `${brand.name} 공식 안내`,
    sourceUrl: p.sourceUrl,
    verifiedAt,
    status: 'published',
  });
  if (methodUnknown) {
    promo.note = '배달·포장 중 어디에 되는지는 안내에 적혀 있지 않아요. 주문 전에 확인해 주세요.';
  }
  return promo;
}

const normTitle = (p) => String(p.title ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const titleWithoutNumbers = (p) => normTitle(p).replace(/\d+/g, '');
const daysKey = (p) => (p.daysOfWeek ?? []).join(',');
const overlaps = (a, b) => a.orderMethods.some((m) => b.orderMethods.includes(m));

function dealKey(p) {
  return [
    p.carrier ?? '',
    p.discountType,
    p.discountValue,
    [...p.orderMethods].sort().join('+'),
    daysKey(p),
    deliveryAppOf(p),
  ].join('|');
}

function isSameDealAsManual(muse, manual, todayKst) {
  // 기간이 지나 끝난 옛 행사는 새 행사를 막지 않지만, 사용자가 직접 끝낸 할인은 되살리지 않습니다.
  if (manual.endDate && manual.endDate < todayKst) return false;
  if ((muse.carrier ?? null) !== (manual.carrier ?? null) || !overlaps(muse, manual)) return false;
  if (deliveryAppOf(muse) !== deliveryAppOf(manual)) return false;
  if (daysKey(muse) !== daysKey(manual)) return false;
  if (muse.discountType !== manual.discountType) return false;
  if (muse.discountValue === manual.discountValue) return true;
  // 통신사 기본 할인은 값이 서로 달라도 같은 제휴로 보고 직접 넣은 쪽을 믿습니다. 생일 혜택처럼 조건이 따로 붙은 것은 별개입니다.
  const isRegularCarrierDeal = muse.carrier && !manual.hasCondition && (!muse.hasCondition || isVipOnly(muse));
  return Boolean(isRegularCarrierDeal) && isVipOnly(muse) === isVipOnly(manual);
}

function comparable(p, todayKst) {
  const { verifiedAt: _v, status, ...rest } = p;
  const autoEnded = status === 'ended' && p.endDate && p.endDate < todayKst;
  const out = { ...rest, status: autoEnded ? 'published' : status };
  return JSON.stringify(Object.keys(out).filter((k) => out[k] !== undefined).sort().map((k) => [k, out[k]]));
}

/**
 * 뮤즈 할인을 catalog에 합칩니다. state에는 마지막으로 자동 반영한 모습을 남겨,
 * 관리 화면에서 고치거나 지운 할인을 다음 날 되돌리지 않게 합니다.
 * 뮤즈 파일에서 사라진 할인은 지우지 않습니다.
 */
export function mergeMuseIntoCatalog({ catalog: inputCatalog, state: inputState, muse, exclusions = [], todayKst }) {
  const catalog = structuredClone(inputCatalog);
  const state = structuredClone(inputState ?? { schemaVersion: 1, lastCheckedAt: null, promotions: {} });
  const report = { added: [], updated: [], confirmed: [], skipped: [], removedDuplicates: [] };

  if (state.lastCheckedAt && Date.parse(muse.checkedAt) < Date.parse(state.lastCheckedAt)) {
    report.skipped.push({ title: '파일 전체', reason: '이미 더 새로운 파일을 반영했어요.' });
    return { catalog, state, report, changed: false };
  }
  const verifiedAt = toKstDate(muse.checkedAt);

  for (const museBrand of muse.brands) {
    const brand = catalog.categories
      .find((c) => c.id === museBrand.categoryId)
      .brands.find((b) => b.id === museBrand.brandId);
    const tracked = Object.entries(state.promotions).filter(([, s]) => s.brandId === brand.id);
    const trackedIds = new Set(tracked.map(([id]) => id));
    const manual = brand.promotions.filter((p) => !trackedIds.has(p.id));
    const label = (p) => `${brand.name} · ${p.title}`;

    // 사용자가 같은 할인을 나중에 직접 넣었으면 자동으로 넣었던 쪽을 치웁니다.
    for (const [id, s] of tracked) {
      const current = brand.promotions.find((p) => p.id === id);
      if (!current || comparable(current, todayKst) !== comparable(s.promo, todayKst)) continue;
      if (!manual.some((m) => isSameDealAsManual(current, m, todayKst))) continue;
      brand.promotions = brand.promotions.filter((p) => p.id !== id);
      delete state.promotions[id];
      trackedIds.delete(id);
      report.removedDuplicates.push(label(current));
    }

    if (museBrand.status !== 'ok') continue;

    const incoming = [];
    const seen = new Set();
    for (const raw of museBrand.promotions) {
      const promo = convertMusePromo(raw, brand, verifiedAt);
      const skip = (reason) => report.skipped.push({ title: label(promo), reason });
      const excluded = exclusions.find((e) => e.brandId === brand.id && (e.carrier ?? null) === promo.carrier);
      const uniq = `${dealKey(promo)}|${normTitle(promo)}`;
      if (promo.endDate && promo.endDate < todayKst) skip('이미 끝난 할인');
      else if (excluded) skip(`제외 목록: ${excluded.reason}`);
      else if (seen.has(uniq)) skip('파일 안에서 중복');
      else if (manual.some((m) => isSameDealAsManual(promo, m, todayKst))) skip('앱에 이미 있는 할인');
      else {
        seen.add(uniq);
        incoming.push(promo);
      }
    }

    // 문구나 금액이 조금 바뀌어도 같은 할인으로 이어지도록 엄격한 기준부터 차례로 짝을 찾습니다.
    const matches = new Map();
    const free = new Set(trackedIds);
    const passes = [
      (a, b) => dealKey(a) === dealKey(b) && normTitle(a) === normTitle(b),
      (a, b) => dealKey(a) === dealKey(b),
      (a, b) =>
        titleWithoutNumbers(a) === titleWithoutNumbers(b) &&
        a.carrier === b.carrier &&
        isVipOnly(a) === isVipOnly(b) &&
        deliveryAppOf(a) === deliveryAppOf(b) &&
        overlaps(a, b),
    ];
    for (const isMatch of passes) {
      for (const promo of incoming) {
        if (matches.has(promo)) continue;
        const id = [...free].find((k) => isMatch(promo, state.promotions[k].promo));
        if (!id) continue;
        matches.set(promo, id);
        free.delete(id);
      }
    }

    for (const promo of incoming) {
      const matchedId = matches.get(promo);
      if (!matchedId) {
        const hash = createHash('sha256').update(`${dealKey(promo)}|${normTitle(promo)}`).digest('hex').slice(0, 10);
        let id = `${brand.id}-muse-${hash}`;
        for (let n = 2; brand.promotions.some((p) => p.id === id) || state.promotions[id]; n += 1) {
          id = `${brand.id}-muse-${hash}-${n}`;
        }
        const next = { id, ...promo };
        brand.promotions.push(next);
        state.promotions[id] = { brandId: brand.id, promo: structuredClone(next) };
        report.added.push(label(next));
        continue;
      }
      const index = brand.promotions.findIndex((p) => p.id === matchedId);
      const last = state.promotions[matchedId].promo;
      if (index < 0) {
        report.skipped.push({ title: label(promo), reason: '직접 지운 할인' });
        continue;
      }
      const current = brand.promotions[index];
      if (comparable(current, todayKst) !== comparable(last, todayKst)) {
        report.skipped.push({ title: label(promo), reason: '직접 고친 할인' });
        continue;
      }
      const next = { id: matchedId, ...promo };
      const contentChanged = comparable(next, todayKst) !== comparable(current, todayKst);
      brand.promotions[index] = next;
      state.promotions[matchedId].promo = structuredClone(next);
      (contentChanged ? report.updated : report.confirmed).push(label(next));
    }
  }

  const changed = JSON.stringify(catalog) !== JSON.stringify(inputCatalog);
  if (changed) catalog.updatedAt = todayKst;
  state.lastCheckedAt = muse.checkedAt;
  return { catalog, state, report, changed };
}
