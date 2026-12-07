import { describe, it, expect, vi } from "vitest";
import { createAppPersistence, connectSnapshotLifecycle } from "./appPersistence.js";
import { createLocalStore, emptyState } from "./store.js";
import { createAtomicFileStore, createMemoryFileAdapter } from "./largeDataStore.js";
import { SNAPSHOT_PATH } from "./snapshot.js";

const event = { id: "e", date: "2026-11-16", start: "13:00", end: "14:00", title: "일정", travelMin: 35 };
function setup(options = {}) {
  const values = new Map();
  const store = createLocalStore({ getItem: (k) => values.get(k), setItem: (k, v) => values.set(k, v) });
  const files = createAtomicFileStore(createMemoryFileAdapter());
  let now = new Date("2026-11-16T09:00:00+09:00");
  const app = createAppPersistence({ store, files, platform: "android", now: () => now, tz: () => "Asia/Seoul", ...options });
  return { app, store, files, advance: () => { now = new Date(+now + 1000); } };
}

describe("App commit → 원본 저장 → 스냅샷 연결", () => {
  it.each([
    ["event-saved", (s) => ({ ...s, events: [...s.events, { ...event, id: "new" }] })],
    ["event-updated", (s) => ({ ...s, events: [{ ...event, title: "수정" }] })],
    ["event-deleted", (s) => ({ ...s, events: [] })],
    ["pending-confirmed", (s) => ({ ...s, events: [...s.events, { ...event, id: "new" }], pending: [] })],
    ["settings-changed", (s) => ({ ...s, settings: { ...s.settings, dial: { currentTimeStyle: "dot" } } })],
    ["settings-changed", (s) => ({ ...s, settings: { ...s.settings, wallpaper: { privacy: "color" } } })],
    // v3: 이동 필드 변경은 일반 일정 수정으로 본다(travel-updated 없음, SNAP-2).
    ["event-updated", (s) => ({ ...s, events: [{ ...event, travelMin: 50, travelQuality: "route" }] })],
    ["meetup-linked", (s) => ({ ...s, events: [...s.events, { ...event, id: "m", source: "meetup", meetupLink: { roomId: "r", meetupId: "m_1", version: 1 } }] })],
    ["meetup-updated", (s) => ({ ...s, events: [{ ...event, meetupLink: { roomId: "r", meetupId: "m_1", version: 2 } }] })],
    ["todos-changed", (s) => ({ ...s, todos: [{ id: "t", done: false }] })],
  ])("%s 변경은 저장 성공 뒤 현재 어댑터에 쓴다 %#", async (reason, change) => {
    const { app, store, files, advance } = setup();
    const previous = { ...emptyState(), events: [event], pending: [{ id: "p" }] };
    await store.save(previous);
    await app.writer.trigger("app-foreground");
    const before = JSON.parse(await files.read(SNAPSHOT_PATH));
    advance();
    const trigger = vi.spyOn(app.writer, "trigger");
    const saved = vi.fn();
    const next = change(previous);
    expect((await app.save(previous, next, saved)).status).toBe("written");
    expect(saved).toHaveBeenCalledWith(true);
    expect(trigger).toHaveBeenCalledWith(reason);
    expect((await store.get()).events).toEqual(next.events);
    const snapshot = JSON.parse(await files.read(SNAPSHOT_PATH));
    expect(Date.parse(snapshot.generatedAt) - Date.parse(before.generatedAt)).toBe(1000);
    if (next.settings.wallpaper.privacy === "color") expect(JSON.stringify(snapshot)).not.toContain(event.title);
  });
  it("I: 가리기 단계를 바꾸면 다시 쓰고, 색만/숨긴 일정은 파일에 제목이 남지 않는다", async () => {
    const { app, store, files, advance } = setup();
    const titled = { ...event, title: "비밀 병원 예약", placeName: "공학관" };
    let state = { ...emptyState(), events: [titled] };
    await store.save(state);
    const steps = [
      [{ privacy: "title", hiddenEventIds: [] }, "비밀 병원 예약"],
      [{ privacy: "short", hiddenEventIds: [] }, "비"],
      [{ privacy: "color", hiddenEventIds: [] }, null],
      [{ privacy: "title", hiddenEventIds: ["e"] }, null],
      [{ privacy: "title", hiddenEventIds: [] }, "비밀 병원 예약"],
    ];
    for (const [wallpaper, title] of steps) {
      advance();
      const next = { ...state, settings: { ...state.settings, wallpaper } };
      expect(await app.save(state, next)).toMatchObject({ status: "written" });
      state = next;
      const raw = await files.read(SNAPSHOT_PATH), snapshot = JSON.parse(raw);
      expect(snapshot.privacy).toBe(wallpaper.privacy);
      expect(snapshot.upcoming[0].title).toBe(title ?? undefined);
      if (title === null) {
        expect(raw).not.toContain("비밀");
        expect(raw).not.toContain("공학관");
      }
      if (wallpaper.privacy === "short") expect(raw).not.toContain("비밀 병원");
    }
  });
  it("초안만 수정하거나 웹에서 저장하면 원본만 저장한다", async () => {
    for (const platform of ["android", "web"]) {
      const { app, store, files } = setup({ platform });
      const before = emptyState();
      const next = platform === "web" ? { ...before, events: [event] } : { ...before, pending: [event] };
      expect((await app.save(before, next)).status).toBe("skipped");
      expect(await files.read(SNAPSHOT_PATH)).toBeNull();
      expect((await store.get())[platform === "web" ? "events" : "pending"]).toEqual([event]);
    }
  });
  it.each([false, "throw"])("원본 저장 실패(%s) 시 스냅샷을 호출하지 않는다", async (failure) => {
    const { app, files } = setup({ store: { save: async () => {
      if (failure === "throw") throw new Error("quota");
      return false;
    } } });
    const trigger = vi.spyOn(app.writer, "trigger"), saved = vi.fn(), before = emptyState();
    expect((await app.save(before, { ...before, events: [event] }, saved)).reason).toBe("state-save-failed");
    expect(saved).toHaveBeenCalledWith(false);
    expect(trigger).not.toHaveBeenCalled();
    expect(await files.read(SNAPSHOT_PATH)).toBeNull();
  });
  it("느리거나 실패하는 스냅샷은 원본 저장 완료와 다음 저장을 막지 않는다", async () => {
    let rejectWrite;
    let startWrite;
    const writeStarted = new Promise((resolve) => { startWrite = resolve; });
    const { app, store } = setup({ files: { writeAtomic: () => {
      startWrite();
      return new Promise((_, reject) => { rejectWrite = reject; });
    } } });
    const before = emptyState(), first = { ...before, events: [event] }, saved = vi.fn();
    const writing = app.save(before, first, saved);
    await writeStarted;
    expect(saved).toHaveBeenCalledWith(true);
    const second = { ...first, pending: [{ id: "p" }] };
    expect((await app.save(first, second)).status).toBe("skipped");
    expect((await store.get()).pending).toEqual(second.pending);
    rejectWrite(new Error("disk"));
    expect(await writing).toMatchObject({ status: "failed", reason: "snapshot-write-failed" });
  });
  it("연속 commit의 원본 순서를 지키며 최종 스냅샷에 마지막 상태가 남는다", async () => {
    const { app, files } = setup();
    const before = emptyState(), a = { ...before, events: [event] }, b = { ...a, events: [{ ...event, title: "최종" }] };
    await Promise.all([app.save(before, a), app.save(a, b)]);
    expect(JSON.parse(await files.read(SNAPSHOT_PATH)).upcoming[0].title).toBe("최종");
  });
  it("느린 쓰기 중 연속 설정 입력 10회도 원본은 모두 저장하고 대기 파일 쓰기는 1회로 합친다", async () => {
    let release, started;
    const begin = new Promise((resolve) => { started = resolve; });
    const files = { writeAtomic: vi.fn().mockImplementationOnce(() => {
      started();
      return new Promise((resolve) => { release = resolve; });
    }).mockResolvedValue(undefined) };
    const { app, store } = setup({ files });
    const save = vi.spyOn(store, "save");
    let previous = { ...emptyState(), events: [event] };
    await store.save(previous);
    const first = app.writer.trigger("app-foreground");
    await begin;
    const writes = [];
    for (let n = 1; n <= 10; n++) {
      const next = { ...previous, settings: { ...previous.settings, wallpaper: { privacy: "title", hiddenEventIds: [], n } } };
      let stored;
      const saved = new Promise((resolve) => { stored = resolve; });
      writes.push(app.save(previous, next, stored));
      expect(await saved).toBe(true);
      previous = next;
    }
    expect(save).toHaveBeenCalledTimes(11);
    expect(files.writeAtomic).toHaveBeenCalledTimes(1);
    release();
    expect((await first).status).toBe("written");
    expect((await Promise.all(writes)).every((result) => result.status === "written")).toBe(true);
    expect(files.writeAtomic).toHaveBeenCalledTimes(2);
    const last = JSON.parse(files.writeAtomic.mock.lastCall[1]);
    expect(last.upcoming[0]).toMatchObject({ eventId: "e", kind: "event" });
    expect(last.upcoming[0]).not.toHaveProperty("leaveAt");
  });
});

