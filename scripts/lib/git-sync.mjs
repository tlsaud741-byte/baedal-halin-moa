import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { mergeCatalog3Way, mergePendingReview3Way } from './json-merge.mjs';

export const SYNC_TARGET_FILES = [
  'docs/catalog.json',
  'public/catalog.json',
  'src/data/bundledCatalog.json',
  'automation/pending-review.json',
];

const CATALOG_SYNC_FILES = [
  'docs/catalog.json',
  'public/catalog.json',
  'src/data/bundledCatalog.json',
];

const SECRET_PATTERNS = [
  /ghp_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /sk-[A-Za-z0-9]{20,}/,
  /AKIA[0-9A-Z]{16}/,
];

function getTodayKst() {
  const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

function makeBackupTimestamp() {
  const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const iso = kst.toISOString();
  return `${iso.slice(0, 10).replaceAll('-', '')}-${iso.slice(11, 19).replaceAll(':', '')}-${iso.slice(20, 23)}`;
}

function runGit(rootDir, args, gitBin = 'git') {
  return execFileSync(gitBin, args, {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function tryGit(rootDir, args, gitBin = 'git') {
  try {
    return { ok: true, output: runGit(rootDir, args, gitBin) };
  } catch (err) {
    const stderr = err?.stderr ? String(err.stderr).trim() : '';
    const stdout = err?.stdout ? String(err.stdout).trim() : '';
    return { ok: false, code: err?.code, output: stdout || stderr || String(err?.message ?? err) };
  }
}

export function checkGitInstalled(rootDir, gitBin = 'git') {
  const res = tryGit(rootDir, ['--version'], gitBin);
  if (!res.ok) {
    return {
      installed: false,
      message:
        'Git이 설치되어 있지 않아요. GitHub Desktop만 설치하면 git 명령이 없을 수 있어요. https://git-scm.com/download/win 에서 Git을 설치한 뒤 다시 실행해 주세요.',
    };
  }
  return { installed: true, version: res.output };
}

function readJsonFile(fullPath) {
  try {
    if (!existsSync(fullPath)) return null;
    return JSON.parse(readFileSync(fullPath, 'utf8'));
  } catch {
    return null;
  }
}

function readJsonAtRef(rootDir, ref, relPath, gitBin = 'git') {
  if (!ref) return null;
  const res = tryGit(rootDir, ['show', `${ref}:${relPath}`], gitBin);
  if (!res.ok || !res.output) return null;
  try {
    return JSON.parse(res.output);
  } catch {
    return null;
  }
}

function writeCatalogSynced(rootDir, catalog) {
  const formatted = `${JSON.stringify(catalog, null, 2)}\n`;
  for (const rel of CATALOG_SYNC_FILES) {
    const full = join(rootDir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, formatted, 'utf8');
  }
}

function writePendingFile(rootDir, pending) {
  if (!pending) return;
  const full = join(rootDir, 'automation/pending-review.json');
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, `${JSON.stringify(pending, null, 2)}\n`, 'utf8');
}

/**
 * Git 작업을 하기 전에 현재 catalog.json 3곳과 pending-review.json을 안전하게 백업합니다.
 */
export function createLocalBackup(rootDir) {
  const backupDir = join(rootDir, '.local-backups', makeBackupTimestamp());
  const copied = [];
  for (const rel of SYNC_TARGET_FILES) {
    const src = join(rootDir, rel);
    if (!existsSync(src)) continue;
    const dst = join(backupDir, rel);
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(src, dst);
    copied.push(rel);
  }
  return { backupDir, copied };
}

export function validateCatalogBeforePublish(rootDir) {
  for (const rel of CATALOG_SYNC_FILES) {
    const full = join(rootDir, rel);
    if (!existsSync(full)) {
      return { ok: false, error: `필수 파일이 없어요: ${rel}` };
    }
  }

  const texts = CATALOG_SYNC_FILES.map((rel) => readFileSync(join(rootDir, rel), 'utf8'));
  if (texts[0] !== texts[1] || texts[1] !== texts[2]) {
    return {
      ok: false,
      error:
        'docs/catalog.json, public/catalog.json, src/data/bundledCatalog.json 세 파일 내용이 서로 달라요. 관리 화면에서 [저장하기]를 다시 눌러 주세요.',
    };
  }

  try {
    const parsed = JSON.parse(texts[0]);
    if (!Array.isArray(parsed.categories) || typeof parsed.schemaVersion !== 'number') {
      return { ok: false, error: 'catalog.json 형식이 올바르지 않아요.' };
    }
  } catch (err) {
    return {
      ok: false,
      error: `catalog.json 문법 오류: ${err instanceof Error ? err.message : err}`,
    };
  }

  for (const rel of SYNC_TARGET_FILES) {
    const full = join(rootDir, rel);
    if (!existsSync(full)) continue;
    const content = readFileSync(full, 'utf8');
    for (const re of SECRET_PATTERNS) {
      if (re.test(content)) {
        return {
          ok: false,
          error: `${rel} 파일 안에 비밀 키로 보이는 값이 있어요. 올리기 전에 지워 주세요.`,
        };
      }
    }
  }

  return { ok: true };
}

function checkGitConnection(rootDir, gitBin = 'git') {
  const inside = tryGit(rootDir, ['rev-parse', '--is-inside-work-tree'], gitBin);
  if (!inside.ok) {
    return {
      connected: false,
      message:
        '아직 이 폴더가 GitHub 저장소와 연결되어 있지 않아요. 아침보고.md의 "GitHub Desktop으로 처음 한 번 연결하기" 순서를 따라 주세요. 기존 파일은 그대로 안전해요.',
    };
  }
  const remote = tryGit(rootDir, ['remote', 'get-url', 'origin'], gitBin);
  if (!remote.ok || !remote.output) {
    return {
      connected: false,
      message:
        'GitHub 원격 주소(origin)가 아직 연결되지 않았어요. 아침보고.md의 순서대로 연결해 주세요. 기존 파일은 그대로 안전해요.',
    };
  }
  return { connected: true, remoteUrl: remote.output };
}

function getUpstreamRef(rootDir, gitBin = 'git') {
  const up = tryGit(rootDir, ['rev-parse', '--abbrev-ref', '@{u}'], gitBin);
  if (up.ok && up.output) return up.output;
  const branch = tryGit(rootDir, ['rev-parse', '--abbrev-ref', 'HEAD'], gitBin);
  if (branch.ok && branch.output && branch.output !== 'HEAD') {
    const candidate = `origin/${branch.output}`;
    const check = tryGit(rootDir, ['rev-parse', '--verify', candidate], gitBin);
    if (check.ok) return candidate;
  }
  return null;
}

function getAheadBehind(rootDir, upstreamRef, gitBin = 'git') {
  const res = tryGit(rootDir, ['rev-list', '--left-right', '--count', `HEAD...${upstreamRef}`], gitBin);
  if (!res.ok) return { ahead: 0, behind: 0 };
  const [aheadStr, behindStr] = res.output.split(/\s+/);
  return { ahead: Number(aheadStr || 0), behind: Number(behindStr || 0) };
}

function getConflictedFiles(rootDir, gitBin = 'git') {
  const res = tryGit(rootDir, ['diff', '--name-only', '--diff-filter=U'], gitBin);
  if (!res.ok || !res.output) return [];
  return res.output
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function compute3WayMergedTargets(rootDir, upstreamRef, todayKst, gitBin = 'git') {
  const baseRes = tryGit(rootDir, ['merge-base', 'HEAD', upstreamRef], gitBin);
  const baseRef = baseRes.ok ? baseRes.output : null;

  const baseCatalog =
    readJsonAtRef(rootDir, baseRef, 'docs/catalog.json', gitBin) ??
    readJsonAtRef(rootDir, baseRef, 'public/catalog.json', gitBin) ??
    readJsonAtRef(rootDir, baseRef, 'src/data/bundledCatalog.json', gitBin);
  const localCatalog =
    readJsonFile(join(rootDir, 'docs/catalog.json')) ??
    readJsonFile(join(rootDir, 'public/catalog.json')) ??
    readJsonFile(join(rootDir, 'src/data/bundledCatalog.json'));
  const remoteCatalog =
    readJsonAtRef(rootDir, upstreamRef, 'docs/catalog.json', gitBin) ??
    readJsonAtRef(rootDir, upstreamRef, 'public/catalog.json', gitBin) ??
    readJsonAtRef(rootDir, upstreamRef, 'src/data/bundledCatalog.json', gitBin);

  const mergedCatalog =
    localCatalog || remoteCatalog
      ? mergeCatalog3Way(baseCatalog, localCatalog, remoteCatalog, todayKst)
      : null;

  const basePending = readJsonAtRef(rootDir, baseRef, 'automation/pending-review.json', gitBin);
  const localPending = readJsonFile(join(rootDir, 'automation/pending-review.json'));
  const remotePending = readJsonAtRef(rootDir, upstreamRef, 'automation/pending-review.json', gitBin);

  const mergedPending =
    localPending || remotePending
      ? mergePendingReview3Way(basePending, localPending, remotePending)
      : null;

  return { mergedCatalog, mergedPending };
}

/**
 * [관리 시작.bat]용: GitHub에서 최신 내용을 먼저 가져옵니다.
 * 내 컴퓨터에 안 올린 변경이 있어도 막지 않고 할인 id 기준으로 안전하게 합쳐 줍니다.
 */
export function syncBeforeAdmin(rootDir, options = {}) {
  const gitBin = options.gitBin ?? 'git';
  const todayKst = options.todayKst ?? getTodayKst();
  const backup = createLocalBackup(rootDir);

  const gitCheck = checkGitInstalled(rootDir, gitBin);
  if (!gitCheck.installed) {
    return {
      ok: false,
      status: 'git_not_installed',
      backupDir: backup.backupDir,
      message: gitCheck.message,
    };
  }

  const conn = checkGitConnection(rootDir, gitBin);
  if (!conn.connected) {
    return {
      ok: true,
      status: 'not_connected',
      backupDir: backup.backupDir,
      message: conn.message,
    };
  }

  const fetchRes = tryGit(rootDir, ['fetch', 'origin'], gitBin);
  if (!fetchRes.ok) {
    return {
      ok: false,
      status: 'fetch_failed',
      backupDir: backup.backupDir,
      message: `GitHub에서 최신 내용을 가져오지 못했어요. 인터넷 연결이나 로그인을 확인해 주세요. 내 컴퓨터 파일은 그대로 안전해요. (백업: ${backup.backupDir})`,
      detail: fetchRes.output,
    };
  }

  const upstreamRef = options.upstreamRef ?? getUpstreamRef(rootDir, gitBin);
  if (!upstreamRef) {
    return {
      ok: true,
      status: 'no_upstream',
      backupDir: backup.backupDir,
      message: 'GitHub에 아직 연결된 브랜치가 없어 내 컴퓨터 파일로 관리 화면을 열어요.',
    };
  }

  const { behind } = getAheadBehind(rootDir, upstreamRef, gitBin);
  const statusRes = tryGit(rootDir, ['status', '--porcelain', '--', ...SYNC_TARGET_FILES], gitBin);
  const hasLocalTargetChanges = Boolean(statusRes.ok && statusRes.output);

  if (behind === 0) {
    return {
      ok: true,
      status: 'up_to_date',
      backupDir: backup.backupDir,
      message: hasLocalTargetChanges
        ? 'GitHub에는 새 내용이 없어요. 내 컴퓨터에서 작업 중이던 내용을 그대로 유지해요.'
        : '이미 최신 상태예요. 관리 화면을 열게요.',
    };
  }

  // 하루·이틀 밀려서 내 컴퓨터에도 변경이 있으면 막지 않고 할인 id 기준으로 합쳐서 열어 줌
  if (hasLocalTargetChanges) {
    const { mergedCatalog, mergedPending } = compute3WayMergedTargets(
      rootDir,
      upstreamRef,
      todayKst,
      gitBin,
    );
    if (mergedCatalog) {
      writeCatalogSynced(rootDir, mergedCatalog);
    }
    if (mergedPending) {
      writePendingFile(rootDir, mergedPending);
    }
    const valid = validateCatalogBeforePublish(rootDir);
    if (!valid.ok) {
      return {
        ok: false,
        status: 'validation_failed',
        backupDir: backup.backupDir,
        message: `${valid.error} (백업: ${backup.backupDir})`,
      };
    }
    return {
      ok: true,
      status: 'merged_into_working_tree',
      backupDir: backup.backupDir,
      message: `GitHub의 새 자동 확인 결과(${behind}건)와 내 컴퓨터 작업을 할인 ID 기준으로 합쳤어요! 안심하고 확인한 뒤 마지막에 [앱에 올리기.bat]을 눌러 주세요.`,
    };
  }

  // 로컬 변경이 없을 때는 깔끔하게 병합 시도, 혹시 충돌이 나도 JSON ID 병합으로 자동 해결
  const mergeRes = tryGit(rootDir, ['merge', '--no-edit', upstreamRef], gitBin);
  if (!mergeRes.ok) {
    const conflicts = getConflictedFiles(rootDir, gitBin);
    const targetSet = new Set(SYNC_TARGET_FILES);
    const onlyTargetConflicts = conflicts.length > 0 && conflicts.every((f) => targetSet.has(f));
    if (onlyTargetConflicts) {
      tryGit(rootDir, ['merge', '--abort'], gitBin);
      const { mergedCatalog, mergedPending } = compute3WayMergedTargets(
        rootDir,
        upstreamRef,
        todayKst,
        gitBin,
      );
      if (mergedCatalog) writeCatalogSynced(rootDir, mergedCatalog);
      if (mergedPending) writePendingFile(rootDir, mergedPending);
      return {
        ok: true,
        status: 'merged_into_working_tree',
        backupDir: backup.backupDir,
        message: `GitHub의 새 내용(${behind}건)을 할인 ID 기준으로 합쳐서 가져왔어요!`,
      };
    }
    tryGit(rootDir, ['merge', '--abort'], gitBin);
    return {
      ok: false,
      status: 'conflict',
      conflicts,
      backupDir: backup.backupDir,
      message: `예상치 못한 다른 파일이 겹쳐서 가져오기를 멈췄어요. 아무것도 지우지 않고 그대로 남겨 뒀어요. (겹친 파일: ${conflicts.join(', ') || '확인 필요'} / 백업: ${backup.backupDir})`,
    };
  }

  return {
    ok: true,
    status: 'pulled',
    backupDir: backup.backupDir,
    message: `GitHub에서 최신 내용(${behind}건)을 성공적으로 가져왔어요!`,
  };
}

/**
 * [앱에 올리기.bat]용: 백업 → Git 설치 확인 → 최신 가져오기 → 할인 id 기준 자동 합치기 → 3개 파일 동일 검사 → 올리기.
 * 하루·이틀 밀려 양쪽이 catalog.json / pending-review.json을 동시에 고쳐도 막히지 않고 자동으로 합쳐 올립니다.
 */
export function syncAndPublish(rootDir, options = {}) {
  const dryRun = Boolean(options.dryRun);
  const gitBin = options.gitBin ?? 'git';
  const todayKst = options.todayKst ?? getTodayKst();
  const backup = createLocalBackup(rootDir);

  const valid = validateCatalogBeforePublish(rootDir);
  if (!valid.ok) {
    return {
      ok: false,
      status: 'validation_failed',
      backupDir: backup.backupDir,
      message: `${valid.error} (백업: ${backup.backupDir})`,
    };
  }

  const existingTargets = SYNC_TARGET_FILES.filter((rel) => existsSync(join(rootDir, rel)));
  if (dryRun) {
    return {
      ok: true,
      status: 'dry_run',
      backupDir: backup.backupDir,
      files: existingTargets,
      message: `[미리 보기] 검사 통과! 올릴 파일: ${existingTargets.join(', ')} (실제 올리기는 하지 않았어요)`,
    };
  }

  const gitCheck = checkGitInstalled(rootDir, gitBin);
  if (!gitCheck.installed) {
    return {
      ok: false,
      status: 'git_not_installed',
      backupDir: backup.backupDir,
      message: gitCheck.message,
    };
  }

  const conn = checkGitConnection(rootDir, gitBin);
  if (!conn.connected) {
    return {
      ok: false,
      status: 'not_connected',
      backupDir: backup.backupDir,
      message: conn.message,
    };
  }

  const fetchRes = tryGit(rootDir, ['fetch', 'origin'], gitBin);
  if (!fetchRes.ok) {
    return {
      ok: false,
      status: 'fetch_failed',
      backupDir: backup.backupDir,
      message: `GitHub에서 최신 내용을 가져오지 못해 올리기를 멈췄어요. 인터넷 연결이나 로그인을 확인해 주세요. 확인해 둔 할인은 그대로 안전해요. (백업: ${backup.backupDir})`,
      detail: fetchRes.output,
    };
  }

  const upstreamRef = options.upstreamRef ?? getUpstreamRef(rootDir, gitBin);
  const { behind: initialBehind } = upstreamRef
    ? getAheadBehind(rootDir, upstreamRef, gitBin)
    : { behind: 0 };

  // 원격에 새 커밋이 있으면 임시 커밋 전에 merge-base / local / remote 기준 3-way 병합 결과를 미리 계산
  let preMerged = null;
  if (upstreamRef && initialBehind > 0) {
    preMerged = compute3WayMergedTargets(rootDir, upstreamRef, todayKst, gitBin);
  }

  const prevHeadRes = tryGit(rootDir, ['rev-parse', 'HEAD'], gitBin);
  const prevHead = prevHeadRes.ok ? prevHeadRes.output : null;
  let createdLocalCommit = false;

  const addRes = tryGit(rootDir, ['add', '--', ...existingTargets], gitBin);
  if (!addRes.ok) {
    return {
      ok: false,
      status: 'git_error',
      backupDir: backup.backupDir,
      message: `올릴 파일을 준비하지 못했어요. 기존 파일은 그대로 안전해요. (백업: ${backup.backupDir})`,
      detail: addRes.output,
    };
  }

  const staged = tryGit(rootDir, ['diff', '--cached', '--name-only'], gitBin);
  if (staged.ok && staged.output) {
    const commitRes = tryGit(rootDir, ['commit', '-m', `chore: update catalog (${todayKst})`], gitBin);
    if (!commitRes.ok) {
      return {
        ok: false,
        status: 'commit_failed',
        backupDir: backup.backupDir,
        message: `내 컴퓨터 변경을 저장(커밋)하지 못했어요. GitHub Desktop에서 계정 이름/이메일 설정을 확인해 주세요. 파일은 그대로 안전해요. (백업: ${backup.backupDir})`,
        detail: commitRes.output,
      };
    }
    createdLocalCommit = true;
  }

  let mergedRemotely = false;
  if (upstreamRef && initialBehind > 0) {
    const mergeRes = tryGit(rootDir, ['merge', '--no-commit', '--no-ff', upstreamRef], gitBin);
    const conflicts = getConflictedFiles(rootDir, gitBin);
    const targetSet = new Set(SYNC_TARGET_FILES);
    const nonTargetConflicts = conflicts.filter((f) => !targetSet.has(f));

    if (!mergeRes.ok && nonTargetConflicts.length > 0) {
      tryGit(rootDir, ['merge', '--abort'], gitBin);
      if (createdLocalCommit && prevHead) {
        tryGit(rootDir, ['reset', '--soft', prevHead], gitBin);
      }
      return {
        ok: false,
        status: 'conflict',
        conflicts: nonTargetConflicts,
        backupDir: backup.backupDir,
        message:
          `할인 파일이 아닌 다른 파일이 겹쳐서 올리기를 멈췄어요.\n` +
          `- 아무것도 지우지 않았고, 내가 확인해 둔 파일 내용은 그대로 남겨 뒀어요.\n` +
          `- 겹친 파일: ${nonTargetConflicts.join(', ')}\n` +
          `- 안전 백업 폴더: ${backup.backupDir}`,
      };
    }

    // 충돌 여부와 무관하게 4개 대상 JSON은 항상 할인 ID 기준 3-way 병합 결과로 통일
    if (preMerged?.mergedCatalog) {
      writeCatalogSynced(rootDir, preMerged.mergedCatalog);
    }
    if (preMerged?.mergedPending) {
      writePendingFile(rootDir, preMerged.mergedPending);
    }

    // 합친 뒤 catalog.json 3곳이 바이트 단위로 똑같은지 최종 검사
    const mergedValid = validateCatalogBeforePublish(rootDir);
    if (!mergedValid.ok) {
      tryGit(rootDir, ['merge', '--abort'], gitBin);
      if (createdLocalCommit && prevHead) {
        tryGit(rootDir, ['reset', '--soft', prevHead], gitBin);
      }
      return {
        ok: false,
        status: 'validation_failed',
        backupDir: backup.backupDir,
        message: `합친 뒤 검사에 실패해 올리기를 멈췄어요. 기존 파일은 그대로 안전해요. (${mergedValid.error} / 백업: ${backup.backupDir})`,
      };
    }

    const reAddTargets = SYNC_TARGET_FILES.filter((rel) => existsSync(join(rootDir, rel)));
    const reAdd = tryGit(rootDir, ['add', '--', ...reAddTargets], gitBin);
    if (!reAdd.ok) {
      tryGit(rootDir, ['merge', '--abort'], gitBin);
      if (createdLocalCommit && prevHead) {
        tryGit(rootDir, ['reset', '--soft', prevHead], gitBin);
      }
      return {
        ok: false,
        status: 'git_error',
        backupDir: backup.backupDir,
        message: `합친 파일을 정리하지 못했어요. 기존 파일은 그대로 안전해요. (백업: ${backup.backupDir})`,
      };
    }

    const mergeCommitRes = tryGit(
      rootDir,
      ['commit', '-m', `chore: merge GitHub updates and catalog edits (${todayKst})`],
      gitBin,
    );
    if (!mergeCommitRes.ok) {
      tryGit(rootDir, ['merge', '--abort'], gitBin);
      if (createdLocalCommit && prevHead) {
        tryGit(rootDir, ['reset', '--soft', prevHead], gitBin);
      }
      return {
        ok: false,
        status: 'commit_failed',
        backupDir: backup.backupDir,
        message: `합친 내용을 저장하지 못했어요. 기존 파일은 그대로 안전해요. (백업: ${backup.backupDir})`,
        detail: mergeCommitRes.output,
      };
    }
    mergedRemotely = true;
  }

  const aheadInfo = upstreamRef ? getAheadBehind(rootDir, upstreamRef, gitBin) : { ahead: 1, behind: 0 };
  if (!createdLocalCommit && !mergedRemotely && aheadInfo.ahead === 0) {
    return {
      ok: true,
      status: 'no_changes',
      backupDir: backup.backupDir,
      message: '새로 바뀐 내용이 없어 올릴 게 없어요. 이미 GitHub와 똑같아요.',
    };
  }

  const pushRes = tryGit(rootDir, ['push'], gitBin);
  if (!pushRes.ok) {
    return {
      ok: false,
      status: 'push_failed',
      backupDir: backup.backupDir,
      message: `GitHub에 올리는 중 문제가 생겼어요. 확인해 둔 할인은 내 컴퓨터에 그대로 남아 있어요. 인터넷 연결과 로그인 상태를 확인한 뒤 다시 눌러 주세요. (백업: ${backup.backupDir})`,
      detail: pushRes.output,
    };
  }

  return {
    ok: true,
    status: 'published',
    mergedRemotely,
    backupDir: backup.backupDir,
    files: existingTargets,
    message: mergedRemotely
      ? '[완료] GitHub의 새 자동 확인 결과와 내 컴퓨터 작업을 할인 ID 기준으로 합치고, catalog.json 3곳이 똑같은지 확인한 뒤 올렸어요! 약 1~10분 뒤 토스 미니앱에 반영돼요.'
      : '[완료] GitHub에 최신 내용을 올렸어요! 약 1~10분 뒤 토스 미니앱에 반영돼요.',
  };
}
