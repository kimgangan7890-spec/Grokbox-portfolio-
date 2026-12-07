import { describe, it, expect, vi } from "vitest";
import { createRoomsController } from "./roomsController.js";
import { createShareEngine } from "../share/shareEngine.js";
import { createMemoryStorage } from "../share/outbox.js";
import { coverageOf, serializeBlocks } from "../share/projection.js";
import { createMockServer } from "../server/mock.js";
import { NOTE_KEYS, MEETUP_CONFLICT_MESSAGE } from "../meetups/meetupModel.js";

// 약속 동작(PRD 4.10·4.11·5.13·5.14, MEETUP-1·3, NOTE-1·2): 컨트롤러 + 모의 서버.
const ME = { uid: "u-me", displayName: "나" };
const MINJI = { uid: "u-0", displayName: "민지" };
const NOW0 = new Date(2026, 10, 23, 7, 0).getTime();
const mn = (mo, d, h = 0, mi = 0) => Math.floor(new Date(2026, mo - 1, d, h, mi).getTime() / 60000);
const tick = () => new Promise((r) => setTimeout(r, 0));
const on = { state: "on", visibility: "busy", generation: 1, publishedAt: null };
const ts = (ms) => ({ seconds: Math.floor(ms / 1000), nanoseconds: 0, toMillis: () => ms });
const fakeVis = () => ({ visible: () => true, subscribe: () => () => {} });

/** 목 15:00~17:00만 모두 비는 방(민지가 그 외 시간에 바쁨)을 만든다. */
function fbDoc() {
  const c = coverageOf(new Date(NOW0), 4);
  return { uid: "u-0", generation: 1, coverageFrom: c.coverageFrom, coverageTo: c.coverageTo, blocks: serializeBlocks([[mn(11, 26, 8), mn(11, 26, 15)], [mn(11, 26, 17), mn(11, 26, 23)]]), coarsened: false, publishedAt: NOW0, hash: "abcdef12" };
}

async function boot({ online = true } = {}) {
  const net = { online };
  const calls = [];
  const m = createMockServer({ user: ME, rooms: true });
  m.backends.docs.set(`users/${ME.uid}`, { displayName: "나" });
  m.backends.docs.set(`users/${MINJI.uid}`, { displayName: "민지" });
  const engine = createShareEngine({ server: m.server, getEvents: () => [], storage: createMemoryStorage(), now: () => NOW0, online: () => net.online, schedule: () => () => {} });
  const ctl = createRoomsController({ server: m.server, share: engine, getEvents: () => [], freeStorage: createMemoryStorage(), visibility: fakeVis(), addMeetupEvent: (roomId, meetup, opts) => { calls.push({ roomId, meetup, opts }); return { added: true }; } });
  ctl.start(); await tick(); await tick();
  await ctl.createRoom({ name: "독서모임" });
  const roomId = ctl.getState().detail.roomId;
  const base = `rooms/${roomId}/members/`;
  m.backends.docs.set(base + ME.uid, { ...m.backends.docs.get(base + ME.uid), sharing: on });
  m.backends.docs.set(base + "u-0", { uid: "u-0", role: "member", displayName: "민지", sharing: on });
  m.backends.docs.set(`rooms/${roomId}/freeBusy/u-0`, fbDoc());
  await ctl.openRoom(roomId);
  const put = (path, data) => m.backends.firestoreBackend.setDoc(path, data);
  return { ...m, ctl, engine, net, calls, roomId, docs: m.backends.docs, put };
}

const meetupDoc = (over = {}) => ({
  title: "독서모임", startAt: ts(mn(11, 27, 10) * 60000), endAt: ts(mn(11, 27, 11) * 60000), status: "confirmed", version: 1,
  basis: { sharedCount: 1, memberCount: 2 }, targetUids: [], createdBy: ME.uid, createdAt: ts(NOW0), updatedAt: ts(NOW0), updatedBy: ME.uid,
  cancelledAt: null, expiresAt: ts(mn(11, 27, 11) * 60000 + 90 * 86400000), ...over,
});

async function openSheet(t, title = "저녁 약속") {
  t.ctl.openMeetupSheet(mn(11, 26, 15));
  t.ctl.updateMeetupSheet({ title });
}
const meetupSets = (t) => t.backends.log.firestore.filter((x) => x[0] === "set" && /\/meetups\/[^/]+$/.test(x[1]));

