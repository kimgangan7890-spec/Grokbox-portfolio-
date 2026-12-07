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
  it("방 목록에서는 0, 방 상세를 열면 방·freeBusy·members·titles·meetups 다섯 벌, 목록으로 돌아가면 0", async () => {
    const t = await boot();
    expect(t.count()).toBe(5);
    expect(t.backends.watchPaths().sort()).toEqual([`rooms/${t.roomId}`, `rooms/${t.roomId}/freeBusy`, `rooms/${t.roomId}/meetups`, `rooms/${t.roomId}/members`, `rooms/${t.roomId}/titles`]);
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
    expect(t.count()).toBe(5);
    expect(t.ctl.getState().free.docs.map((d) => d.uid)).toEqual(["u-0"]);
  });

  it("방 상세 안의 다른 화면(설정·초대)에서도 유지되고, 방 상세를 두 번 열어도 한 벌이다", async () => {
    const t = await boot();
    t.ctl.go("settings");
    expect(t.count()).toBe(5);
    t.ctl.back();
    await t.ctl.openRoom(t.roomId);
    await t.ctl.openRoom(t.roomId);
    expect(t.count()).toBe(5);
  });

  it("다른 방으로 옮기면 이전 방 리스너는 해제되고 새 방 것만 남는다", async () => {
    const t = await boot();
    const r2 = await t.ctl.createRoom({ name: "산책모임" });
    expect(r2.roomId).not.toBe(t.roomId);
    expect(t.backends.watchPaths().every((p) => p === `rooms/${r2.roomId}` || p.startsWith(`rooms/${r2.roomId}/`))).toBe(true);
    expect(t.count()).toBe(5);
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
    expect(t.count()).toBe(5);
    expect(t.ctl.getState().free.connected).toBe(true);
  });
});

describe("방 문서 리스너(이름 변경·닫힘)", () => {
  it("다른 사용자가 이름을 바꾸거나 방을 닫으면 상세 화면 상태가 바로 갱신된다", async () => {
    const t = await boot();
    const path = `rooms/${t.roomId}`;
    await t.put(path, { ...t.docs.get(path), name: "새 독서모임" });
    expect(t.ctl.getState().detail.room.name).toBe("새 독서모임");
    await t.put(path, { ...t.docs.get(path), status: "closed", closedAt: NOW0 });
    expect(t.ctl.getState().detail.room.status).toBe("closed");
    expect(t.ctl.getState().detail.room.name).toBe("새 독서모임");
  });

  it("리스너는 방 상세에서 5개, 목록·배경·로그아웃에서 0개", async () => {
    const t = await boot();
    const n = () => t.server.firestore.activeListeners();
    expect(n()).toBe(5);
    t.vis.set(false); expect(n()).toBe(0);
    t.vis.set(true); expect(n()).toBe(5);
    t.ctl.back(); expect(n()).toBe(0);
    await t.ctl.openRoom(t.roomId); expect(n()).toBe(5);
    t.backends.setUser(null); expect(n()).toBe(0); expect(t.count()).toBe(0);
  });

  it("방 문서 구독도 참조 계수다(같은 방 두 번 구독해도 SDK 리스너 한 벌)", () => {
    const m = createMockServer({ user: ME });
    const a = m.server.firestore.watchRoom("room1", { onDocs: () => {} });
    const b = m.server.firestore.watchRoom("room1", { onDocs: () => {} });
    expect(m.backends.watchCount()).toBe(1);
    a(); expect(m.backends.watchCount()).toBe(1);
    b(); expect(m.backends.watchCount()).toBe(0);
    expect(m.server.firestore.activeListeners()).toBe(0);
  });
});

