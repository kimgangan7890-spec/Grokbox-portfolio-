import { describe, it, expect } from "vitest";
import { createRoomsController } from "./roomsController.js";
import { createShareEngine } from "../share/shareEngine.js";
import { createMemoryStorage } from "../share/outbox.js";
import { coverageOf, serializeBlocks } from "../share/projection.js";
import { createMockServer } from "../server/mock.js";

// SYNC-2 리스너 정책(PRD 11.2, 수용 기준 11.2 표·13장): 방 상세가 보일 때만 freeBusy·members 구독, 떠나거나 배경이면 0, 같은 방은 한 벌, 권한 거부는 목록으로.
const ME = { uid: "u-me", displayName: "나" };
const NOW0 = new Date(2026, 10, 23, 7, 0).getTime();
const mn = (mo, d, h = 0, mi = 0) => Math.floor(new Date(2026, mo - 1, d, h, mi).getTime() / 60000);
const tick = () => new Promise((r) => setTimeout(r, 0));
const on = { state: "on", visibility: "busy", generation: 1, publishedAt: null };

function fbDoc(blocks) {
  const c = coverageOf(new Date(NOW0), 4);
  return { uid: "u-0", generation: 1, coverageFrom: c.coverageFrom, coverageTo: c.coverageTo, blocks: serializeBlocks(blocks), coarsened: false, publishedAt: NOW0, hash: "abcdef12" };
}

/** 앱이 보이는지 흉내(배경 전환·앞으로 오기). */
function fakeVisibility() {
  let visible = true; const hs = new Set();
  return { visible: () => visible, subscribe: (f) => { hs.add(f); return () => hs.delete(f); }, set(v) { visible = v; [...hs].forEach((f) => f()); }, handlers: () => hs.size };
}

async function boot() {
  const m = createMockServer({ user: ME, rooms: true });
  m.backends.docs.set(`users/${ME.uid}`, { displayName: "나" });
  const vis = fakeVisibility();
  const engine = createShareEngine({ server: m.server, getEvents: () => [], storage: createMemoryStorage(), now: () => NOW0, online: () => true, schedule: () => () => {} });
  const ctl = createRoomsController({ server: m.server, share: engine, getEvents: () => [], freeStorage: createMemoryStorage(), visibility: vis });
  ctl.start(); await tick(); await tick();
  await ctl.createRoom({ name: "독서모임" });
  const roomId = ctl.getState().detail.roomId;
  const base = `rooms/${roomId}/members/`;
  m.backends.docs.set(base + ME.uid, { ...m.backends.docs.get(base + ME.uid), sharing: on });
  m.backends.docs.set(base + "u-0", { uid: "u-0", role: "member", displayName: "민지", sharing: on });
  await ctl.openRoom(roomId);
  // 서버 쪽 쓰기(리스너에 알림이 간다). docs를 직접 만지면 알림이 없다.
  const put = (path, data) => m.backends.firestoreBackend.setDoc(path, data);
  const del = (path) => m.backends.firestoreBackend.commitBatch([{ op: "delete", path }]);
  return { ...m, ctl, roomId, vis, docs: m.backends.docs, put, del, count: () => m.backends.watchCount() };
}

describe("방 상세 리스너 수명(SYNC-2)", () => {
  it("방 목록에서는 0, 방 상세를 열면 freeBusy·members 두 벌, 목록으로 돌아가면 0", async () => {
    const t = await boot();
    expect(t.count()).toBe(2);
    expect(t.backends.watchPaths().sort()).toEqual([`rooms/${t.roomId}/freeBusy`, `rooms/${t.roomId}/members`]);
    t.ctl.back();
    expect(t.ctl.getState().screen).toBe("list");
    expect(t.count()).toBe(0);
  });

  it("앱이 배경으로 가면 0, 앞으로 오면 다시 붙고 그 사이 바뀐 문서를 받는다", async () => {
    const t = await boot();
    t.vis.set(false);
    expect(t.count()).toBe(0);
    // 배경에 있는 동안 상대가 공유를 올린다.
    t.docs.set(`rooms/${t.roomId}/freeBusy/u-0`, fbDoc([[mn(11, 24, 10), mn(11, 24, 12)]]));
    expect(t.ctl.getState().free.docs).toEqual([]); // 리스너가 없어서 받지 않는다
    t.vis.set(true);
    expect(t.count()).toBe(2);
    expect(t.ctl.getState().free.docs.map((d) => d.uid)).toEqual(["u-0"]);
  });

  it("방 상세 안의 다른 화면(설정·초대)에서도 유지되고, 방 상세를 두 번 열어도 한 벌이다", async () => {
    const t = await boot();
    t.ctl.go("settings");
    expect(t.count()).toBe(2);
    t.ctl.back();
    await t.ctl.openRoom(t.roomId);
    await t.ctl.openRoom(t.roomId);
    expect(t.count()).toBe(2);
  });

  it("다른 방으로 옮기면 이전 방 리스너는 해제되고 새 방 것만 남는다", async () => {
    const t = await boot();
    const r2 = await t.ctl.createRoom({ name: "산책모임" });
    expect(r2.roomId).not.toBe(t.roomId);
    expect(t.backends.watchPaths().every((p) => p.startsWith(`rooms/${r2.roomId}/`))).toBe(true);
    expect(t.count()).toBe(2);
  });

  it("로그아웃하면 0", async () => {
    const t = await boot();
    t.backends.setUser(null);
    expect(t.count()).toBe(0);
  });

  it("컨트롤러를 멈추면 0이고 가시성 구독도 해제된다", async () => {
    const t = await boot();
    t.ctl.stop();
    expect(t.count()).toBe(0);
    expect(t.vis.handlers()).toBe(0);
  });
});