describe("약속 시트(4.10 1~3단계, 5.13)", () => {
  it("빈 시간 목 15:00~17:00 칸을 누르면 시트 시작 15:00, 끝은 15:00 + 최소 길이", async () => {
    const t = await boot();
    const s = t.ctl.openMeetupSheet(mn(11, 26, 15));
    const minLen = t.ctl.getState().free.filters.minLength;
    expect(s.input.startMin).toBe(mn(11, 26, 15));
    expect(s.input.endMin).toBe(mn(11, 26, 15) + Math.min(120, minLen));
    expect(s.targetUids.sort()).toEqual(["u-0", "u-me"]);
    expect(s.basis).toEqual({ sharedCount: 2, memberCount: 2 });
  });

  it("시간을 바꿀 때마다 바쁨 경고·같은 시간 약속 경고를 다시 계산한다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m9`, meetupDoc({ title: "다른 약속", startAt: ts(mn(11, 26, 15, 30) * 60000), endAt: ts(mn(11, 26, 16, 30) * 60000) }));
    t.ctl.openMeetupSheet(mn(11, 26, 15));
    expect(t.ctl.getState().meetupSheet.warnings.busyCount).toBe(0);
    expect(t.ctl.getState().meetupSheet.warnings.sameTime.title).toBe("다른 약속"); // 15:00~16:00은 15:30 약속과 겹친다
    t.ctl.updateMeetupSheet({ startMin: mn(11, 26, 13), endMin: mn(11, 26, 14) });
    const w = t.ctl.getState().meetupSheet.warnings;
    expect(w.busyCount).toBe(1); expect(w.busyUids).toEqual(["u-0"]);
    expect(w.sameTime).toBeNull();
  });

  it("닫힌 방에서는 시트가 열리지 않고 확정할 수 없다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}`, { ...t.docs.get(`rooms/${t.roomId}`), status: "closed" });
    expect(t.ctl.openMeetupSheet(mn(11, 26, 15))).toBeUndefined();
    expect(t.ctl.meetupView().canCreate).toBe(false);
  });
});

describe("약속 확정(4.10 4~5단계)", () => {
  it("경고가 있으면 '그래도 확정'을 한 번 더 누르게 한다", async () => {
    const t = await boot();
    t.ctl.openMeetupSheet(mn(11, 26, 15));
    t.ctl.updateMeetupSheet({ title: "점심", startMin: mn(11, 26, 13), endMin: mn(11, 26, 14) });
    expect((await t.ctl.confirmMeetup()).status).toBe("needConfirm");
    expect(meetupSets(t)).toHaveLength(0);
    expect((await t.ctl.confirmMeetup()).status).toBe("done");
    expect(meetupSets(t)).toHaveLength(1);
  });

  it("확정하면 방 약속이 생기고 '내 일정에도 추가할까요?'가 기본 '추가'로 열린다. 다른 멤버가 방을 열면 카드가 보이고 로컬 일정은 생기지 않는다", async () => {
    const t = await boot();
    await openSheet(t);
    const r = await t.ctl.confirmMeetup();
    expect(r.status).toBe("done");
    const st = t.ctl.getState();
    expect(st.meetupSheet).toBeNull();
    expect(st.addPrompt.choice).toBe("add");
    const [, path, doc] = meetupSets(t)[0];
    expect(path).toMatch(/^rooms\/.+\/meetups\/m_u-me_/);
    expect(Object.keys(doc)).not.toContain("lat"); expect(Object.keys(doc)).not.toContain("address"); expect(Object.keys(doc)).not.toContain("createdByName");
    expect(doc.createdBy).toBe("u-me");
    expect(st.meetups.list.map((m) => m.title)).toEqual(["저녁 약속"]);
    // 다른 멤버(민지) 시점
    t.backends.setUser(MINJI); await tick(); await tick(); await tick();
    await t.ctl.openRoom(t.roomId);
    expect(t.ctl.getState().meetups.list.map((m) => m.title)).toEqual(["저녁 약속"]);
    expect(t.calls).toHaveLength(0); // 누르기 전에는 로컬 일정이 생기지 않는다(자동 추가 없음)
  });

  it("'추가'를 누르면 addMeetupEvent가 한 번 불린다(App이 로컬 일정으로 만든다)", async () => {
    const t = await boot();
    await openSheet(t);
    await t.ctl.confirmMeetup();
    t.ctl.resolveAddPrompt();
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].meetup.title).toBe("저녁 약속");
    expect(t.ctl.getState().addPrompt).toBeNull();
  });

  it("같은 시트에서 응답을 잃고 다시 눌러도 약속은 하나다(같은 ID)", async () => {
    const t = await boot();
    await openSheet(t);
    t.backends.failNext("setAfter", Object.assign(new Error("net"), { code: "unavailable" })); // 서버엔 반영, 응답 유실
    const r1 = await t.ctl.confirmMeetup();
    expect(r1.status).toBe("queued"); // 재시도 대기
    await t.engine.flush({ all: true });
    const docs = [...t.docs.keys()].filter((k) => /\/meetups\/[^/]+$/.test(k));
    expect(docs).toHaveLength(1);
    expect(t.engine.getSnapshot().queue).toHaveLength(0);
  });

  it("오프라인이면 대기열에 본문과 함께 남고 '전송 대기'가 보이며, 온라인이 되면 한 번만 보낸다", async () => {
    const t = await boot({ online: false });
    await openSheet(t);
    const r = await t.ctl.confirmMeetup();
    expect(r.status).toBe("queued");
    expect(t.ctl.getState().shareNote).toContain("전송 대기");
    expect(t.ctl.getState().shareNote).toContain("다른 멤버에게는 아직 보이지 않아요");
    const q = t.engine.getSnapshot().queue;
    expect(q).toHaveLength(1);
    expect(q[0].kind).toBe("meetupCreate");
    expect(q[0].payload.input.title).toBe("저녁 약속");
    expect(t.ctl.meetupView().pending.map((p) => p.title)).toEqual(["저녁 약속"]);
    expect(meetupSets(t)).toHaveLength(0);
    t.net.online = true;
    await t.engine.flush({ all: true });
    expect(meetupSets(t)).toHaveLength(1);
    expect(t.engine.getSnapshot().queue).toHaveLength(0);
    expect(t.ctl.meetupView().pending).toEqual([]);
    await t.engine.flush({ all: true });
    expect(meetupSets(t)).toHaveLength(1);
  });

  it("방이 닫혀 거절되면 '보내지 못한 약속'으로 남고, 내 일정에만 추가하면 기록이 사라진다", async () => {
    const t = await boot();
    await openSheet(t);
    t.docs.set(`rooms/${t.roomId}`, { ...t.docs.get(`rooms/${t.roomId}`), status: "closed" }); // 알림 없이 서버만 닫힘
    t.backends.failNext("set", { code: "permission-denied" });
    const r = await t.ctl.confirmMeetup();
    expect(r).toMatchObject({ status: "failed", code: "ROOM_CLOSED" });
    expect(t.engine.getSnapshot().queue).toHaveLength(0); // 다시 시도하지 않는다
    const unsent = t.ctl.meetupView().unsent;
    expect(unsent.map((u) => u.title)).toEqual(["저녁 약속"]);
    t.ctl.addUnsentToMyEvents(unsent[0].id);
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].opts).toEqual({ localOnly: true, uid: ME.uid });
    expect(t.ctl.meetupView().unsent).toEqual([]);
  });
});

