import { Storage } from '@apps-in-toss/web-framework';
import type { Carrier, OrderMethod } from '../types/catalog';

const CARRIER_KEY = 'baedal_halin_carrier_v1';
const ORDER_METHOD_KEY = 'baedal_halin_order_method_v1';
const LAST_INTERSTITIAL_KEY = 'baedal_halin_last_interstitial_at_v1';

export async function readStorageItem(key: string): Promise<string | null> {
  try {
    const value = await Storage.getItem(key);
    if (value !== null && value !== undefined) {
      return value;
    }
  } catch {
    // 로컬 브라우저 환경 등 토스 브리지가 없을 때는 아래 저장소를 사용합니다.
  }

  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export async function writeStorageItem(key: string, value: string): Promise<void> {
  let savedToToss = false;
  try {
    await Storage.setItem(key, value);
    savedToToss = true;
  } catch {
    // 로컬 브라우저 폴백
  }

  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(key, value);
    }
  } catch {
    if (!savedToToss) {
      // 저장소가 막힌 환경에서도 앱 흐름은 막지 않습니다.
    }
  }
}

export async function loadSavedCarrier(): Promise<Carrier | null> {
  const raw = await readStorageItem(CARRIER_KEY);
  if (raw === 'SKT' || raw === 'KT' || raw === 'LGU' || raw === 'OTHER') {
    return raw;
  }
  return null;
}

export async function saveCarrier(carrier: Carrier | null): Promise<void> {
  await writeStorageItem(CARRIER_KEY, carrier ?? 'NONE');
}

export async function loadSavedOrderMethod(): Promise<OrderMethod> {
  const raw = await readStorageItem(ORDER_METHOD_KEY);
  return raw === 'pickup' ? 'pickup' : 'delivery';
}

export async function saveOrderMethod(method: OrderMethod): Promise<void> {
  await writeStorageItem(ORDER_METHOD_KEY, method);
}

export async function loadLastInterstitialAt(): Promise<number> {
  const raw = await readStorageItem(LAST_INTERSTITIAL_KEY);
  const parsed = raw ? Number(raw) : 0;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export async function saveLastInterstitialAt(timestampMs: number): Promise<void> {
  await writeStorageItem(LAST_INTERSTITIAL_KEY, String(Math.floor(timestampMs)));
}
