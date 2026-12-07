import { beforeAll, describe, expect, it } from "vitest";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { handleCloseRoom, handleLeaveRoom, handleRemoveMember } from "../src/roomAdmin";
import { handleCreateInvite, handleCreateRoom, handleJoinRoom, type CallContext, type RoomDeps } from "../src/rooms";
import { handleMemberWritten, isSharingOn, sharingStateChanged, targetSharingCount } from "../src/sharingCount";

/**
 * PRD_v3 8.3 트리거 onMemberWritten(rooms.sharingCount). 에뮬레이터용(FIRESTORE_EMULATOR_HOST).
 * 트리거 런타임은 띄우지 않고, index.ts가 연결하는 핸들러(handleMemberWritten)에 전·후 데이터를 넘겨 이벤트를 흉내 낸다.
 * 모든 검사는 "방 문서의 sharingCount == 지금 실제로 공유 중(sharing.state == on)인 멤버 수"다.
 */
let db: FirebaseFirestore.Firestore;
let n = 0;
const uniq = () => `${Date.now().toString(36)}${(n++).toString(36)}`;
const deps = (): RoomDeps => ({ db });
const ctx = (uid: string): CallContext => ({ uid, app: { appId: "test-app" }, ip: null });
const reqId = () => `req-${uniq()}-abcdefgh`;
const memberPath = (roomId: string, uid: string) => `rooms/${roomId}/members/${uid}`;

const mkUser = async (name: string) => {
  const uid = `u-${uniq()}`;
  await db.doc(`users/${uid}`).set({ displayName: name, createdAt: new Date(), schemaRev: 3 });
  return uid;
};
const dataOf = async (path: string) => (await db.doc(path).get()).data();
const roomCount = async (roomId: string) => (await dataOf(`rooms/${roomId}`))!.sharingCount as number;
const actualSharing = async (roomId: string) => (await db.collection(`rooms/${roomId}/members`).where("sharing.state", "==", "on").count().get()).data().count;
const expectInSync = async (roomId: string, expected?: number) => {
  const actual = await actualSharing(roomId);
  if (expected !== undefined) expect(actual).toBe(expected);
  expect(await roomCount(roomId)).toBe(actual);
};

/** 멤버 문서를 바꾸고(클라이언트 쓰기와 같은 모양) 같은 전·후 데이터로 트리거 핸들러를 부른다. */
async function setSharing(roomId: string, uid: string, state: "on" | "off") {
  const ref = db.doc(memberPath(roomId, uid));
  const before = (await ref.get()).data();
  const gen = (before!.sharing.generation as number) + 1;
  await ref.update({ sharing: { state, visibility: before!.sharing.visibility, generation: gen, publishedAt: state === "on" ? new Date() : null } });
  return handleMemberWritten(db, roomId, before, (await ref.get()).data());
}
/** 함수(나가기·내보내기)로 멤버 문서가 지워진 뒤 트리거를 부른다. before는 함수 호출 전에 읽어 둔 값. */
const fireDeleted = (roomId: string, before: Record<string, unknown> | undefined) => handleMemberWritten(db, roomId, before, undefined);

async function mkRoom(memberCount: number) {
  const owner = await mkUser("방장");
  const { roomId } = await handleCreateRoom(deps(), ctx(owner), { requestId: reqId(), name: "독서모임" });
  const inv = await handleCreateInvite(deps(), ctx(owner), { roomId });
  const members: string[] = [];
  for (let i = 0; i < memberCount; i++) {
    const u = await mkUser(`멤버${i}`);
    await handleJoinRoom(deps(), ctx(u), { requestId: reqId(), code: inv.code });
    members.push(u);
  }
  return { owner, members, roomId };
}

beforeAll(() => { if (!getApps().length) initializeApp({ projectId: "demo-ilmoa" }); db = getFirestore(); });

describe("순수 판정", () => {
  it("공유 중 여부·변화·목표값", () => {
    expect(isSharingOn({ sharing: { state: "on" } })).toBe(true);
    expect(isSharingOn({ sharing: { state: "off" } })).toBe(false);
    expect(isSharingOn(undefined)).toBe(false);
    expect(isSharingOn({ displayName: "옛 문서" })).toBe(false);
    const off = { sharing: { state: "off", generation: 0 } };
    const on1 = { sharing: { state: "on", generation: 1 } };
    const on2 = { sharing: { state: "on", generation: 2 } };
    expect(sharingStateChanged(off, on1)).toBe(true); // 시작
    expect(sharingStateChanged(on1, off)).toBe(true); // 중지
    expect(sharingStateChanged(on1, on2)).toBe(false); // 갱신(세대만 오름): 방 문서를 쓰지 않는다
    expect(sharingStateChanged(off, { ...off, role: "owner" })).toBe(false);
    expect(sharingStateChanged(undefined, off)).toBe(false); // 참여(off로 생성)
    expect(sharingStateChanged(off, undefined)).toBe(false); // 공유 안 하던 멤버가 나감
    expect(sharingStateChanged(on1, undefined)).toBe(true); // 공유 중이던 멤버가 나감
    expect(targetSharingCount("active", 3)).toBe(3);
    expect(targetSharingCount("closed", 3)).toBe(0);
  });
});

