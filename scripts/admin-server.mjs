import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';

const ROOT = resolve(process.cwd());
const ADMIN_DIR = join(ROOT, 'admin');
const BUNDLED_PATH = join(ROOT, 'src', 'data', 'bundledCatalog.json');
const PUBLIC_PATH = join(ROOT, 'public', 'catalog.json');
const DOCS_PATH = join(ROOT, 'docs', 'catalog.json');
const PENDING_PATH = join(ROOT, 'automation', 'pending-review.json');
const PORT = Number(process.env.ADMIN_PORT || 4174);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function validateCatalog(data) {
  if (!data || typeof data !== 'object') return '데이터 형식이 올바르지 않아요.';
  if (typeof data.schemaVersion !== 'number') return 'schemaVersion 숫자가 필요해요.';
  if (!Array.isArray(data.categories)) return 'categories 목록이 필요해요.';
  for (const cat of data.categories) {
    if (!cat.id || !cat.label || !Array.isArray(cat.brands)) {
      return '음식 종류 항목 형식이 맞지 않아요.';
    }
    for (const brand of cat.brands) {
      if (!brand.id || !brand.name || typeof brand.basePrice !== 'number' || !Array.isArray(brand.promotions)) {
        return `브랜드(${brand?.name ?? '알 수 없음'}) 형식이 맞지 않아요.`;
      }
    }
  }
  return null;
}

function writeCatalogSynced(catalog) {
  const formatted = `${JSON.stringify(catalog, null, 2)}\n`;
  for (const p of [BUNDLED_PATH, PUBLIC_PATH, DOCS_PATH]) {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, formatted, 'utf8');
  }
}

function readPendingReview() {
  if (!existsSync(PENDING_PATH)) {
    return {
      schemaVersion: 1,
      lastRunAt: null,
      lastRunDateKst: null,
      lastExpiredCount: 0,
      items: [],
      brandStatuses: [],
    };
  }
  return JSON.parse(readFileSync(PENDING_PATH, 'utf8'));
}

function writePendingReview(pending) {
  mkdirSync(dirname(PENDING_PATH), { recursive: true });
  writeFileSync(PENDING_PATH, `${JSON.stringify(pending, null, 2)}\n`, 'utf8');
}

function readJsonBody(req, res, onParsed) {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > 5 * 1024 * 1024) {
      res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: '파일이 너무 커요.' }));
      req.destroy();
    }
  });
  req.on('end', () => {
    try {
      onParsed(JSON.parse(body));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : '요청 해석 실패' }));
    }
  });
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);

  if (url.pathname === '/api/catalog' && req.method === 'GET') {
    const raw = readFileSync(BUNDLED_PATH, 'utf8');
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(raw);
    return;
  }

  if (url.pathname === '/api/catalog' && req.method === 'POST') {
    readJsonBody(req, res, (parsed) => {
      const err = validateCatalog(parsed);
      if (err) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err }));
        return;
      }
      writeCatalogSynced(parsed);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, savedAt: new Date().toISOString() }));
    });
    return;
  }

  if (url.pathname === '/api/pending-review' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(readPendingReview(), null, 2));
    return;
  }

  if (url.pathname === '/api/pending-review' && req.method === 'POST') {
    readJsonBody(req, res, (parsed) => {
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '확인 대기 목록 형식이 맞지 않아요.' }));
        return;
      }
      writePendingReview(parsed);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, savedAt: new Date().toISOString() }));
    });
    return;
  }

  if (url.pathname === '/api/approve-item' && req.method === 'POST') {
    readJsonBody(req, res, (parsed) => {
      if (!parsed?.catalog || !parsed?.pending) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'catalog와 pending 데이터가 모두 필요해요.' }));
        return;
      }
      const err = validateCatalog(parsed.catalog);
      if (err) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err }));
        return;
      }
      writeCatalogSynced(parsed.catalog);
      writePendingReview(parsed.pending);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, savedAt: new Date().toISOString() }));
    });
    return;
  }

  const reqPath = url.pathname === '/' ? '/index.html' : url.pathname;
  const safeRel = reqPath.replace(/^\/+/, '').replace(/\.\./g, '');
  const filePath = join(ADMIN_DIR, safeRel);

  if (!existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('파일을 찾을 수 없어요.');
    return;
  }

  const ext = extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream' });
  res.end(readFileSync(filePath));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`하루 5분 관리 화면이 열렸어요: http://localhost:${PORT}`);
  console.log(`저장 대상: ${BUNDLED_PATH}, ${PUBLIC_PATH}, ${DOCS_PATH}`);
});
