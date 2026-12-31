import { describe, expect, it } from 'vitest';
import { isInterstitialCooldownPassed } from '../interstitial';

describe('전면 광고 30분 쿨다운 규칙', () => {
  it('한 번도 본 적 없으면 통과한다', () => {
    expect(isInterstitialCooldownPassed(0, Date.now(), 30)).toBe(true);
  });

  it('29분 59초가 지났으면 나오지 않는다', () => {
    const start = 1_000_000;
    const now = start + (30 * 60 - 1) * 1000;
    expect(isInterstitialCooldownPassed(start, now, 30)).toBe(false);
  });

  it('정확히 30분이 지나면 다시 통과한다', () => {
    const start = 1_000_000;
    const now = start + 30 * 60 * 1000;
    expect(isInterstitialCooldownPassed(start, now, 30)).toBe(true);
  });
});
