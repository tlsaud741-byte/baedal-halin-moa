import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

const ROOT = resolve(process.cwd());
const args = process.argv.slice(2);
const mode = args.includes('--post') ? 'post' : args.includes('--pre') ? 'pre' : 'both';

const configIdx = args.indexOf('--config');
const configPath =
  configIdx >= 0 && args[configIdx + 1]
    ? resolve(ROOT, args[configIdx + 1])
    : join(ROOT, 'app.identity.json');

const distIdx = args.indexOf('--dist');
const distDir =
  distIdx >= 0 && args[distIdx + 1]
    ? resolve(ROOT, args[distIdx + 1])
    : join(ROOT, 'dist');

const MAX_DIST_BYTES = 100 * 1024 * 1024; // 토스 앱 번들 압축 해제 기준 100MB 이하

function fail(message) {
  console.error(`[출시 검사 실패] ${message}`);
  process.exit(1);
}

function collectFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectFiles(full, out);
    } else {
      out.push({ path: full, size: st.size });
    }
  }
  return out;
}

function runPreChecks() {
  if (!existsSync(configPath)) {
    fail(`설정 파일을 찾을 수 없어요: ${configPath}`);
  }
  const identity = JSON.parse(readFileSync(configPath, 'utf8'));

  if (!identity.displayName || typeof identity.displayName !== 'string') {
    fail('app.identity.json에 displayName(앱 이름)이 비어 있어요.');
  }
  if (!identity.englishName || typeof identity.englishName !== 'string' || identity.englishName.length > 15) {
    fail('app.identity.json의 englishName은 1~15자여야 해요.');
  }
  if (!identity.appName || !/^[a-z0-9][a-z0-9-]{1,62}$/.test(identity.appName)) {
    fail('app.identity.json의 appName은 영문 소문자·숫자·하이픈(-)만 쓸 수 있어요.');
  }

  const remoteUrl = (identity.remoteDataUrl ?? '').trim();
  if (remoteUrl && !remoteUrl.startsWith('https://')) {
    fail('remoteDataUrl은 반드시 https://로 시작해야 해요.');
  }

  const ads = identity.ads;
  if (!ads || typeof ads !== 'object') {
    fail('app.identity.json에 ads 설정이 없어요.');
  }
  if (!Number.isFinite(ads.interstitialCooldownMinutes) || ads.interstitialCooldownMinutes <= 0) {
    fail('ads.interstitialCooldownMinutes는 0보다 큰 숫자여야 해요.');
  }

  const prodIds = ads.productionIds ?? {};
  const requiredKeys = ['bannerHome', 'bannerCompare', 'bannerDetail', 'interstitialDetailReturn'];

  for (const key of requiredKeys) {
    const val = String(prodIds[key] ?? '').trim();
    if (val.includes('ait-ad-test-')) {
      fail(`출시용 광고 ID(${key})에 시험용 광고 ID(${val})가 들어 있어요! 실제 ID로 바꾸거나 비워 주세요.`);
    }
    if (ads.enabled === true && !val) {
      fail(`광고가 켜져(ads.enabled=true) 있는데 출시용 광고 ID(${key})가 비어 있어요.`);
    }
  }

  console.log('[출시 검사 통과] 사전 설정(app.identity.json) 확인 완료');
}

function runPostChecks() {
  if (!existsSync(distDir)) {
    fail(`빌드 결과 폴더가 없어요: ${distDir}`);
  }

  const files = collectFiles(distDir);
  let totalBytes = 0;

  for (const file of files) {
    totalBytes += file.size;
    const ext = extname(file.path).toLowerCase();
    if (!['.js', '.mjs', '.cjs', '.css', '.html', '.json'].includes(ext)) continue;

    const content = readFileSync(file.path, 'utf8');
    const rel = file.path.replace(`${ROOT}/`, '');

    if (content.includes('ait-ad-test-')) {
      fail(`빌드 결과물(${rel})에 토스 시험용 광고 ID(ait-ad-test-)가 남아 있어요!`);
    }
    if (content.includes('intoss-private://')) {
      fail(`빌드 결과물(${rel})에 시험용 주소(intoss-private://)가 남아 있어요!`);
    }
    // eval( 직접 호출 차단 (단, 라이브러리 문자열 오탐 방지를 위해 단어 경계 + 호출 검사)
    if (/(^|[^a-zA-Z0-9_$.])eval\s*\(/.test(content)) {
      fail(`빌드 결과물(${rel})에 금지된 eval() 호출이 발견됐어요.`);
    }
    if (/<iframe[\s>]/i.test(content)) {
      fail(`빌드 결과물(${rel})에 금지된 <iframe> 태그가 발견됐어요.`);
    }
    if (content.includes('automation/') || content.includes('pending-review')) {
      fail(`빌드 결과물(${rel})에 외부 자동 확인 프로그램(automation) 흔적이 섞였어요!`);
    }
    if (/(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|GITHUB_TOKEN)/.test(content)) {
      fail(`빌드 결과물(${rel})에 GitHub 토큰 또는 토큰 이름이 섞였어요!`);
    }
  }

  if (totalBytes > MAX_DIST_BYTES) {
    const mb = (totalBytes / (1024 * 1024)).toFixed(2);
    fail(`빌드 결과물 총 용량이 ${mb}MB로 토스 제한(100MB)을 넘었어요.`);
  }

  const kb = (totalBytes / 1024).toFixed(1);
  console.log(`[출시 검사 통과] 빌드 결과물 확인 완료 (${files.length}개 파일, ${kb}KB, 시험용 ID 0건)`);
}

if (mode === 'pre' || mode === 'both') runPreChecks();
if (mode === 'post' || mode === 'both') runPostChecks();
