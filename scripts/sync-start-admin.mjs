import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { syncBeforeAdmin } from './lib/git-sync.mjs';

const ROOT = resolve(process.cwd());
const NO_OPEN = process.argv.includes('--no-open');
const ADMIN_URL = 'http://localhost:4174';

function openBrowser(url) {
  if (NO_OPEN) return;
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    console.log(`브라우저를 자동으로 열지 못했어요. 직접 열어 주세요: ${url}`);
  }
}

console.log('==============================================');
console.log(' 1단계: GitHub에서 최신 할인 확인 내용 가져오기');
console.log('==============================================');
const result = syncBeforeAdmin(ROOT);
console.log(result.message);
if (result.backupDir) {
  console.log(`(안전 백업 저장 위치: ${result.backupDir})`);
}
console.log('');
console.log('==============================================');
console.log(' 2단계: 할인 정보 관리 화면 열기');
console.log('==============================================');
console.log(`주소: ${ADMIN_URL}`);
console.log('다 고친 뒤에는 이 창을 닫고 [앱에 올리기.bat]을 더블클릭하세요.');
console.log('');

const server = spawn(process.execPath, [join(ROOT, 'scripts', 'admin-server.mjs')], {
  cwd: ROOT,
  stdio: 'inherit',
});

setTimeout(() => {
  openBrowser(ADMIN_URL);
}, 700);

server.on('exit', (code) => {
  process.exit(code ?? 0);
});
