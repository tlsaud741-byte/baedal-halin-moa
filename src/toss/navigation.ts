import { Screen, graniteEvent } from '@apps-in-toss/web-framework';

export function subscribeTossBackEvent(onBack: () => void): () => void {
  try {
    return graniteEvent.addEventListener('backEvent', {
      onEvent: () => {
        onBack();
      },
      onError: () => {
        // 일반 브라우저 환경에서는 오류가 나더라도 앱이 멈추지 않게 합니다.
      },
    });
  } catch {
    return () => undefined;
  }
}

export async function closeMiniApp(): Promise<void> {
  try {
    await Screen.close();
  } catch {
    // 일반 브라우저에서는 창을 닫을 수 없으므로 조용히 넘어갑니다.
  }
}