describe("받은 freeBusy가 화면 모델에 반영된다", () => {
  it("상대가 올린·바꾼·지운 freeBusy가 리스너로 들어와 계산에 쓰인다", async () => {
    const t = await boot();
    expect(t.ctl.getState().free.docs).toEqual([]);
    await t.put(`rooms/${t.roomId}/freeBusy/u-0`, fbDoc([[mn(11, 24, 10), mn(11, 24, 12)]]));
    expect(t.ctl.getState().free.docs).toHaveLength(1);
    const before = t.ctl.freeView().list.map((i) => i.text).filter((x) => x.includes("11월 24일"));
    expect(before).toContain("11월 24일 (화) 08:00~10:00 · 2시간");
    await t.put(`rooms/${t.roomId}/freeBusy/u-0`, fbDoc([[mn(11, 24, 8), mn(11, 24, 10)]]));
    const after = t.ctl.freeView().list.map((i) => i.text).filter((x) => x.includes("11월 24일"));
    expect(after).toContain("11월 24일 (화) 10:00~23:00 · 13시간");
    await t.del(`rooms/${t.roomId}/freeBusy/u-0`);
    expect(t.ctl.getState().free.docs).toEqual([]);
  });

  it("members 변경(새 멤버 공유 시작)이 방 상세의 멤버 목록에 반영된다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/members/u-9`,{ uid: "u-9", role: "member", displayName: "가람", sharing: { ...on, state: "off" } });
    expect(t.ctl.getState().detail.members.map((m) => m.uid)).toContain("u-9");
  });
});

describe("리스너 오류", () => {
  it("권한 거부는 '멤버 아님'으로 보고 방 정보를 지운 채 목록으로 돌아간다(리스너 0)", async () => {
    const t = await boot();
    t.backends.emitWatchError(`rooms/${t.roomId}/freeBusy`, { code: "permission-denied" });
    await tick();
    const s = t.ctl.getState();
    expect(s.screen).toBe("list");
    expect(s.detail).toBeNull();
    expect(s.free.docs).toEqual([]);
    expect(s.error.code).toBe("PERMISSION_DENIED");
    expect(t.count()).toBe(0);
  });

  it("그 밖의 오류는 마지막 값을 남기고 '연결 끊김'만 표시하며, 바로 다시 붙지 않고 앞으로 올 때 다시 붙는다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/freeBusy/u-0`, fbDoc([[mn(11, 24, 10), mn(11, 24, 12)]]));
    t.backends.emitWatchError(`rooms/${t.roomId}/members`, { code: "unavailable" });
    const s = t.ctl.getState();
    expect(s.screen).toBe("detail");
    expect(s.free.connected).toBe(false);
    expect(s.free.docs).toHaveLength(1);
    expect(t.count()).toBe(0);
    t.vis.set(false); t.vis.set(true);
    expect(t.count()).toBe(2);
    expect(t.ctl.getState().free.connected).toBe(true);
  });
});

describe("어댑터 참조 계수", () => {
  it("같은 방 freeBusy를 두 번 구독해도 SDK 리스너는 한 벌, 둘 다 해제해야 풀린다", async () => {
    const m = createMockServer({ user: ME });
    const got = [[], []];
    const a = m.server.firestore.watchFreeBusy("room1", { onDocs: (d) => got[0].push(d.length) });
    const b = m.server.firestore.watchFreeBusy("room1", { onDocs: (d) => got[1].push(d.length) });
    expect(m.backends.watchCount()).toBe(1);
    expect(m.server.firestore.activeListeners()).toBe(1);
    await m.backends.firestoreBackend.setDoc("rooms/room1/freeBusy/u-0", { generation: 1 });
    expect(got[0].at(-1)).toBe(1); expect(got[1].at(-1)).toBe(1);
    a();
    expect(m.backends.watchCount()).toBe(1);
    await m.backends.firestoreBackend.setDoc("rooms/room1/freeBusy/u-1", { generation: 1 });
    expect(got[0].at(-1)).toBe(1); // 해제한 쪽은 더 받지 않는다
    expect(got[1].at(-1)).toBe(2);
    b();
    expect(m.backends.watchCount()).toBe(0);
    expect(m.server.firestore.activeListeners()).toBe(0);
    a(); b(); // 두 번 해제해도 안전
  });

  it("잘못된 방 ID는 구독 전에 거절한다", () => {
    const m = createMockServer({ user: ME });
    expect(() => m.server.firestore.watchFreeBusy("a/b", {})).toThrow();
    expect(m.backends.watchCount()).toBe(0);
  });
});
