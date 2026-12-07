import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createAccountController, LAST_ACCOUNT_KEY } from "./accountController.js";
import { AccountSection, SWITCH_NOTICE } from "../../components/SettingsTab.jsx";
import { createRoomsController } from "../rooms/roomsController.js";
import { createShareEngine, META_KEY } from "../share/shareEngine.js";
import { OUTBOX_KEY } from "../share/outbox.js";
import { createRoomCache, ROOM_CACHE_KEY } from "../meetups/roomCache.js";
import { createMeetupSync } from "../meetups/meetupRefresh.js";
import { reconcileLinkedEvents } from "../meetups/meetupModel.js";
import { createMockServer } from "../server/mock.js";

// AUTH-2(로그아웃·계정 전환)과 9.9 셋째 기준(로그아웃 뒤 기기에 방 이름·다른 멤버 이름이 없다). 컨트롤러 + 모의 서버 + 메모리 저장소.
const ME = { uid: "u-me", displayName: "나" };
const NOW0 = new Date(2026, 10, 23, 7, 0).getTime();
const mn = (mo, d, h = 0, mi = 0) => Math.floor(new Date(2026, mo - 1, d, h, mi).getTime() / 60000);
const tick = () => new Promise((r) => setTimeout(r, 0));
const ts = (ms) => ({ seconds: Math.floor(ms / 1000), nanoseconds: 0, toMillis: () => ms });
const on = { state: "on", visibility: "busy", generation: 1, publishedAt: null };
const fakeVis = () => ({ visible: () => true, subscribe: () => () => {} });

/** localStorage 모양(key·length 포함) 메모리 저장소. */
function memStore() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); },
    key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; },
    dump: () => [...m.entries()].map(([k, v]) => `${k}=${v}`).join("\n"), keys: () => [...m.keys()],
  };
}

async function boot({ online = true } = {}) {
  const storage = memStore();
  const net = { online };
  const m = createMockServer({ user: ME, rooms: true });
  m.backends.docs.set(`users/${ME.uid}`, { displayName: "나" });
  const engine = createShareEngine({ server: m.server, getEvents: () => [], storage, now: () => NOW0, online: () => net.online, schedule: () => () => {} });
  const cache = createRoomCache({ storage, now: () => NOW0 });
  const trigger = vi.fn(async () => {});
  const sync = createMeetupSync({ cache, getServer: async () => m.server, trigger, hasAccount: () => true, now: () => NOW0 });
  const ctl = createRoomsController({
    server: m.server, share: engine, getEvents: () => [], freeStorage: storage, visibility: fakeVis(),
    onRoomMeetups: sync.onRoomMeetups, onRoomsLoaded: sync.onRoomsLoaded, onRoomGone: sync.onRoomGone, onSignedOut: sync.onSignedOut,
  });
  ctl.start(); await tick(); await tick();
  await ctl.createRoom({ name: "독서모임" });
  const roomId = ctl.getState().detail.roomId;
  m.backends.docs.set(`rooms/${roomId}/members/u-0`, { uid: "u-0", role: "member", displayName: "수연", sharing: on });
  await m.backends.firestoreBackend.setDoc(`rooms/${roomId}/meetups/m1`, {
    title: "독서모임 정기 약속", startAt: ts(mn(11, 27, 10) * 60000), endAt: ts(mn(11, 27, 11) * 60000), status: "confirmed", version: 1,
    basis: { sharedCount: 1, memberCount: 2 }, targetUids: [], createdBy: ME.uid, createdAt: ts(NOW0), updatedAt: ts(NOW0), updatedBy: ME.uid,
    cancelledAt: null, expiresAt: ts(mn(11, 27, 11) * 60000 + 90 * 86400000),
  });
  await ctl.openRoom(roomId); await tick(); await tick();
  ctl.setFreeView("list"); // 방별 필터가 저장소에 남는다
  storage.setItem("ilmoa.v3", JSON.stringify({ events: [{ id: "e1", title: "내 일정", date: "2026-11-27" }], todos: [] }));
  const account = createAccountController({ server: m.server, engine, meetupSync: sync, storage });
  return { ...m, storage, net, engine, cache, trigger, sync, ctl, account, roomId };
}

const queueNote = (t) => t.engine.queueMeetup({ kind: "noteWrite", roomId: t.roomId, targetId: "m1", payload: { meetupId: "m1", text: "조금 늦어요", etaText: null } });

