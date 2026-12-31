import bundledCatalogRaw from './bundledCatalog.json';
import { APP_IDENTITY } from '../config/identity';
import { readDevOverrides } from '../config/devOverrides';
import type { Catalog } from '../types/catalog';
import { readStorageItem, writeStorageItem } from '../toss/storage';

const CACHE_KEY = 'baedal_halin_catalog_cache_v1';
const REMOTE_TIMEOUT_MS = 1500;

export type CatalogLoadSource = 'bundled' | 'remote' | 'cache';

export interface CatalogLoadResult {
  status: 'ready' | 'offline' | 'empty';
  catalog: Catalog | null;
  source: CatalogLoadSource;
  message?: string;
}

export function getBundledCatalog(): Catalog {
  return bundledCatalogRaw as Catalog;
}

export function isValidCatalog(data: unknown): data is Catalog {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Partial<Catalog>;
  if (typeof candidate.schemaVersion !== 'number') return false;
  if (typeof candidate.updatedAt !== 'string') return false;
  if (!Array.isArray(candidate.categories)) return false;
  return candidate.categories.every(
    (cat) =>
      cat &&
      typeof cat.id === 'string' &&
      typeof cat.label === 'string' &&
      typeof cat.minBrandsToOpen === 'number' &&
      Array.isArray(cat.brands) &&
      cat.brands.every(
        (b) =>
          b &&
          typeof b.id === 'string' &&
          typeof b.name === 'string' &&
          typeof b.basePrice === 'number' &&
          Array.isArray(b.promotions),
      ),
  );
}

async function fetchRemoteCatalog(url: string): Promise<Catalog> {
  if (!url.startsWith('https://')) {
    throw new Error('외부 정보 주소는 https://로 시작해야 해요.');
  }
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS);
  try {
    // 커스텀 헤더 없이 단순 GET 요청만 보내 GitHub Pages(Access-Control-Allow-Origin: *)와 사전요청(OPTIONS) 없이 호환되게 합니다.
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json: unknown = await res.json();
    if (!isValidCatalog(json)) {
      throw new Error('할인 정보 형식이 맞지 않아요.');
    }
    return json;
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

export async function readCachedCatalog(): Promise<Catalog | null> {
  try {
    const raw = await readStorageItem(CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidCatalog(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function hasAnyOpenBrand(catalog: Catalog): boolean {
  return catalog.categories.some((cat) => cat.brands.length >= cat.minBrandsToOpen);
}

export async function loadCatalog(options?: {
  preferLocalFallback?: boolean;
  remoteUrlOverride?: string;
}): Promise<CatalogLoadResult> {
  const dev = readDevOverrides();
  if (dev.state === 'offline' && !options?.preferLocalFallback) {
    return {
      status: 'offline',
      catalog: null,
      source: 'bundled',
      message: '인터넷 연결을 확인한 뒤 다시 시도해 주세요.',
    };
  }
  if (dev.state === 'empty') {
    return {
      status: 'empty',
      catalog: {
        ...getBundledCatalog(),
        categories: getBundledCatalog().categories.map((cat) => ({ ...cat, brands: [] })),
      },
      source: 'bundled',
    };
  }

  const bundled = getBundledCatalog();
  const remoteUrl = (options?.remoteUrlOverride ?? APP_IDENTITY.remoteDataUrl).trim();

  if (options?.preferLocalFallback || !remoteUrl) {
    if (!hasAnyOpenBrand(bundled)) {
      return { status: 'empty', catalog: bundled, source: 'bundled' };
    }
    return { status: 'ready', catalog: bundled, source: 'bundled' };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const cached = await readCachedCatalog();
    if (cached && hasAnyOpenBrand(cached)) {
      return { status: 'offline', catalog: cached, source: 'cache' };
    }
    return { status: 'offline', catalog: bundled, source: 'bundled' };
  }

  try {
    const remote = await fetchRemoteCatalog(remoteUrl);
    await writeStorageItem(CACHE_KEY, JSON.stringify(remote));
    if (!hasAnyOpenBrand(remote)) {
      return { status: 'empty', catalog: remote, source: 'remote' };
    }
    return { status: 'ready', catalog: remote, source: 'remote' };
  } catch {
    const cached = await readCachedCatalog();
    if (cached && hasAnyOpenBrand(cached)) {
      return {
        status: 'ready',
        catalog: cached,
        source: 'cache',
        message: '최신 정보를 받지 못해 저장해 둔 정보로 보여 드려요.',
      };
    }
    return {
      status: 'ready',
      catalog: bundled,
      source: 'bundled',
      message: '최신 정보를 받지 못해 앱 안의 기본 정보로 보여 드려요.',
    };
  }
}
