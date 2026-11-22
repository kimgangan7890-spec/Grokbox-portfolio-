import { describe, it, expect, vi } from "vitest";
import { createMeetupSync, foregroundSequence, REFRESH_INTERVAL_MS } from "./meetupRefresh.js";
import { createRoomCache } from "./roomCache.js";
import { createMockServer } from "../server/mock.js";
import { createAppPersistence } from "../appPersistence.js";
import { createLocalStore, emptyState } from "../store.js";
import { createAtomicFileStore, createMemoryFileAdapter } from "../largeDataStore.js";
import { createMemoryStorage } from "../share/outbox.js";
import { SNAPSHOT_PATH, createSnapshot } from "../snapshot.js";
import { meetupToLocalEvent } from "./meetupModel.js";

// 4.10 수용 기준 3·4, 4.11, 4.15, 11.3: 방별 약속 확인 → roomCache → 스냅샷 파일. 모의 서버 두 사용자(A가 만들고 B가 앱을 연다).
const TZ = "Asia/Seoul";
const T0 = Date.parse("2026-11-16T09:00:00+09:00");
const at = (h, mi = 0) => Date.parse(`2026-11-16T${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}:00+09:00`);
const A = { uid: "u-a", displayName: "민지" };
const B = { uid: "u-b", displayName: "나" };
const tick = () => new Promise((r) => setTimeout(r, 0));

async function setup({ user = B, hasAccount = () => true } = {}) {
  const m = createMockServer({ user });
  const bk = m.backends, fb = bk.firestoreBackend;
  let now = T0;
  const values = new Map();
  const store = createLocalStore({ getItem: (k) => values.get(k), setItem: (k, v) => values.set(k, v) });
  const files = createAtomicFileStore(createMemoryFileAdapter());
  const cache = createRoomCache({ storage: createMemoryStorage(), now: () => now });
  const app = createAppPersistence({ store, files, platform: "android", now: () => new Date(now), tz: () => TZ, readMeetups: () => cache.snapshotMeetups() });
  let state = { ...emptyState(), settings: { ...emptyState().settings, wallpaper: { ...emptyState().settings.wallpaper, privacy: "title" } } };
  await store.save(state);
  const notices = [];
  const getServer = vi.fn(async () => m.server);
  const commit = (fn) => { const prev = state; state = fn(prev); return app.save(prev, state); };
  const sync = createMeetupSync({ cache, getServer, getEvents: () => state.events, commit, trigger: (r) => app.writer.trigger(r), hasAccount,
    onNotice: (n) => notices.push(...n), now: () => now, tz: () => TZ });
  const doc = (over = {}) => ({ title: "독서모임", startAt: fb.timestamp(at(15)), endAt: fb.timestamp(at(17)), placeName: "합정 카페", description: "책 2장", status: "confirmed", version: 1,
    createdBy: A.uid, updatedBy: A.uid, targetUids: [A.uid, B.uid], cancelledAt: null, basis: { sharedCount: 1, memberCount: 2 }, ...over });
  const seed = (roomId, id, over) => bk.docs.set(`rooms/${roomId}/meetups/${id}`, doc(over));
  const join = (roomId, name = "독서방") => bk.docs.set(`users/${B.uid}/roomIndex/${roomId}`, { name, role: "member", joinedAt: null });
  const queries = () => bk.log.firestore.filter((x) => x[0] === "query");
  const file = async () => JSON.parse(await files.read(SNAPSHOT_PATH));
  return { m, bk, fb, app, cache, sync, getServer, notices, seed, join, queries, file, files,
    getState: () => state, setState: async (s) => { state = s; await store.save(s); }, setNow: (v) => { now = v; }, advance: (ms) => { now += ms; }, commit };
}