describe("변경·취소와 충돌(MEETUP-3, 11.5)", () => {
  it("일반 멤버는 변경·취소를 부르지 못하고 작성자·방장은 된다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ createdBy: "u-0", updatedBy: "u-0" }));
    t.ctl.openMeetup("m1");
    expect(t.ctl.canEditMeetup(t.ctl.currentMeetup())).toBe(true); // 방장
    await t.put(`rooms/${t.roomId}`, { ...t.docs.get(`rooms/${t.roomId}`), ownerUid: "u-0" }); // 방장이 바뀜
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ createdBy: "u-9", updatedBy: "u-9" }));
    expect(t.ctl.canEditMeetup(t.ctl.currentMeetup())).toBe(false);
    const before = t.backends.log.firestore.length;
    expect((await t.ctl.editMeetup({ title: "바꿈" })).status).toBe("forbidden");
    expect((await t.ctl.cancelMeetup()).status).toBe("forbidden");
    expect(t.backends.log.firestore.length).toBe(before);
  });

  it("변경하면 version이 1 오른다. 취소하면 상태가 cancelled가 되고 카드는 취소 쪽으로 간다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    t.ctl.openMeetup("m1");
    expect((await t.ctl.editMeetup({ title: "바뀐 이름" })).status).toBe("done");
    expect(t.docs.get(`rooms/${t.roomId}/meetups/m1`)).toMatchObject({ title: "바뀐 이름", version: 2 });
    expect(t.ctl.currentMeetup().version).toBe(2);
    expect((await t.ctl.cancelMeetup()).status).toBe("done");
    expect(t.docs.get(`rooms/${t.roomId}/meetups/m1`)).toMatchObject({ status: "cancelled", version: 3 });
    expect(t.ctl.meetupView().cancelled.map((m) => m.meetupId)).toEqual(["m1"]);
    expect(t.ctl.meetupView().upcoming).toEqual([]);
  });

  it("다른 사람이 먼저 바꿨으면 최신 약속을 보여 주고 '다시 바꿀까요?'를 묻는다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    t.ctl.openMeetup("m1");
    t.docs.set(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ title: "남이 바꿈", version: 2, updatedBy: "u-0" })); // 알림 없이 서버만 바뀜
    t.backends.failNext("update", { code: "permission-denied" });
    const r = await t.ctl.editMeetup({ title: "내가 바꿈" });
    expect(r.status).toBe("conflict");
    expect(t.ctl.getState().meetupDetail.conflict.message).toBe("다른 사람이 먼저 바꿨어요. 다시 바꿀까요?");
    expect(t.ctl.currentMeetup()).toMatchObject({ title: "남이 바꿈", version: 2 });
  });
});

