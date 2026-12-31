function deepEqual(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function pickLaterDate(a, b) {
  const sa = typeof a === 'string' ? a : '';
  const sb = typeof b === 'string' ? b : '';
  if (!sa) return b;
  if (!sb) return a;
  return sb > sa ? sb : sa;
}

function mergeScalar3Way(baseVal, localVal, remoteVal) {
  const localChanged = !deepEqual(localVal, baseVal);
  const remoteChanged = !deepEqual(remoteVal, baseVal);
  if (localChanged && !remoteChanged) return localVal;
  if (!localChanged && remoteChanged) return remoteVal;
  if (localChanged && remoteChanged) return localVal;
  return localVal !== undefined ? localVal : remoteVal;
}

function mergeObjectFields3Way(baseObj, localObj, remoteObj, dateFields = new Set(), skipKeys = new Set()) {
  const keys = new Set([
    ...Object.keys(baseObj ?? {}),
    ...Object.keys(localObj ?? {}),
    ...Object.keys(remoteObj ?? {}),
  ]);
  const out = {};
  for (const key of keys) {
    if (skipKeys.has(key)) continue;
    const bv = baseObj?.[key];
    const lv = localObj?.[key];
    const rv = remoteObj?.[key];
    if (dateFields.has(key)) {
      const picked = pickLaterDate(lv, rv);
      if (picked !== undefined && picked !== '') out[key] = picked;
      continue;
    }
    const merged = mergeScalar3Way(bv, lv, rv);
    if (merged !== undefined) {
      out[key] = merged;
    }
  }
  return out;
}

function mergePromotions3Way(basePromos = [], localPromos = [], remotePromos = [], todayKst) {
  const baseMap = new Map(basePromos.map((p) => [p.id, p]));
  const localMap = new Map(localPromos.map((p) => [p.id, p]));
  const remoteMap = new Map(remotePromos.map((p) => [p.id, p]));

  const orderedIds = [];
  const seen = new Set();
  for (const list of [localPromos, remotePromos]) {
    for (const p of list) {
      if (!p?.id || seen.has(p.id)) continue;
      seen.add(p.id);
      orderedIds.push(p.id);
    }
  }

  const merged = [];
  for (const id of orderedIds) {
    const bp = baseMap.get(id);
    const lp = localMap.get(id);
    const rp = remoteMap.get(id);

    let chosen = null;

    if (!bp) {
      // 한쪽에만 새로 추가된 할인 → 추가된 쪽 유지 (양쪽 다 있으면 local 우선)
      chosen = lp ? structuredClone(lp) : structuredClone(rp);
    } else if (lp && !rp) {
      // 원격에서 삭제됨: local이 수정하지 않았으면 삭제 반영, local이 수정했으면 local 유지
      if (!deepEqual(lp, bp)) {
        chosen = structuredClone(lp);
      }
    } else if (!lp && rp) {
      // 내 컴퓨터에서 삭제됨: 원격이 수정하지 않았으면 삭제 반영, 원격이 수정했으면 원격 유지
      if (!deepEqual(rp, bp)) {
        chosen = structuredClone(rp);
      }
    } else if (lp && rp) {
      const localChanged = !deepEqual(lp, bp);
      const remoteChanged = !deepEqual(rp, bp);
      if (!localChanged && remoteChanged) {
        // 원격에서만 바뀐 할인(예: 새벽에 자동 종료됨) → 원격 사용
        chosen = structuredClone(rp);
      } else if (localChanged && !remoteChanged) {
        // 내 컴퓨터에서만 바뀐 할인 → 내 컴퓨터 사용
        chosen = structuredClone(lp);
      } else if (localChanged && remoteChanged) {
        // 양쪽에서 다 바뀐 할인 → 내 컴퓨터(사용자 수정) 우선
        chosen = structuredClone(lp);
        // 단, verifiedAt은 더 늦은 날짜 보존
        if (lp.verifiedAt || rp.verifiedAt) {
          chosen.verifiedAt = pickLaterDate(lp.verifiedAt, rp.verifiedAt);
        }
      } else {
        chosen = structuredClone(lp);
      }
    }

    if (!chosen) continue;

    // 끝난 날이 지난 할인은 반드시 내린 상태(ended)로 유지
    if (todayKst && chosen.endDate && chosen.endDate < todayKst && chosen.status === 'published') {
      chosen.status = 'ended';
    }

    merged.push(chosen);
  }

  return merged;
}

function mergeBrand3Way(baseBrand, localBrand, remoteBrand, todayKst) {
  if (!localBrand) return structuredClone(remoteBrand);
  if (!remoteBrand) return structuredClone(localBrand);

  const merged = mergeObjectFields3Way(
    baseBrand,
    localBrand,
    remoteBrand,
    new Set(['priceVerifiedAt']),
    new Set(['promotions']),
  );

  merged.promotions = mergePromotions3Way(
    baseBrand?.promotions ?? [],
    localBrand?.promotions ?? [],
    remoteBrand?.promotions ?? [],
    todayKst,
  );
  return merged;
}

function mergeCategory3Way(baseCat, localCat, remoteCat, todayKst) {
  if (!localCat) return structuredClone(remoteCat);
  if (!remoteCat) return structuredClone(localCat);

  const merged = mergeObjectFields3Way(
    baseCat,
    localCat,
    remoteCat,
    new Set(),
    new Set(['brands']),
  );

  const baseBrands = new Map((baseCat?.brands ?? []).map((b) => [b.id, b]));
  const localBrands = new Map((localCat?.brands ?? []).map((b) => [b.id, b]));
  const remoteBrands = new Map((remoteCat?.brands ?? []).map((b) => [b.id, b]));

  const orderedIds = [];
  const seen = new Set();
  for (const list of [localCat?.brands ?? [], remoteCat?.brands ?? []]) {
    for (const b of list) {
      if (!b?.id || seen.has(b.id)) continue;
      seen.add(b.id);
      orderedIds.push(b.id);
    }
  }

  merged.brands = orderedIds.map((id) =>
    mergeBrand3Way(baseBrands.get(id), localBrands.get(id), remoteBrands.get(id), todayKst),
  );
  return merged;
}

/**
 * catalog.json을 글자 줄이 아니라 카테고리/브랜드/할인 id 기준으로 3-way 자동 병합합니다.
 */
export function mergeCatalog3Way(baseCatalog, localCatalog, remoteCatalog, todayKst) {
  if (!localCatalog) return structuredClone(remoteCatalog);
  if (!remoteCatalog) return structuredClone(localCatalog);

  const merged = mergeObjectFields3Way(
    baseCatalog,
    localCatalog,
    remoteCatalog,
    new Set(['updatedAt']),
    new Set(['categories']),
  );

  const baseCats = new Map((baseCatalog?.categories ?? []).map((c) => [c.id, c]));
  const localCats = new Map((localCatalog?.categories ?? []).map((c) => [c.id, c]));
  const remoteCats = new Map((remoteCatalog?.categories ?? []).map((c) => [c.id, c]));

  const orderedCatIds = [];
  const seen = new Set();
  for (const list of [localCatalog?.categories ?? [], remoteCatalog?.categories ?? []]) {
    for (const c of list) {
      if (!c?.id || seen.has(c.id)) continue;
      seen.add(c.id);
      orderedCatIds.push(c.id);
    }
  }

  merged.categories = orderedCatIds.map((id) =>
    mergeCategory3Way(baseCats.get(id), localCats.get(id), remoteCats.get(id), todayKst),
  );

  // updatedAt은 반드시 양쪽 중 더 늦은 날짜 사용
  merged.updatedAt = pickLaterDate(localCatalog.updatedAt, remoteCatalog.updatedAt) || todayKst;
  return merged;
}

function getPendingKey(item) {
  return item?.fingerprint || item?.id || '';
}

function isResolvedStatus(status) {
  return status === 'approved' || status === 'rejected';
}

/**
 * pending-review.json을 fingerprint/id 기준으로 자동 병합합니다.
 * 이미 확인(approved)하거나 거절(rejected)한 항목은 절대 다시 대기(pending)로 되돌리지 않습니다.
 */
export function mergePendingReview3Way(_basePending, localPending, remotePending) {
  if (!localPending) return structuredClone(remotePending);
  if (!remotePending) return structuredClone(localPending);

  const localRunAt = typeof localPending.lastRunAt === 'string' ? localPending.lastRunAt : '';
  const remoteRunAt = typeof remotePending.lastRunAt === 'string' ? remotePending.lastRunAt : '';
  const remoteIsNewerRun = remoteRunAt > localRunAt;

  // expiredHistory 중복 제거 합집합 (최신순 최대 50건)
  const expMap = new Map();
  for (const entry of [...(remotePending.expiredHistory ?? []), ...(localPending.expiredHistory ?? [])]) {
    const key = `${entry?.promoId ?? ''}::${entry?.expiredAt ?? ''}`;
    if (!key || expMap.has(key)) continue;
    expMap.set(key, structuredClone(entry));
  }
  const expiredHistory = Array.from(expMap.values())
    .sort((a, b) => String(b.expiredAt ?? '').localeCompare(String(a.expiredAt ?? '')))
    .slice(0, 50);

  // items 병합 (fingerprint / id 기준)
  const localItemMap = new Map();
  for (const item of localPending.items ?? []) {
    const k = getPendingKey(item);
    if (k) localItemMap.set(k, item);
  }
  const remoteItemMap = new Map();
  for (const item of remotePending.items ?? []) {
    const k = getPendingKey(item);
    if (k) remoteItemMap.set(k, item);
  }

  const orderedKeys = [];
  const seenKeys = new Set();
  for (const list of [remotePending.items ?? [], localPending.items ?? []]) {
    for (const item of list) {
      const k = getPendingKey(item);
      if (!k || seenKeys.has(k)) continue;
      seenKeys.add(k);
      orderedKeys.push(k);
    }
  }

  const items = orderedKeys
    .map((k) => {
      const li = localItemMap.get(k);
      const ri = remoteItemMap.get(k);
      if (li && !ri) return structuredClone(li);
      if (!li && ri) return structuredClone(ri);

      // 이미 처리(approved/rejected)된 상태는 절대 pending으로 되돌리지 않음
      if (isResolvedStatus(li.status) && !isResolvedStatus(ri.status)) {
        return structuredClone(li);
      }
      if (!isResolvedStatus(li.status) && isResolvedStatus(ri.status)) {
        return structuredClone(ri);
      }
      if (isResolvedStatus(li.status) && isResolvedStatus(ri.status)) {
        // 양쪽 다 처리했으면 내 컴퓨터(사용자 선택) 우선
        return structuredClone(li);
      }

      // 양쪽 다 pending이면 최신 감지 항목 유지
      const lDate = String(li.detectedAt ?? '');
      const rDate = String(ri.detectedAt ?? '');
      return rDate >= lDate ? structuredClone(ri) : structuredClone(li);
    })
    .slice(0, 200);

  // brandStatuses 병합 (manualCheckedAt 보존)
  const statusKey = (b) => `${b?.categoryId ?? ''}:${b?.brandId ?? ''}`;
  const localStatusMap = new Map((localPending.brandStatuses ?? []).map((b) => [statusKey(b), b]));
  const remoteStatusMap = new Map((remotePending.brandStatuses ?? []).map((b) => [statusKey(b), b]));

  const orderedStatusKeys = [];
  const seenStatusKeys = new Set();
  for (const list of [remotePending.brandStatuses ?? [], localPending.brandStatuses ?? []]) {
    for (const b of list) {
      const k = statusKey(b);
      if (!k || seenStatusKeys.has(k)) continue;
      seenStatusKeys.add(k);
      orderedStatusKeys.push(k);
    }
  }

  const brandStatuses = orderedStatusKeys.map((k) => {
    const ls = localStatusMap.get(k);
    const rs = remoteStatusMap.get(k);
    if (ls && !rs) return structuredClone(ls);
    if (!ls && rs) return structuredClone(rs);

    const lCheck = String(ls.checkedAt ?? '');
    const rCheck = String(rs.checkedAt ?? '');
    const chosen = rCheck >= lCheck ? structuredClone(rs) : structuredClone(ls);
    const manualCheckedAt = pickLaterDate(ls.manualCheckedAt, rs.manualCheckedAt);
    if (manualCheckedAt) chosen.manualCheckedAt = manualCheckedAt;
    return chosen;
  });

  return {
    schemaVersion: localPending.schemaVersion ?? remotePending.schemaVersion ?? 1,
    lastRunAt: remoteIsNewerRun ? remotePending.lastRunAt : localPending.lastRunAt,
    lastRunDateKst: pickLaterDate(localPending.lastRunDateKst, remotePending.lastRunDateKst) || null,
    lastExpiredCount: remoteIsNewerRun
      ? (remotePending.lastExpiredCount ?? 0)
      : (localPending.lastExpiredCount ?? 0),
    expiredHistory,
    items,
    brandStatuses,
  };
}