describe("로그아웃(AUTH-2 규칙 1·2, 9.9 셋째)", () => {
  it("버리고 로그아웃하면 저장소에 방 이름·다른 멤버 이름이 남지 않고, 내 일정은 남고, 스냅샷을 다시 쓴다", async () => {
    const t = await boot({ online: false });
    expect((await queueNote(t)).status).toBe("queued");
    const before = t.storage.dump();
    expect(before).toContain("독서모임"); // 방 캐시에 방 약속 제목이 있다
    expect(before).toContain(OUTBOX_KEY);
    expect(t.storage.keys().some((k) => k.startsWith("ilmoa.v3.roomFilter."))).toBe(true);
    expect(t.account.pendingCount()).toBe(1);
    t.trigger.mockClear();
    const r = await t.account.logout({ mode: "discard" });
    expect(r).toEqual({ status: "done" });
    await tick();
    const after = t.storage.dump();
    expect(after).not.toContain("독서모임");
    expect(after).not.toContain("수연");
    for (const k of [ROOM_CACHE_KEY, OUTBOX_KEY, META_KEY]) expect(t.storage.getItem(k)).toBe(null);
    expect(t.storage.keys().some((k) => k.startsWith("ilmoa.v3.roomFilter."))).toBe(false);
    expect(t.storage.getItem("ilmoa.v3")).toContain("내 일정"); // TODO(DQ-19) 남기는 것
    expect(t.trigger).toHaveBeenCalledWith("room-meetups-refreshed"); // 스냅샷 다시 쓰기
    expect(t.cache.snapshotMeetups()).toEqual([]); // 방 약속이 빠졌다
    expect(t.backends.log.auth).toContainEqual(["signOut"]);
  });

  it("보내고 로그아웃이 실패하면 unsent이고 로그아웃하지 않는다. 버리면 대기열이 비고 로그아웃한다", async () => {
    const t = await boot({ online: false });
    await queueNote(t);
    const r = await t.account.logout({ mode: "send" });
    expect(r).toEqual({ status: "unsent", count: 1 });
    expect(t.backends.log.auth).not.toContainEqual(["signOut"]);
    expect(t.storage.getItem(OUTBOX_KEY)).toContain("noteWrite"); // 아무것도 잃지 않았다
    const r2 = await t.account.logout({ mode: "discard" });
    expect(r2.status).toBe("done");
    expect(t.storage.getItem(OUTBOX_KEY)).toBe(null);
    expect(t.engine.getSnapshot().queue).toEqual([]);
    expect(t.backends.log.auth).toContainEqual(["signOut"]);
  });

  it("모든 방 공유 중지를 고르면 stopAll이 signOut보다 먼저 불린다. 오프라인이면 하지 않는다", async () => {
    const order = [];
    const engine = createShareEngine({ getServer: async () => ({}), storage: memStore(), schedule: () => () => {}, online: () => true });
    const realStop = engine.stopAll;
    engine.stopAll = async (...a) => { order.push("stopAll"); return realStop(...a); };
    const server = { auth: { signOut: async () => { order.push("signOut"); }, onChange: () => () => {} } };
    const a = createAccountController({ server, engine, storage: memStore() });
    expect((await a.logout({ mode: "send", stopAll: true })).status).toBe("done");
    expect(order).toEqual(["stopAll", "signOut"]);
    const off = createShareEngine({ getServer: async () => ({}), storage: memStore(), schedule: () => () => {}, online: () => false });
    const b = createAccountController({ server, engine: off, storage: memStore() });
    expect(await b.logout({ mode: "send", stopAll: true })).toEqual({ status: "offline" });
    expect(order).toEqual(["stopAll", "signOut"]);
  });

  it("정리를 두 번 해도(onSignedOut 콜백과 겹쳐도) 무해하다", async () => {
    const t = await boot();
    t.account.wipeRoomData(); t.account.wipeRoomData();
    t.sync.onSignedOut();
    expect(t.storage.getItem(ROOM_CACHE_KEY)).toBe(null);
  });

  it("같은 계정으로 다시 로그인하면 멤버 문서로 reconcile해 공유 상태를 되살리고, 자동 공유 갱신은 만들지 않는다", async () => {
    const t = await boot();
    await t.account.logout({ mode: "discard" });
    await tick();
    expect(t.engine.getSnapshot().rooms).toEqual({});
    t.backends.setUser(ME); await tick(); await tick();
    expect(t.engine.getSnapshot().queue).toEqual([]);
    expect(t.engine.getSnapshot().rooms[t.roomId]?.intent ?? "off").toBe("off");
    await t.ctl.openRoom(t.roomId); await tick();
    expect(t.engine.getSnapshot().queue.filter((i) => i.kind === "sharePublish")).toEqual([]);
  });
});

