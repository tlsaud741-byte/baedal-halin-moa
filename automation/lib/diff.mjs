import { createHash } from 'node:crypto';
import { isBlockedDeliveryAppUrl } from './policy.mjs';

export function makeFingerprint(brandId, type, keyText) {
  return createHash('sha256')
    .update(`${brandId}::${type}::${String(keyText ?? '').trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 16);
}

/**
 * 끝나는 날(endDate)이 기준일(todayKst)보다 지난 발행 할인은 자동으로 ended 상태로 내립니다.
 * (새 할인 추가나 금액 변경은 절대 자동으로 하지 않습니다.)
 */
export function expireEndedPromotions(catalog, todayKst) {
  const expired = [];
  for (const cat of catalog.categories ?? []) {
    for (const brand of cat.brands ?? []) {
      for (const promo of brand.promotions ?? []) {
        if (promo.status === 'published' && promo.endDate && promo.endDate < todayKst) {
          promo.status = 'ended';
          expired.push({
            categoryId: cat.id,
            brandId: brand.id,
            brandName: brand.name,
            promoId: promo.id,
            title: promo.title,
            endDate: promo.endDate,
          });
        }
      }
    }
  }
  if (expired.length > 0) {
    catalog.updatedAt = todayKst;
  }
  return expired;
}

const AMOUNT_OR_RATE_RE = /(\d{1,3}(?:,\d{3})+\s*원|\d+\s*(?:천|만)\s*원|\d{1,2}\s*%|반값)/;

/**
 * 할인 금액이나 할인율이 보이는 행사만 위로 올리고,
 * 굿즈·이용 안내·문화 이벤트·매장 오픈처럼 금액/율이 안 보이는 행사는 접어 둡니다.
 */
export function classifyLikelyDiscount({ type, title, discountHint, detectedSummary }) {
  if (type === 'missing_candidate' || type === 'changed_candidate') {
    return true;
  }
  if (discountHint && String(discountHint).trim().length > 0) {
    return true;
  }
  const combined = `${title ?? ''} ${detectedSummary ?? ''}`;
  return AMOUNT_OR_RATE_RE.test(combined);
}

function normalizeTitle(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[\[\]().,!·~-]/g, '');
}

/**
 * 이전 스냅샷 및 현재 catalog.json과 비교해 "확인 대기" 후보만 만듭니다.
 * - new_candidate: 공식 페이지에 새로 나타난 행사 후보
 * - changed_candidate: 같은 제목인데 기간 또는 할인 문구가 바뀜
 * - missing_candidate: 기존 공식 사이트 출처 활성 할인이 현재 페이지에서 안 보임
 */
export function buildPendingCandidates({
  sourceBrand,
  catalogBrand,
  extractedItems,
  pageTextSample,
  previousSnapshotItems = [],
  existingPendingItems = [],
  todayKst,
}) {
  const existingFpMap = new Map(existingPendingItems.map((i) => [i.fingerprint, i]));
  const prevByNorm = new Map(
    previousSnapshotItems.map((item) => [normalizeTitle(item.title), item]),
  );

  const candidates = [];
  const hasBaselineSnapshot = previousSnapshotItems.length > 0;
  const catalogPromoNorms = (catalogBrand?.promotions ?? []).map((p) => normalizeTitle(p.title));

  for (const item of extractedItems) {
    // 혹시 외부 링크가 배민/쿠팡이츠/요기요여도 절대 수집 대상으로 취급하지 않음
    if (item.url && isBlockedDeliveryAppUrl(item.url)) continue;
    // 이미 끝난 과거 행사는 새 후보로 올리지 않음
    if (item.endDate && item.endDate < todayKst) continue;

    const norm = normalizeTitle(item.title);
    const prev = prevByNorm.get(norm);

    if (prev) {
      const changedPeriod =
        (prev.startDate ?? null) !== (item.startDate ?? null) ||
        (prev.endDate ?? null) !== (item.endDate ?? null);
      const changedDiscount = (prev.discountHint ?? '') !== (item.discountHint ?? '');
      if (changedPeriod || changedDiscount) {
        const fp = makeFingerprint(
          sourceBrand.brandId,
          'changed_candidate',
          `${norm}|${item.startDate ?? ''}|${item.endDate ?? ''}|${item.discountHint ?? ''}`,
        );
        if (!existingFpMap.has(fp)) {
          candidates.push({
            id: `cand-${fp}`,
            fingerprint: fp,
            type: 'changed_candidate',
            likelyDiscount: true,
            status: 'pending',
            categoryId: sourceBrand.categoryId,
            brandId: sourceBrand.brandId,
            brandName: sourceBrand.name,
            title: item.title,
            previousSummary: `${prev.startDate ?? '미상'} ~ ${prev.endDate ?? '미상'} / ${prev.discountHint || '할인 문구 없음'}`,
            detectedSummary: `${item.startDate ?? '미상'} ~ ${item.endDate ?? '미상'} / ${item.discountHint || '할인 문구 없음'}`,
            startDate: item.startDate,
            endDate: item.endDate,
            discountHint: item.discountHint || '',
            sourceUrl: item.url || sourceBrand.manualCheckUrl,
            detectedAt: todayKst,
          });
        }
      }
      continue;
    }

    // 현재 catalog.json에 유사 제목이 이미 있는 경우는 중복 생성하지 않음
    const alreadyInCatalog = catalogPromoNorms.some(
      (cn) => cn && (cn.includes(norm.slice(0, 12)) || norm.includes(cn.slice(0, 12))),
    );
    if (alreadyInCatalog) continue;

    // 첫 스냅샷이어도 할인 힌트나 기간이 있는 경우 후보로 기록(사용자가 확인 후 결정)
    if (!hasBaselineSnapshot && !item.discountHint && !item.endDate) continue;

    const fp = makeFingerprint(
      sourceBrand.brandId,
      'new_candidate',
      `${norm}|${item.endDate ?? ''}`,
    );
    if (!existingFpMap.has(fp)) {
      const detectedSummary = `${item.startDate ?? '시작일 미표기'} ~ ${item.endDate ?? '종료일 미표기'}${item.discountHint ? ` / ${item.discountHint}` : ''}`;
      candidates.push({
        id: `cand-${fp}`,
        fingerprint: fp,
        type: 'new_candidate',
        likelyDiscount: classifyLikelyDiscount({
          type: 'new_candidate',
          title: item.title,
          discountHint: item.discountHint || '',
          detectedSummary,
        }),
        status: 'pending',
        categoryId: sourceBrand.categoryId,
        brandId: sourceBrand.brandId,
        brandName: sourceBrand.name,
        title: item.title,
        detectedSummary,
        startDate: item.startDate,
        endDate: item.endDate,
        discountHint: item.discountHint || '',
        sourceUrl: item.url || sourceBrand.manualCheckUrl,
        detectedAt: todayKst,
      });
    }
  }

  // 기존 catalog.json의 공식 페이지 출처 활성 할인이 현재 공식 페이지에서 안 보이는지 점검
  const pageNorm = normalizeTitle(pageTextSample + ' ' + extractedItems.map((i) => i.title).join(' '));
  for (const promo of catalogBrand?.promotions ?? []) {
    if (promo.status !== 'published') continue;
    if (promo.endDate && promo.endDate < todayKst) continue;
    // 배달앱 수동 입력 또는 타 도메인(통신사 사이트) 출처는 브랜드 행사 페이지 부재만으로 삭제 후보화하지 않음
    if (isBlockedDeliveryAppUrl(promo.sourceUrl)) continue;
    let sameHost = false;
    try {
      const promoHost = new URL(promo.sourceUrl).hostname.replace(/^www\./, '').toLowerCase();
      sameHost = (sourceBrand.eventUrls ?? []).some((eu) => {
        const eh = new URL(eu).hostname.replace(/^www\./, '').toLowerCase();
        return promoHost === eh;
      });
    } catch {
      sameHost = false;
    }
    if (!sameHost) continue;

    const keyTokens = String(promo.title)
      .split(/\s+/)
      .map((t) => normalizeTitle(t))
      .filter((t) => t.length >= 2 && !['할인', '멤버십', '공식', '이벤트', '기본', '전등급', '혜택'].includes(t));

    const matchCount = keyTokens.filter((tk) => pageNorm.includes(tk)).length;
    if (keyTokens.length > 0 && matchCount === 0) {
      const fp = makeFingerprint(sourceBrand.brandId, 'missing_candidate', promo.id);
      if (!existingFpMap.has(fp)) {
        candidates.push({
          id: `cand-${fp}`,
          fingerprint: fp,
          type: 'missing_candidate',
          likelyDiscount: true,
          status: 'pending',
          categoryId: sourceBrand.categoryId,
          brandId: sourceBrand.brandId,
          brandName: sourceBrand.name,
          promoId: promo.id,
          title: promo.title,
          detectedSummary: '공식 행사 페이지에서 관련 문구가 더 이상 보이지 않아요. 종료 여부를 확인해 주세요.',
          startDate: promo.startDate ?? null,
          endDate: promo.endDate ?? null,
          discountHint: '',
          sourceUrl: promo.sourceUrl || sourceBrand.manualCheckUrl,
          detectedAt: todayKst,
        });
      }
    }
  }

  return candidates;
}
