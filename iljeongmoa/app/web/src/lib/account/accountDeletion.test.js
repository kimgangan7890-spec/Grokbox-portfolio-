import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createAccountController, LAST_ACCOUNT_KEY } from "./accountController.js";
import { AccountDataSection } from "../../components/SettingsTab.jsx";
import { RoomsView } from "../../components/RoomsTab.jsx";
import { createRoomsController } from "../rooms/roomsController.js";
import { createShareEngine } from "../share/shareEngine.js";
import { ROOM_CACHE_KEY } from "../meetups/roomCache.js";
import { createMockServer } from "../server/mock.js";
import { CALLABLE_NAMES } from "../server/config.js";
import { RoomError } from "../server/rooms.js";
import { DELETED_ITEMS, KEPT_ITEMS } from "./deletionCopy.js";

// 계정 삭제 화면 S-23(PRD 4.17 계정 삭제 1~5, AUTH-3 규칙 1~3). 컨트롤러 + 모의 서버 + 메모리 저장소. 서버 처리 자체는 app/functions 테스트가 확인한다.
const ME = { uid: "u-me", displayName: "나" };
const NOW0 = new Date(2026, 10, 23, 7, 0).getTime();
const mn = (mo, d, h = 0, mi = 0) => Math.floor(new Date(2026, mo - 1, d, h, mi).getTime() / 60000);
const tick = () => new Promise((r) => setTimeout(r, 0));
const ts = (ms) => ({ seconds: Math.floor(ms / 1000), nanoseconds: 0, toMillis: () => ms });
const on = { state: "on", visibility: "busy", generation: 1, publishedAt: null };
const fakeVis = () => ({ visible: () => true, subscribe: () => () => {} });

function memStore() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); },
    key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; },
    dump: () => [...m.entries()].map(([k, v]) => `${k}=${v}`).join("\n"), keys: () => [...m.keys()],
  };
}

const meetupDoc = (over = {}) => ({
  title: "정기 약속", startAt: ts(mn(11, 27, 10) * 60000), endAt: ts(mn(11, 27, 11) * 60000), status: "confirmed", version: 1,
  basis: { sharedCount: 1, memberCount: 2 }, targetUids: [], createdBy: ME.uid, createdAt: ts(NOW0), updatedAt: ts(NOW0), updatedBy: ME.uid,
  cancelledAt: null, expiresAt: ts(mn(11, 27, 11) * 60000 + 90 * 86400000), ...over,
});

/** 방 R1(수연과), R2(민지와), R3(혼자)를 내가 방장으로 만든 모의 서버. */
async function boot({ online = true } = {}) {
  const storage = memStore();
  const net = { online };
  const m = createMockServer({ user: ME, rooms: true });
  const { docs } = m.backends;
  docs.set(`users/${ME.uid}`, { displayName: "나" });
  const engine = createShareEngine({ server: m.server, getEvents: () => [], storage, now: () => NOW0, online: () => net.online, schedule: () => () => {} });
  const commit = vi.fn();
  const account = createAccountController({ server: m.server, engine, storage, commit, now: () => new Date(NOW0) });
  const room = async (name) => (await m.server.rooms.createRoom({ name })).roomId;
  const addMember = (roomId, uid, displayName) => {
    docs.set(`rooms/${roomId}/members/${uid}`, { uid, role: "member", displayName, sharing: on });
    docs.set(`users/${uid}/roomIndex/${roomId}`, { roomId, name: docs.get(`rooms/${roomId}`).name, role: "member" });
    docs.get(`rooms/${roomId}`).memberCount += 1;
  };
  const r1 = await room("독서모임"); const r2 = await room("등산모임"); const r3 = await room("혼자방");
  addMember(r1, "u-0", "수연"); addMember(r2, "u-1", "민지");
  account.noteLogin(ME);
  const b = m.backends;
  return { ...m, log: b.log, failNext: b.failNext, watchCount: b.watchCount, expireReauth: b.expireReauth, storage, net, engine, account, commit, docs, r1, r2, r3, addMember };
}

