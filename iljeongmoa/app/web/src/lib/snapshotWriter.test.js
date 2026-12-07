import { describe, it, expect, vi } from "vitest";
import { createLocalStore, emptyState } from "./store.js";
import { createAtomicFileStore, createMemoryFileAdapter } from "./largeDataStore.js";
import { createSnapshotWriter, SNAPSHOT_TRIGGERS } from "./snapshotWriter.js";
import { SNAPSHOT_PATH, readSnapshot } from "./snapshot.js";

function setup(options = {}) {
  const values = new Map(), store = createLocalStore({ getItem: (k) => values.get(k), setItem: (k, v) => values.set(k, v) });
  const files = createAtomicFileStore(createMemoryFileAdapter());
  let time = new Date("2026-11-16T09:00:00+09:00");
  return { store, files, values, advance: () => { time = new Date(+time + 1000); },
    writer: createSnapshotWriter({ store, files, platform: "android", tz: () => "Asia/Seoul", now: () => time, ...options }) };
}

describe("SNAP-2 트리거", () => {
  it.each(SNAPSHOT_TRIGGERS)("%s 직후 갱신", async (reason) => {
    const { writer, files, advance } = setup();
    await writer.trigger("app-foreground");
    const first = JSON.parse(await files.read(SNAPSHOT_PATH));
    advance();
    expect((await writer.trigger(reason)).status).toBe("written");
    const next = JSON.parse(await files.read(SNAPSHOT_PATH));
    expect(Date.parse(next.generatedAt) - Date.parse(first.generatedAt)).toBe(1000);
  });
  it("일정 저장 뒤 쓰고 localStorage에는 스냅샷/본문이 들어가지 않는다", async () => {
    const { writer, files, values } = setup();
    const s = emptyState();
    s.events = [{ id: "e", date: "2026-11-16", start: "13:00", end: "14:00", title: "확인 일정" }];
    expect((await writer.save(s, "pending-confirmed")).status).toBe("written");
    const result = readSnapshot(await files.read(SNAPSHOT_PATH), { now: new Date("2026-11-16T09:00:00+09:00"), tz: "Asia/Seoul" });
    expect(result.snapshot.upcoming[0].title).toBe("확인 일정");
    expect([...values.keys()]).toEqual(["ilmoa.v3"]);
    expect(values.get("ilmoa.v3")).not.toContain("ilmoa.snapshot");
  });
  it("SNAP-2 v3: travel-updated·meeting-summary-changed는 없고 약속 트리거 3종이 있다", () => {
    expect(SNAPSHOT_TRIGGERS).not.toContain("travel-updated");
    expect(SNAPSHOT_TRIGGERS).not.toContain("meeting-summary-changed");
    for (const t of ["meetup-linked", "meetup-updated", "room-meetups-refreshed"]) expect(SNAPSHOT_TRIGGERS).toContain(t);
  });
  it("SNAP-2: room-meetups-refreshed 1회에 스냅샷 1회, 받은 방 약속이 들어가고 v3로 쓴다", async () => {
    const files = { writeAtomic: vi.fn(async () => {}) };
    const meetups = [{ meetupId: "m_1", title: "모임", status: "confirmed", startAt: "2026-11-16T09:00:00Z", endAt: "2026-11-16T10:00:00Z" }];
    const { writer } = setup({ files, readMeetups: async () => meetups });
    expect((await writer.trigger("room-meetups-refreshed")).status).toBe("written");
    expect(files.writeAtomic).toHaveBeenCalledTimes(1);
    const snap = JSON.parse(files.writeAtomic.mock.lastCall[1]);
    expect(snap.version).toBe(3);
    expect(snap.upcoming).toEqual([expect.objectContaining({ eventId: null, meetupId: "m_1", kind: "meetup", title: "모임" })]);
  });
  it("방 약속 읽기가 실패해도 내 일정만으로 쓴다", async () => {
    const { writer, files } = setup({ readMeetups: async () => { throw new Error("cache"); } });
    expect((await writer.trigger("app-foreground")).status).toBe("written");
    expect(JSON.parse(await files.read(SNAPSHOT_PATH)).upcoming).toEqual([]);
  });
  it("웹·백그라운드·알 수 없는 트리거는 쓰지 않고 앞으로 오면 다시 쓴다", async () => {
    const web = setup({ platform: "web" });
    expect(await web.writer.trigger("event-saved")).toEqual({ status: "skipped", reason: "web" });
    expect(await web.files.read(SNAPSHOT_PATH)).toBeNull();
    const { writer, files } = setup();
    writer.setAppActive(false);
    expect(await writer.trigger("meetup-updated")).toEqual({ status: "skipped", reason: "app-inactive" });
    expect(await files.read(SNAPSHOT_PATH)).toBeNull();
    expect((await writer.trigger("app-foreground")).status).toBe("written");
    expect((await writer.trigger("not-known")).reason).toBe("unknown-trigger");
    expect((await writer.trigger("travel-updated")).reason).toBe("unknown-trigger");
  });
  it("원본 저장 실패는 파일 쓰기를 실행하지 않는다", async () => {
    const { writer, files } = setup({ store: { save: async () => false } });
    expect(await writer.save(emptyState())).toEqual({ status: "failed", reason: "state-save-failed" });
    expect(await files.read(SNAPSHOT_PATH)).toBeNull();
  });
  it("파일 쓰기 실패를 상태로 돌려주고 다음 요청으로 복구한다", async () => {
    const files = createAtomicFileStore(createMemoryFileAdapter());
    let fail = true;
    const { writer } = setup({ files: { async writeAtomic(...args) {
      if (fail) { fail = false; throw new Error("quota"); }
      return files.writeAtomic(...args);
    } } });
    expect((await writer.trigger("event-saved")).status).toBe("failed");
    expect((await writer.trigger("event-saved")).status).toBe("written");
  });
  it("잘못된 원본에서 나온 깨진 계약은 이전 정상 파일을 덮지 않는다", async () => {
    const { writer, files, store } = setup();
    await writer.trigger("app-foreground");
    const before = await files.read(SNAPSHOT_PATH);
    const bad = emptyState();
    bad.events = [{ date: "2026-11-16", start: "13:00", end: "14:00" }];
    await store.save(bad);
    expect(await writer.trigger("event-saved")).toMatchObject({ status: "failed", reason: "invalid-snapshot" });
    expect(await files.read(SNAPSHOT_PATH)).toBe(before);
  });
  it("정상 일정 사이에 ID 없는 일정 하나가 있으면 전체 갱신 실패, 이전 파일은 24시간 뒤 만료", async () => {
    const { writer, files, store } = setup();
    const good = { ...emptyState(), events: [{ id: "good", title: "정상", date: "2026-11-16", start: "13:00", end: "14:00" }] };
    await writer.save(good);
    const before = await files.read(SNAPSHOT_PATH);
    const mixed = { ...good, events: [...good.events, { date: "2026-11-16", start: "16:00", end: "17:00" }] };
    expect(await writer.save(mixed)).toMatchObject({ status: "failed", reason: "invalid-snapshot" });
    expect((await store.get()).events).toHaveLength(2);
    expect(await files.read(SNAPSHOT_PATH)).toBe(before);
    expect(readSnapshot(before, { now: new Date(JSON.parse(before).validUntil), tz: "Asia/Seoul" }).status).toBe("expired");
    expect((await writer.save(good)).status).toBe("written");
  });
  it("연속 저장 뒤 마지막 원본을 읽으며 마지막 갱신이 파일에 남는다", async () => {
    const { writer, files } = setup();
    const first = emptyState(), last = emptyState();
    first.todos = [{ done: false }];
    last.todos = [{ done: false }, { done: false }];
    await Promise.all([writer.save(first, "todos-changed"), writer.save(last, "todos-changed")]);
    expect(JSON.parse(await files.read(SNAPSHOT_PATH)).counts.todoOpen).toBe(2);
  });
  it("실행 전의 여러 트리거는 같은 Promise와 한 번 쓰기로 합친다", async () => {
    const files = { writeAtomic: vi.fn(async () => {}) };
    const { writer } = setup({ files });
    const first = writer.trigger("app-foreground");
    const rest = SNAPSHOT_TRIGGERS.map((reason) => writer.trigger(reason));
    expect(rest.every((promise) => promise === first)).toBe(true);
    expect((await first).status).toBe("written");
    expect(files.writeAtomic).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])("쓰기 중 요청은 최신 원본으로 다음 한 번만 쓴다 (첫 쓰기 실패 %s)", async (fail) => {
    let release, started;
    const begin = new Promise((resolve) => { started = resolve; });
    const files = { writeAtomic: vi.fn().mockImplementationOnce(() => {
      started();
      return new Promise((resolve, reject) => { release = () => fail ? reject(new Error("disk")) : resolve(); });
    }).mockResolvedValue(undefined) };
    const { writer, store, advance } = setup({ files });
    const first = writer.trigger("app-foreground");
    await begin;
    const queued = writer.trigger("event-updated");
    expect(queued).not.toBe(first);
    for (let count = 1; count <= 10; count++) {
      await store.save({ ...emptyState(), todos: Array.from({ length: count }, (_, id) => ({ id, done: false })) });
      expect(writer.trigger("todos-changed")).toBe(queued);
    }
    advance();
    release();
    expect((await first).status).toBe(fail ? "failed" : "written");
    expect((await queued).status).toBe("written");
    expect(files.writeAtomic).toHaveBeenCalledTimes(2);
    const final = JSON.parse(files.writeAtomic.mock.lastCall[1]);
    expect(final.counts.todoOpen).toBe(10);
    expect(final.generatedAt).toBe("2026-11-16T00:00:01.000Z");
  });
  it("실행 전 숨김으로 바뀌면 합쳐진 대기도 쓰지 않고 복귀 시 최신 상태를 쓴다", async () => {
    const files = { writeAtomic: vi.fn(async () => {}) };
    const { writer } = setup({ files });
    const pending = writer.trigger("event-saved");
    writer.trigger("event-updated");
    writer.setAppActive(false);
    expect(await pending).toEqual({ status: "skipped", reason: "app-inactive" });
    expect(files.writeAtomic).not.toHaveBeenCalled();
    expect((await writer.trigger("app-foreground")).status).toBe("written");
    expect(files.writeAtomic).toHaveBeenCalledTimes(1);
  });
  it("원본을 읽는 사이 숨김으로 바뀌면 쓰지 않는다", async () => {
    const files = { writeAtomic: vi.fn(async () => {}) };
    const base = setup();
    let writer;
    const store = { get: async () => { writer.setAppActive(false); return base.store.get(); }, save: base.store.save };
    ({ writer } = setup({ files, store }));
    expect(await writer.trigger("event-saved")).toEqual({ status: "skipped", reason: "app-inactive" });
    expect(files.writeAtomic).not.toHaveBeenCalled();
  });
  it("R3: 10초 넘게 멈춘 쓰기는 실패로 돌려주고 뒤 요청을 진행한다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const files = { writeAtomic: vi.fn().mockImplementationOnce(() => new Promise(() => {})).mockResolvedValue(undefined) };
      const { writer } = setup({ files });
      const first = writer.trigger("app-foreground");
      await vi.advanceTimersByTimeAsync(0);
      const queued = writer.trigger("event-saved");
      await vi.advanceTimersByTimeAsync(9999);
      expect(files.writeAtomic).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(await first).toEqual({ status: "failed", reason: "snapshot-write-timeout", message: "배경화면에 아직 반영되지 않았어요" });
      expect((await queued).status).toBe("written");
      expect(files.writeAtomic).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });
  it("R3: 실제 파일 저장소가 멈춰도 다음 스냅샷이 파일에 남는다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const adapter = createMemoryFileAdapter();
      let stuck = true;
      const files = createAtomicFileStore({ ...adapter, async write(path, value) {
        if (stuck) { stuck = false; await new Promise(() => {}); }
        await adapter.write(path, value);
      } });
      const { writer } = setup({ files });
      const first = writer.trigger("app-foreground");
      await vi.advanceTimersByTimeAsync(10000);
      expect((await first).reason).toBe("snapshot-write-timeout");
      const next = writer.trigger("event-saved");
      await vi.advanceTimersByTimeAsync(0);
      expect((await next).status).toBe("written");
      expect(JSON.parse(await files.read(SNAPSHOT_PATH)).generatedAt).toBe("2026-11-16T00:00:00.000Z");
    } finally { vi.useRealTimers(); }
  });
});