describe("캐시 잔상 방지", () => {
  it("(a) 내보내짐 감지 직후, 해제된 구독의 늦은 콜백이 와도 이전 방 문서가 화면 상태에 다시 나타나지 않는다", async () => {
    const t = await boot();
    const fsA = t.server.firestore;
    const caught = {};
    for (const k of ["watchFreeBusy", "watchMembers", "watchRoom", "watchTitles", "watchMeetups"]) { const orig = fsA[k].bind(fsA); fsA[k] = (id, h) => { caught[k] = h; return orig(id, h); }; }
    t.vis.set(false); t.vis.set(true); // 지금 구독의 핸들러를 붙잡는다
    t.backends.emitWatchError(`rooms/${t.roomId}/freeBusy`, { code: "permission-denied" });
    await tick();
    expect(t.ctl.getState().detail).toBeNull();
    caught.watchFreeBusy.onDocs([fbDoc([[mn(11, 24, 10), mn(11, 24, 12)]])]);
    caught.watchMembers.onDocs([{ uid: ME.uid, role: "owner", displayName: "나", sharing: on }]);
    caught.watchRoom.onDocs({ roomId: t.roomId, name: "옛 방" });
    caught.watchMeetups.onDocs([meetupRow("m1")]);
    caught.watchTitles.onDocs([{ uid: "u-0", generation: 1, items: [] }]);
    const s = t.ctl.getState();
    expect(s.detail).toBeNull();
    expect(s.free.docs).toEqual([]);
    expect(s.free.roomId).toBeNull();
    expect(s.free.titles).toEqual([]);
    expect(s.meetups.list).toEqual([]);
  });

  it("(a2) 내보내진 뒤 늦게 온 notes 콜백도 상태를 되살리지 않는다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    t.ctl.openMeetup("m1");
    const fsA = t.server.firestore;
    let caught; const orig = fsA.watchNotes.bind(fsA);
    fsA.watchNotes = (r, m, h) => { caught = h; return orig(r, m, h); };
    t.vis.set(false); t.vis.set(true); // notes 구독을 다시 붙여 핸들러를 붙잡는다
    t.backends.emitWatchError(`rooms/${t.roomId}/freeBusy`, { code: "permission-denied" });
    await tick();
    expect(t.ctl.getState().meetupDetail).toBeNull();
    caught.onDocs([{ uid: "u-0", text: "늦어요" }]);
    expect(t.ctl.getState().notes).toEqual([]);
  });

  it("(b) 방 나가기·로그아웃 후 state.free는 초기값이고 방 상세 상태가 비어 있다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/freeBusy/u-0`, fbDoc([[mn(11, 24, 10), mn(11, 24, 12)]]));
    expect(t.ctl.getState().free.docs).toHaveLength(1);
    t.ctl.ask({ kind: "leave" });
    await t.ctl.confirmAction();
    let s = t.ctl.getState();
    expect(s.detail).toBeNull();
    expect(s.free.roomId).toBeNull(); expect(s.free.docs).toEqual([]); expect(s.free.docsAtMs).toBeNull();
    expect(t.server.firestore.activeListeners()).toBe(0);

    const t2 = await boot();
    await t2.put(`rooms/${t2.roomId}/freeBusy/u-0`, fbDoc([[mn(11, 24, 10), mn(11, 24, 12)]]));
    t2.backends.setUser(null);
    s = t2.ctl.getState();
    expect(s.detail).toBeNull();
    expect(s.free.roomId).toBeNull(); expect(s.free.docs).toEqual([]); expect(s.free.docsAtMs).toBeNull();
    expectRoomStateCleared(s);
  });

  it("(b2) 방 나가기 후에도 약속·메모·titles·시트 상태가 초기값이다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    await t.put(`rooms/${t.roomId}/titles/u-0`, { uid: "u-0", generation: 1, items: [] });
    t.ctl.openMeetup("m1");
    await t.put(`rooms/${t.roomId}/meetups/m1/notes/u-0`, { text: "곧 가요" });
    expect(t.ctl.getState().notes).toHaveLength(1);
    expect(t.ctl.getState().meetups.list).toHaveLength(1);
    t.ctl.ask({ kind: "leave" });
    await t.ctl.confirmAction();
    expectRoomStateCleared(t.ctl.getState());
    expect(t.server.firestore.activeListeners()).toBe(0);
  });

  it("(c) 오프라인(캐시) 스냅샷도 걸러 내지 않고 방 상세에 정상 표시한다", async () => {
    const t = await boot();
    // SDK의 fromCache 스냅샷은 같은 콜백으로 그대로 들어온다(어댑터·컨트롤러는 metadata를 보지 않는다).
    const cb = t.backends.firestoreBackend;
    const orig = cb.onSnapshotCollection;
    cb.onSnapshotCollection = (path, onRows, onErr) => orig(path, (rows) => onRows(rows, { fromCache: true }), onErr);
    t.vis.set(false); t.vis.set(true);
    await t.put(`rooms/${t.roomId}/freeBusy/u-0`, fbDoc([[mn(11, 24, 10), mn(11, 24, 12)]]));
    expect(t.ctl.getState().free.docs.map((d) => d.uid)).toEqual(["u-0"]);
    expect(t.ctl.getState().detail).not.toBeNull();
  });

  it("(c2) 캐시(fromCache) 약속 스냅샷도 걸러 내지 않고 상태에 반영한다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    t.backends.emitCached(`rooms/${t.roomId}/meetups`);
    expect(t.ctl.getState().meetups.list.map((m) => m.meetupId)).toEqual(["m1"]);
    // 어댑터는 두 번째 인자(meta)를 그대로 넘긴다.
    const seen = [];
    const fs = t.server.firestore;
    const off = fs.watchMeetups(t.roomId, { nowMs: NOW0, onDocs: (rows, meta) => seen.push(meta) });
    t.backends.emitCached(`rooms/${t.roomId}/meetups`);
    expect(seen.at(-1)).toEqual({ fromCache: true });
    off();
  });
});

