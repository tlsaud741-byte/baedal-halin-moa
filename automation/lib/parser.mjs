const PROMO_KEYWORDS = /(할인|프로모션|쿠폰|멤버십|혜택|통신사|SKT|KT|LG\s*U\+|T\s*멤버십|원\s*할인|%|이벤트)/i;
const DATE_RANGE_RE = /(20\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2})\s*[~～-]\s*(20\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2})/;
const DISCOUNT_HINT_RE = /(최대\s*)?\d{1,2}(?:,\d{3})+\s*원\s*할인|\d{1,2}\s*%\s*할인|\d천원\s*할인|\d만원\s*할인/;

function decodeEntities(text) {
  return String(text ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function stripTags(html) {
  return decodeEntities(
    String(html ?? '')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeDate(y, m, d) {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function extractDateRange(text) {
  const m = DATE_RANGE_RE.exec(String(text ?? ''));
  if (!m) return { startDate: null, endDate: null };
  return {
    startDate: normalizeDate(m[1], m[2], m[3]),
    endDate: normalizeDate(m[4], m[5], m[6]),
  };
}

export function extractDiscountHint(text) {
  const m = DISCOUNT_HINT_RE.exec(String(text ?? ''));
  return m ? m[0].replace(/\s+/g, ' ').trim() : '';
}

function isUsefulTitle(text) {
  if (!text) return false;
  if (text.length < 6 || text.length > 140) return false;
  // 단순 내비게이션/메뉴 텍스트 제외
  if (/^(진행중\s*이벤트|지난\s*이벤트|종료된\s*이벤트|이벤트\s*전체|제휴\s*할인|통신사\s*할인|이벤트\s*&\s*제휴|로그인|회원가입)$/.test(text)) {
    return false;
  }
  return PROMO_KEYWORDS.test(text) || DATE_RANGE_RE.test(text);
}

/**
 * 공식 행사 페이지의 정적 HTML에서 후보 문구/기간/링크를 지어내지 않고 그대로 추출합니다.
 */
export function extractPromoItems(html, pageUrl) {
  const cleanedHtml = String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, ' ');

  const seen = new Set();
  const items = [];

  // 1) 링크 기반 행사 항목 추출
  const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = anchorRe.exec(cleanedHtml)) !== null) {
    const rawHref = match[1].trim();
    if (!rawHref || rawHref.startsWith('javascript:') || rawHref.startsWith('#')) continue;
    const text = stripTags(match[2]);
    if (!isUsefulTitle(text)) continue;

    // 앵커 뒤쪽 인접 텍스트에서 날짜 범위가 있으면 함께 가져옴
    const trailing = stripTags(cleanedHtml.slice(match.index, Math.min(cleanedHtml.length, match.index + 500)));
    const dates = extractDateRange(text).endDate ? extractDateRange(text) : extractDateRange(trailing);
    const discountHint = extractDiscountHint(text) || extractDiscountHint(trailing);

    let fullUrl = pageUrl;
    try {
      fullUrl = new URL(rawHref, pageUrl).toString();
    } catch {
      fullUrl = pageUrl;
    }

    const titleKey = text.slice(0, 60).toLowerCase();
    if (seen.has(titleKey)) continue;
    seen.add(titleKey);

    items.push({
      title: text,
      url: fullUrl,
      startDate: dates.startDate,
      endDate: dates.endDate,
      discountHint,
    });

    if (items.length >= 20) break;
  }

  // 2) 링크 텍스트로 충분히 못 뽑은 통신사 제휴 표/본문형 페이지 보강
  if (items.length < 3) {
    const blockRe = /<(li|tr|div|p|h2|h3|h4)\b[^>]*>([\s\S]{10,400}?)<\/\1>/gi;
    while ((match = blockRe.exec(cleanedHtml)) !== null) {
      const inner = match[2];
      // 너무 큰 컨테이너는 스킵
      if (/<(table|section|article|main|form)/i.test(inner)) continue;
      const text = stripTags(inner);
      if (!isUsefulTitle(text)) continue;
      if (!DATE_RANGE_RE.test(text) && !DISCOUNT_HINT_RE.test(text)) continue;
      const titleKey = text.slice(0, 60).toLowerCase();
      if (seen.has(titleKey)) continue;
      seen.add(titleKey);
      const dates = extractDateRange(text);
      items.push({
        title: text.slice(0, 120),
        url: pageUrl,
        startDate: dates.startDate,
        endDate: dates.endDate,
        discountHint: extractDiscountHint(text),
      });
      if (items.length >= 20) break;
    }
  }

  const pageText = stripTags(cleanedHtml);
  return {
    items,
    pageTextSample: pageText.slice(0, 4000),
  };
}
