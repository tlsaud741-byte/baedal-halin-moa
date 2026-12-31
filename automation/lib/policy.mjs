export const BLOCKED_DELIVERY_APP_HOSTS = [
  'baemin.com',
  'woowahan.com',
  'coupangeats.com',
  'coupang.com',
  'yogiyo.co.kr',
  'wesang.com',
];

export function isBlockedDeliveryAppUrl(urlStr, extraBlockedHosts = []) {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    const list = [...BLOCKED_DELIVERY_APP_HOSTS, ...extraBlockedHosts].map((h) => h.toLowerCase());
    return list.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
  } catch {
    return true;
  }
}

/**
 * RFC 9309 단순 규칙 기반 robots.txt 파서 (Allow/Disallow 최장 경로 일치).
 */
export function parseRobotsTxt(robotsText) {
  const groups = [];
  let currentAgents = [];
  let currentRules = [];

  const flush = () => {
    if (currentAgents.length > 0) {
      groups.push({ agents: currentAgents, rules: currentRules });
    }
    currentAgents = [];
    currentRules = [];
  };

  const lines = String(robotsText ?? '').replace(/^\uFEFF/, '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;
    const sepIdx = line.indexOf(':');
    if (sepIdx === -1) continue;
    const key = line.slice(0, sepIdx).trim().toLowerCase();
    const value = line.slice(sepIdx + 1).trim();

    if (key === 'user-agent') {
      if (currentRules.length > 0) {
        flush();
      }
      currentAgents.push(value.toLowerCase());
    } else if ((key === 'allow' || key === 'disallow') && currentAgents.length > 0) {
      if (value === '') continue; // 빈 Disallow는 전체 허용을 의미
      currentRules.push({ type: key, pattern: value });
    }
  }
  flush();
  return groups;
}

function matchRobotsPattern(pathAndQuery, pattern) {
  // * 와 $ 기본 와일드카드 지원
  const escaped = pattern
    .replace(/[.+?^{}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  const anchorEnd = pattern.endsWith('$');
  const regexStr = `^${anchorEnd ? escaped.slice(0, -2) + '$' : escaped}`;
  return new RegExp(regexStr).test(pathAndQuery);
}

export function isPathAllowedByRobots(robotsText, targetUrl, userAgent = '*') {
  let pathAndQuery = '/';
  try {
    const parsed = new URL(targetUrl);
    pathAndQuery = `${parsed.pathname}${parsed.search}`;
  } catch {
    return false;
  }

  const groups = parseRobotsTxt(robotsText);
  if (groups.length === 0) return true;

  const uaLower = userAgent.toLowerCase();
  const specificMatches = groups.filter((g) =>
    g.agents.some((a) => a !== '*' && uaLower.includes(a)),
  );
  const activeGroups =
    specificMatches.length > 0
      ? specificMatches
      : groups.filter((g) => g.agents.includes('*'));

  if (activeGroups.length === 0) return true;

  let bestRule = null;
  let bestLen = -1;

  for (const group of activeGroups) {
    for (const rule of group.rules) {
      if (!matchRobotsPattern(pathAndQuery, rule.pattern)) continue;
      const len = rule.pattern.length;
      if (len > bestLen || (len === bestLen && rule.type === 'allow')) {
        bestLen = len;
        bestRule = rule;
      }
    }
  }

  if (!bestRule) return true;
  return bestRule.type === 'allow';
}

const BLOCK_TEXT_PATTERNS = [
  /please prove that you are human/i,
  /자동등록방지/i,
  /보안절차를 거치고 있습니다/i,
  /access denied/i,
  /verify you are human/i,
  /cf-challenge/i,
  /g-recaptcha/i,
  /hcaptcha/i,
];

export function detectBlockOrCaptcha(httpStatus, htmlText = '') {
  if (httpStatus === 401 || httpStatus === 403 || httpStatus === 429) {
    return { blocked: true, reason: `HTTP ${httpStatus} 접근 차단` };
  }
  const sample = String(htmlText ?? '').slice(0, 30000);
  for (const re of BLOCK_TEXT_PATTERNS) {
    if (re.test(sample)) {
      return { blocked: true, reason: '보안문자 또는 자동 접근 차단 감지' };
    }
  }
  return { blocked: false, reason: '' };
}
