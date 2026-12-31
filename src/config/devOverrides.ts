import type { Carrier } from '../types/catalog';

export type DevScreenState = 'normal' | 'loading' | 'offline' | 'empty';
export type DevAdSim = 'off' | 'loaded' | 'nofill';

export interface DevOverrides {
  state: DevScreenState;
  dateStr: string | null;
  adSim: DevAdSim | null;
  carrier: Carrier | null | undefined;
}

/**
 * 개발 모드(npm run dev)에서만 시험용 주소 파라미터를 읽습니다.
 * 출시용 빌드(import.meta.env.DEV === false)에서는 완전히 꺼집니다.
 */
export function readDevOverrides(): DevOverrides {
  if (!import.meta.env.DEV || typeof window === 'undefined') {
    return { state: 'normal', dateStr: null, adSim: null, carrier: undefined };
  }

  const params = new URLSearchParams(window.location.search);
  const rawState = params.get('state');
  const state: DevScreenState =
    rawState === 'loading' || rawState === 'offline' || rawState === 'empty' ? rawState : 'normal';

  const rawDate = params.get('date');
  const dateStr = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;

  const rawAdSim = params.get('adSim');
  const adSim: DevAdSim | null =
    rawAdSim === 'loaded' || rawAdSim === 'nofill' || rawAdSim === 'off' ? rawAdSim : null;

  const rawCarrier = params.get('carrier');
  let carrier: Carrier | null | undefined = undefined;
  if (rawCarrier === 'NONE') carrier = null;
  else if (rawCarrier === 'SKT' || rawCarrier === 'KT' || rawCarrier === 'LGU' || rawCarrier === 'OTHER') {
    carrier = rawCarrier;
  }

  return { state, dateStr, adSim, carrier };
}
