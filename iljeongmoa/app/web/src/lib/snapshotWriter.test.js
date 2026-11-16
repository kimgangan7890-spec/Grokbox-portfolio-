import { describe, it, expect } from "vitest";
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
    expect([...values.keys()]).toEqual(["ilmoa.v2"]);
    expect(values.get("ilmoa.v2")).not.toContain("ilmoa.snapshot");
  });
  it("웹·백그라운드·알 수 없는 트리거는 쓰지 않고 앞으로 오면 다시 쓴다", async () => {
    const web = setup({ platform: "web" });
    expect(await web.writer.trigger("event-saved")).toEqual({ status: "skipped", reason: "web" });
    expect(await web.files.read(SNAPSHOT_PATH)).toBeNull();
    const { writer, files } = setup();
    writer.setAppActive(false);
    expect(await writer.trigger("meeting-summary-changed")).toEqual({ status: "skipped", reason: "app-inactive" });
    expect(await files.read(SNAPSHOT_PATH)).toBeNull();
    expect((await writer.trigger("app-foreground")).status).toBe("written");
    expect((await writer.trigger("not-known")).reason).toBe("unknown-trigger");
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
});
