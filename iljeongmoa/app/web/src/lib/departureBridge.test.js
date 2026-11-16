import { describe, it, expect, vi } from "vitest";
import { createDepartureBridge, createDeparturePublisher, departureBridge, withOccurrenceIds } from "./departureBridge.js";
import { createSnapshot, SNAPSHOT_PATH } from "./snapshot.js";
import { createSnapshotWriter } from "./snapshotWriter.js";
import { createLocalStore } from "./store.js";
import { createAtomicFileStore, createMemoryFileAdapter } from "./largeDataStore.js";
import { ALARM_PATH, WIDGET_PATH } from "./departurePlan.js";

const tz = "Asia/Seoul", date = "2027-03-04";
const now = new Date(`${date}T09:00:00+09:00`);
const state = { events: [{ id: "e1", date, title: "자료구조", start: "15:00", end: "16:00", travelMin: 35 }],
  settings: { buffer: 20, departure: { prepFrom: "never" }, wallpaper: { privacy: "title", hiddenEventIds: [] } } };
const fakeNative = () => ({ calls: [], suspend: vi.fn(async function () { this.calls.push("suspend"); }),
  refresh: vi.fn(async function () { this.calls.push("refresh"); }) });

describe("웹(브라우저)에서는 네이티브 브리지 없음", () => {
  it("기본 브리지는 node/web에서 null·무동작이며 플러그인을 부르지 않는다", async () => {
    expect(await departureBridge.records()).toBeNull();
    expect(await departureBridge.openDate()).toBeNull();
    await expect(departureBridge.record([{ eventId: "e1" }])).resolves.toBeUndefined();
    const plugin = { records: vi.fn(), record: vi.fn(), openDate: vi.fn() };
    const web = createDepartureBridge(plugin, () => false);
    expect(await web.records()).toBeNull();
    await web.record([]);
    expect(plugin.records).not.toHaveBeenCalled();
    expect(plugin.record).not.toHaveBeenCalled();
  });
  it("Android에서는 플러그인 결과를 그대로 넘긴다", async () => {
    const plugin = { records: vi.fn(async () => ({ records: [{ occurrenceId: "x" }] })), record: vi.fn(async () => ({})), openDate: vi.fn(async () => ({ date })) };
    const android = createDepartureBridge(plugin, () => true);
    expect(await android.records()).toEqual([{ occurrenceId: "x" }]);
    await android.record([{ occurrenceId: "x" }]);
    expect(plugin.record).toHaveBeenCalledWith({ records: [{ occurrenceId: "x" }] });
    expect(await android.openDate()).toBe(date);
  });
  it("웹 스냅샷 작성기는 출발 예약을 만들지 않는다", async () => {
    const files = createAtomicFileStore(createMemoryFileAdapter());
    const publisher = { prepare: vi.fn(), publish: vi.fn() };
    const writer = createSnapshotWriter({ store: { get: async () => state }, files, platform: "web", departurePublisher: publisher });
    expect(await writer.trigger("app-foreground")).toEqual({ status: "skipped", reason: "web" });
    expect(publisher.prepare).not.toHaveBeenCalled();
  });
});

describe("앱 연결: 스냅샷 작성 때 예약표·위젯 판 다시 쓰기", () => {
  it("withOccurrenceIds는 새 객체를 돌려주고 원본을 바꾸지 않는다", () => {
    const snapshot = createSnapshot(state, { now, tz });
    const before = JSON.stringify(snapshot);
    const out = withOccurrenceIds(Object.freeze(snapshot), state, { identities: { [JSON.stringify(["e1", "once"])]: "e1@2027-03-01" } });
    expect(JSON.stringify(snapshot)).toBe(before);
    expect(out.upcoming[0].occurrenceId).toBe("e1@2027-03-01");
  });
  it("순서: suspend → 스냅샷 → 위젯 → 예약표 → refresh, 판 버전이 스냅샷과 같다", async () => {
    const files = createAtomicFileStore(createMemoryFileAdapter());
    const order = [];
    const writeAtomic = files.writeAtomic.bind(files);
    files.writeAtomic = async (path, text) => { order.push(path); return writeAtomic(path, text); };
    const native = fakeNative();
    const writer = createSnapshotWriter({ store: { get: async () => state }, files, platform: "android", tz: () => tz, now: () => now,
      departurePublisher: createDeparturePublisher(files, native) });
    expect(await writer.trigger("app-foreground")).toMatchObject({ status: "written", departure: "scheduled" });
    expect(native.calls).toEqual(["suspend", "refresh"]);
    expect(order).toEqual([SNAPSHOT_PATH, WIDGET_PATH, ALARM_PATH]);
    const snapshot = JSON.parse(await files.read(SNAPSHOT_PATH));
    const plan = JSON.parse(await files.read(ALARM_PATH));
    const widget = JSON.parse(await files.read(WIDGET_PATH));
    expect(plan.snapshotVersion).toBe(snapshot.generatedAt);
    expect(widget.snapshotVersion).toBe(snapshot.generatedAt);
    expect(snapshot.upcoming[0].occurrenceId).toBe("e1@2027-03-04");
    expect(plan.items.map((i) => i.kind)).toEqual(expect.arrayContaining(["go", "over", "ongoingStart", "ongoingEnd", "widget"]));
    expect(plan.items.find((i) => i.kind === "widget" && i.reason === "expiry").fireAt).toBe(snapshot.validUntil);
  });
  it("두 번째 작성은 이전 예약표의 계산 판을 이어 쓴다", async () => {
    const files = createAtomicFileStore(createMemoryFileAdapter());
    let current = state, t = now;
    const writer = createSnapshotWriter({ store: { get: async () => current }, files, platform: "android", tz: () => tz, now: () => t,
      departurePublisher: createDeparturePublisher(files, fakeNative()) });
    await writer.trigger("app-foreground");
    current = { ...state, events: [{ ...state.events[0], start: "16:00", end: "17:00" }] };
    t = new Date(+now + 60000);
    await writer.trigger("event-updated");
    const go = JSON.parse(await files.read(ALARM_PATH)).items.find((i) => i.kind === "go");
    expect(go).toMatchObject({ calcVersion: 2, occurrenceId: "e1@2027-03-04", fireAt: new Date(`${date}T15:05:00+09:00`).toISOString() });
  });
  it("예약 실패는 스냅샷 작성을 막지 않고 '출발 알림을 걸지 못했어요'를 돌려준다", async () => {
    const files = createAtomicFileStore(createMemoryFileAdapter());
    const native = { suspend: async () => {}, refresh: async () => { throw new Error("native"); } };
    const writer = createSnapshotWriter({ store: { get: async () => state }, files, platform: "android", tz: () => tz, now: () => now,
      departurePublisher: createDeparturePublisher(files, native) });
    expect(await writer.trigger("app-foreground")).toMatchObject({ status: "written", departure: "failed", message: "출발 알림을 걸지 못했어요" });
    expect(await files.read(SNAPSHOT_PATH)).not.toBeNull();
  });
  it("prepare 실패(네이티브 중지 실패)여도 스냅샷은 쓴다", async () => {
    const files = createAtomicFileStore(createMemoryFileAdapter());
    const writer = createSnapshotWriter({ store: { get: async () => state }, files, platform: "android", tz: () => tz, now: () => now,
      departurePublisher: createDeparturePublisher(files, { suspend: async () => { throw new Error("x"); }, refresh: async () => {} }) });
    expect(await writer.trigger("app-foreground")).toMatchObject({ status: "written", departure: "failed" });
    expect(await files.read(ALARM_PATH)).toBeNull();
  });
});
