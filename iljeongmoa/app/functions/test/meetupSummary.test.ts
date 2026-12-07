import { beforeAll, describe, expect, it } from "vitest";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { handleCreateRoom, type CallContext, type RoomDeps } from "../src/rooms";
import { endAtChanged, handleMeetupWritten, isUpcomingConfirmed, pickNextMeetup, syncMeetupSummary } from "../src/meetupSummary";

/**
 * PRD_v3 8.3 트리거 onMeetupWritten(rooms.upcomingMeetupCount·nextMeetup, notes.expiresAt). 에뮬레이터용(FIRESTORE_EMULATOR_HOST).
 * 트리거 런타임은 띄우지 않고, index.ts가 연결하는 핸들러에 전·후 데이터와 고정한 now를 넘겨 이벤트를 흉내 낸다.
 */
let db: FirebaseFirestore.Firestore;
let n = 0;
const uniq = () => `${Date.now().toString(36)}${(n++).toString(36)}`;
const deps = (): RoomDeps => ({ db });
const ctx = (uid: string): CallContext => ({ uid, app: { appId: "test-app" }, ip: null });
const T = (ms: number) => Timestamp.fromMillis(ms);
const H = 3600e3;
const DAY = 24 * H;
const NOW = Date.UTC(2026, 11, 1, 0, 0);
const now = () => T(NOW);

const mkRoom = async () => {
  const owner = `u-${uniq()}`;
  await db.doc(`users/${owner}`).set({ displayName: "방장", createdAt: new Date(), schemaRev: 3 });
  const { roomId } = await handleCreateRoom(deps(), ctx(owner), { requestId: `req-${uniq()}-abcdefgh`, name: "독서모임" });
  return { owner, roomId };
};
const mpath = (roomId: string, id: string) => `rooms/${roomId}/meetups/${id}`;
const meetup = (over: Record<string, unknown> = {}) => {
  const startAt = (over.startAt as Timestamp) ?? T(NOW + 2 * DAY);
  const endAt = (over.endAt as Timestamp) ?? T(startAt.toMillis() + 2 * H);
  return { title: "모임", status: "confirmed", version: 1, createdBy: "x", updatedBy: "x", createdAt: T(NOW), updatedAt: T(NOW), cancelledAt: null, targetUids: [], basis: { sharedCount: 0, memberCount: 1 }, ...over, startAt, endAt, expiresAt: T(endAt.toMillis() + 90 * DAY) };
};
const putMeetup = async (roomId: string, id: string, over: Record<string, unknown> = {}) => { const m = meetup(over); await db.doc(mpath(roomId, id)).set(m); return m; };
const room = async (roomId: string) => (await db.doc(`rooms/${roomId}`).get());
const fire = (roomId: string, id: string, before: Record<string, unknown> | undefined, after: Record<string, unknown> | undefined) => handleMeetupWritten(db, roomId, id, before, after, now());

beforeAll(() => { if (!getApps().length) initializeApp({ projectId: "demo-ilmoa" }); db = getFirestore(); });

describe("순수 함수", () => {
  it("isUpcomingConfirmed: 확정이고 endAt >= now", () => {
    expect(isUpcomingConfirmed({ status: "confirmed", endAt: T(NOW + 1) }, now())).toBe(true);
    expect(isUpcomingConfirmed({ status: "confirmed", endAt: T(NOW) }, now())).toBe(true); // 경계 포함
    expect(isUpcomingConfirmed({ status: "confirmed", endAt: T(NOW - 1) }, now())).toBe(false);
    expect(isUpcomingConfirmed({ status: "cancelled", endAt: T(NOW + 1) }, now())).toBe(false);
    expect(isUpcomingConfirmed({ status: "confirmed" }, now())).toBe(false);
    expect(isUpcomingConfirmed(undefined, now())).toBe(false);
  });
  it("pickNextMeetup: 가장 이른 시작, 같으면 meetupId 순, 없으면 null", () => {
    expect(pickNextMeetup([])).toBeNull();
    const a = { meetupId: "b", title: "B", startAt: T(200) };
    const b = { meetupId: "a", title: "A", startAt: T(300) };
    const c = { meetupId: "c", title: "C", startAt: T(200) };
    expect(pickNextMeetup([b, a, c])).toEqual({ meetupId: "b", title: "B", startAt: T(200) });
    expect(pickNextMeetup([c, a])?.meetupId).toBe("b");
    expect(pickNextMeetup([{ meetupId: "z", title: 1, startAt: T(1) }, { meetupId: "y", title: "Y", startAt: "x" }])).toBeNull(); // 모양이 다른 문서는 버린다
  });
  it("endAtChanged: 둘 다 있고 endAt이 다를 때만", () => {
    expect(endAtChanged({ endAt: T(1) }, { endAt: T(2) })).toBe(true);
    expect(endAtChanged({ endAt: T(1), title: "a" }, { endAt: T(1), title: "b" })).toBe(false);
    expect(endAtChanged(undefined, { endAt: T(2) })).toBe(false); // 생성
    expect(endAtChanged({ endAt: T(1) }, undefined)).toBe(false); // 삭제
  });
});