describe("앱 열 때 방별 약속 확인(11.3 ③, 4.10 수용 기준 3)", () => {
  it("다른 멤버가 확정한 약속이 내 일정 추가 없이 스냅샷 upcoming에 kind meetup으로 들어간다", async () => {
    const t = await setup();
    t.join("r1");
    t.seed("r1", "m1");
    expect((await t.sync.refresh()).status).toBe("done");
    await tick();
    const snap = await t.file();
    expect(snap.upcoming).toHaveLength(1);
    expect(snap.upcoming[0]).toMatchObject({ kind: "meetup", eventId: null, meetupId: "m1", source: "room", title: "독서모임", place: "합정 카페" });
    expect(t.getState().events).toHaveLength(0); // 자동 추가 없음
    expect(t.cache.get().meetups.r1[0]).toMatchObject({ meetupId: "m1", version: 1 });
  });

  it("10분 안에 다시 열면 쿼리 0회, 10분 뒤면 방마다 1회(limit 5)", async () => {
    const t = await setup();
    t.join("r1"); t.join("r2");
    t.seed("r1", "m1"); t.seed("r2", "m2");
    await t.sync.refresh();
    const first = t.queries();
    expect(first).toHaveLength(2);
    expect(first.every((q) => q[2].limit === 5 && q[2].orderBy[0] === "endAt")).toBe(true);
    t.advance(REFRESH_INTERVAL_MS - 1000);
    expect((await t.sync.refresh()).reason).toBe("recent");
    expect(t.queries()).toHaveLength(2);
    t.advance(1000);
    await t.sync.refresh();
    expect(t.queries()).toHaveLength(4); // 이번에는 캐시의 방 목록을 쓴다(방 목록 읽기 없음)
    expect(t.bk.log.firestore.filter((x) => x[0] === "list" && x[1].endsWith("/roomIndex"))).toHaveLength(1);
  });

  it("내가 연결했는데 상위 5개 밖에 있는 약속은 in 쿼리 1회로 읽는다", async () => {
    const t = await setup();
    t.join("r1");
    for (let i = 1; i <= 6; i++) t.seed("r1", `m${i}`, { startAt: t.fb.timestamp(at(10 + i)), endAt: t.fb.timestamp(at(11 + i)) });
    const far = { id: "e1", ...meetupToLocalEvent({ meetupId: "m6", title: "독서모임", description: "", placeName: "", startAt: at(16), endAt: at(17), version: 1 }, { roomId: "r1", uid: B.uid, now: T0, tz: TZ, id: "e1" }) };
    await t.setState({ ...t.getState(), events: [far] });
    await t.sync.refresh();
    const q = t.queries();
    expect(q).toHaveLength(2);
    expect(q[0][2].limit).toBe(5);
    expect(q[1][2].idIn).toEqual(["m6"]);
    expect(t.cache.get().meetups.r1.map((x) => x.meetupId)).toContain("m6");
  });

  it("권한 거부가 온 방은 캐시와 스냅샷에서 빠진다", async () => {
    const t = await setup();
    t.join("r1"); t.join("r2");
    t.seed("r1", "m1"); t.seed("r2", "m2", { title: "다른 방 약속" });
    await t.sync.refresh();
    await tick();
    expect((await t.file()).upcoming).toHaveLength(2);
    const real = t.m.server.firestore.listUpcomingMeetups;
    t.m.server.firestore.listUpcomingMeetups = async (roomId, o) => { if (roomId === "r2") throw Object.assign(new Error("rules"), { code: "permission-denied" }); return real(roomId, o); };
    t.advance(REFRESH_INTERVAL_MS);
    await t.sync.refresh();
    await tick();
    expect(t.cache.get().meetups.r2).toBeUndefined();
    expect(t.cache.roomIds(B.uid)).toEqual(["r1"]);
    const snap = await t.file();
    expect(snap.upcoming.map((u) => u.meetupId)).toEqual(["m1"]);
    expect(JSON.stringify(snap)).not.toContain("다른 방 약속");
  });

  it("전부 실패(오프라인)하면 확인한 것으로 치지 않아 다음에 바로 다시 한다", async () => {
    const t = await setup();
    t.join("r1"); t.seed("r1", "m1");
    const real = t.m.server.firestore.listUpcomingMeetups;
    t.m.server.firestore.listUpcomingMeetups = async () => { throw Object.assign(new Error("net"), { code: "unavailable" }); };
    expect((await t.sync.refresh()).failed).toBe(1);
    t.m.server.firestore.listUpcomingMeetups = real;
    expect((await t.sync.refresh()).status).toBe("done");
    expect(t.cache.get().meetups.r1).toHaveLength(1);
  });

  it("로그인했던 적이 없으면 서버 모듈을 부르지 않는다(AUTH-1)", async () => {
    const t = await setup({ hasAccount: () => false });
    expect((await t.sync.refresh()).reason).toBe("no-account");
    expect(t.getServer).not.toHaveBeenCalled();
    expect(t.bk.log.firestore).toHaveLength(0);
  });

  it("로그아웃 상태로 확인하면 캐시를 지우고 방 약속을 스냅샷에서 뺀다(로컬 일정은 남는다)", async () => {
    const t = await setup();
    t.join("r1"); t.seed("r1", "m1");
    const local = { id: "e9", title: "내 일정", date: "2026-11-16", start: "20:00", end: "21:00" };
    await t.setState({ ...t.getState(), events: [local] });
    await t.sync.refresh();
    await tick();
    expect((await t.file()).upcoming.some((u) => u.kind === "meetup")).toBe(true);
    t.m.backends.setUser(null);
    t.advance(REFRESH_INTERVAL_MS);
    expect((await t.sync.refresh()).status).toBe("signed-out");
    await tick();
    expect(t.cache.get()).toBeNull();
    const snap = await t.file();
    expect(snap.upcoming.some((u) => u.kind === "meetup")).toBe(false);
    expect(snap.upcoming.map((u) => u.eventId)).toEqual(["e9"]);
  });

  it("앱 열기 중 서버 호출 순서는 대기열 → 공유 갱신 → 약속", async () => {
    const order = [];
    const share = { onForeground: async () => { order.push("share(queue,refresh)"); } };
    const sync = { refresh: async () => { order.push("meetups"); } };
    await foregroundSequence(share, sync);
    expect(order).toEqual(["share(queue,refresh)", "meetups"]);
    const failing = { onForeground: async () => { throw new Error("x"); } };
    await foregroundSequence(failing, sync);
    expect(order.at(-1)).toBe("meetups"); // 앞 단계 오류가 약속 확인을 막지 않는다
  });
});