describe("오프라인 약속 변경·취소 대기열(11.4, 11.5)", () => {
  const mdoc = (t) => t.docs.get(`rooms/${t.roomId}/meetups/m1`);
  async function offlineWith(over = {}) {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc(over));
    t.ctl.openMeetup("m1");
    t.net.online = false;
    return t;
  }

  it("오프라인 변경은 서버를 부르지 않고 본문과 함께 대기열에 들어가며, 온라인이 되면 한 번 보낸다", async () => {
    const t = await offlineWith();
    const before = t.backends.log.firestore.length;
    const r = await t.ctl.editMeetup({ title: "바뀐 이름" });
    expect(r.status).toBe("queued");
    expect(t.backends.log.firestore.length).toBe(before);
    expect(t.ctl.getState().shareNote).toContain("전송 대기");
    const q = t.engine.getSnapshot().queue;
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ kind: "meetupUpdate", targetId: "m1", payload: { meetupId: "m1", patch: { title: "바뀐 이름" }, prev: { version: 1, title: "독서모임" } } });
    expect(t.ctl.meetupView().pendingChanges.map((c) => c.meetupId)).toEqual(["m1"]);
    expect(mdoc(t)).toMatchObject({ title: "독서모임", version: 1 });
    t.net.online = true;
    await t.engine.flush({ all: true });
    expect(mdoc(t)).toMatchObject({ title: "바뀐 이름", version: 2, updatedBy: ME.uid });
    expect(t.engine.getSnapshot().queue).toHaveLength(0);
    await t.engine.flush({ all: true });
    expect(mdoc(t).version).toBe(2);
  });

  it("오프라인에서 같은 약속을 두 번 바꾸면 하나로 합쳐지고 처음 본 버전을 기준으로 보낸다", async () => {
    const t = await offlineWith();
    await t.ctl.editMeetup({ title: "첫 변경" });
    await t.ctl.editMeetup({ placeName: "카페" });
    const q = t.engine.getSnapshot().queue;
    expect(q).toHaveLength(1);
    expect(q[0].payload).toMatchObject({ patch: { title: "첫 변경", placeName: "카페" }, prev: { version: 1 } });
    t.net.online = true;
    await t.engine.flush({ all: true });
    expect(mdoc(t)).toMatchObject({ title: "첫 변경", placeName: "카페", version: 2 });
  });

  it("오프라인 취소도 대기열에 들어가고, 온라인이 되면 취소된다(기다리던 변경은 버린다)", async () => {
    const t = await offlineWith();
    await t.ctl.editMeetup({ title: "바뀜" });
    const r = await t.ctl.cancelMeetup();
    expect(r.status).toBe("queued");
    expect(t.engine.getSnapshot().queue.map((i) => i.kind)).toEqual(["meetupCancel"]);
    expect(mdoc(t).status).toBe("confirmed");
    t.net.online = true;
    await t.engine.flush({ all: true });
    expect(mdoc(t)).toMatchObject({ status: "cancelled", version: 2 });
    expect(t.engine.getSnapshot().queue).toHaveLength(0);
  });

  it("온라인이어도 네트워크 오류로 보내지 못하면 대기열에 남는다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    t.ctl.openMeetup("m1");
    // 바로 보낸 것과 엔진의 즉시 재전송이 모두 네트워크 오류가 되도록 이 테스트 안에서만 update를 계속 실패시킨다
    vi.spyOn(t.backends.firestoreBackend, "updateDoc").mockRejectedValue(Object.assign(new Error("net"), { code: "unavailable" }));
    t.net.online = true;
    const r = await t.ctl.editMeetup({ title: "다시" });
    expect(r.status).toBe("queued");
    expect(t.engine.getSnapshot().queue.map((i) => i.kind)).toEqual(["meetupUpdate"]);
    vi.restoreAllMocks();
  });

  it("온라인에서 대기열에 넣자마자 충돌이 나도 내 수정은 남고, 최신 값을 안내하며, 다시 적용하면 최신 버전 +1로 보낸다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    t.ctl.openMeetup("m1");
    t.docs.set(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ title: "남이 바꿈", version: 2, updatedBy: "u-0" })); // 알림 없이 서버만 바뀜
    // 첫 직접 전송은 네트워크 오류 → 대기열, 이어서 바로 보낸 전송은 충돌(규칙 거절 → 최신 읽기)
    vi.spyOn(t.backends.firestoreBackend, "updateDoc")
      .mockRejectedValueOnce(Object.assign(new Error("net"), { code: "unavailable" }))
      .mockRejectedValueOnce({ code: "permission-denied" });
    const r = await t.ctl.editMeetup({ title: "내가 바꿈" });
    vi.restoreAllMocks();
    expect(r.status).toBe("conflict");
    const c = t.ctl.meetupView().conflicts;
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ kind: "meetupUpdate", meetupId: "m1", patch: { title: "내가 바꿈" } });
    expect(t.ctl.getState().meetupDetail.conflict.base).toBe(MEETUP_CONFLICT_MESSAGE);
    expect(t.ctl.currentMeetup()).toMatchObject({ title: "남이 바꿈", version: 2 });
    const re = await t.ctl.reapplyMeetupChange(c[0].id);
    expect(re.status).toBe("done");
    expect(mdoc(t)).toMatchObject({ title: "내가 바꿈", version: 3 });
    expect(t.ctl.meetupView().conflicts).toEqual([]);
  });

  it("전송할 때 이미 같은 내용이 반영돼 있으면(응답 유실) 성공으로 처리한다", async () => {
    const t = await offlineWith();
    await t.ctl.editMeetup({ title: "같은 내용" });
    t.docs.set(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ title: "같은 내용", version: 2, updatedBy: ME.uid }));
    t.backends.failNext("update", { code: "permission-denied" });
    t.net.online = true;
    await t.engine.flush({ all: true });
    expect(t.engine.getSnapshot().queue).toHaveLength(0);
    expect(t.engine.getSnapshot().failed).toHaveLength(0);
  });

  it("전송 때 충돌하면 최신 내용을 보여 주고 내 수정은 남기며, 다시 적용하면 최신 버전 위에 보낸다", async () => {
    const t = await offlineWith();
    await t.ctl.editMeetup({ title: "내가 바꿈" });
    t.docs.set(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ title: "남이 바꿈", version: 2, updatedBy: "u-0" })); // 알림 없이 서버만 바뀜
    t.backends.failNext("update", { code: "permission-denied" });
    t.net.online = true;
    await t.engine.flush({ all: true });
    expect(t.engine.getSnapshot().queue).toHaveLength(0);
    const c = t.ctl.meetupView().conflicts;
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ kind: "meetupUpdate", meetupId: "m1", patch: { title: "내가 바꿈" }, latest: { title: "남이 바꿈", version: 2 } });
    expect(mdoc(t)).toMatchObject({ title: "남이 바꿈", version: 2 }); // 서버 값은 그대로
    expect(t.ctl.getState().shareNote).toBeTruthy();
  });

  it("충돌 기록: 최신 약속을 받은 뒤 다시 적용하면 최신 버전 +1로 보내고 기록이 사라진다. 버리기도 된다", async () => {
    const t = await offlineWith();
    await t.ctl.editMeetup({ title: "내가 바꿈" });
    t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ title: "남이 바꿈", version: 2, updatedBy: "u-0" }));
    await tick(); await tick();
    t.backends.failNext("update", { code: "permission-denied" });
    t.net.online = true;
    await t.engine.flush({ all: true });
    const c = t.ctl.meetupView().conflicts;
    expect(c).toHaveLength(1);
    expect(t.ctl.currentMeetup()).toMatchObject({ title: "남이 바꿈", version: 2 });
    const r = await t.ctl.reapplyMeetupChange(c[0].id);
    expect(r.status).toBe("done");
    expect(mdoc(t)).toMatchObject({ title: "내가 바꿈", version: 3 });
    expect(t.ctl.meetupView().conflicts).toEqual([]);

    // 버리기
    t.net.online = false;
    await t.ctl.editMeetup({ title: "또 바꿈" });
    t.docs.set(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ title: "남이 또", version: 4, updatedBy: "u-0" }));
    t.backends.failNext("update", { code: "permission-denied" });
    t.net.online = true;
    await t.engine.flush({ all: true });
    const c2 = t.ctl.meetupView().conflicts;
    expect(c2).toHaveLength(1);
    t.ctl.discardMeetupChange(c2[0].id);
    expect(t.ctl.meetupView().conflicts).toEqual([]);
    expect(mdoc(t).title).toBe("남이 또");
  });

  it("방을 나가면 기다리던 변경·취소는 대기열에서 사라지고 서버로 나가지 않는다", async () => {
    const t = await offlineWith();
    await t.ctl.editMeetup({ title: "바뀜" });
    expect(t.engine.getSnapshot().queue).toHaveLength(1);
    t.engine.forgetRoom(t.roomId); // 나가기(leave)·내보내짐이 부르는 같은 경로
    expect(t.engine.getSnapshot().queue).toHaveLength(0);
    t.net.online = true;
    await t.engine.flush({ all: true });
    expect(mdoc(t)).toMatchObject({ title: "독서모임", version: 1 });
  });

  it("로그아웃하면 대기열은 서버로 나가지 않는다", async () => {
    const t = await offlineWith();
    await t.ctl.editMeetup({ title: "바뀜" });
    t.backends.setUser(null); await tick();
    t.net.online = true;
    await t.engine.flush({ all: true });
    expect(mdoc(t)).toMatchObject({ title: "독서모임", version: 1 });
  });
});