describe("sharingCount 트리거 핸들러(에뮬레이터)", () => {
  it("공유 시작·중지·재시작 뒤 sharingCount가 실제 공유 중 멤버 수와 같다", async () => {
    const { owner, members, roomId } = await mkRoom(2);
    await expectInSync(roomId, 0);
    expect(await setSharing(roomId, members[0], "on")).toMatchObject({ skipped: false, written: true, sharingCount: 1 });
    await expectInSync(roomId, 1);
    await setSharing(roomId, owner, "on");
    await expectInSync(roomId, 2);
    await setSharing(roomId, members[0], "off"); // 중지
    await expectInSync(roomId, 1);
    await setSharing(roomId, members[0], "on"); // 재시작
    await expectInSync(roomId, 2);
    await setSharing(roomId, members[1], "on");
    await expectInSync(roomId, 3);
    await setSharing(roomId, owner, "off");
    await setSharing(roomId, members[1], "off");
    await setSharing(roomId, members[0], "off");
    await expectInSync(roomId, 0);
  });

  it("공유 갱신(on→on, 세대만 오름)·참여·공유 안 하던 멤버의 나가기에는 방 문서를 읽지도 쓰지도 않는다", async () => {
    const { members, roomId } = await mkRoom(2);
    await setSharing(roomId, members[0], "on");
    const before = await dataOf(memberPath(roomId, members[0]));
    await db.doc(memberPath(roomId, members[0])).update({ "sharing.generation": 5 });
    const after = await dataOf(memberPath(roomId, members[0]));
    expect(await handleMemberWritten(db, roomId, before, after)).toEqual({ written: false, sharingCount: null, skipped: true });
    const offBefore = await dataOf(memberPath(roomId, members[1]));
    expect((await handleLeaveRoom(deps(), ctx(members[1]), { roomId })).left).toBe(true);
    expect((await fireDeleted(roomId, offBefore)).skipped).toBe(true);
    await expectInSync(roomId, 1);
  });

  it("같은 이벤트가 두 번 와도, 오래된 이벤트가 늦게 와도 값은 실제 수와 같다(이중 감소 없음)", async () => {
    const { owner, members, roomId } = await mkRoom(2);
    await setSharing(roomId, owner, "on");
    await setSharing(roomId, members[0], "on");
    const before = await dataOf(memberPath(roomId, members[0]));
    const mine = await dataOf(memberPath(roomId, members[1]));
    expect(mine!.sharing.state).toBe("off");
    await handleLeaveRoom(deps(), ctx(members[0]), { roomId });
    await fireDeleted(roomId, before);
    await expectInSync(roomId, 1);
    expect(await fireDeleted(roomId, before)).toMatchObject({ written: false, sharingCount: 1 }); // 재전달
    await expectInSync(roomId, 1);
    // 이미 지난 "시작" 이벤트가 늦게 도착해도 현재 상태를 센다
    await handleMemberWritten(db, roomId, mine, { sharing: { state: "on" } });
    await expectInSync(roomId, 1);
  });

  it("공유 중인 멤버가 나가면(함수는 줄이지 않고 트리거가 줄인다) 한 번만 줄어든다", async () => {
    const { owner, members, roomId } = await mkRoom(2);
    for (const u of [owner, ...members]) await setSharing(roomId, u, "on");
    await expectInSync(roomId, 3);
    const before = await dataOf(memberPath(roomId, members[0]));
    await handleLeaveRoom(deps(), ctx(members[0]), { roomId });
    expect(await roomCount(roomId)).toBe(3); // 함수가 직접 줄이지 않는다
    await fireDeleted(roomId, before);
    await expectInSync(roomId, 2);
  });

  it("방장이 공유 중인 멤버를 내보내면 sharingCount가 그 수만큼만 줄어든다", async () => {
    const { owner, members, roomId } = await mkRoom(2);
    for (const u of [owner, ...members]) await setSharing(roomId, u, "on");
    const before = await dataOf(memberPath(roomId, members[1]));
    await handleRemoveMember(deps(), ctx(owner), { roomId, uid: members[1] });
    await fireDeleted(roomId, before);
    await expectInSync(roomId, 2);
    // 공유 안 하던 멤버를 내보내면 그대로
    await setSharing(roomId, members[0], "off");
    const off = await dataOf(memberPath(roomId, members[0]));
    await handleRemoveMember(deps(), ctx(owner), { roomId, uid: members[0] });
    await fireDeleted(roomId, off);
    await expectInSync(roomId, 1);
  });

  it("방 닫기: 0이 되고, 닫힌 뒤 공유 중이던 멤버가 나가거나 늦은 이벤트가 와도 음수·되살아남 없이 0", async () => {
    const { owner, members, roomId } = await mkRoom(2);
    for (const u of [owner, ...members]) await setSharing(roomId, u, "on");
    await handleCloseRoom(deps(), ctx(owner), { roomId, confirmName: "독서모임" });
    expect(await roomCount(roomId)).toBe(0);
    // 멤버 문서의 sharing.state는 보관 기간 동안 on으로 남는다. 닫힌 방에서는 그래도 0.
    expect(await actualSharing(roomId)).toBe(3);
    const before = await dataOf(memberPath(roomId, members[0]));
    await handleLeaveRoom(deps(), ctx(members[0]), { roomId });
    await fireDeleted(roomId, before);
    expect(await roomCount(roomId)).toBe(0);
    await handleMemberWritten(db, roomId, { sharing: { state: "off" } }, { sharing: { state: "on" } });
    expect(await roomCount(roomId)).toBe(0);
  });

  it("마지막 멤버(방장)가 공유 중에 나가 방이 닫히면 0", async () => {
    const { owner, roomId } = await mkRoom(0);
    await setSharing(roomId, owner, "on");
    const before = await dataOf(memberPath(roomId, owner));
    await handleLeaveRoom(deps(), ctx(owner), { roomId });
    await fireDeleted(roomId, before);
    expect((await dataOf(`rooms/${roomId}`))).toMatchObject({ status: "closed", memberCount: 0, sharingCount: 0 });
  });

  it("공유 중 나갔다가 다시 참여해 공유를 시작하면 sharingCount가 실제 공유 중 멤버 수와 같다", async () => {
    const { owner, members, roomId } = await mkRoom(2);
    const inv = await handleCreateInvite(deps(), ctx(owner), { roomId });
    await setSharing(roomId, owner, "on");
    await setSharing(roomId, members[0], "on");
    await expectInSync(roomId, 2);
    const before = await dataOf(memberPath(roomId, members[0]));
    await handleLeaveRoom(deps(), ctx(members[0]), { roomId });
    await fireDeleted(roomId, before);
    await expectInSync(roomId, 1);
    // 다시 참여: off로 새로 만들어지므로 수는 그대로, 이전 공유 상태는 이어지지 않는다
    await handleJoinRoom(deps(), ctx(members[0]), { requestId: reqId(), code: inv.code });
    const rejoined = await dataOf(memberPath(roomId, members[0]));
    expect(rejoined!.sharing.state).toBe("off");
    expect((await handleMemberWritten(db, roomId, undefined, rejoined)).skipped).toBe(true);
    await expectInSync(roomId, 1);
    await setSharing(roomId, members[0], "on");
    await expectInSync(roomId, 2);
    await setSharing(roomId, members[1], "on");
    await expectInSync(roomId, 3);
  });

  it("없는 방의 이벤트는 방 문서를 만들지 않는다", async () => {
    const roomId = `ghost-${uniq()}`;
    expect(await handleMemberWritten(db, roomId, { sharing: { state: "on" } }, undefined)).toMatchObject({ written: false, sharingCount: null });
    expect((await db.doc(`rooms/${roomId}`).get()).exists).toBe(false);
  });

  it("동시에 여러 멤버가 공유를 시작해도 마지막 값이 실제 수와 같다", async () => {
    const { owner, members, roomId } = await mkRoom(4);
    const all = [owner, ...members];
    const events = [];
    for (const u of all) {
      const ref = db.doc(memberPath(roomId, u));
      const before = (await ref.get()).data()!;
      await ref.update({ sharing: { state: "on", visibility: "busy", generation: 1, publishedAt: new Date() } });
      events.push({ before, after: (await ref.get()).data() });
    }
    await Promise.all(events.map((e) => handleMemberWritten(db, roomId, e.before, e.after)));
    await expectInSync(roomId, 5);
  });
});
