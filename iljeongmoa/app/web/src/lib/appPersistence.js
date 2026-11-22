import { createSnapshotWriter } from "./snapshotWriter.js";
import { Capacitor } from "@capacitor/core";
import { largeDataFiles } from "./largeDataStore.js";
import { writeWithPrivacyRetry } from "./wallpaperPrivacy.js";
import { scheduleWidgetBridge } from "./scheduleWidgetBridge.js";

const linkKey = (e) => (e?.meetupLink ? JSON.stringify(e.meetupLink) : null);

// 모든 화면의 commit이 이 경계를 지난다. 확인함 초안만 바뀐 경우에는 쓰지 않는다.
// v3(SNAP-2): 출발 필드 변경(travel-updated)·모임 요약(meeting-summary-changed) 이유는 없다. 약속 연결은 meetup-linked/updated.
export function snapshotReason(previous, next) {
  if (previous.settings !== next.settings) return "settings-changed";
  if (previous.events !== next.events) {
    const before = new Map(previous.events.map((e) => [e.id, e]));
    const added = next.events.filter((e) => !before.has(e.id));
    if (added.length) {
      if (added.some((e) => e.meetupLink)) return "meetup-linked";
      return next.pending.length < previous.pending.length ? "pending-confirmed" : "event-saved";
    }
    if (next.events.length < previous.events.length) return "event-deleted";
    if (next.events.some((e) => linkKey(e) !== linkKey(before.get(e.id)))) return "meetup-updated";
    return "event-updated";
  }
  if (previous.activeDesignId !== next.activeDesignId) return "design-applied";
  if (previous.todos !== next.todos) return "todos-changed";
  return null;
}

export function createAppPersistence(options) {
  const writer = createSnapshotWriter({ files: largeDataFiles,
    platform: Capacitor.isNativePlatform() ? Capacitor.getPlatform() : "web",
    afterWrite: () => scheduleWidgetBridge.refresh(), ...options });
  let saves = Promise.resolve();
  return {
    writer,
    save(previous, next, onStored = () => {}) {
      // 원본 저장 순서를 보장한다. 스냅샷 쓰기는 UI와 다음 원본 저장을 기다리게 하지 않는다.
      const saved = saves.then(async () => {
        let ok = false;
        try { ok = Boolean(await options.store.save(next)); } catch { /* 원본 저장 실패 */ }
        onStored(ok);
        return ok;
      });
      saves = saved.catch(() => {});
      return saved.then(async (ok) => {
        if (!ok) return { status: "failed", reason: "state-save-failed" };
        const reason = snapshotReason(previous, next);
        if (!reason) return { status: "skipped", reason: "no-snapshot-change" };
        // WP-10: 더 가리는 쪽 변경이 실패하면 한 번 재시도. 재실패 시 삭제는 TODO(결정필요, wallpaperPrivacy.js).
        if (reason === "settings-changed")
          return writeWithPrivacyRetry(() => writer.trigger(reason), previous.settings?.wallpaper, next.settings?.wallpaper);
        return writer.trigger(reason);
      });
    },
  };
}

/** WebView의 복귀/숨김 및 브라우저 재노출. 해제 시 숨겨진 앱의 대기 중 쓰기도 중단한다. */
export function connectSnapshotLifecycle(writer, doc, win, onForeground = () => {}) {
  const foreground = () => {
    if (doc.visibilityState === "hidden") return;
    onForeground();
    void writer.trigger("app-foreground");
  };
  const background = () => writer.setAppActive(false);
  const visibility = () => doc.visibilityState === "hidden" ? background() : foreground();
  doc.addEventListener("visibilitychange", visibility);
  win.addEventListener("focus", foreground);
  win.addEventListener("pageshow", foreground);
  win.addEventListener("pagehide", background);
  visibility();
  return () => {
    doc.removeEventListener("visibilitychange", visibility);
    win.removeEventListener("focus", foreground);
    win.removeEventListener("pageshow", foreground);
    win.removeEventListener("pagehide", background);
    background();
  };
}
