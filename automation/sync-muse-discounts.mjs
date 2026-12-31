import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeMuseIntoCatalog, normalizeMuseBrands, toKstDate, validateMuseFile } from './lib/muse.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const MUSE_URL = 'https://raw.githubusercontent.com/tlsaud741-byte/baedal-halin-data/main/discounts.json';
const STATE_PATH = join(HERE, 'muse-state.json');
const CATALOG_PATHS = ['docs/catalog.json', 'public/catalog.json', 'src/data/bundledCatalog.json'].map((p) => join(ROOT, p));
const DRY_RUN = process.argv.includes('--dry-run');
const ATTEMPTS = 3;

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const toText = (data) => `${JSON.stringify(data, null, 2)}\n`;

async function downloadMuseFile() {
  let lastError;
  for (let i = 1; i <= ATTEMPTS; i += 1) {
    try {
      const res = await fetch(MUSE_URL, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      lastError = err;
      if (i < ATTEMPTS) await new Promise((r) => setTimeout(r, 3000));
    }
  }
  throw new Error(`뮤즈 파일을 받지 못했어요(${lastError?.message}). 어제 정보를 그대로 둬요.`);
}

async function run() {
  const { items: exclusions, removedBrands } = readJson(join(HERE, 'muse-exclusions.json'));
  const text = await downloadMuseFile();
  let muse;
  try {
    muse = normalizeMuseBrands(JSON.parse(text), removedBrands);
  } catch {
    throw new Error('뮤즈 파일이 깨져 있어요. 어제 정보를 그대로 둬요.');
  }

  const catalog = readJson(CATALOG_PATHS[0]);
  const errors = validateMuseFile(muse, catalog);
  if (errors.length > 0) {
    throw new Error(`뮤즈 파일 값이 이상해서 반영하지 않았어요. 어제 정보를 그대로 둬요.\n- ${errors.slice(0, 20).join('\n- ')}`);
  }

  const todayKst = toKstDate(new Date());
  const { catalog: next, state, report, changed } = mergeMuseIntoCatalog({
    catalog,
    state: existsSync(STATE_PATH) ? readJson(STATE_PATH) : null,
    muse,
    exclusions,
    todayKst,
  });

  console.log(`[뮤즈 할인 반영 · ${todayKst}]${DRY_RUN ? ' (미리보기)' : ''} 뮤즈 확인 시각: ${muse.checkedAt}`);
  console.log(`새로 넣음 ${report.added.length} · 바뀜 ${report.updated.length} · 그대로 확인 ${report.confirmed.length} · 중복 정리 ${report.removedDuplicates.length} · 건너뜀 ${report.skipped.length}`);
  for (const t of report.added) console.log(`+ ${t}`);
  for (const t of report.updated) console.log(`* ${t}`);
  for (const t of report.removedDuplicates) console.log(`- (중복) ${t}`);
  for (const s of report.skipped) console.log(`  건너뜀: ${s.title} (${s.reason})`);

  if (DRY_RUN) return;
  if (changed) for (const p of CATALOG_PATHS) writeFileSync(p, toText(next), 'utf8');
  writeFileSync(STATE_PATH, toText(state), 'utf8');
}

run().catch((err) => {
  console.error(`::error::${String(err?.message ?? err).replaceAll('\n', '%0A')}`);
  process.exit(1);
});
