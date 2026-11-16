// WP-10 실패 화면(PRD 3.11): 스냅샷을 못 쓰면 "배경화면에 아직 반영되지 않았어요" + 다시 시도.
// 더 가리는 쪽 변경(writeWithPrivacyRetry의 privacyRetryFailed)이면 이전 제목이 배경화면에 남아 있을 수 있어 반드시 보인다.
// TODO(결정필요): 재시도도 실패하면 PRD 제안은 스냅샷 파일 삭제. 파일 삭제는 사용자 확인 전이라 안내만 유지한다.
export const WALLPAPER_NOT_APPLIED = "배경화면에 아직 반영되지 않았어요";

/**
 * 쓰기 결과로 다음 안내 상태를 만든다. 성공(written)이면 지우고, 스냅샷 실패면 보인다.
 * 원본 저장 실패(state-save-failed)는 storageOk 안내가 맡고, skipped(웹·숨김 등)는 상태를 바꾸지 않는다.
 * @returns {null | { message: string, reason: string, privacy: boolean }}
 */
export function nextWallpaperNotice(current, result, reason) {
  if (!result) return current;
  if (result.status === "written") return null;
  if (result.status !== "failed" || result.reason === "state-save-failed") return current;
  return {
    message: WALLPAPER_NOT_APPLIED,
    // 다시 시도할 때 같은 이유로 같은 쓰기를 다시 부른다(스냅샷은 그때의 최신 원본을 읽는다).
    reason: reason ?? current?.reason ?? "app-foreground",
    // 한 번 더 가리는 쪽 실패였으면 다시 시도가 실패해도 그 사실을 유지한다.
    privacy: Boolean(result.privacyRetryFailed || current?.privacy),
  };
}
