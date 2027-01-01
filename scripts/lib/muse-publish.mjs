import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { validateCatalogBeforePublish } from './git-sync.mjs';

const MUSE_FILES = [
  'docs/catalog.json',
  'public/catalog.json',
  'src/data/bundledCatalog.json',
  'automation/muse-state.json',
];
const ATTEMPTS = 3;

function errorText(err) {
  return String(err?.stderr || err?.stdout || err?.message || err).trim();
}

/** 뮤즈 파일을 받아 이 폴더의 할인 파일에 반영하고, 무엇이 바뀌었는지 글로 돌려줍니다. */
function runMuseSync(rootDir) {
  return execFileSync(process.execPath, [join(rootDir, 'automation/sync-muse-discounts.mjs')], {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/**
 * [앱에 올리기.bat]용: syncAndPublish가 성공해 GitHub와 똑같아진 뒤에 부릅니다.
 * 실패하면 뮤즈 반영만 되돌리므로 먼저 올린 내 수정은 그대로 남습니다.
 */
export function publishMuseDiscounts(rootDir, { applyMuse = runMuseSync } = {}) {
  const git = (...args) =>
    execFileSync('git', args, { cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const fail = (message, detail) => ({ ok: false, status: 'failed', message, detail });

  let lastError = '';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const before = git('rev-parse', 'HEAD');
    let report;
    try {
      report = applyMuse(rootDir);
    } catch (err) {
      return fail('뮤즈 할인을 가져오지 못했어요. 앱에 있던 할인은 그대로예요.', errorText(err));
    }

    try {
      const valid = validateCatalogBeforePublish(rootDir);
      if (!valid.ok) throw new Error(valid.error);
      git('add', '--', ...MUSE_FILES);
      if (!git('diff', '--cached', '--name-only', '--', ...MUSE_FILES)) {
        return { ok: true, status: 'no_changes', report, message: '뮤즈 할인은 이미 모두 최신이에요.' };
      }
      git('commit', '-m', 'chore: apply muse discounts', '--', ...MUSE_FILES);
    } catch (err) {
      git('restore', '--source', before, '--staged', '--worktree', '--', ...MUSE_FILES);
      return fail('뮤즈 할인을 저장하지 못했어요. 앱에 있던 할인은 그대로예요.', errorText(err));
    }

    try {
      git('push');
      return { ok: true, status: 'published', report, message: '[완료] 뮤즈 할인도 올렸어요! 약 1~10분 뒤 앱에 반영돼요.' };
    } catch (err) {
      lastError = errorText(err);
      // 저장만 남으면 다음 자동 작업과 겹치므로 방금 만든 저장만 되돌립니다. --keep은 다른 파일의 작업을 지우지 않습니다.
      git('reset', '--keep', before);
    }

    // 그사이 자동 작업이 먼저 올렸다면 최신 내용을 받아 다시 반영합니다.
    try {
      git('fetch', 'origin');
      git('merge', '--ff-only', '@{u}');
    } catch (err) {
      lastError = errorText(err);
      break;
    }
  }
  return fail('뮤즈 할인을 GitHub에 올리지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.', lastError);
}
