import { resolve } from 'node:path';
import { syncAndPublish } from './lib/git-sync.mjs';

const ROOT = resolve(process.cwd());
const DRY_RUN = process.argv.includes('--dry-run');

const result = syncAndPublish(ROOT, { dryRun: DRY_RUN });
console.log(result.message);
if (result.detail && !result.ok) {
  console.error(result.detail);
}
process.exit(result.ok ? 0 : 1);
