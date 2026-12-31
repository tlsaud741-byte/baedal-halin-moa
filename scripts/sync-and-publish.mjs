import { resolve } from 'node:path';
import { syncAndPublish } from './lib/git-sync.mjs';

const ROOT = resolve(process.cwd());
const DRY_RUN = process.argv.includes('--dry-run');

console.log('==============================================');
console.log(' GitHub 최신 내용 합치기 → 안전하게 앱에 올리기');
console.log('==============================================');
const result = syncAndPublish(ROOT, { dryRun: DRY_RUN });
console.log(result.message);
if (result.detail && !result.ok) {
  console.log('');
  console.log('[자세한 오류 내용]');
  console.log(result.detail);
}
process.exit(result.ok ? 0 : 1);
