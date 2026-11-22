// WP-10 화면 노출 가리기. 가리기는 스냅샷을 쓸 때 적용된다(snapshot.js visibleFields). 이 파일은 설정 변경만 다룬다.
// TODO(DQ-6): 기본 단계는 store.js의 PRD 제안값(title)을 쓴다. TODO(DQ-45): 위젯·알림에 같은 단계를 쓸지는 미정.
export const PRIVACY_LEVELS = Object.freeze([
  { value: "title", label: "제목 표시", example: "자료구조 · 공학관" },
  { value: "short", label: "약어 표시", example: "자" },
  { value: "color", label: "색만 표시", example: "색 구간만" },
]);
const RANK = { title: 0, short: 1, color: 2 };
const wallpaperOf = (state) => ({ privacy: "title", hiddenEventIds: [], ...(state.settings?.wallpaper ?? {}) });
const withWallpaper = (state, wallpaper) => ({ ...state, settings: { ...state.settings, wallpaper } });

export function setPrivacy(state, level) {
  if (!(level in RANK)) return state;
  return withWallpaper(state, { ...wallpaperOf(state), privacy: level });
}
/** 일정 단위로 가린다(반복 일정의 모든 회차). */
export function setEventHidden(state, eventId, hidden) {
  const w = wallpaperOf(state), ids = new Set(Array.isArray(w.hiddenEventIds) ? w.hiddenEventIds : []);
  if (hidden) ids.add(eventId); else ids.delete(eventId);
  return withWallpaper(state, { ...w, hiddenEventIds: [...ids] });
}
export const isEventHidden = (state, eventId) => (wallpaperOf(state).hiddenEventIds ?? []).includes(eventId);
/**
 * 지워진 일정의 id는 다음 저장 때 목록에서 뺀다. 바뀐 것이 없으면 같은 객체를 돌려준다.
 * 방 약속 카드를 가린 meetupId("m_…", meetupIdFor)는 일정 id가 아니라서 여기서 지우지 않는다(4.15 [제안]).
 */
export function pruneHiddenIds(state) {
  const w = wallpaperOf(state), live = new Set((state.events ?? []).map((e) => e.id));
  const kept = (w.hiddenEventIds ?? []).filter((id) => live.has(id) || /^m_/.test(String(id)));
  return kept.length === (w.hiddenEventIds ?? []).length ? state : withWallpaper(state, { ...w, hiddenEventIds: kept });
}
/** 더 가리는 쪽인가: 단계가 올라갔거나 가린 일정이 늘었다. */
export function isStricter(prev = {}, next = {}) {
  if ((RANK[next.privacy] ?? 2) > (RANK[prev.privacy] ?? 2)) return true;
  const before = new Set(prev.hiddenEventIds ?? []);
  return (next.hiddenEventIds ?? []).some((id) => !before.has(id));
}
/**
 * WP-10 실패 화면: 더 가리는 쪽으로 바꿨는데 스냅샷을 못 쓰면 한 번 다시 시도한다.
 * TODO(결정필요): 재시도도 실패하면 PRD 제안은 스냅샷 파일 삭제. 파일 삭제 경로가 아직 없어 안내만 돌려준다.
 */
export async function writeWithPrivacyRetry(trigger, prevWallpaper, nextWallpaper) {
  const first = await trigger();
  if (first?.status !== "failed" || !isStricter(prevWallpaper, nextWallpaper)) return first;
  const second = await trigger();
  if (second?.status !== "failed") return second;
  return { ...second, message: "배경화면에 아직 반영되지 않았어요", privacyRetryFailed: true };
}
