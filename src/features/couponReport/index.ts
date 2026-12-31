/**
 * 추후 사용자 쿠폰 제보 기능 확장 자리 (첫 버전에서는 화면에 노출하지 않음)
 *
 * 활성화 시 체크할 사항:
 * - User.getAnonymousKey()로 제보자 구분
 * - 개인정보(주소·이름)가 찍힌 사진은 관리자 확인 후 즉시 삭제
 * - 제보가 들어오면 관리자 확인 후 공개(status: 'draft' -> 'published')
 * - "사람마다 다를 수 있어요" 및 끝나는 날 필수 입력
 */
export interface CouponReportDraft {
  brandId: string;
  discountSummary: string;
  channel: string;
  endDate: string;
  submittedAt: string;
}

export async function submitCouponReportStub(_draft: CouponReportDraft): Promise<{ ok: false; reason: string }> {
  return {
    ok: false,
    reason: '쿠폰 제보 기능은 아직 열리지 않았어요.',
  };
}
