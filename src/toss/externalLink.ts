import { Device } from '@apps-in-toss/web-framework';

/**
 * 브랜드 공식 행사 페이지처럼 단순 정보 확인용 외부 웹페이지 링크만 엽니다.
 * 배달앱 바로 열기·앱 설치 페이지·결제창 이동에는 사용하지 않습니다.
 */
export async function openOfficialInfoUrl(url: string): Promise<{ ok: boolean; error?: string }> {
  if (!url || (!url.startsWith('https://') && !url.startsWith('http://'))) {
    return { ok: false, error: '열 수 없는 주소예요.' };
  }

  try {
    await Device.openURL(url);
    return { ok: true };
  } catch {
    try {
      if (typeof window !== 'undefined') {
        const opened = window.open(url, '_blank', 'noopener,noreferrer');
        if (opened) {
          return { ok: true };
        }
      }
    } catch {
      // 브라우저 팝업 차단 등
    }
    return { ok: false, error: '페이지를 열지 못했어요. 잠시 후 다시 시도해 주세요.' };
  }
}