describe("App 수명주기 연결", () => {
  it("최초 노출·복귀는 재작성하고 숨김/해제 뒤에는 쓰지 않는다", async () => {
    const { app, files, advance } = setup();
    const doc = new EventTarget(), win = new EventTarget();
    doc.visibilityState = "visible";
    const trigger = vi.spyOn(app.writer, "trigger"), refresh = vi.fn();
    const disconnect = connectSnapshotLifecycle(app.writer, doc, win, refresh);
    await trigger.mock.results.at(-1).value;
    const first = await files.read(SNAPSHOT_PATH);
    doc.visibilityState = "hidden";
    doc.dispatchEvent(new Event("visibilitychange"));
    win.dispatchEvent(new Event("focus"));
    expect((await app.writer.trigger("event-updated")).reason).toBe("app-inactive");
    expect(await files.read(SNAPSHOT_PATH)).toBe(first);
    advance();
    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    await trigger.mock.results.at(-1).value;
    expect(await files.read(SNAPSHOT_PATH)).not.toBe(first);
    for (const name of ["focus", "pageshow"]) {
      win.dispatchEvent(new Event(name));
      expect((await trigger.mock.results.at(-1).value).status).toBe("written");
    }
    win.dispatchEvent(new Event("pagehide"));
    expect((await app.writer.trigger("event-updated")).reason).toBe("app-inactive");
    expect(refresh).toHaveBeenCalledTimes(4);
    disconnect();
    trigger.mockClear();
    doc.dispatchEvent(new Event("visibilitychange"));
    win.dispatchEvent(new Event("focus"));
    expect(trigger).not.toHaveBeenCalled();
  });
  it("숨겨진 상태의 최초 로딩은 복귀 전까지 쓰지 않는다", async () => {
    const { app, files } = setup();
    const doc = new EventTarget(), win = new EventTarget();
    doc.visibilityState = "hidden";
    const disconnect = connectSnapshotLifecycle(app.writer, doc, win);
    expect((await app.writer.trigger("settings-changed")).reason).toBe("app-inactive");
    expect(await files.read(SNAPSHOT_PATH)).toBeNull();
    disconnect();
  });
});