describe("연결 일정 반영(4.11, MEETUP-3)", () => {
  const linked = async (t, over = {}) => {
    const ev = meetupToLocalEvent({ meetupId: "m1", title: "독서모임", description: "책 2장", placeName: "합정 카페", startAt: at(15), endAt: at(17), version: 1 }, { roomId: "r1", uid: B.uid, now: T0, tz: TZ, id: "e1" });
    ev.meetupLink = { ...ev.meetupLink, ...over };
    await t.setState({ ...t.getState(), events: [ev] });
  };
  const v2 = (t) => t.seed("r1", "m1", { version: 2, title: "독서모임(변경)", startAt: t.fb.timestamp(at(18)), endAt: t.fb.timestamp(at(19)) });

  it("localEdited false: 새 값으로 자동 갱신하고 안내를 낸다", async () => {
    const t = await setup(); t.join("r1"); await linked(t); v2(t);
    await t.sync.refresh();
    const e = t.getState().events[0];
    expect(e).toMatchObject({ title: "독서모임(변경)", start: "18:00", end: "19:00" });
    expect(e.meetupLink).toMatchObject({ version: 2, localEdited: false });
    expect(t.notices).toEqual([expect.objectContaining({ kind: "updated", eventId: "e1" })]);
    await tick();
    const row = (await t.file()).upcoming.filter((u) => u.meetupId === "m1");
    expect(row).toHaveLength(1); // 같은 약속은 한 번만, 연결 일정 기준
    expect(row[0]).toMatchObject({ eventId: "e1", start: 18 * 60 });
  });

  it("localEdited true: 로컬 시작 시각은 그대로, 새 값은 카드용으로만 보관(MEETUP-3 수용 기준 2)", async () => {
    const t = await setup(); t.join("r1"); await linked(t, { localEdited: true }); v2(t);
    await t.sync.refresh();
    const e = t.getState().events[0];
    expect(e).toMatchObject({ title: "독서모임", start: "15:00", end: "17:00" });
    expect(e.meetupLink).toMatchObject({ version: 1, localEdited: true, remote: { version: 2, title: "독서모임(변경)" } });
    expect(t.notices).toEqual([expect.objectContaining({ kind: "needs-confirm" })]);
    // 같은 version을 다시 받아도 안내가 다시 나오지 않는다
    t.advance(REFRESH_INTERVAL_MS);
    await t.sync.refresh();
    expect(t.notices).toHaveLength(1);
  });

  it("취소되면 일정은 남기고 취소됨 표시만 한다", async () => {
    const t = await setup(); t.join("r1"); await linked(t);
    t.seed("r1", "m1", { status: "cancelled", version: 2, cancelledAt: t.fb.timestamp(T0) });
    await t.sync.refresh();
    expect(t.getState().events).toHaveLength(1);
    expect(t.getState().events[0].meetupLink.cancelled).toBe(true);
    expect(t.getState().events[0].start).toBe("15:00");
  });

  it("version이 같으면 아무 변화가 없다(저장도 안 한다)", async () => {
    const t = await setup(); t.join("r1"); await linked(t); t.seed("r1", "m1");
    const before = t.getState();
    await t.sync.refresh();
    expect(t.getState()).toBe(before);
    expect(t.notices).toEqual([]);
  });
});