describe("카드의 도착 메모 수(5.10, 11.2: notes 단발 읽기)", () => {
  const noteReads = (t) => t.backends.log.firestore.filter((x) => x[0] === "list" && /\/meetups\/[^/]+\/notes$/.test(x[1]));
  async function seeded() {
    const t = await boot();
    for (const [id, d] of [["m1", 27], ["m2", 28]]) await t.put(`rooms/${t.roomId}/meetups/${id}`, meetupDoc({ title: `약속${id}`, startAt: ts(mn(11, d, 10) * 60000), endAt: ts(mn(11, d, 11) * 60000) }));
    await t.put(`rooms/${t.roomId}/meetups/m1/notes/u-0`, { uid: "u-0", text: "늦어요", updatedAt: ts(NOW0), expiresAt: ts(NOW0 + 3600000) });
    await t.put(`rooms/${t.roomId}/meetups/m1/notes/u-me`, { uid: "u-me", text: "지난 메모", updatedAt: ts(NOW0 - 1000), expiresAt: ts(NOW0 - 1) }); // 만료: 세지 않는다
    t.backends.log.firestore.length = 0;
    await t.ctl.openRoom(t.roomId); await tick(); await tick(); // 방에 다시 들어온다
    return t;
  }

  it("상세를 열지 않아도 카드에 수가 보이고(만료 제외), notes 리스너는 없다", async () => {
    const t = await seeded();
    expect(t.ctl.getState().noteCounts).toEqual({ m1: 1, m2: 0 });
    expect(t.backends.watchPaths().some((p) => p.endsWith("/notes"))).toBe(false);
    expect(t.ctl.getState().meetupDetail).toBe(null);
    expect(noteReads(t)).toHaveLength(2);
  });

  it("읽기는 방 진입·새로고침 때만: 재렌더·리스너 갱신·같은 방 상태 변화에는 다시 읽지 않는다", async () => {
    const t = await seeded();
    expect(noteReads(t)).toHaveLength(2);
    t.ctl.getState(); t.ctl.meetupView(); t.ctl.meetupView();
    await t.put(`rooms/${t.roomId}/meetups/m3`, meetupDoc({ title: "약속m3", startAt: ts(mn(11, 29, 10) * 60000), endAt: ts(mn(11, 29, 11) * 60000) })); // 리스너 갱신
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ title: "바뀜", version: 2, startAt: ts(mn(11, 27, 10) * 60000), endAt: ts(mn(11, 27, 11) * 60000) }));
    t.ctl.setFreeView("list"); t.ctl.reconnect(); await tick(); await tick();
    expect(noteReads(t)).toHaveLength(2);
    expect(t.ctl.getState().noteCounts.m3).toBeUndefined(); // 새 약속은 새로고침 전까지 수가 없다
    await t.ctl.refreshRoom();
    expect(noteReads(t)).toHaveLength(5); // 보이는 약속 3개를 한 번씩 더
    expect(t.ctl.getState().noteCounts).toEqual({ m1: 1, m2: 0, m3: 0 });
  });

  it("다가오는 약속 더 보기: 펼칠 때 나머지 카드만 한 번 읽고, 접었다 펼쳐도 다시 읽지 않으며, 리스너는 늘지 않는다", async () => {
    const t = await boot();
    for (let i = 1; i <= 5; i++) await t.put(`rooms/${t.roomId}/meetups/m${i}`, meetupDoc({ title: `약속m${i}`, startAt: ts(mn(11, 26 + i, 10) * 60000), endAt: ts(mn(11, 26 + i, 11) * 60000) }));
    t.backends.log.firestore.length = 0;
    await t.ctl.openRoom(t.roomId); await tick(); await tick();
    expect(noteReads(t)).toHaveLength(3);
    const watches = t.backends.watchCount();
    await t.ctl.expandUpcoming();
    expect(noteReads(t)).toHaveLength(5);
    expect(Object.keys(t.ctl.getState().noteCounts).sort()).toEqual(["m1", "m2", "m3", "m4", "m5"]);
    await t.ctl.expandUpcoming(); // 접었다 다시 펼침
    expect(noteReads(t)).toHaveLength(5);
    expect(t.backends.watchCount()).toBe(watches);
    expect(t.backends.watchPaths().some((p) => p.endsWith("/notes"))).toBe(false);
  });

  it("새로고침: 더 보기로 펼친 카드도 단발로 다시 읽고(리스너 아님), 접으면 앞쪽 카드만 읽는다", async () => {
    const t = await boot();
    for (let i = 1; i <= 5; i++) await t.put(`rooms/${t.roomId}/meetups/m${i}`, meetupDoc({ title: `약속m${i}`, startAt: ts(mn(11, 26 + i, 10) * 60000), endAt: ts(mn(11, 26 + i, 11) * 60000) }));
    await t.ctl.openRoom(t.roomId); await tick(); await tick();
    await t.ctl.expandUpcoming();
    t.backends.log.firestore.length = 0;
    const watches = t.backends.watchCount();
    await t.ctl.refreshRoom();
    expect(noteReads(t)).toHaveLength(5);
    expect(t.backends.watchCount()).toBe(watches);
    t.ctl.collapseUpcoming();
    t.backends.log.firestore.length = 0;
    await t.ctl.refreshRoom();
    expect(noteReads(t)).toHaveLength(3);
  });

  it("펼칠 때 읽기가 실패한 카드는 읽음으로 기록하지 않아, 다시 펼치면 재시도한다", async () => {
    const t = await boot();
    for (let i = 1; i <= 5; i++) await t.put(`rooms/${t.roomId}/meetups/m${i}`, meetupDoc({ title: `약속m${i}`, startAt: ts(mn(11, 26 + i, 10) * 60000), endAt: ts(mn(11, 26 + i, 11) * 60000) }));
    await t.ctl.openRoom(t.roomId); await tick(); await tick();
    const real = t.server.firestore.listNotes;
    t.server.firestore.listNotes = async (roomId, id) => { if (id === "m5") throw new Error("net"); return real(roomId, id); };
    await t.ctl.expandUpcoming();
    t.server.firestore.listNotes = real;
    expect(t.ctl.getState().noteCounts.m4).toBe(0);
    expect(t.ctl.getState().noteCounts.m5).toBeUndefined();
    t.backends.log.firestore.length = 0;
    await t.ctl.expandUpcoming(); // 접었다 다시 펼침: m5만 다시 읽는다
    expect(noteReads(t)).toHaveLength(1);
    expect(t.ctl.getState().noteCounts.m5).toBe(0);
  });

  it("단발 읽기 뒤에도 목록·로그아웃에서는 리스너 0, 방 상태(메모 수)도 비워진다(배경 전환은 roomsListeners.test.js)", async () => {
    for (const leave of [(t) => t.ctl.back(), (t) => t.backends.setUser(null)]) {
      const t = await seeded();
      expect(t.backends.watchCount()).toBe(5);
      leave(t); await tick();
      expect(t.backends.watchCount()).toBe(0); expect(t.server.firestore.activeListeners()).toBe(0);
      expect(t.ctl.getState().noteCounts).toEqual({});
    }
  });
});

