import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPendingCandidates, expireEndedPromotions } from './lib/diff.mjs';
import { extractPromoItems } from './lib/parser.mjs';
import { detectBlockOrCaptcha, isBlockedDeliveryAppUrl, isPathAllowedByRobots } from './lib/policy.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const SOURCES_PATH = join(__dirname, 'brand-sources.json');
const PENDING_PATH = join(__dirname, 'pending-review.json');
const SNAPSHOT_PATH = join(__dirname, 'last-snapshot.json');

const CATALOG_PATHS = [
  join(ROOT, 'docs', 'catalog.json'),
  join(ROOT, 'public', 'catalog.json'),
  join(ROOT, 'src', 'data', 'bundledCatalog.json'),
];

const DRY_RUN = process.argv.includes('--dry-run');
const FETCH_TIMEOUT_MS = 10000;

function getTodayKst() {
  const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

function readJson(path, fallback) {
  try {
    if (!existsSync(path)) return fallback;
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}

async function fetchText(url, userAgent) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': userAgent,
        Accept: 'text/html,text/plain;q=0.9,*/*;q=0.8',
      },
      signal: controller.signal,
    });
    const buffer = await res.arrayBuffer();
    const ct = res.headers.get('content-type') ?? '';
    let charset = 'utf-8';
    const m = ct.match(/charset=([\w-]+)/i);
    if (m) {
      charset = m[1].toLowerCase();
    } else {
      const headAscii = Buffer.from(buffer.slice(0, 3000)).toString('ascii').toLowerCase();
      if (headAscii.includes('euc-kr') || headAscii.includes('ks_c_5601')) {
        charset = 'euc-kr';
      }
    }
    let text = '';
    try {
      text = new TextDecoder(charset).decode(buffer);
    } catch {
      text = new TextDecoder('utf-8').decode(buffer);
    }
    return { status: res.status, text, finalUrl: res.url };
  } finally {
    clearTimeout(timer);
  }
}

function writeCatalogSynced(catalog) {
  const formatted = `${JSON.stringify(catalog, null, 2)}\n`;
  for (const p of CATALOG_PATHS) {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, formatted, 'utf8');
  }
}