describe("onMeetupWritten 핸들러(에뮬레이터)", () => {
  it("확정 2 + 취소 1 + 끝난 1 → count 2, nextMeetup은 가장 이른 확정 약속", async () => {
    const { roomId } = await mkRoom();
    expect((await room(roomId)).data()).toMatchObject({ upcomingMeetupCount: 0, nextMeetup: null });
    await putMeetup(roomId, "late", { title: "늦은", startAt: T(NOW + 5 * DAY) });
    await putMeetup(roomId, "early", { title: "이른", startAt: T(NOW + 1 * DAY) });
    await putMeetup(roomId, "cancelled", { title: "취소", status: "cancelled", cancelledAt: T(NOW), startAt: T(NOW + 0.5 * DAY) });
    await putMeetup(roomId, "past", { title: "끝남", startAt: T(NOW - 3 * DAY) });
    const r = await fire(roomId, "early", undefined, meetup());
    expect(r.summary).toMatchObject({ written: true, upcomingMeetupCount: 2 });
    const d = (await room(roomId)).data()!;
    expect(d.upcomingMeetupCount).toBe(2);
    expect(d.nextMeetup).toEqual({ meetupId: "early", title: "이른", startAt: T(NOW + 1 * DAY) });
    expect(Object.keys(d.nextMeetup).sort()).toEqual(["meetupId", "startAt", "title"]);
  });

  it("취소하면 count가 줄고 nextMeetup이 바뀐다", async () => {
    const { roomId } = await mkRoom();
    await putMeetup(roomId, "a", { title: "A", startAt: T(NOW + 1 * DAY) });
    const b = await putMeetup(roomId, "b", { title: "B", startAt: T(NOW + 2 * DAY) });
    await fire(roomId, "a", undefined, b);
    expect((await room(roomId)).data()).toMatchObject({ upcomingMeetupCount: 2, nextMeetup: { meetupId: "a" } });
    const before = (await db.doc(mpath(roomId, "a")).get()).data()!;
    await db.doc(mpath(roomId, "a")).update({ status: "cancelled", cancelledAt: T(NOW), version: 2 });
    await fire(roomId, "a", before, (await db.doc(mpath(roomId, "a")).get()).data());
    expect((await room(roomId)).data()).toMatchObject({ upcomingMeetupCount: 1, nextMeetup: { meetupId: "b", title: "B" } });
    await db.doc(mpath(roomId, "b")).update({ status: "cancelled", cancelledAt: T(NOW), version: 2 });
    await fire(roomId, "b", undefined, undefined);
    expect((await room(roomId)).data()).toMatchObject({ upcomingMeetupCount: 0, nextMeetup: null });
  });

  it("같은 이벤트를 두 번 처리해도 값이 같다(멱등)", async () => {
    const { roomId } = await mkRoom();
    await putMeetup(roomId, "a", { title: "A" });
    const first = await fire(roomId, "a", undefined, meetup());
    const snap1 = (await room(roomId)).data();
    const second = await fire(roomId, "a", undefined, meetup());
    expect(first.summary.written).toBe(true);
    expect(second.summary.written).toBe(false);
    expect((await room(roomId)).data()).toEqual(snap1);
    expect(snap1).toMatchObject({ upcomingMeetupCount: 1 });
  });

  it("값이 같으면 방 문서를 쓰지 않는다(updateTime 그대로)", async () => {
    const { roomId } = await mkRoom();
    await putMeetup(roomId, "a");
    await fire(roomId, "a", undefined, meetup());
    const t1 = (await room(roomId)).updateTime!.toMillis();
    const updatedAt1 = (await room(roomId)).data()!.updatedAt; // 방 만들기가 남긴 값(트리거가 만든 값이 아님)
    await new Promise((r) => setTimeout(r, 15));
    await putMeetup(roomId, "a", { description: "설명만 바뀜" });
    expect((await fire(roomId, "a", meetup(), meetup())).summary.written).toBe(false);
    expect((await room(roomId)).updateTime!.toMillis()).toBe(t1);
    expect((await room(roomId)).data()!.updatedAt).toEqual(updatedAt1); // 트리거는 updatedAt을 바꾸지 않는다
  });

  it("endAt이 바뀌면 메모 2건의 expiresAt이 새 endAt + 12h", async () => {
    const { roomId } = await mkRoom();
    const before = await putMeetup(roomId, "a", { startAt: T(NOW + DAY) });
    const oldExp = T((before.endAt as Timestamp).toMillis() + 12 * H);
    for (const u of ["n1", "n2"]) await db.doc(`${mpath(roomId, "a")}/notes/${u}`).set({ uid: u, text: "곧 가요", updatedAt: T(NOW), expiresAt: oldExp });
    const newEnd = T((before.endAt as Timestamp).toMillis() + 3 * H);
    await db.doc(mpath(roomId, "a")).update({ endAt: newEnd, expiresAt: T(newEnd.toMillis() + 90 * DAY), version: 2 });
    const after = (await db.doc(mpath(roomId, "a")).get()).data()!;
    const r = await fire(roomId, "a", before, after);
    expect(r.notesRewritten).toBe(2);
    for (const u of ["n1", "n2"]) {
      const note = (await db.doc(`${mpath(roomId, "a")}/notes/${u}`).get()).data()!;
      expect((note.expiresAt as Timestamp).toMillis()).toBe(newEnd.toMillis() + 12 * H);
      expect(note.text).toBe("곧 가요"); // 다른 필드는 그대로
    }
    // 같은 이벤트를 다시 처리하면 쓰지 않는다
    expect((await fire(roomId, "a", before, after)).notesRewritten).toBe(0);
  });

  it("endAt이 그대로인 변경(제목만)은 메모를 건드리지 않는다", async () => {
    const { roomId } = await mkRoom();
    const before = await putMeetup(roomId, "a");
    const stale = T(1234); // 일부러 어긋난 값: 건드리면 바뀐다
    await db.doc(`${mpath(roomId, "a")}/notes/n1`).set({ uid: "n1", text: "메모", updatedAt: T(NOW), expiresAt: stale });
    await db.doc(mpath(roomId, "a")).update({ title: "제목 변경", version: 2 });
    const r = await fire(roomId, "a", before, (await db.doc(mpath(roomId, "a")).get()).data());
    expect(r.notesRewritten).toBe(0);
    expect(((await db.doc(`${mpath(roomId, "a")}/notes/n1`).get()).data()!.expiresAt as Timestamp).toMillis()).toBe(1234);
  });

  it("방이 없으면 아무것도 하지 않는다", async () => {
    const roomId = `ghost-${uniq()}`;
    await db.doc(mpath(roomId, "a")).set(meetup());
    expect(await syncMeetupSummary(db, roomId, now())).toEqual({ written: false, upcomingMeetupCount: null, nextMeetup: null });
    expect((await db.doc(`rooms/${roomId}`).get()).exists).toBe(false);
  });

  it("다가오는 확정 약속이 50개면 upcomingMeetupCount가 50(규칙 T-70의 입력값)", async () => {
    const { roomId } = await mkRoom();
    const batch = db.batch();
    for (let i = 0; i < 50; i++) batch.set(db.doc(mpath(roomId, `m${i}`)), meetup({ startAt: T(NOW + (i + 1) * H) }));
    await batch.commit();
    await fire(roomId, "m0", undefined, meetup());
    expect((await room(roomId)).data()).toMatchObject({ upcomingMeetupCount: 50, nextMeetup: { meetupId: "m0" } });
  });
});