describe("도착 메모(4.14, NOTE-1·2)", () => {
  it("메모 문서에는 uid·text·etaText·updatedAt·expiresAt뿐이고 위치·이름이 없다. expiresAt = 약속 끝 + 12시간", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    t.ctl.openMeetup("m1");
    expect((await t.ctl.saveNote({ text: "곧 도착", etaText: "10:10" })).status).toBe("done");
    const note = t.docs.get(`rooms/${t.roomId}/meetups/m1/notes/u-me`);
    expect(Object.keys(note).every((k) => NOTE_KEYS.includes(k))).toBe(true);
    expect(note.expiresAt.toMillis()).toBe(mn(11, 27, 11) * 60000 + 12 * 3600000);
    expect(JSON.stringify(note)).not.toMatch(/lat|lng|address|displayName/);
    expect(t.ctl.getState().notes.map((n) => n.text)).toEqual(["곧 도착"]);
  });

  it("취소된 약속에는 메모를 쓸 수 없다(서버를 부르지 않는다)", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ status: "cancelled", version: 2, cancelledAt: ts(NOW0) }));
    t.ctl.openMeetup("m1");
    const r = await t.ctl.saveNote({ text: "곧 도착" });
    expect(r.status).toBe("invalid");
    expect(t.docs.has(`rooms/${t.roomId}/meetups/m1/notes/u-me`)).toBe(false);
    expect(t.ctl.getState().error.message).toMatch(/취소/);
  });

  it("본인 메모와 방장이 남의 메모를 지울 수 있고, 일반 멤버는 남의 메모를 지우지 못한다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    await t.put(`rooms/${t.roomId}/meetups/m1/notes/u-0`, { uid: "u-0", text: "늦어요", updatedAt: ts(NOW0), expiresAt: ts(NOW0 + 86400000) });
    t.ctl.openMeetup("m1");
    expect((await t.ctl.deleteNote("u-0")).status).toBe("done"); // 방장
    expect(t.docs.has(`rooms/${t.roomId}/meetups/m1/notes/u-0`)).toBe(false);
    await t.put(`rooms/${t.roomId}/meetups/m1/notes/u-0`, { uid: "u-0", text: "늦어요", updatedAt: ts(NOW0), expiresAt: ts(NOW0 + 86400000) });
    await t.put(`rooms/${t.roomId}`, { ...t.docs.get(`rooms/${t.roomId}`), ownerUid: "u-0" }); // 이제 나는 일반 멤버
    expect((await t.ctl.deleteNote("u-0")).status).toBe("forbidden");
    expect(t.docs.has(`rooms/${t.roomId}/meetups/m1/notes/u-0`)).toBe(true);
  });

  it("expiresAt이 지난 메모는 목록에 보이지 않는다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    t.ctl.openMeetup("m1");
    await t.put(`rooms/${t.roomId}/meetups/m1/notes/u-0`, { uid: "u-0", text: "지난 메모", updatedAt: ts(NOW0 - 1000), expiresAt: ts(NOW0 - 1) });
    await t.put(`rooms/${t.roomId}/meetups/m1/notes/u-me`, { uid: "u-me", text: "새 메모", updatedAt: ts(NOW0), expiresAt: ts(NOW0 + 3600000) });
    expect(t.ctl.getState().notes).toHaveLength(2);
    expect(t.ctl.visibleNotes().map((n) => n.text)).toEqual(["새 메모"]);
  });
});

