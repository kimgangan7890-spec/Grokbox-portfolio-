/* SNAP-2: 앱 수명주기/저장 호출부가 사용할 트리거 경계. 네이티브 연결 전에도 주입해 검증한다.
 * v3(6.10 SNAP-2): travel-updated·meeting-summary-changed 제거, 약속 트리거 3종 추가. 출발 게시(departurePublisher) 없음.
 */
import { createSnapshot, isSnapshot, SNAPSHOT_PATH } from "./snapshot.js";
import { deviceTimeZone } from "./dayTime.js";
import { withTimeout, FILE_WRITE_TIMEOUT_MS } from "./largeDataStore.js";

export const SNAPSHOT_TRIGGERS = Object.freeze([
  "event-saved", "event-updated", "event-deleted", "pending-confirmed", "settings-changed",
  "app-foreground", "design-applied", "todos-changed",
  "meetup-linked", "meetup-updated", "room-meetups-refreshed",
]);

/** files는 STO-2 createAtomicFileStore. 웹에서는 파일을 쓰지 않는다.
 * store.save 성공 뒤 trigger를 호출하거나 아래 save를 사용한다.
 * now/tz는 실제 쓰기 직전에 읽어 대기열의 오래된 생성 시각을 피한다.
 * R3: 파일 쓰기가 writeTimeoutMs 안에 끝나지 않으면 실패로 돌려주고 다음 요청을 진행한다.
 * afterWrite: 쓰기 성공 직후(onResult 전) 부르는 선택 훅(일정 위젯 갱신 요청). 던져도 결과는 written.
 * readMeetups: 스냅샷에 넣을 방 확정 약속 목록(4.15). 앱은 ilmoa.v3.roomCache(meetups/roomCache.js snapshotMeetups)를 넘긴다. 주지 않으면 빈 목록.
 */
export function createSnapshotWriter({ store, files, platform = "web", now = () => new Date(), tz = deviceTimeZone,
  writeTimeoutMs = FILE_WRITE_TIMEOUT_MS, readMeetups = () => [], onResult = null, afterWrite = null }) {
  const notify = (result) => { try { onResult?.(result); } catch { /* UI listener must not break writing */ } return result; };
  let active = true, tail = Promise.resolve(), pending = null;
  const run = (reason) => {
    if (!SNAPSHOT_TRIGGERS.includes(reason)) return Promise.resolve({ status: "skipped", reason: "unknown-trigger" });
    if (reason === "app-foreground") active = true;
    if (platform !== "android") return Promise.resolve({ status: "skipped", reason: "web" });
    if (!active) return Promise.resolve({ status: "skipped", reason: "app-inactive" });
    // 실행 전 요청은 같은 Promise로 합친다. 실행 중 들어온 요청은 최신 원본을 읽는 다음 1회로 모은다.
    if (pending) return pending;
    const work = tail.then(async () => {
      pending = null;
      if (!active) return { status: "skipped", reason: "app-inactive" };
      try {
        const state = await store.get();
        // 원본을 읽는 사이 숨김으로 바뀌었으면 쓰지 않는다. 복귀 시 최신 상태로 다시 쓴다.
        if (!active) return { status: "skipped", reason: "app-inactive" };
        let meetups = [];
        try { meetups = (await readMeetups()) ?? []; } catch { meetups = []; }
        const snapshot = createSnapshot(state, { now: now(), tz: tz(), meetups });
        // TODO(결정필요: 전체 실패 vs 해당 일정만 제외) PRD에 누락 ID 등의 처리 규칙이 없어 전체 갱신 실패를 유지한다.
        if (!isSnapshot(snapshot)) return { status: "failed", reason: "invalid-snapshot" };
        await withTimeout(files.writeAtomic(SNAPSHOT_PATH, JSON.stringify(snapshot)), writeTimeoutMs);
        // WIDGET-1: 쓰기 성공 직후 일정 위젯 갱신 요청. 실패해도 쓰기 결과는 written.
        try { await afterWrite?.(); } catch { /* 위젯 갱신 실패는 스냅샷 쓰기 결과를 바꾸지 않는다 */ }
        return notify({ status: "written", generatedAt: snapshot.generatedAt });
      } catch (error) {
        if (error?.message === "FILE_WRITE_TIMEOUT")
          return { status: "failed", reason: "snapshot-write-timeout", message: "배경화면에 아직 반영되지 않았어요" };
        return { status: "failed", reason: "snapshot-write-failed", message: "배경화면에 아직 반영되지 않았어요" };
      }
    });
    tail = work.catch(() => {});
    pending = work;
    return work;
  };
  return {
    trigger: (reason) => run(reason),
    setAppActive(value) { active = Boolean(value); },
    async save(state, reason = "event-saved") {
      // 저장 실패 시 새 원본으로 스냅샷을 만들지 않는다. 실패는 UI 대신 상태로 돌려준다.
      try {
        if (!await store.save(state)) return { status: "failed", reason: "state-save-failed" };
      } catch { return { status: "failed", reason: "state-save-failed" }; }
      return run(reason);
    },
  };
}