describe("계정 전환(4.17 계정 전환 1·2, AUTH-2 규칙 4·5)", () => {
  it("다른 uid로 로그인하면 안내가 켜지고, 이전 계정의 공유 기록이 비며, 기록에는 uid만 남는다", async () => {
    const storage = memStore();
    const engine = createShareEngine({ getServer: async () => ({}), storage, schedule: () => () => {}, online: () => true });
    const a = createAccountController({ server: { auth: {} }, engine, storage });
    expect(a.noteLogin({ uid: "u-a", displayName: "가나다" })).toEqual({ switched: false }); // 첫 로그인: 안내 없음
    engine.setUser({ uid: "u-a" });
    engine.reconcile("r1", { state: "on", visibility: "busy", generation: 1 });
    expect(Object.keys(JSON.parse(storage.getItem(META_KEY)).rooms)).toEqual(["r1"]);
    expect(a.noteLogin({ uid: "u-a" }).switched).toBe(false);
    expect(a.getState().switchNotice).toBe(false);
    expect(a.noteLogin({ uid: "u-b", displayName: "라마바" })).toEqual({ switched: true });
    expect(a.getState().switchNotice).toBe(true);
    expect(JSON.parse(storage.getItem(META_KEY) ?? '{"rooms":{}}').rooms).toEqual({}); // 새 계정의 공유는 off에서 시작
    expect(engine.getSnapshot().rooms).toEqual({});
    expect(storage.getItem(LAST_ACCOUNT_KEY)).toBe("u-b");
    expect(storage.dump()).not.toContain("가나다");
    expect(storage.dump()).not.toContain("라마바");
    a.dismissSwitchNotice();
    expect(a.getState().switchNotice).toBe(false);
  });

  it("다른 계정의 meetupLink 일정은 갱신하지 않고, 같은 계정이면 갱신한다", () => {
    const events = [{ id: "e1", title: "옛 제목", date: "2026-11-27", start: "10:00", end: "11:00", meetupLink: { roomId: "r1", meetupId: "m1", version: 1, uid: "u-a", localEdited: false } }];
    const meetups = [{ roomId: "r1", meetupId: "m1", version: 2, title: "새 제목", startAt: mn(11, 27, 10) * 60000, endAt: mn(11, 27, 11) * 60000, status: "confirmed" }];
    const other = reconcileLinkedEvents(events, meetups, { uid: "u-b", tz: "Asia/Seoul", now: NOW0 });
    expect(other.changed).toBe(false);
    expect(other.events).toBe(events);
    const same = reconcileLinkedEvents(events, meetups, { uid: "u-a", tz: "Asia/Seoul", now: NOW0 });
    expect(same.changed).toBe(true);
    expect(same.events[0].title).toBe("새 제목");
  });
});

describe("S-22 계정 구역 화면", () => {
  const fakeAccount = (over = {}) => ({
    getState: () => ({ user: { uid: "u" }, switchNotice: false, busy: false, error: null, ...over.state }),
    subscribe: () => () => {}, pendingCount: () => over.pending ?? 0, logout: async () => ({ status: "done" }), dismissSwitchNotice() {},
  });
  const share = { subscribe: () => () => {}, getSnapshot: () => ({}), isOnline: () => true };
  const html = (account, props = {}) => renderToStaticMarkup(createElement(AccountSection, { account, share, defaultConfirm: true, ...props }));

  it("보내지 않은 작업이 n개면 경고 문구와 세 버튼(보내고·버리고·취소), 공유 중지 선택, 서버 안내가 있다", () => {
    const h = html(fakeAccount({ pending: 3 }));
    expect(h).toContain("보내지 않은 작업 3개가 있어요");
    expect(h).toContain("보내고 로그아웃");
    expect(h).toContain("버리고 로그아웃");
    expect(h).toContain("취소");
    expect(h).toContain("모든 방 공유 중지 후 로그아웃");
    expect(h).toContain("이전 계정의 방 공유는 서버에 남아요");
  });

  it("대기열이 비면 경고 없이 로그아웃·취소만 보인다. 로그아웃 상태에서는 안내만, 계정 전환 안내는 켜졌을 때만", () => {
    const h = html(fakeAccount({ pending: 0 }));
    expect(h).not.toContain("보내지 않은 작업");
    expect(h).not.toContain("보내고 로그아웃");
    expect(h).toContain('data-testid="logout-go"');
    expect(html(fakeAccount({ state: { user: null } }))).toContain("로그인하지 않았어요");
    expect(h).not.toContain(SWITCH_NOTICE);
    expect(html(fakeAccount({ state: { switchNotice: true } }))).toContain(SWITCH_NOTICE);
  });
});
