import { describe, it, expect, vi } from "vitest";
import { createDepartureBridge } from "./departureBridge.js";
import { createSnapshotWriter } from "./snapshotWriter.js";
import { createAtomicFileStore, createMemoryFileAdapter } from "./largeDataStore.js";

describe("기기 알림 상태 조회(표시 전용)", () => {
  it("Android: 알림 꺼짐·정확한 알람 불가를 그대로 돌려준다", async () => {
    const plugin = { status: vi.fn(async () => ({ notifications: false, exactAlarm: false })) };
    expect(await createDepartureBridge(plugin, () => true).status()).toEqual({ notifications: false, exactAlarm: false });
  });
  it("Android 조회 실패는 null, 웹은 플러그인을 부르지 않고 null", async () => {
    expect(await createDepartureBridge({ status: async () => { throw new Error("x"); } }, () => true).status()).toBeNull();
    const plugin = { status: vi.fn() };
    expect(await createDepartureBridge(plugin, () => false).status()).toBeNull();
    expect(plugin.status).not.toHaveBeenCalled();
  });
});

describe("출발 예약 결과 알림(onResult)", () => {
  it("실패 뒤 성공하면 failed → scheduled 순서로 전달한다", async () => {
    const seen = []; let fail = true;
    const state = { events: [], settings: {}, pending: [], todos: [], meetingLinks: [] };
    const departurePublisher = { prepare: async ({ snapshot }) => ({ snapshot }), publish: async () => { if (fail) throw new Error("x"); } };
    const writer = createSnapshotWriter({ store: { get: async () => state }, files: createAtomicFileStore(createMemoryFileAdapter()),
      platform: "android", tz: () => "Asia/Seoul", departurePublisher, onResult: (r) => seen.push(r.departure) });
    expect(await writer.trigger("app-foreground")).toMatchObject({ departure: "failed", message: "출발 알림을 걸지 못했어요" });
    fail = false;
    await writer.trigger("event-saved");
    expect(seen).toEqual(["failed", "scheduled"]);
  });
});
