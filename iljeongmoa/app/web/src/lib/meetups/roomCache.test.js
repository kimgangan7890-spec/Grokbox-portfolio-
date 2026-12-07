import { describe, it, expect } from "vitest";
import { createRoomCache, ROOM_CACHE_KEY, ROOM_CACHE_TTL_MS } from "./roomCache.js";
import { createMemoryStorage } from "../share/outbox.js";

const T0 = Date.parse("2026-11-16T00:00:00Z");
const m = (id, over = {}) => ({ meetupId: id, title: `약속 ${id}`, placeName: "카페", startAt: T0 + 3600000, endAt: T0 + 7200000, status: "confirmed", cancelledAt: null, version: 1,
  // 캐시에 들어가면 안 되는 필드(받는 쪽 전체 모양)
  description: "비밀 설명", createdBy: "u-a", targetUids: ["u-a"], basis: { sharedCount: 1 }, ...over });
function setup() {
  let now = T0;
  const storage = createMemoryStorage();
  const cache = createRoomCache({ storage, now: () => now });
  return { cache, storage, advance: (ms) => { now += ms; }, raw: () => JSON.parse(storage.getItem(ROOM_CACHE_KEY) ?? "null") };
}

describe("roomCache(7.13, 9.5)", () => {
  it("약속 최소 필드만 저장하고 남의 정보 키는 없다", () => {
    const { cache, storage } = setup();
    expect(cache.setMeetups("u-b", "r1", [m("a")])).toBe(true);
    const json = storage.getItem(ROOM_CACHE_KEY);
    for (const k of ["displayName", "blocks", "\"text\"", "description", "createdBy", "targetUids", "basis", "etaText", "비밀 설명"]) expect(json).not.toContain(k);
    expect(Object.keys(JSON.parse(json).meetups.r1[0]).sort()).toEqual(["cancelledAt", "endAt", "meetupId", "placeName", "startAt", "status", "title", "version"]);
    expect(JSON.parse(json)).toMatchObject({ v: 1, uid: "u-b", rooms: [{ roomId: "r1" }] });
  });
  it("같은 내용은 다시 쓰지 않고, 다른 내용은 교체한다(7.13)", () => {
    const { cache, advance, raw } = setup();
    expect(cache.setMeetups("u-b", "r1", [m("a")])).toBe(true);
    const saved = raw().savedAt;
    advance(1000);
    expect(cache.setMeetups("u-b", "r1", [m("a")])).toBe(false);
    expect(raw().savedAt).toBe(saved);
    expect(cache.setMeetups("u-b", "r1", [m("a", { version: 2 })])).toBe(true);
    expect(cache.get().meetups.r1[0].version).toBe(2);
    expect(cache.setMeetups("u-b", "r1", [])).toBe(true);
    expect(cache.get().meetups.r1).toEqual([]);
  });
  it("모양이 다른 약속은 버린다", () => {
    const { cache } = setup();
    cache.setMeetups("u-b", "r1", [m("ok"), { meetupId: "x" }, m("rev", { startAt: T0 + 5, endAt: T0 }), m("st", { status: "weird" })]);
    expect(cache.get().meetups.r1.map((x) => x.meetupId)).toEqual(["ok"]);
  });
  it("다른 uid가 쓰면 이전 사용자의 캐시를 비운다", () => {
    const { cache } = setup();
    cache.setMeetups("u-a", "r1", [m("a")]);
    expect(cache.adopt("u-b")).toBe(true);
    expect(cache.get()).toBeNull();
    cache.setMeetups("u-a", "r1", [m("a")]);
    cache.setMeetups("u-b", "r2", [m("b")]);
    expect(cache.get().uid).toBe("u-b");
    expect(Object.keys(cache.get().meetups)).toEqual(["r2"]);
  });
  it("7일이 지나면 지운다", () => {
    const { cache, advance, storage } = setup();
    cache.setMeetups("u-a", "r1", [m("a")]);
    advance(ROOM_CACHE_TTL_MS - 1);
    expect(cache.get()).not.toBeNull();
    advance(1);
    expect(cache.get()).toBeNull();
    expect(storage.getItem(ROOM_CACHE_KEY)).toBeNull();
    expect(cache.snapshotMeetups()).toEqual([]);
  });
  it("로그아웃(clear)이면 지운다", () => {
    const { cache, storage } = setup();
    cache.setMeetups("u-a", "r1", [m("a")]);
    cache.clear();
    expect(storage.getItem(ROOM_CACHE_KEY)).toBeNull();
  });
  it("방을 빼면 그 방의 약속이 사라지고, 마지막 방이면 캐시가 지워진다", () => {
    const { cache } = setup();
    cache.setMeetups("u-a", "r1", [m("a")]);
    cache.setMeetups("u-a", "r2", [m("b")]);
    expect(cache.removeRoom("r1")).toBe(true);
    expect(cache.snapshotMeetups().map((x) => x.meetupId)).toEqual(["b"]);
    expect(cache.removeRoom("nope")).toBe(false);
    expect(cache.removeRoom("r2")).toBe(true);
    expect(cache.get()).toBeNull();
  });
  it("방 목록을 맞추면 목록에서 빠진 방의 약속을 지운다", () => {
    const { cache } = setup();
    cache.setMeetups("u-a", "r1", [m("a")]);
    cache.setMeetups("u-a", "r2", [m("b")]);
    expect(cache.setRooms("u-a", ["r2"])).toBe(true);
    expect(cache.snapshotMeetups().map((x) => x.meetupId)).toEqual(["b"]);
    expect(cache.setRooms("u-a", ["r2"])).toBe(false);
    expect(cache.setRooms("u-a", [])).toBe(true);
    expect(cache.get()).toBeNull();
  });
  it("snapshotMeetups는 모든 방의 약속을 ISO 시각으로 합친다", () => {
    const { cache } = setup();
    cache.setMeetups("u-a", "r1", [m("a")]);
    cache.setMeetups("u-a", "r2", [m("b", { status: "cancelled", cancelledAt: T0 })]);
    const list = cache.snapshotMeetups();
    expect(list.map((x) => x.meetupId).sort()).toEqual(["a", "b"]);
    expect(list.find((x) => x.meetupId === "a").startAt).toBe(new Date(T0 + 3600000).toISOString());
    expect(list.find((x) => x.meetupId === "b").cancelledAt).toBe(new Date(T0).toISOString());
  });
  it("깨진 저장 값은 없는 것으로 본다", () => {
    const { cache, storage } = setup();
    storage.setItem(ROOM_CACHE_KEY, "{not json");
    expect(cache.get()).toBeNull();
    storage.setItem(ROOM_CACHE_KEY, JSON.stringify({ v: 2, uid: "x" }));
    expect(cache.get()).toBeNull();
  });
});