describe("방 상세 리스너 경로와 스냅샷(4.15, 12.7 roomCache 경로)", () => {
  const parsed = (id, over = {}) => ({ meetupId: id, title: `약속 ${id}`, placeName: "", description: "", startAt: at(15), endAt: at(16), status: "confirmed", version: 1, createdBy: A.uid, ...over });

  it("2개 중 1개를 내 일정에 추가 → 각각 한 번씩, 취소·나간 방 약속은 없고, 다른 멤버 정보 문자열도 없다", async () => {
    const t = await setup();
    t.sync.onRoomMeetups("r1", [parsed("m1", { startAt: at(15), endAt: at(16) }), parsed("m2", { startAt: at(17), endAt: at(18) }), parsed("mc", { status: "cancelled", cancelledAt: T0, startAt: at(19), endAt: at(20) })], { uid: B.uid });
    t.sync.onRoomMeetups("r2", [parsed("m3", { title: "나간 방 약속", startAt: at(21), endAt: at(22) })], { uid: B.uid });
    await t.commit((s) => ({ ...s, events: [{ id: "e1", ...meetupToLocalEvent(parsed("m1"), { roomId: "r1", uid: B.uid, now: T0, tz: TZ, id: "e1" }) }] }));
    await tick();
    let snap = await t.file();
    const ids = snap.upcoming.map((u) => u.meetupId);
    expect(ids.sort()).toEqual(["m1", "m2", "m3"]);
    expect(snap.upcoming.find((u) => u.meetupId === "m1").eventId).toBe("e1");
    expect(snap.upcoming.find((u) => u.meetupId === "m2").eventId).toBeNull();
    expect(JSON.stringify(snap)).not.toContain("민지"); // 다른 멤버 이름·바쁨·메모는 파일에 없다
    // 방 나가기 → 그 방 약속이 스냅샷에서 빠진다
    t.sync.onRoomGone("r2");
    await tick();
    snap = await t.file();
    expect(snap.upcoming.map((u) => u.meetupId).sort()).toEqual(["m1", "m2"]);
    expect(JSON.stringify(snap)).not.toContain("나간 방 약속");
  });

  it("같은 목록을 다시 받으면 캐시·스냅샷을 다시 쓰지 않는다", async () => {
    const t = await setup();
    const trigger = vi.spyOn(t.app.writer, "trigger");
    t.sync.onRoomMeetups("r1", [parsed("m1")], { uid: B.uid });
    expect(trigger).toHaveBeenCalledTimes(1);
    t.sync.onRoomMeetups("r1", [parsed("m1")], { uid: B.uid });
    expect(trigger).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveBeenCalledWith("room-meetups-refreshed");
  });

  it("마지막 방을 나가거나 로그아웃하면 캐시가 지워지고 방 약속이 스냅샷에서 빠진다", async () => {
    const t = await setup();
    t.sync.onRoomMeetups("r1", [parsed("m1")], { uid: B.uid });
    await tick();
    expect((await t.file()).upcoming).toHaveLength(1);
    t.sync.onRoomGone("r1");
    await tick();
    expect(t.cache.get()).toBeNull();
    expect((await t.file()).upcoming).toHaveLength(0);
    t.sync.onRoomMeetups("r1", [parsed("m1")], { uid: B.uid });
    await tick();
    t.sync.onSignedOut();
    await tick();
    expect(t.cache.get()).toBeNull();
    expect((await t.file()).upcoming).toHaveLength(0);
  });

  it("방 목록을 새로 받으면 목록에서 빠진 방의 약속을 뺀다", async () => {
    const t = await setup();
    t.sync.onRoomMeetups("r1", [parsed("m1")], { uid: B.uid });
    t.sync.onRoomMeetups("r2", [parsed("m2")], { uid: B.uid });
    t.sync.onRoomsLoaded([{ roomId: "r2" }], { uid: B.uid });
    await tick();
    expect((await t.file()).upcoming.map((u) => u.meetupId)).toEqual(["m2"]);
  });

  it("12.7: 색만 가리기에는 약속 제목이 없고, 추가 안 한 약속이 upcoming·segments에 있다", async () => {
    const t = await setup();
    t.sync.onRoomMeetups("r1", [parsed("m1", { title: "비밀 약속명" })], { uid: B.uid });
    await tick();
    let snap = await t.file();
    expect(snap.upcoming[0]).toMatchObject({ kind: "meetup", title: "비밀 약속명" });
    expect(snap.days[0].segments.some((s) => s.kind === "event" && s.title === "비밀 약속명")).toBe(true);
    await t.setState({ ...t.getState(), settings: { ...t.getState().settings, wallpaper: { ...t.getState().settings.wallpaper, privacy: "color" } } });
    await t.app.writer.trigger("settings-changed");
    snap = await t.file();
    expect(JSON.stringify(snap)).not.toContain("비밀 약속명");
    expect(snap.upcoming).toHaveLength(1);
  });

  it("roomCache 기본값 없이 만든 스냅샷에는 방 약속이 없다(readMeetups 미지정)", () => {
    expect(createSnapshot(emptyState(), { now: new Date(T0), tz: TZ }).upcoming).toEqual([]);
  });
});