const MEETUP_START = NOW0 + 2 * 86400000;
const meetupDoc = (over = {}) => ({
  title: "독서모임", startAt: ts(MEETUP_START), endAt: ts(MEETUP_START + 3600000), status: "confirmed", version: 1,
  basis: { sharedCount: 1, memberCount: 2 }, targetUids: [], createdBy: "u-0", createdAt: ts(NOW0), updatedAt: ts(NOW0), updatedBy: "u-0",
  cancelledAt: null, expiresAt: ts(MEETUP_START + 3600000 + 90 * 86400000), ...over,
});
function ts(ms) { return { seconds: Math.floor(ms / 1000), nanoseconds: 0, toMillis: () => ms }; }
const meetupRow = (id) => ({ ...meetupDoc(), meetupId: id });
function expectRoomStateCleared(s) {
  expect(s.detail).toBeNull();
  expect(s.meetups).toMatchObject({ list: [], past: [], loaded: false });
  expect(s.notes).toEqual([]);
  expect(s.meetupSheet).toBeNull(); expect(s.meetupDetail).toBeNull(); expect(s.addPrompt).toBeNull();
  expect(s.free.titles).toEqual([]);
}

describe("약속·메모 리스너 수명(11.2)", () => {
  it("약속 상세를 열면 notes 1종이 더 붙고(6개), 닫으면 5개로 돌아간다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    t.ctl.openMeetup("m1");
    expect(t.count()).toBe(6);
    expect(t.server.firestore.activeListeners()).toBe(6);
    expect(t.backends.watchPaths()).toContain(`rooms/${t.roomId}/meetups/m1/notes`);
    t.ctl.closeMeetup();
    expect(t.count()).toBe(5);
  });

  it("카드의 메모 수 단발 읽기를 한 뒤에도 배경이면 0, 돌아와도 다시 읽지 않는다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    await t.ctl.openRoom(t.roomId); await tick();
    const reads = () => t.backends.log.firestore.filter((x) => x[0] === "list" && /\/notes$/.test(x[1])).length;
    expect(reads()).toBe(1);
    t.vis.set(false);
    expect(t.count()).toBe(0); expect(t.server.firestore.activeListeners()).toBe(0);
    t.vis.set(true); await tick();
    expect(t.count()).toBe(5);
    expect(reads()).toBe(1);
  });

  it("약속 상세를 연 채 배경으로 가면 0, 돌아오면 6개", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    t.ctl.openMeetup("m1");
    t.vis.set(false);
    expect(t.count()).toBe(0); expect(t.server.firestore.activeListeners()).toBe(0);
    t.vis.set(true);
    expect(t.count()).toBe(6); expect(t.server.firestore.activeListeners()).toBe(6);
  });

  it("약속 상세를 연 채 목록·로그아웃·stop·권한 거부로 가면 0", async () => {
    for (const leave of [(t) => t.ctl.back(), (t) => t.backends.setUser(null), (t) => t.ctl.stop(), (t) => t.backends.emitWatchError(`rooms/${t.roomId}/meetups`, { code: "permission-denied" })]) {
      const t = await boot();
      await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
      t.ctl.openMeetup("m1");
      expect(t.count()).toBe(6);
      leave(t); await tick();
      expect(t.count()).toBe(0); expect(t.server.firestore.activeListeners()).toBe(0);
    }
  });

  it("다른 방으로 옮기면 이전 방의 titles·meetups·notes가 해제된다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    t.ctl.openMeetup("m1");
    const r2 = await t.ctl.createRoom({ name: "산책모임" });
    expect(t.backends.watchPaths().every((p) => p === `rooms/${r2.roomId}` || p.startsWith(`rooms/${r2.roomId}/`))).toBe(true);
    expect(t.count()).toBe(5);
    expect(t.ctl.getState().meetupDetail).toBeNull();
  });

  it("앞으로 오면 5개로 다시 붙고 그 사이 추가된 약속을 받는다", async () => {
    const t = await boot();
    t.vis.set(false);
    await t.put(`rooms/${t.roomId}/meetups/m2`, meetupDoc({ title: "새 약속" }));
    expect(t.ctl.getState().meetups.list).toEqual([]);
    t.vis.set(true);
    expect(t.count()).toBe(5);
    expect(t.ctl.getState().meetups.list.map((m) => m.title)).toEqual(["새 약속"]);
  });

  it("약속 쓰기가 notes·meetups·titles 받기에 반영된다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    await t.put(`rooms/${t.roomId}/titles/u-0`, { uid: "u-0", generation: 1, items: [] });
    expect(t.ctl.getState().free.titles.map((x) => x.uid)).toEqual(["u-0"]);
    t.ctl.openMeetup("m1");
    await t.put(`rooms/${t.roomId}/meetups/m1/notes/u-0`, { text: "곧 가요" });
    expect(t.ctl.getState().notes.map((n) => n.text)).toEqual(["곧 가요"]);
  });

  it("방 문서가 바뀌면(트리거가 nextMeetup·upcomingMeetupCount를 씀) 상세가 갱신된다", async () => {
    const t = await boot();
    const path = `rooms/${t.roomId}`;
    await t.put(path, { ...t.docs.get(path), upcomingMeetupCount: 1, nextMeetup: { meetupId: "m1", title: "독서모임", startAt: ts(MEETUP_START) } });
    expect(t.ctl.getState().detail.room.upcomingMeetupCount).toBe(1);
    expect(t.ctl.getState().detail.room.nextMeetup.meetupId).toBe("m1");
  });

  it("onRoomMeetups 훅이 받은 약속 목록으로 불린다", async () => {
    const calls = [];
    const t = await boot();
    t.ctl.stop();
    const engine = createShareEngine({ server: t.server, getEvents: () => [], storage: createMemoryStorage(), now: () => NOW0, online: () => true, schedule: () => () => {} });
    const ctl = createRoomsController({ server: t.server, share: engine, freeStorage: createMemoryStorage(), visibility: fakeVisibility(), onRoomMeetups: (id, list) => calls.push([id, list.length]) });
    ctl.start(); await tick(); await tick();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    await ctl.openRoom(t.roomId);
    expect(calls.at(-1)).toEqual([t.roomId, 1]);
    ctl.stop();
  });

  it("roomCache 훅: 약속 목록에 uid가 붙고, 방 목록·나가기·권한 거부·로그아웃이 알려진다(5/5)", async () => {
    const t = await boot();
    t.ctl.stop();
    const engine = createShareEngine({ server: t.server, getEvents: () => [], storage: createMemoryStorage(), now: () => NOW0, online: () => true, schedule: () => () => {} });
    const log = [];
    const ctl = createRoomsController({ server: t.server, share: engine, freeStorage: createMemoryStorage(), visibility: fakeVisibility(),
      onRoomMeetups: (id, list, o) => log.push(["meetups", id, o.uid]), onRoomsLoaded: (rooms, o) => log.push(["rooms", rooms.length, o.uid]),
      onRoomGone: (id) => log.push(["gone", id]), onSignedOut: () => log.push(["out"]) });
    ctl.start(); await tick(); await tick();
    expect(log).toContainEqual(["rooms", 1, ME.uid]);
    await ctl.openRoom(t.roomId);
    expect(log).toContainEqual(["meetups", t.roomId, ME.uid]);
    t.backends.emitWatchError(`rooms/${t.roomId}/meetups`, Object.assign(new Error("rules"), { code: "permission-denied" }));
    await tick();
    expect(log).toContainEqual(["gone", t.roomId]);
    t.backends.setUser(null);
    await tick();
    expect(log.at(-1)).toEqual(["out"]);
    ctl.stop();
  });

  it("roomCache 훅과 함께: 나가기·로그아웃 때 약속·메모 상태가 초기값으로 비워진다", async () => {
    const EMPTY_MEETUPS = { list: [], connected: true, loaded: false, past: [], pastLoaded: false };
    for (const leave of [async (ctl) => { ctl.ask({ kind: "leave" }); await ctl.confirmAction(); }, async (_c, tt) => { tt.backends.setUser(null); }]) {
      const t = await boot();
      t.ctl.stop();
      const engine = createShareEngine({ server: t.server, getEvents: () => [], storage: createMemoryStorage(), now: () => NOW0, online: () => true, schedule: () => () => {} });
      const log = [];
      const ctl = createRoomsController({ server: t.server, share: engine, freeStorage: createMemoryStorage(), visibility: fakeVisibility(),
        onRoomGone: (id) => log.push(["gone", id]), onSignedOut: () => log.push(["out"]) });
      ctl.start(); await tick(); await tick();
      await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
      await ctl.openRoom(t.roomId); await tick(); await tick();
      ctl.openMeetup("m1"); await tick();
      expect(ctl.getState().meetups.list).toHaveLength(1);
      expect(ctl.getState().meetupDetail?.meetupId).toBe("m1");
      await leave(ctl, t); await tick(); await tick();
      const s = ctl.getState();
      expect(s.meetups).toEqual(EMPTY_MEETUPS);
      expect(s.meetupDetail).toBe(null); expect(s.meetupSheet).toBe(null);
      expect(s.notes).toEqual([]); expect(s.noteCounts).toEqual({}); expect(s.addPrompt).toBe(null);
      expect(t.backends.watchCount()).toBe(0);
      ctl.stop();
    }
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