async function run() {
  const todayKst = getTodayKst();
  const sources = readJson(SOURCES_PATH, null);
  if (!sources || !Array.isArray(sources.brands)) {
    throw new Error('automation/brand-sources.json을 읽을 수 없어요.');
  }

  const catalog = readJson(CATALOG_PATHS[0], null) ?? readJson(CATALOG_PATHS[1], null);
  if (!catalog) {
    throw new Error('catalog.json을 찾을 수 없어요.');
  }

  const prevPending = readJson(PENDING_PATH, {
    schemaVersion: 1,
    lastRunAt: null,
    lastExpiredCount: 0,
    items: [],
    brandStatuses: [],
  });
  const prevSnapshot = readJson(SNAPSHOT_PATH, { updatedAt: null, brands: {} });

  // 1. 끝나는 날이 지난 할인만 자동 종료 (새 할인 추가·수정은 절대 자동 반영 금지)
  const expiredPromos = expireEndedPromotions(catalog, todayKst);

  const brandMap = new Map();
  for (const cat of catalog.categories ?? []) {
    for (const b of cat.brands ?? []) {
      brandMap.set(`${cat.id}:${b.id}`, b);
    }
  }

  const newCandidates = [];
  const nextBrandStatuses = [];
  const nextSnapshotBrands = { ...(prevSnapshot.brands ?? {}) };
  const robotsCache = new Map();
  const extraBlocked = sources.blockedDeliveryAppHosts ?? [];

  for (const src of sources.brands) {
    const baseStatus = {
      categoryId: src.categoryId,
      brandId: src.brandId,
      name: src.name,
      autoEnabled: Boolean(src.autoEnabled),
      robotsStatus: src.robotsStatus,
      termsStatus: src.termsStatus,
      manualCheckUrl: src.manualCheckUrl,
      checkedAt: todayKst,
    };

    if (!src.autoEnabled || !Array.isArray(src.eventUrls) || src.eventUrls.length === 0) {
      nextBrandStatuses.push({
        ...baseStatus,
        status: 'manual_required',
        reason: src.manualReason || '자동 확인 비활성화 (직접 확인 필요)',
      });
      continue;
    }

    const extractedAll = [];
    const pageTextParts = [];
    let blockedReason = '';

    for (const eventUrl of src.eventUrls) {
      // 배달앱 3사 차단 목록 원천 거부
      if (isBlockedDeliveryAppUrl(eventUrl, extraBlocked)) {
        blockedReason = '배달앱(배민·쿠팡이츠·요기요) 자동 수집 금지';
        break;
      }

      let origin = '';
      try {
        origin = new URL(eventUrl).origin;
      } catch {
        blockedReason = '올바르지 않은 행사 페이지 주소';
        break;
      }

      // 2. robots.txt 먼저 확인 (막혀 있으면 우회 없이 즉시 중단)
      if (!robotsCache.has(origin)) {
        try {
          const rRes = await fetchText(`${origin}/robots.txt`, sources.userAgent);
          if (rRes.status === 200) {
            robotsCache.set(origin, { ok: true, text: rRes.text });
          } else if (rRes.status === 404) {
            robotsCache.set(origin, { ok: true, text: '' });
          } else {
            robotsCache.set(origin, { ok: false, reason: `robots.txt 응답 오류(HTTP ${rRes.status})` });
          }
        } catch (err) {
          robotsCache.set(origin, { ok: false, reason: `robots.txt 접속 실패(${err?.name ?? 'error'})` });
        }
      }

      const robotsEntry = robotsCache.get(origin);
      if (!robotsEntry.ok) {
        blockedReason = robotsEntry.reason;
        break;
      }
      if (robotsEntry.text && !isPathAllowedByRobots(robotsEntry.text, eventUrl, sources.userAgent)) {
        blockedReason = 'robots.txt에서 이 경로의 자동 확인을 막아 둠';
        break;
      }

      // 3. 허용된 공식 행사 페이지 1회 요청
      try {
        const res = await fetchText(eventUrl, sources.userAgent);
        const blockCheck = detectBlockOrCaptcha(res.status, res.text);
        if (blockCheck.blocked) {
          blockedReason = blockCheck.reason;
          break;
        }
        if (res.status >= 400) {
          blockedReason = `행사 페이지 HTTP ${res.status} 오류`;
          break;
        }
        const parsed = extractPromoItems(res.text, res.finalUrl || eventUrl);
        extractedAll.push(...parsed.items);
        pageTextParts.push(parsed.pageTextSample);
      } catch (err) {
        blockedReason = `접속 실패(${err?.name ?? 'error'})`;
        break;
      }
    }

    if (blockedReason) {
      nextBrandStatuses.push({
        ...baseStatus,
        status: 'manual_required',
        reason: blockedReason,
      });
      continue;
    }

    const catalogBrand = brandMap.get(`${src.categoryId}:${src.brandId}`) ?? null;
    const prevItems = prevSnapshot.brands?.[`${src.categoryId}:${src.brandId}`] ?? [];
    const brandCandidates = buildPendingCandidates({
      sourceBrand: src,
      catalogBrand,
      extractedItems: extractedAll,
      pageTextSample: pageTextParts.join(' '),
      previousSnapshotItems: prevItems,
      existingPendingItems: [...(prevPending.items ?? []), ...newCandidates],
      todayKst,
    });

    newCandidates.push(...brandCandidates);
    nextSnapshotBrands[`${src.categoryId}:${src.brandId}`] = extractedAll.map((it) => ({
      title: it.title,
      startDate: it.startDate,
      endDate: it.endDate,
      discountHint: it.discountHint,
      url: it.url,
    }));

    nextBrandStatuses.push({
      ...baseStatus,
      status: 'auto_checked',
      extractedCount: extractedAll.length,
      newCandidateCount: brandCandidates.length,
      reason:
        extractedAll.length > 0
          ? `정상 확인 (행사 후보 ${extractedAll.length}건 읽음)`
          : '접속 성공 · 정적 HTML에 추출된 할인 문구 없음',
    });
  }

  const nextPending = {
    schemaVersion: 1,
    lastRunAt: new Date().toISOString(),
    lastRunDateKst: todayKst,
    lastExpiredCount: expiredPromos.length,
    expiredHistory: [
      ...expiredPromos.map((e) => ({ ...e, expiredAt: todayKst })),
      ...(prevPending.expiredHistory ?? []),
    ].slice(0, 50),
    items: [...newCandidates, ...(prevPending.items ?? [])].slice(0, 200),
    brandStatuses: nextBrandStatuses,
  };

  const nextSnapshot = {
    updatedAt: todayKst,
    brands: nextSnapshotBrands,
  };

  const autoOk = nextBrandStatuses.filter((b) => b.status === 'auto_checked').length;
  const manualCnt = nextBrandStatuses.filter((b) => b.status === 'manual_required').length;

  console.log(`[공식 행사 확인 결과 · ${todayKst}]${DRY_RUN ? ' (미리보기 --dry-run)' : ''}`);
  console.log(`- 자동 확인 완료: ${autoOk}곳`);
  console.log(`- 직접 확인 필요: ${manualCnt}곳`);
  console.log(`- 새로 쌓인 확인 대기: ${newCandidates.length}건 (기존 포함 전체 ${nextPending.items.filter((i) => i.status === 'pending').length}건 대기중)`);
  console.log(`- 자동 종료된 행사: ${expiredPromos.length}건`);

  if (!DRY_RUN) {
    if (expiredPromos.length > 0) {
      writeCatalogSynced(catalog);
    }
    mkdirSync(dirname(PENDING_PATH), { recursive: true });
    writeFileSync(PENDING_PATH, `${JSON.stringify(nextPending, null, 2)}\n`, 'utf8');
    writeFileSync(SNAPSHOT_PATH, `${JSON.stringify(nextSnapshot, null, 2)}\n`, 'utf8');
    console.log('- 저장 완료: automation/pending-review.json, automation/last-snapshot.json');
  }
}

run().catch((err) => {
  console.error('[오류]', err?.message ?? err);
  process.exit(1);
});