describe("WIDGET-1 쓰기 뒤 위젯 갱신 요청(afterWrite)", () => {
  it("쓰기 성공 직후 writeAtomic 다음에 1회 부른다", async () => {
    const order = [];
    const files = { writeAtomic: vi.fn(async () => { order.push("write"); }) };
    const afterWrite = vi.fn(async () => { order.push("after"); });
    const onResult = vi.fn(() => order.push("notify"));
    const { writer } = setup({ files, afterWrite, onResult });
    expect((await writer.trigger("event-saved")).status).toBe("written");
    expect(afterWrite).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["write", "after", "notify"]);
  });
  it("합쳐진 연속 트리거는 afterWrite도 한 번", async () => {
    const files = { writeAtomic: vi.fn(async () => {}) };
    const afterWrite = vi.fn();
    const { writer } = setup({ files, afterWrite });
    await Promise.all(SNAPSHOT_TRIGGERS.map((reason) => writer.trigger(reason)));
    expect(files.writeAtomic).toHaveBeenCalledTimes(1);
    expect(afterWrite).toHaveBeenCalledTimes(1);
  });
  it("잘못된 스냅샷·쓰기 실패·웹·숨김에서는 부르지 않는다", async () => {
    const afterWrite = vi.fn();
    const bad = setup({ afterWrite, now: () => new Date("invalid") });
    expect((await bad.writer.trigger("event-saved")).status).toBe("failed");
    const failing = setup({ afterWrite, files: { writeAtomic: async () => { throw new Error("disk"); } } });
    expect((await failing.writer.trigger("event-saved")).reason).toBe("snapshot-write-failed");
    expect((await setup({ afterWrite, platform: "web" }).writer.trigger("event-saved")).reason).toBe("web");
    const hidden = setup({ afterWrite });
    hidden.writer.setAppActive(false);
    expect((await hidden.writer.trigger("event-updated")).reason).toBe("app-inactive");
    expect(afterWrite).not.toHaveBeenCalled();
  });
  it("쓰기 시간 초과에서는 부르지 않는다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const afterWrite = vi.fn();
      const { writer } = setup({ afterWrite, files: { writeAtomic: () => new Promise(() => {}) } });
      const first = writer.trigger("app-foreground");
      await vi.advanceTimersByTimeAsync(10000);
      expect((await first).reason).toBe("snapshot-write-timeout");
      expect(afterWrite).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
  it.each([
    ["throw", () => { throw new Error("sync"); }],
    ["reject", () => Promise.reject(new Error("async"))],
  ])("afterWrite가 %s해도 written이고 onResult도 불린다", async (_name, afterWrite) => {
    const onResult = vi.fn();
    const { writer } = setup({ afterWrite, onResult });
    expect((await writer.trigger("event-saved")).status).toBe("written");
    expect(onResult).toHaveBeenCalledTimes(1);
  });
});