const html = (t, extra = {}) => renderToStaticMarkup(createElement(AccountDataSection, { account: t.account, share: t.engine, defaultOpen: true, ...extra }));
const goDisabled = (h) => /data-testid="delete-go" disabled=""/.test(h);

describe("삭제 버튼 활성 조건(4.17 흐름 수용 기준)", () => {
  it("방장 방 2개(각각 다른 멤버)와 혼자인 방 1개: 하나만 정하면 비활성, 둘 다 정하면 활성", async () => {
    const t = await boot();
    const rooms = await t.account.loadDeletionPlan();
    expect(rooms.map((r) => [r.name, r.alone])).toEqual(expect.arrayContaining([["독서모임", false], ["등산모임", false], ["혼자방", true]]));
    expect(t.account.canDelete()).toBe(false);
    expect(goDisabled(html(t))).toBe(true);
    expect(html(t)).toContain("혼자 있는 방이라 함께 닫혀요");
    expect(t.account.setPlan(t.r1, { action: "transfer", toUid: "u-0" })).toBe(true);
    expect(t.account.canDelete()).toBe(false);
    expect(goDisabled(html(t))).toBe(true);
    expect(t.account.setPlan(t.r2, { action: "close" })).toBe(true);
    expect(t.account.canDelete()).toBe(true);
    expect(goDisabled(html(t))).toBe(false);
    t.account.setPlan(t.r2, null); // 고른 것을 취소하면 다시 비활성
    expect(t.account.canDelete()).toBe(false);
  });

  it("멤버가 아닌 사람에게는 넘길 수 없고, 오프라인이면 비활성이다", async () => {
    const t = await boot();
    await t.account.loadDeletionPlan();
    expect(t.account.setPlan(t.r1, { action: "transfer", toUid: "u-nobody" })).toBe(false);
    expect(t.account.setPlan(t.r3, { action: "close" })).toBe(false); // 혼자인 방은 계획이 필요 없다
    t.account.setPlan(t.r1, { action: "close" }); t.account.setPlan(t.r2, { action: "close" });
    expect(t.account.canDelete()).toBe(true);
    t.net.online = false;
    expect(t.account.canDelete()).toBe(false);
    expect(goDisabled(html(t))).toBe(true);
    expect(html(t)).toContain("delete-offline");
    expect((await t.account.deleteAccount()).status).toBe("blocked");
    expect(t.log.functions.some(([n]) => n === "deleteAccount")).toBe(false);
  });

  it("화면에 삭제되는 것·남는 것 목록(9.6)과 재인증 안내가 있고, 방장 방이 없으면 바로 활성이다", async () => {
    const t = await boot();
    for (const id of [t.r1, t.r2]) t.docs.get(`rooms/${id}`).ownerUid = "u-x"; // 방장이 아니게
    for (const id of [t.r1, t.r2]) t.docs.get(`users/${ME.uid}/roomIndex/${id}`).role = "member";
    await t.account.loadDeletionPlan(); // 혼자인 R3만 남는다
    const h = html(t);
    for (const s of [...DELETED_ITEMS, ...KEPT_ITEMS]) expect(h).toContain(s.replace(/"/g, "&quot;"));
    expect(h).toContain("reauth-note");
    expect(t.account.canDelete()).toBe(true);
  });
});

describe("deleteAccount 흐름(4.17 계정 삭제 3~5, AUTH-3 규칙 1·2)", () => {
  it("재인증 → 서버 호출(계획 포함) → signOut → 방 이름·멤버 이름이 저장소에 없다. 내 일정은 묻기 전까지 남는다", async () => {
    const t = await boot();
    const order = [];
    const s = t.server;
    for (const [obj, name, tag] of [[s.auth, "reauthenticate", "reauth"], [s.rooms, "deleteAccount", "delete"], [s.auth, "signOut", "signOut"]]) {
      const orig = obj[name].bind(obj);
      vi.spyOn(obj, name).mockImplementation(async (...a) => { order.push(tag); return orig(...a); });
    }
    t.storage.setItem(ROOM_CACHE_KEY, JSON.stringify({ uid: ME.uid, rooms: { [t.r1]: { name: "독서모임", members: [{ uid: "u-0", displayName: "수연" }] } } }));
    t.storage.setItem(`ilmoa.v3.roomFilter.${t.r1}`, JSON.stringify({ members: ["u-0"] }));
    t.storage.setItem("ilmoa.v3", JSON.stringify({ events: [{ id: "e1", title: "내 일정" }], todos: [{ id: "t1" }] }));
    await t.account.loadDeletionPlan();
    t.account.setPlan(t.r1, { action: "transfer", toUid: "u-0" }); t.account.setPlan(t.r2, { action: "close" });
    t.docs.set(`rooms/${t.r1}/meetups/m1`, meetupDoc());

    expect(await t.account.deleteAccount()).toEqual({ status: "deleted" });
    expect(order).toEqual(["reauth", "delete", "signOut"]);
    expect(t.log.functions.filter(([n]) => n === "deleteAccount")).toEqual([["deleteAccount", { ownerPlans: [{ roomId: t.r1, action: "transfer", toUid: "u-0" }, { roomId: t.r2, action: "close" }] }]]);
    const dump = t.storage.dump();
    expect(dump).not.toContain("독서모임");
    expect(dump).not.toContain("수연");
    expect(t.storage.getItem(LAST_ACCOUNT_KEY)).toBe(null);
    expect(t.storage.getItem(ROOM_CACHE_KEY)).toBe(null);
    expect(t.storage.keys().some((k) => k.startsWith("ilmoa.v3.roomFilter."))).toBe(false);
    expect(t.storage.getItem("ilmoa.v3")).toContain("내 일정"); // 로컬 일정은 묻기 전까지 남는다
    expect(t.commit).not.toHaveBeenCalled();
    expect(t.account.getState()).toMatchObject({ deleted: true, askLocal: true, user: null });
    // 서버 쪽 결과(모의)
    expect(t.docs.get(`rooms/${t.r1}`).ownerUid).toBe("u-0");
    expect(t.docs.get(`rooms/${t.r2}`).status).toBe("closed");
    expect(t.docs.get(`rooms/${t.r3}`)).toMatchObject({ status: "closed", ownerUid: "deleted" });
    expect(t.docs.get(`rooms/${t.r1}/meetups/m1`)).toMatchObject({ createdBy: "deleted", updatedBy: "deleted" });
    expect([...t.docs.keys()].filter((k) => k.split("/").includes(ME.uid)).length).toBe(0); // 경로에 내 uid가 든 문서가 없다
  });

  it("묻는 화면에서 예를 고르면 events·todos가 비고, 아니요면 그대로다", async () => {
    const t = await boot();
    await t.account.loadDeletionPlan(); t.account.setPlan(t.r1, { action: "close" }); t.account.setPlan(t.r2, { action: "close" });
    await t.account.deleteAccount();
    const h = renderToStaticMarkup(createElement(AccountDataSection, { account: t.account, share: t.engine }));
    expect(h).toContain("기기의 내 일정도 지울까요?");
    expect(h).toContain("local-clear-yes");
    t.account.finishLocal({ clearLocal: false });
    expect(t.commit).not.toHaveBeenCalled();
    expect(t.account.getState().askLocal).toBe(false);
    t.account.finishLocal({ clearLocal: true });
    const next = t.commit.mock.calls[0][0]({ events: [1], todos: [2], design: "d" });
    expect(next).toEqual({ events: [], todos: [], design: "d" }); // 디자인·배경화면 설정은 남긴다
  });

  it("서버가 REAUTH_REQUIRED를 주면 재인증을 다시 하고 한 번 더 시도한다", async () => {
    const t = await boot();
    await t.account.loadDeletionPlan(); t.account.setPlan(t.r1, { action: "close" }); t.account.setPlan(t.r2, { action: "close" });
    const reauth = vi.spyOn(t.server.auth, "reauthenticate");
    const orig = t.server.rooms.deleteAccount.bind(t.server.rooms);
    let first = true;
    const del = vi.spyOn(t.server.rooms, "deleteAccount").mockImplementation(async (p) => { if (first) { first = false; t.expireReauth(); } return orig(p); });
    expect((await t.account.deleteAccount()).status).toBe("deleted");
    expect(reauth).toHaveBeenCalledTimes(2);
    expect(del).toHaveBeenCalledTimes(2);
  });

  it("재인증을 두 번 시도해도 서버가 계속 거절하면 실패로 끝나고 다시 시도할 수 있다", async () => {
    const t = await boot();
    await t.account.loadDeletionPlan(); t.account.setPlan(t.r1, { action: "close" }); t.account.setPlan(t.r2, { action: "close" });
    const err = () => new RoomError("REAUTH_REQUIRED", "x", { code: "REAUTH_REQUIRED" });
    const del = vi.spyOn(t.server.rooms, "deleteAccount").mockRejectedValueOnce(err()).mockRejectedValueOnce(err());
    expect((await t.account.deleteAccount()).status).toBe("failed");
    expect(del).toHaveBeenCalledTimes(2); // 한 번만 다시 묻는다
    const st = t.account.getState();
    expect(st.deletion.running).toBe(false);
    expect(st.deletion.error).toContain("다시 시도");
    expect(html(t)).toContain("다시 시도</button>");
    expect(t.account.canDelete()).toBe(true);
    del.mockRestore();
    expect((await t.account.deleteAccount()).status).toBe("deleted"); // 다시 시도하면 이어서 끝난다
  });

  it("OWNER_PLAN_REQUIRED이면 계획을 다시 불러오고 안내한다. 아무것도 지우지 않는다", async () => {
    const t = await boot();
    await t.account.loadDeletionPlan(); t.account.setPlan(t.r1, { action: "close" }); t.account.setPlan(t.r2, { action: "close" });
    t.addMember(t.r3, "u-2", "하늘"); // 불러온 뒤에 혼자였던 방에 사람이 들어왔다
    const r = await t.account.deleteAccount();
    expect(r.status).toBe("plan");
    const st = t.account.getState();
    expect(st.deletion.error).toContain("다시 확인");
    expect(st.deletion.rooms.find((x) => x.roomId === t.r3).alone).toBe(false);
    expect(st.deletion.plans[t.r1]).toEqual({ action: "close" }); // 고른 것은 남는다
    expect(t.account.canDelete()).toBe(false); // R3를 새로 골라야 한다
    expect(t.docs.has(`users/${ME.uid}`)).toBe(true);
    expect(t.docs.get(`rooms/${t.r1}`).status).toBe("active");
    t.account.setPlan(t.r3, { action: "transfer", toUid: "u-2" });
    expect((await t.account.deleteAccount()).status).toBe("deleted");
  });

  it("재인증을 취소하면 서버를 부르지 않는다", async () => {
    const t = await boot();
    await t.account.loadDeletionPlan(); t.account.setPlan(t.r1, { action: "close" }); t.account.setPlan(t.r2, { action: "close" });
    t.failNext("signIn", Object.assign(new Error("closed"), { code: "auth/popup-closed-by-user" }));
    expect((await t.account.deleteAccount()).status).toBe("cancelled");
    expect(t.log.functions.some(([n]) => n === "deleteAccount")).toBe(false);
    expect(t.account.getState().deletion.error).toContain("취소");
    expect(t.docs.has(`users/${ME.uid}`)).toBe(true);
  });

  it("네트워크 오류는 \"연결되면\" 안내로 보이고 로컬 데이터는 그대로다", async () => {
    const t = await boot();
    t.storage.setItem(ROOM_CACHE_KEY, "독서모임");
    await t.account.loadDeletionPlan(); t.account.setPlan(t.r1, { action: "close" }); t.account.setPlan(t.r2, { action: "close" });
    t.failNext("callable", Object.assign(new Error("net"), { code: "functions/unavailable" }));
    expect((await t.account.deleteAccount()).status).toBe("failed");
    expect(t.account.getState().deletion.error).toContain("연결되면");
    expect(t.storage.getItem(ROOM_CACHE_KEY)).toBe("독서모임");
    expect(t.log.auth.some(([k]) => k === "signOut")).toBe(false);
  });

  it("클라이언트는 문서를 직접 쓰거나 지우지 않는다(AUTH-3 규칙 1)", async () => {
    const t = await boot();
    await t.account.loadDeletionPlan(); t.account.setPlan(t.r1, { action: "close" }); t.account.setPlan(t.r2, { action: "close" });
    const before = t.log.firestore.length;
    await t.account.deleteAccount();
    const writes = t.log.firestore.slice(before).filter(([k]) => k === "set" || k === "update" || k === "batch");
    expect(writes).toEqual([]);
  });
});

describe("서버에 있는 내 데이터 보기(S-23)", () => {
  it("방별 공유 상태·제목 공개 수·내 약속·내 메모를 단발 읽기로 보이고 리스너를 붙이지 않는다", async () => {
    const t = await boot();
    t.docs.get(`rooms/${t.r1}/members/${ME.uid}`).sharing = { state: "on", visibility: "title", generation: 1, publishedAt: null };
    t.docs.set(`rooms/${t.r1}/titles/${ME.uid}`, { uid: ME.uid, generation: 1, items: [{ s: 1, e: 2, title: "a" }, { s: 3, e: 4, title: "b" }], publishedAt: null });
    t.docs.set(`rooms/${t.r1}/meetups/m1`, meetupDoc());
    t.docs.set(`rooms/${t.r1}/meetups/m2`, meetupDoc({ createdBy: "u-0", updatedBy: "u-0" }));
    t.docs.set(`rooms/${t.r1}/meetups/m1/notes/${ME.uid}`, { uid: ME.uid, text: "늦어요" });
    t.docs.set(`rooms/${t.r1}/meetups/m2/notes/${ME.uid}`, { uid: ME.uid, text: "곧 가요" });
    t.docs.set(`rooms/${t.r1}/meetups/m2/notes/u-0`, { uid: "u-0", text: "남의 메모" });
    const watchBefore = t.watchCount();
    const out = await t.account.serverDataSummary();
    const r1 = out.find((r) => r.roomId === t.r1);
    expect(r1).toMatchObject({ name: "독서모임", sharing: { state: "on", visibility: "title" }, titleCount: 2, myUpcomingMeetups: 1, myNotes: 2 });
    expect(out.find((r) => r.roomId === t.r2)).toMatchObject({ titleCount: 0, myUpcomingMeetups: 0, myNotes: 0 });
    expect(t.watchCount()).toBe(watchBefore); // 리스너 0
    expect(t.log.firestore.every(([k]) => !/watch|snapshot/i.test(k))).toBe(true);
  });
});

describe("서버 배선", () => {
  it("deleteAccount가 허용 목록에 있고 계획 모양을 검사한다", async () => {
    expect(CALLABLE_NAMES).toContain("deleteAccount");
    const t = await boot();
    await t.server.auth.reauthenticate();
    await expect(t.server.rooms.deleteAccount([{ roomId: t.r1, action: "transfer" }])).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    const plans = [{ roomId: t.r1, action: "close", toUid: "u-0" }, { roomId: t.r2, action: "close" }];
    await expect(t.server.rooms.deleteAccount(plans)).resolves.toBeDefined();
    expect(t.log.functions.at(-1)).toEqual(["deleteAccount", { ownerPlans: [{ roomId: t.r1, action: "close" }, { roomId: t.r2, action: "close" }] }]); // close는 toUid를 보내지 않는다(서버가 키를 막는다)
  });

  it("서버 오류 코드(REAUTH_REQUIRED·OWNER_PLAN_REQUIRED)를 한국어 문구와 details로 옮긴다", async () => {
    const t = await boot();
    t.docs.set("x", {});
    const e = (code, details = {}) => Object.assign(new Error(code), { code: "functions/failed-precondition", details: { ...details, code } });
    t.failNext("callable", e("REAUTH_REQUIRED"));
    await expect(t.server.rooms.deleteAccount([])).rejects.toMatchObject({ code: "REAUTH_REQUIRED", message: expect.stringContaining("본인 확인") });
    t.failNext("callable", e("OWNER_PLAN_REQUIRED", { roomIds: ["a"] }));
    await expect(t.server.rooms.deleteAccount([])).rejects.toMatchObject({ code: "OWNER_PLAN_REQUIRED", details: { roomIds: ["a"] } });
  });

  it("Android는 플러그인 ID 토큰으로, 웹은 팝업으로 재인증한다", async () => {
    const n = createMockServer({ user: ME, native: true });
    await n.server.auth.reauthenticate();
    expect(n.native.calls).toContainEqual(["signInWithGoogle", { skipNativeAuth: true }]);
    expect(n.backends.log.auth).toContainEqual(["reauthIdToken", "native-id-token"]);
    const w = createMockServer({ user: ME });
    await w.server.auth.reauthenticate();
    expect(w.backends.log.auth).toContainEqual(["reauthPopup"]);
    w.backends.failNext("signIn", Object.assign(new Error("x"), { code: "auth/popup-closed-by-user" }));
    await expect(w.server.auth.reauthenticate()).rejects.toMatchObject({ code: "CANCELLED" });
  });
});

describe("약속 작성자 \"탈퇴한 멤버\"(4.17 ①의 화면, AUTH-3 규칙 3)", () => {
  async function bootRoom() {
    const m = createMockServer({ user: ME, rooms: true });
    m.backends.docs.set(`users/${ME.uid}`, { displayName: "나" });
    const engine = createShareEngine({ server: m.server, getEvents: () => [], storage: memStore(), now: () => NOW0, online: () => true, schedule: () => () => {} });
    const ctl = createRoomsController({ server: m.server, share: engine, getEvents: () => [], freeStorage: memStore(), visibility: fakeVis(), addMeetupEvent: () => ({ added: true }), setMeetupHidden: () => {}, isMeetupHidden: () => false });
    ctl.start(); await tick(); await tick();
    await ctl.createRoom({ name: "독서모임" });
    const roomId = ctl.getState().detail.roomId;
    const base = `rooms/${roomId}/members/`;
    m.backends.docs.set(base + "u-0", { uid: "u-0", role: "member", displayName: "민지", sharing: on });
    await ctl.openRoom(roomId);
    const put = (path, data) => m.backends.firestoreBackend.setDoc(path, data);
    return { m, ctl, roomId, put, docs: m.backends.docs };
  }
  const view = (ctl) => renderToStaticMarkup(createElement(RoomsView, { state: ctl.getState(), actions: ctl }));

  it("createdBy가 \"deleted\"이면 상세에 \"탈퇴한 멤버\", 나간 멤버와 구별된다. 일반 멤버에게는 변경 버튼이 없고 방장에게는 있다", async () => {
    const t = await bootRoom();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ createdBy: "deleted", updatedBy: "deleted" }));
    t.ctl.openMeetup("m1");
    let h = view(t.ctl);
    expect(h).toMatch(/만든 사람: (<!-- -->)?탈퇴한 멤버/);
    expect(h).not.toContain("나간 멤버");
    expect(h).toContain("meetup-edit-open"); // 내가 방장
    await t.put(`rooms/${t.roomId}`, { ...t.docs.get(`rooms/${t.roomId}`), ownerUid: "u-0" }); // 방장이 아니게
    h = view(t.ctl);
    expect(h).toMatch(/탈퇴한 멤버/);
    expect(h).not.toContain("meetup-edit-open");
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ createdBy: "u-gone", updatedBy: "u-gone" }));
    expect(view(t.ctl)).toMatch(/만든 사람: (<!-- -->)?나간 멤버/);
  });
});
