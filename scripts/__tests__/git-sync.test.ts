import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { syncAndPublish, syncBeforeAdmin } from '../lib/git-sync.mjs';

const tempDirs: string[] = [];

function makeTempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeFile(root: string, rel: string, content: string) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, 'utf8');
}

function writeCatalogAll3(root: string, catalogObj: unknown) {
  const text = `${JSON.stringify(catalogObj, null, 2)}\n`;
  writeFile(root, 'docs/catalog.json', text);
  writeFile(root, 'public/catalog.json', text);
  writeFile(root, 'src/data/bundledCatalog.json', text);
  return text;
}

function readJson(root: string, rel: string) {
  return JSON.parse(readFileSync(join(root, rel), 'utf8'));
}

function git(cwd: string, args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function makeBaseCatalog() {
  return {
    schemaVersion: 1,
    updatedAt: '2027-01-01',
    basisNotice: 'test',
    storeNotice: 'test',
    categories: [
      {
        id: 'chicken',
        label: '치킨',
        standardMenuLabel: '후라이드',
        minBrandsToOpen: 1,
        brands: [
          {
            id: 'bbq',
            name: 'BBQ',
            standardMenu: '황금올리브',
            basePrice: 23000,
            priceSourceType: 'official',
            priceSourceName: 'BBQ 공식',
            priceSourceUrl: 'https://bbq.co.kr',
            priceVerifiedAt: '2027-01-01',
            promotions: [
              {
                id: 'promo-expiring',
                title: '연말 행사',
                channel: '자사앱',
                orderMethods: ['delivery'],
                discountType: 'fixed',
                discountValue: 2000,
                carrier: null,
                endDate: '2027-01-01',
                sourceName: '공식',
                sourceUrl: 'https://bbq.co.kr',
                verifiedAt: '2026-12-30',
                status: 'published',
              },
              {
                id: 'promo-active',
                title: '상시 할인',
                channel: '자사앱',
                orderMethods: ['delivery'],
                discountType: 'fixed',
                discountValue: 1000,
                carrier: null,
                endDate: '2027-02-01',
                sourceName: '공식',
                sourceUrl: 'https://bbq.co.kr',
                verifiedAt: '2027-01-01',
                status: 'published',
              },
            ],
          },
        ],
      },
    ],
  };
}

function setupRepos() {
  const base = makeTempDir('baedal-git-sync-');
  const remoteBare = join(base, 'origin.git');
  const seed = join(base, 'seed');
  const localPc = join(base, 'local-pc');
  const ghActions = join(base, 'gh-actions');

  mkdirSync(remoteBare, { recursive: true });
  git(remoteBare, ['init', '--bare', '-b', 'main']);

  git(base, ['clone', remoteBare, 'seed']);
  git(seed, ['config', 'user.name', 'Seed']);
  git(seed, ['config', 'user.email', 'seed@example.com']);
  git(seed, ['checkout', '-b', 'main']);

  const baseCat = makeBaseCatalog();
  writeCatalogAll3(seed, baseCat);
  writeFile(
    seed,
    'automation/pending-review.json',
    `${JSON.stringify(
      {
        schemaVersion: 1,
        lastRunAt: '2027-01-01T00:00:00.000Z',
        lastRunDateKst: '2027-01-01',
        lastExpiredCount: 0,
        expiredHistory: [],
        items: [
          {
            id: 'p1',
            fingerprint: 'fp-1',
            type: 'new_candidate',
            likelyDiscount: true,
            status: 'pending',
            brandId: 'bbq',
            brandName: 'BBQ',
            title: '후보 1 (승인 예정)',
            detectedAt: '2027-01-01',
          },
          {
            id: 'p2',
            fingerprint: 'fp-2',
            type: 'new_candidate',
            likelyDiscount: false,
            status: 'pending',
            brandId: 'bbq',
            brandName: 'BBQ',
            title: '후보 2 (거절 예정)',
            detectedAt: '2027-01-01',
          },
        ],
        brandStatuses: [],
      },
      null,
      2,
    )}\n`,
  );
  git(seed, ['add', '.']);
  git(seed, ['commit', '-m', 'init']);
  git(seed, ['push', '-u', 'origin', 'main']);

  git(base, ['clone', remoteBare, 'local-pc']);
  git(localPc, ['config', 'user.name', 'UserPC']);
  git(localPc, ['config', 'user.email', 'user@example.com']);

  git(base, ['clone', remoteBare, 'gh-actions']);
  git(ghActions, ['config', 'user.name', 'github-actions[bot]']);
  git(ghActions, ['config', 'user.email', 'bot@example.com']);

  return { localPc, ghActions, baseCat };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('하루·이틀 밀려도 막히지 않는 ID 기준 3-way 자동 합치기 & Git 설치 확인', () => {
  it('1) 내가 새 할인을 저장만 하고 안 올린 사이 새벽에 GitHub Actions가 끝난 할인을 내려도 둘 다 맞게 합쳐 올린다', () => {
    const { localPc, ghActions } = setupRepos();

    // 내 컴퓨터: 새 할인 추가 후 저장만 하고 올리지 않음 (updatedAt = 2027-01-01)
    const localCat = readJson(localPc, 'docs/catalog.json');
    localCat.updatedAt = '2027-01-01';
    localCat.categories[0].brands[0].promotions.push({
      id: 'promo-user-added',
      title: '내가 넣은 새 할인 4,000원',
      channel: '자사앱',
      orderMethods: ['delivery'],
      discountType: 'fixed',
      discountValue: 4000,
      carrier: null,
      endDate: '2027-01-31',
      sourceName: '공식',
      sourceUrl: 'https://bbq.co.kr',
      verifiedAt: '2027-01-01',
      status: 'published',
    });
    writeCatalogAll3(localPc, localCat);

    // 새벽 GitHub Actions: promo-expiring을 ended로 자동 종료 (updatedAt = 2027-01-02)
    const remoteCat = readJson(ghActions, 'docs/catalog.json');
    remoteCat.updatedAt = '2027-01-02';
    remoteCat.categories[0].brands[0].promotions[0].status = 'ended';
    writeCatalogAll3(ghActions, remoteCat);
    git(ghActions, ['add', '.']);
    git(ghActions, ['commit', '-m', 'chore: nightly expire']);
    git(ghActions, ['push']);

    // 앱에 올리기.bat 실행 → 막히지 않고 자동 병합 후 push 성공!
    const res = syncAndPublish(localPc, { todayKst: '2027-01-02' });
    expect(res.ok).toBe(true);
    expect(res.status).toBe('published');
    expect(res.mergedRemotely).toBe(true);

    // 3개 파일이 바이트 단위 동일한지 확인
    const t1 = readFileSync(join(localPc, 'docs/catalog.json'), 'utf8');
    const t2 = readFileSync(join(localPc, 'public/catalog.json'), 'utf8');
    const t3 = readFileSync(join(localPc, 'src/data/bundledCatalog.json'), 'utf8');
    expect(t1).toBe(t2);
    expect(t2).toBe(t3);

    // 원격 저장소에서 결과 검증
    git(ghActions, ['pull']);
    const finalCat = readJson(ghActions, 'docs/catalog.json');
    expect(finalCat.updatedAt).toBe('2027-01-02');
    const promos = finalCat.categories[0].brands[0].promotions;
    expect(promos.find((p: { id: string }) => p.id === 'promo-user-added')?.status).toBe('published');
    expect(promos.find((p: { id: string }) => p.id === 'promo-expiring')?.status).toBe('ended');
    expect(existsSync(res.backupDir)).toBe(true);
  });

  it('2) 할인 넣기와 확인 대기 승인·거절을 같이 한 뒤 원격에 새 후보가 생겨도 처리한 건 절대 대기로 되돌아가지 않는다', () => {
    const { localPc, ghActions } = setupRepos();

    // 내 컴퓨터: 할인 추가 + p1 승인 + p2 거절
    const localCat = readJson(localPc, 'docs/catalog.json');
    localCat.categories[0].brands[0].promotions.push({
      id: 'promo-from-p1',
      title: 'P1 승인 할인 3,000원',
      channel: '자사앱',
      orderMethods: ['delivery'],
      discountType: 'fixed',
      discountValue: 3000,
      carrier: null,
      endDate: '2027-01-20',
      sourceName: '공식',
      sourceUrl: 'https://bbq.co.kr',
      verifiedAt: '2027-01-02',
      status: 'published',
    });
    writeCatalogAll3(localPc, localCat);

    const localPending = readJson(localPc, 'automation/pending-review.json');
    localPending.items[0].status = 'approved';
    localPending.items[0].reviewedAt = '2027-01-02';
    localPending.items[1].status = 'rejected';
    localPending.items[1].reviewedAt = '2027-01-02';
    writeFile(localPc, 'automation/pending-review.json', `${JSON.stringify(localPending, null, 2)}\n`);

    // 원격 GitHub Actions: p1·p2가 여전히 pending인 상태에서 p3 추가 + 만료 처리
    const remoteCat = readJson(ghActions, 'docs/catalog.json');
    remoteCat.updatedAt = '2027-01-02';
    remoteCat.categories[0].brands[0].promotions[0].status = 'ended';
    writeCatalogAll3(ghActions, remoteCat);

    const remotePending = readJson(ghActions, 'automation/pending-review.json');
    remotePending.lastRunAt = '2027-01-02T19:00:00.000Z';
    remotePending.lastRunDateKst = '2027-01-02';
    remotePending.items.push({
      id: 'p3',
      fingerprint: 'fp-3',
      type: 'new_candidate',
      likelyDiscount: true,
      status: 'pending',
      brandId: 'bbq',
      brandName: 'BBQ',
      title: '새벽에 찾은 후보 3',
      detectedAt: '2027-01-02',
    });
    writeFile(ghActions, 'automation/pending-review.json', `${JSON.stringify(remotePending, null, 2)}\n`);
    git(ghActions, ['add', '.']);
    git(ghActions, ['commit', '-m', 'chore: nightly p3']);
    git(ghActions, ['push']);

    const res = syncAndPublish(localPc, { todayKst: '2027-01-02' });
    expect(res.ok).toBe(true);
    expect(res.status).toBe('published');

    git(ghActions, ['pull']);
    const mergedPending = readJson(ghActions, 'automation/pending-review.json');
    const byId = new Map(mergedPending.items.map((i: { id: string; status: string }) => [i.id, i.status]));
    expect(byId.get('p1')).toBe('approved');
    expect(byId.get('p2')).toBe('rejected');
    expect(byId.get('p3')).toBe('pending');
    expect(mergedPending.lastRunDateKst).toBe('2027-01-02');

    const mergedCat = readJson(ghActions, 'docs/catalog.json');
    const promos = mergedCat.categories[0].brands[0].promotions;
    expect(promos.find((p: { id: string }) => p.id === 'promo-from-p1')?.status).toBe('published');
    expect(promos.find((p: { id: string }) => p.id === 'promo-expiring')?.status).toBe('ended');
  });

  it('3) 양쪽이 같은 할인을 고쳐도 내 수정 내용을 쓰되, 끝난 날이 지난 할인은 반드시 내린 상태(ended)로 둔다', () => {
    const { localPc, ghActions } = setupRepos();

    // 내 컴퓨터: promo-active 금액 수정(2,500원), promo-expiring(endDate 2027-01-01) 메모 수정
    const localCat = readJson(localPc, 'docs/catalog.json');
    localCat.updatedAt = '2027-01-02';
    localCat.categories[0].brands[0].promotions[0].note = '내가 고친 메모';
    localCat.categories[0].brands[0].promotions[1].discountValue = 2500;
    writeCatalogAll3(localPc, localCat);

    // 원격: promo-active 금액 1,500원으로 수정, promo-expiring ended 처리
    const remoteCat = readJson(ghActions, 'docs/catalog.json');
    remoteCat.updatedAt = '2027-01-03';
    remoteCat.categories[0].brands[0].promotions[0].status = 'ended';
    remoteCat.categories[0].brands[0].promotions[0].note = '자동 종료';
    remoteCat.categories[0].brands[0].promotions[1].discountValue = 1500;
    writeCatalogAll3(ghActions, remoteCat);
    git(ghActions, ['add', '.']);
    git(ghActions, ['commit', '-m', 'remote both-edited']);
    git(ghActions, ['push']);

    const res = syncAndPublish(localPc, { todayKst: '2027-01-03' });
    expect(res.ok).toBe(true);

    const finalCat = readJson(localPc, 'docs/catalog.json');
    expect(finalCat.updatedAt).toBe('2027-01-03');
    const exp = finalCat.categories[0].brands[0].promotions.find((p: { id: string }) => p.id === 'promo-expiring');
    const act = finalCat.categories[0].brands[0].promotions.find((p: { id: string }) => p.id === 'promo-active');
    expect(exp.note).toBe('내가 고친 메모');
    expect(exp.status).toBe('ended'); // 끝난 날이 지났으므로 반드시 ended!
    expect(act.discountValue).toBe(2500); // 내 수정 우선!
    expect(act.status).toBe('published');
  });

  it('4) 이틀 밀린 상태에서 [관리 시작.bat] → 추가 작업 → [앱에 올리기.bat]까지 막히지 않고 이어진다', () => {
    const { localPc, ghActions } = setupRepos();

    // Day 1: 내 컴퓨터에 할인 추가 후 올리지 않음
    const localCat = readJson(localPc, 'docs/catalog.json');
    localCat.updatedAt = '2027-01-01';
    localCat.categories[0].brands[0].promotions.push({
      id: 'day1-local',
      title: '첫날 내가 넣은 할인',
      channel: '자사앱',
      orderMethods: ['delivery'],
      discountType: 'fixed',
      discountValue: 2000,
      carrier: null,
      endDate: '2027-02-01',
      sourceName: '공식',
      sourceUrl: 'https://bbq.co.kr',
      verifiedAt: '2027-01-01',
      status: 'published',
    });
    writeCatalogAll3(localPc, localCat);

    // Day 2: 새벽 GitHub Actions 커밋 #1 (만료 처리 + p3)
    const r1 = readJson(ghActions, 'docs/catalog.json');
    r1.updatedAt = '2027-01-02';
    r1.categories[0].brands[0].promotions[0].status = 'ended';
    writeCatalogAll3(ghActions, r1);
    const rp1 = readJson(ghActions, 'automation/pending-review.json');
    rp1.lastRunDateKst = '2027-01-02';
    rp1.items.push({ id: 'p3', fingerprint: 'fp-3', status: 'pending', title: '둘째날 후보', detectedAt: '2027-01-02' });
    writeFile(ghActions, 'automation/pending-review.json', `${JSON.stringify(rp1, null, 2)}\n`);
    git(ghActions, ['add', '.']);
    git(ghActions, ['commit', '-m', 'day 2 nightly']);
    git(ghActions, ['push']);

    // Day 3: 새벽 GitHub Actions 커밋 #2 (updatedAt + p4)
    const r2 = readJson(ghActions, 'docs/catalog.json');
    r2.updatedAt = '2027-01-03';
    writeCatalogAll3(ghActions, r2);
    const rp2 = readJson(ghActions, 'automation/pending-review.json');
    rp2.lastRunDateKst = '2027-01-03';
    rp2.items.push({ id: 'p4', fingerprint: 'fp-4', status: 'pending', title: '셋째날 후보', detectedAt: '2027-01-03' });
    writeFile(ghActions, 'automation/pending-review.json', `${JSON.stringify(rp2, null, 2)}\n`);
    git(ghActions, ['add', '.']);
    git(ghActions, ['commit', '-m', 'day 3 nightly']);
    git(ghActions, ['push']);

    // Day 3 아침: [관리 시작.bat] → 막히지 않고 자동 합쳐서 열림!
    const pullRes = syncBeforeAdmin(localPc, { todayKst: '2027-01-03' });
    expect(pullRes.ok).toBe(true);
    expect(pullRes.status).toBe('merged_into_working_tree');

    const pulledPending = readJson(localPc, 'automation/pending-review.json');
    pulledPending.items.find((i: { id: string }) => i.id === 'p3').status = 'approved';
    pulledPending.items.find((i: { id: string }) => i.id === 'p4').status = 'rejected';
    writeFile(localPc, 'automation/pending-review.json', `${JSON.stringify(pulledPending, null, 2)}\n`);

    // [앱에 올리기.bat] 실행 → 원격에 Day 1/2/3 내용 모두 반영!
    const pubRes = syncAndPublish(localPc, { todayKst: '2027-01-03' });
    expect(pubRes.ok).toBe(true);
    expect(pubRes.status).toBe('published');

    git(ghActions, ['pull']);
    const finalCat = readJson(ghActions, 'docs/catalog.json');
    expect(finalCat.updatedAt).toBe('2027-01-03');
    expect(finalCat.categories[0].brands[0].promotions.find((p: { id: string }) => p.id === 'day1-local')?.status).toBe('published');
    expect(finalCat.categories[0].brands[0].promotions.find((p: { id: string }) => p.id === 'promo-expiring')?.status).toBe('ended');

    const finalPending = readJson(ghActions, 'automation/pending-review.json');
    const byId = new Map(finalPending.items.map((i: { id: string; status: string }) => [i.id, i.status]));
    expect(byId.get('p3')).toBe('approved');
    expect(byId.get('p4')).toBe('rejected');
  });

  it('5) git 명령이 없으면 "저장소와 연결되지 않았어요"가 아니라 Git 설치 안내를 반환한다', () => {
    const dir = makeTempDir('baedal-no-git-');
    writeCatalogAll3(dir, makeBaseCatalog());

    const pullRes = syncBeforeAdmin(dir, { gitBin: 'definitely-missing-git-cmd-xyz' });
    expect(pullRes.ok).toBe(false);
    expect(pullRes.status).toBe('git_not_installed');
    expect(pullRes.message).toContain('Git이 설치되어 있지 않아요');
    expect(pullRes.message).not.toContain('연결되어 있지 않아요');

    const pubRes = syncAndPublish(dir, { gitBin: 'definitely-missing-git-cmd-xyz' });
    expect(pubRes.ok).toBe(false);
    expect(pubRes.status).toBe('git_not_installed');
    expect(pubRes.message).toContain('Git이 설치되어 있지 않아요');
    expect(pubRes.message).not.toContain('연결되어 있지 않아요');
  });
});
