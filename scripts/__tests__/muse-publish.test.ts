import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { syncAndPublish } from '../lib/git-sync.mjs';
import { publishMuseDiscounts } from '../lib/muse-publish.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const STATE = 'automation/muse-state.json';
const CATALOGS = ['docs/catalog.json', 'public/catalog.json', 'src/data/bundledCatalog.json'];
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function write(root: string, rel: string, data: unknown) {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), `${JSON.stringify(data, null, 2)}\n`);
}
const read = (root: string) => JSON.parse(readFileSync(join(root, CATALOGS[0]), 'utf8'));
const titles = (root: string) => read(root).categories[0].brands[0].promotions.map((p: { id: string }) => p.id);

function addPromo(root: string, id: string) {
  const catalog = read(root);
  catalog.categories[0].brands[0].promotions.push({ id, title: id, status: 'published', endDate: null });
  for (const rel of CATALOGS) write(root, rel, catalog);
}
function applyMuse(root: string) {
  if (!titles(root).includes('muse')) addPromo(root, 'muse');
  write(root, STATE, { done: titles(root) });
  return '새로 넣음 1';
}

function setup() {
  const base = mkdtempSync(join(tmpdir(), 'baedal-muse-publish-'));
  dirs.push(base);
  git(base, 'init', '-q', '--bare', '-b', 'main', 'origin.git');
  const clone = (name: string) => {
    git(base, 'clone', '-q', 'origin.git', name);
    const dir = join(base, name);
    git(dir, 'config', 'user.name', name);
    git(dir, 'config', 'user.email', `${name}@example.com`);
    git(dir, 'config', 'core.autocrlf', 'false');
    return dir;
  };
  const pc = clone('pc');
  git(pc, 'checkout', '-q', '-B', 'main');
  const catalog = { schemaVersion: 1, updatedAt: '2027-01-01', categories: [{ id: 'c', brands: [{ id: 'b', promotions: [] }] }] };
  for (const rel of CATALOGS) write(pc, rel, catalog);
  write(pc, STATE, {});
  git(pc, 'add', '.');
  git(pc, 'commit', '-q', '-m', 'init');
  git(pc, 'push', '-q', '-u', 'origin', 'main');
  return { pc, clone };
}

describe('[앱에 올리기]에서 뮤즈 할인 함께 올리기', () => {
  it('내 수정과 뮤즈 할인이 모두 올라가고, 다시 누르면 새로 올릴 게 없다', () => {
    const { pc, clone } = setup();
    addPromo(pc, 'mine');
    expect(syncAndPublish(pc).ok).toBe(true);
    expect(publishMuseDiscounts(pc, { applyMuse }).status).toBe('published');
    expect(titles(clone('check'))).toEqual(['mine', 'muse']);
    expect(publishMuseDiscounts(pc, { applyMuse }).status).toBe('no_changes');
  });

  it('뮤즈 파일에 문제가 있어도 내 수정은 이미 올라가 있다', () => {
    const { pc, clone } = setup();
    addPromo(pc, 'mine');
    syncAndPublish(pc);
    const res = publishMuseDiscounts(pc, { applyMuse: () => { throw new Error('깨진 파일'); } });
    expect(res.ok).toBe(false);
    expect(res.detail).toContain('깨진 파일');
    expect(titles(clone('check'))).toEqual(['mine']);
    expect(git(pc, 'status', '--porcelain', '--', ...CATALOGS, STATE)).toBe('');
  });

  it('그사이 자동 작업이 먼저 올려도 최신 내용을 받아 다시 반영한다', () => {
    const { pc, clone } = setup();
    const bot = clone('bot');
    let calls = 0;
    const res = publishMuseDiscounts(pc, {
      applyMuse: (root: string) => {
        calls += 1;
        if (calls === 1) {
          addPromo(bot, 'bot');
          write(bot, STATE, { bot: true });
          git(bot, 'commit', '-qam', 'bot');
          git(bot, 'push', '-q');
        }
        return applyMuse(root);
      },
    });
    expect(res.status).toBe('published');
    expect(calls).toBe(2);
    expect(titles(clone('check'))).toEqual(['bot', 'muse']);
  });

  it('인터넷이 끊겨 못 올리면 뮤즈 반영만 되돌려 다음에 막히지 않는다', () => {
    const { pc } = setup();
    const head = git(pc, 'rev-parse', 'HEAD');
    git(pc, 'remote', 'set-url', 'origin', join(pc, 'nowhere.git'));
    expect(publishMuseDiscounts(pc, { applyMuse }).ok).toBe(false);
    expect(git(pc, 'rev-parse', 'HEAD')).toBe(head);
    expect(titles(pc)).toEqual([]);
  });
});