describe("지난 약속·끝난 약속", () => {
  it("끝난 약속은 쿼리를 다시 붙이지 않고 '지난 약속'으로 옮기고, 지난 약속 보기는 단발 읽기다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ startAt: ts(NOW0 + 3600000), endAt: ts(NOW0 + 7200000) }));
    await t.put(`rooms/${t.roomId}/meetups/m0`, meetupDoc({ title: "옛 약속", startAt: ts(NOW0 - 7200000), endAt: ts(NOW0 - 3600000) }));
    expect(t.ctl.meetupView().upcoming.map((m) => m.meetupId)).toEqual(["m1"]);
    const watchBefore = t.backends.watchCount();
    expect((await t.ctl.loadPastMeetups()).status).toBe("done");
    expect(t.ctl.meetupView().past.map((m) => m.meetupId)).toEqual(["m0"]);
    expect(t.backends.watchCount()).toBe(watchBefore);
  });
});

describe("공개 제목이 빈 시간 격자에 반영된다(7.8)", () => {
  it("블록 안에 든 제목만 멤버 줄에 붙고, 블록 밖 항목·freeBusy 없는 멤버의 제목은 버린다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/titles/u-0`, { uid: "u-0", generation: 1, items: [{ s: mn(11, 26, 9), e: mn(11, 26, 10), title: "치과" }, { s: mn(11, 26, 16), e: mn(11, 26, 17), title: "블록 밖" }] });
    await t.put(`rooms/${t.roomId}/titles/u-9`, { uid: "u-9", generation: 1, items: [{ s: mn(11, 26, 9), e: mn(11, 26, 10), title: "남의 제목" }] });
    const grid = t.ctl.freeView().grid;
    const thu = grid.days.find((d) => d.dayKey === "2026-11-26");
    const row = thu.rows.find((r) => r.uid === "u-0");
    expect(row.titles.map((x) => x.title)).toEqual(["치과"]);
    expect(JSON.stringify(grid)).not.toContain("블록 밖");
    expect(JSON.stringify(grid)).not.toContain("남의 제목");
  });
});
