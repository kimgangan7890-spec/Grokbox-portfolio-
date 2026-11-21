import { beforeAll, describe, expect, it } from "vitest";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { ServerError, SERVER_ERROR_STATUS } from "../src/errors";
import { hashInviteCode } from "../src/invite";
import { handleCloseRoom, handleLeaveRoom, handleListInvites, handleRemoveMember, handleRenameRoom, handleRevokeInvite, handleTransferOwnership } from "../src/roomAdmin";
import { handleCreateInvite, handleCreateRoom, handleJoinRoom, type CallContext, type RoomDeps } from "../src/rooms";

/** 에뮬레이터용(FIRESTORE_EMULATOR_HOST). ROOM-4·5·6 수용 기준, 권한 없는 호출, 나가기·참여 동시성. */
let db: FirebaseFirestore.Firestore;
let n = 0;
const uniq = () => `${Date.now().toString(36)}${(n++).toString(36)}`;
const deps = (extra: Partial<RoomDeps> = {}): RoomDeps => ({ db, ...extra });
const ctx = (uid: string): CallContext => ({ uid, app: { appId: "test-app" }, ip: null });
const reqId = () => `req-${uniq()}-abcdefgh`;

const mkUser = async (name = "수연") => {
  const uid = `u-${uniq()}`;
  await db.doc(`users/${uid}`).set({ displayName: name, createdAt: new Date(), schemaRev: 3 });
  return uid;
};
const fail = async (p: Promise<unknown>): Promise<ServerError> => {
  try { await p; } catch (e) { if (e instanceof ServerError) return e; throw e; }
  throw new Error("실패해야 하는 호출이 성공했다");
};
const get = async (path: string) => (await db.doc(path).get()).data();
const exists = async (path: string) => (await db.doc(path).get()).exists;

/** 방장 + 멤버 n명이 있는 방. 멤버마다 freeBusy·titles·약속 메모를 만들어 두고 sharing을 켠다(공유 중인 멤버 문서). */
async function mkRoomWith(memberCount: number, opts: { sharing?: boolean } = {}) {
  const owner = await mkUser("방장");
  const { roomId } = await handleCreateRoom(deps(), ctx(owner), { requestId: reqId(), name: "독서모임" });
  const inv = await handleCreateInvite(deps(), ctx(owner), { roomId });
  const members: string[] = [];
  for (let i = 0; i < memberCount; i++) {
    const u = await mkUser(`멤버${i}`);
    await handleJoinRoom(deps(), ctx(u), { requestId: reqId(), code: inv.code });
    members.push(u);
  }
  // 약속 2개
  for (const mid of ["m1", "m2"]) await db.doc(`rooms/${roomId}/meetups/${mid}`).set({ title: "약속", createdBy: owner });
  let sharing = 0;
  for (const u of [owner, ...members]) {
    await db.doc(`rooms/${roomId}/freeBusy/${u}`).set({ uid: u, generation: 1, blocks: "" });
    await db.doc(`rooms/${roomId}/titles/${u}`).set({ uid: u, generation: 1 });
    for (const mid of ["m1", "m2"]) await db.doc(`rooms/${roomId}/meetups/${mid}/notes/${u}`).set({ uid: u, text: "곧 도착" });
    if (opts.sharing !== false) {
      await db.doc(`rooms/${roomId}/members/${u}`).update({ "sharing.state": "on", "sharing.generation": 1 });
      sharing++;
    }
  }
  await db.doc(`rooms/${roomId}`).update({ sharingCount: sharing });
  return { owner, members, roomId, inv };
}
const dataOf = async (roomId: string, uid: string) => ({
  member: await exists(`rooms/${roomId}/members/${uid}`),
  index: await exists(`users/${uid}/roomIndex/${roomId}`),
  freeBusy: await exists(`rooms/${roomId}/freeBusy/${uid}`),
  titles: await exists(`rooms/${roomId}/titles/${uid}`),
  notes: [await exists(`rooms/${roomId}/meetups/m1/notes/${uid}`), await exists(`rooms/${roomId}/meetups/m2/notes/${uid}`)],
});

beforeAll(() => { if (!getApps().length) initializeApp({ projectId: "demo-ilmoa" }); db = getFirestore(); });

describe("ROOM-4 leaveRoom", () => {
  it("멤버가 나가면 freeBusy·titles·모든 notes·멤버 문서·roomIndex가 없고 memberCount·sharingCount가 줄며, 내가 만든 약속은 남는다", async () => {
    const { members, owner, roomId } = await mkRoomWith(2);
    await db.doc(`rooms/${roomId}/meetups/mine`).set({ title: "내 약속", createdBy: members[0] });
    expect(await handleLeaveRoom(deps(), ctx(members[0]), { roomId })).toEqual({ roomId, left: true, closed: false });
    expect(await dataOf(roomId, members[0])).toEqual({ member: false, index: false, freeBusy: false, titles: false, notes: [false, false] });
    const room = (await get(`rooms/${roomId}`))!;
    // sharingCount는 함수가 아니라 트리거가 줄인다(sharingCount.test.ts). 함수는 건드리지 않아 아직 3이다(이중 감소 방지).
    expect(room).toMatchObject({ memberCount: 2, sharingCount: 3, status: "active" });
    expect(await exists(`rooms/${roomId}/meetups/mine`)).toBe(true);
    // 다른 사람의 데이터는 그대로
    expect(await dataOf(roomId, members[1])).toEqual({ member: true, index: true, freeBusy: true, titles: true, notes: [true, true] });
    expect((await dataOf(roomId, owner)).member).toBe(true);
  });
  it("공유를 켜지 않은 멤버가 나가면 sharingCount는 그대로", async () => {
    const { members, roomId } = await mkRoomWith(1, { sharing: false });
    await handleLeaveRoom(deps(), ctx(members[0]), { roomId });
    expect((await get(`rooms/${roomId}`))!).toMatchObject({ memberCount: 1, sharingCount: 0 });
  });
  it("방장은 다른 멤버가 있으면 OWNER_MUST_TRANSFER로 거절되고 아무것도 지워지지 않는다", async () => {
    const { owner, roomId } = await mkRoomWith(1);
    const e = await fail(handleLeaveRoom(deps(), ctx(owner), { roomId }));
    expect(e.code).toBe("OWNER_MUST_TRANSFER");
    expect(e.details).toMatchObject({ code: "OWNER_MUST_TRANSFER" });
    expect(SERVER_ERROR_STATUS.OWNER_MUST_TRANSFER).toBe("failed-precondition");
    expect(await dataOf(roomId, owner)).toEqual({ member: true, index: true, freeBusy: true, titles: true, notes: [true, true] });
    expect((await get(`rooms/${roomId}`))!).toMatchObject({ memberCount: 2, status: "active" });
  });
  it("소유권을 넘긴 뒤에는 이전 방장이 나갈 수 있다", async () => {
    const { owner, members, roomId } = await mkRoomWith(1);
    await handleTransferOwnership(deps(), ctx(owner), { roomId, toUid: members[0] });
    await handleLeaveRoom(deps(), ctx(owner), { roomId });
    expect((await get(`rooms/${roomId}`))!).toMatchObject({ ownerUid: members[0], memberCount: 1, status: "active" });
  });
  it("마지막 멤버(방장)가 나가면 방 닫기와 같다: closed, 초대 철회, 공유 데이터 삭제, roomIndex 삭제", async () => {
    const { owner, roomId, inv } = await mkRoomWith(0);
    expect(await handleLeaveRoom(deps(), ctx(owner), { roomId })).toEqual({ roomId, left: true, closed: true });
    expect((await get(`rooms/${roomId}`))!).toMatchObject({ status: "closed", memberCount: 0, sharingCount: 0 });
    expect(await dataOf(roomId, owner)).toEqual({ member: false, index: false, freeBusy: false, titles: false, notes: [false, false] });
    expect((await get(`invites/${hashInviteCode(inv.code)}`))!.revoked).toBe(true);
  });
  it("이미 나간 사람이 다시 호출해도 멱등(성공, left:false)이고 방 숫자가 또 줄지 않는다", async () => {
    const { members, roomId } = await mkRoomWith(2);
    await handleLeaveRoom(deps(), ctx(members[0]), { roomId });
    expect(await handleLeaveRoom(deps(), ctx(members[0]), { roomId })).toEqual({ roomId, left: false, closed: false });
    expect((await get(`rooms/${roomId}`))!.memberCount).toBe(2);
  });
  it("멤버가 아닌 사람·없는 방은 데이터를 건드리지 않는다. 로그인·형식 검사", async () => {
    const { roomId, members } = await mkRoomWith(1);
    const outsider = await mkUser();
    expect((await handleLeaveRoom(deps(), ctx(outsider), { roomId })).left).toBe(false);
    expect((await handleLeaveRoom(deps(), ctx(outsider), { roomId: "r_missing" })).left).toBe(false);
    expect((await dataOf(roomId, members[0])).member).toBe(true);
    expect((await fail(handleLeaveRoom(deps(), { uid: null }, { roomId }))).code).toBe("UNAUTHENTICATED");
    expect((await fail(handleLeaveRoom(deps(), ctx(outsider), { roomId: "../x" }))).code).toBe("INVALID_ARGUMENT");
    expect((await fail(handleLeaveRoom(deps(), ctx(outsider), { roomId, extra: 1 }))).code).toBe("INVALID_ARGUMENT");
  });
  it("닫힌 방에서는 방장도 이전 없이 나가 목록에서 지울 수 있다", async () => {
    const { owner, members, roomId } = await mkRoomWith(1);
    await handleCloseRoom(deps(), ctx(owner), { roomId, confirmName: "독서모임" });
    await handleLeaveRoom(deps(), ctx(owner), { roomId });
    expect(await exists(`users/${owner}/roomIndex/${roomId}`)).toBe(false);
    expect(await exists(`users/${members[0]}/roomIndex/${roomId}`)).toBe(true);
  });
});

describe("ROOM-4 removeMember", () => {
  it("방장이 내보내면 공유 데이터·메모·멤버·roomIndex가 지워지고 bans에 기록되며 재참여는 BANNED", async () => {
    const { owner, members, roomId, inv } = await mkRoomWith(2);
    expect(await handleRemoveMember(deps(), ctx(owner), { roomId, uid: members[0] })).toEqual({ roomId, uid: members[0], removed: true });
    expect(await dataOf(roomId, members[0])).toEqual({ member: false, index: false, freeBusy: false, titles: false, notes: [false, false] });
    expect(await get(`rooms/${roomId}/bans/${members[0]}`)).toMatchObject({ uid: members[0], bannedBy: owner });
    expect((await get(`rooms/${roomId}`))!).toMatchObject({ memberCount: 2, sharingCount: 3 }); // 트리거 몫(sharingCount.test.ts)
    expect((await fail(handleJoinRoom(deps(), ctx(members[0]), { requestId: reqId(), code: inv.code }))).code).toBe("BANNED");
    expect((await get(`rooms/${roomId}`))!.memberCount).toBe(2);
  });
  it("방장이 아닌 멤버의 호출은 PERMISSION_DENIED(에뮬레이터), 아무것도 바뀌지 않는다", async () => {
    const { members, roomId } = await mkRoomWith(2);
    const e = await fail(handleRemoveMember(deps(), ctx(members[0]), { roomId, uid: members[1] }));
    expect(e.code).toBe("PERMISSION_DENIED");
    expect(SERVER_ERROR_STATUS.PERMISSION_DENIED).toBe("permission-denied");
    expect((await fail(handleRemoveMember(deps(), ctx(await mkUser()), { roomId, uid: members[1] }))).code).toBe("PERMISSION_DENIED");
    expect((await fail(handleRemoveMember(deps(), ctx(members[0]), { roomId: "r_missing", uid: members[1] }))).code).toBe("PERMISSION_DENIED");
    expect(await dataOf(roomId, members[1])).toEqual({ member: true, index: true, freeBusy: true, titles: true, notes: [true, true] });
    expect(await exists(`rooms/${roomId}/bans/${members[1]}`)).toBe(false);
  });
  it("자기 자신·멤버가 아닌 사람·닫힌 방은 거절, 같은 사람을 다시 내보내면 멱등", async () => {
    const { owner, members, roomId } = await mkRoomWith(1);
    expect((await fail(handleRemoveMember(deps(), ctx(owner), { roomId, uid: owner }))).code).toBe("INVALID_ARGUMENT");
    expect((await fail(handleRemoveMember(deps(), ctx(owner), { roomId, uid: await mkUser() }))).code).toBe("FAILED_PRECONDITION");
    expect((await handleRemoveMember(deps(), ctx(owner), { roomId, uid: members[0] })).removed).toBe(true);
    expect((await handleRemoveMember(deps(), ctx(owner), { roomId, uid: members[0] })).removed).toBe(false);
    expect((await get(`rooms/${roomId}`))!.memberCount).toBe(1);
    await handleCloseRoom(deps(), ctx(owner), { roomId, confirmName: "독서모임" });
    expect((await fail(handleRemoveMember(deps(), ctx(owner), { roomId, uid: members[0] }))).code).toBe("ROOM_CLOSED");
  });
});

describe("ROOM-5 transferOwnership", () => {
  it("이전 뒤 방장은 정확히 1명이고 ownerUid와 role:owner 멤버가 같다(roomIndex 역할도 같이)", async () => {
    const { owner, members, roomId } = await mkRoomWith(2);
    expect(await handleTransferOwnership(deps(), ctx(owner), { roomId, toUid: members[1] })).toEqual({ roomId, ownerUid: members[1] });
    expect((await get(`rooms/${roomId}`))!.ownerUid).toBe(members[1]);
    const owners = (await db.collection(`rooms/${roomId}/members`).where("role", "==", "owner").get()).docs.map((d) => d.id);
    expect(owners).toEqual([members[1]]);
    expect((await get(`rooms/${roomId}/members/${owner}`))!.role).toBe("member");
    expect((await get(`users/${owner}/roomIndex/${roomId}`))!.role).toBe("member");
    expect((await get(`users/${members[1]}/roomIndex/${roomId}`))!.role).toBe("owner");
    // 새 방장은 방장 기능을, 이전 방장은 못 쓴다
    expect((await fail(handleTransferOwnership(deps(), ctx(owner), { roomId, toUid: members[0] }))).code).toBe("PERMISSION_DENIED");
    await handleCreateInvite(deps(), ctx(members[1]), { roomId });
  });
  it("방장이 아닌 호출·자기 자신·멤버 아닌 대상·닫힌 방은 거절, 상태는 그대로", async () => {
    const { owner, members, roomId } = await mkRoomWith(2);
    expect((await fail(handleTransferOwnership(deps(), ctx(members[0]), { roomId, toUid: members[0] }))).code).toBe("PERMISSION_DENIED");
    expect((await fail(handleTransferOwnership(deps(), ctx(owner), { roomId, toUid: owner }))).code).toBe("INVALID_ARGUMENT");
    expect((await fail(handleTransferOwnership(deps(), ctx(owner), { roomId, toUid: await mkUser() }))).code).toBe("FAILED_PRECONDITION");
    expect((await get(`rooms/${roomId}`))!.ownerUid).toBe(owner);
    await handleCloseRoom(deps(), ctx(owner), { roomId, confirmName: "독서모임" });
    expect((await fail(handleTransferOwnership(deps(), ctx(owner), { roomId, toUid: members[0] }))).code).toBe("ROOM_CLOSED");
  });
});

describe("ROOM-4 closeRoom", () => {
  it("방 이름 확인 뒤 closed·closedAt, 모든 freeBusy·titles·notes 삭제, 모든 초대 철회, 약속·멤버 문서는 보관", async () => {
    const { owner, members, roomId, inv } = await mkRoomWith(2);
    const inv2 = await handleCreateInvite(deps(), ctx(owner), { roomId, ttlDays: 30 });
    const at = new Date("2026-11-22T00:00:00Z");
    expect(await handleCloseRoom(deps({ now: () => at }), ctx(owner), { roomId, confirmName: " 독서모임 " })).toEqual({ roomId, closed: true, alreadyClosed: false });
    expect((await get(`rooms/${roomId}`))!).toMatchObject({ status: "closed", sharingCount: 0 });
    expect((await get(`rooms/${roomId}`))!.closedAt.toDate().toISOString()).toBe(at.toISOString());
    for (const u of [owner, ...members]) {
      const x = await dataOf(roomId, u);
      expect(x).toMatchObject({ member: true, index: true, freeBusy: false, titles: false, notes: [false, false] });
    }
    expect(await exists(`rooms/${roomId}/meetups/m1`)).toBe(true);
    for (const i of [inv, inv2]) expect((await get(`invites/${hashInviteCode(i.code)}`))!.revoked).toBe(true);
    // 다른 방의 초대는 건드리지 않는다
    const other = await mkRoomWith(0);
    expect((await get(`invites/${hashInviteCode(other.inv.code)}`))!.revoked).toBe(false);
  });
  it("닫은 뒤 모든 초대 코드로 joinRoom이 거절되고 멤버가 늘지 않는다", async () => {
    const { owner, roomId, inv } = await mkRoomWith(1);
    await handleCloseRoom(deps(), ctx(owner), { roomId, confirmName: "독서모임" });
    const u = await mkUser();
    const e = await fail(handleJoinRoom(deps(), ctx(u), { requestId: reqId(), code: inv.code }));
    expect(["INVITE_INVALID", "ROOM_CLOSED"]).toContain(e.code);
    expect(await exists(`rooms/${roomId}/members/${u}`)).toBe(false);
    // 철회 전 상태의 초대(철회 뒷정리가 중간에 멈춘 경우)도 status closed로 막힌다
    await db.doc(`invites/${hashInviteCode(inv.code)}`).update({ revoked: false });
    expect((await fail(handleJoinRoom(deps(), ctx(u), { requestId: reqId(), code: inv.code }))).code).toBe("ROOM_CLOSED");
    expect((await fail(handleCreateInvite(deps(), ctx(owner), { roomId }))).code).toBe("ROOM_CLOSED");
  });
  it("방 이름이 다르거나 없으면 INVALID_ARGUMENT로 거절되고 아무것도 지워지지 않는다", async () => {
    const { owner, roomId } = await mkRoomWith(1);
    for (const bad of ["독서", "", "독서모임 2"]) {
      const e = await fail(handleCloseRoom(deps(), ctx(owner), { roomId, confirmName: bad }));
      expect(e.code).toBe("INVALID_ARGUMENT");
    }
    expect((await fail(handleCloseRoom(deps(), ctx(owner), { roomId }))).code).toBe("INVALID_ARGUMENT");
    expect((await get(`rooms/${roomId}`))!.status).toBe("active");
    expect((await dataOf(roomId, owner)).freeBusy).toBe(true);
  });
  it("방장이 아닌 멤버·바깥 사람·없는 방은 PERMISSION_DENIED", async () => {
    const { members, roomId } = await mkRoomWith(1);
    expect((await fail(handleCloseRoom(deps(), ctx(members[0]), { roomId, confirmName: "독서모임" }))).code).toBe("PERMISSION_DENIED");
    expect((await fail(handleCloseRoom(deps(), ctx(await mkUser()), { roomId, confirmName: "독서모임" }))).code).toBe("PERMISSION_DENIED");
    expect((await fail(handleCloseRoom(deps(), ctx(members[0]), { roomId: "r_missing", confirmName: "x" }))).code).toBe("PERMISSION_DENIED");
    expect((await get(`rooms/${roomId}`))!.status).toBe("active");
  });
  it("다시 호출해도 멱등이고 closedAt이 바뀌지 않는다", async () => {
    const { owner, roomId } = await mkRoomWith(0);
    await handleCloseRoom(deps({ now: () => new Date("2026-11-22T00:00:00Z") }), ctx(owner), { roomId, confirmName: "독서모임" });
    const r = await handleCloseRoom(deps({ now: () => new Date("2026-12-01T00:00:00Z") }), ctx(owner), { roomId, confirmName: "독서모임" });
    expect(r.alreadyClosed).toBe(true);
    expect((await get(`rooms/${roomId}`))!.closedAt.toDate().toISOString()).toBe("2026-11-22T00:00:00.000Z");
  });
});

describe("ROOM-6 revokeInvite", () => {
  it("철회하면 그 초대로 joinRoom이 INVITE_INVALID, 다른 초대는 그대로 쓸 수 있다", async () => {
    const { owner, roomId, inv } = await mkRoomWith(0);
    const keep = await handleCreateInvite(deps(), ctx(owner), { roomId });
    expect(await handleRevokeInvite(deps(), ctx(owner), { roomId, inviteId: inv.inviteId })).toEqual({ inviteId: inv.inviteId, revoked: true, alreadyRevoked: false });
    expect((await fail(handleJoinRoom(deps(), ctx(await mkUser()), { requestId: reqId(), code: inv.code }))).code).toBe("INVITE_INVALID");
    expect((await handleJoinRoom(deps(), ctx(await mkUser()), { requestId: reqId(), code: keep.code })).alreadyMember).toBe(false);
    expect((await handleRevokeInvite(deps(), ctx(owner), { roomId, inviteId: inv.inviteId })).alreadyRevoked).toBe(true);
  });
  it("방장이 아니면 PERMISSION_DENIED, 다른 방의 초대·없는 초대는 INVITE_INVALID, 형식 오류는 INVALID_ARGUMENT", async () => {
    const a = await mkRoomWith(1);
    const b = await mkRoomWith(0);
    expect((await fail(handleRevokeInvite(deps(), ctx(a.members[0]), { roomId: a.roomId, inviteId: a.inv.inviteId }))).code).toBe("PERMISSION_DENIED");
    expect((await fail(handleRevokeInvite(deps(), ctx(b.owner), { roomId: a.roomId, inviteId: a.inv.inviteId }))).code).toBe("PERMISSION_DENIED");
    expect((await fail(handleRevokeInvite(deps(), ctx(a.owner), { roomId: a.roomId, inviteId: b.inv.inviteId }))).code).toBe("INVITE_INVALID");
    expect((await fail(handleRevokeInvite(deps(), ctx(a.owner), { roomId: a.roomId, inviteId: "0".repeat(32) }))).code).toBe("INVITE_INVALID");
    expect((await fail(handleRevokeInvite(deps(), ctx(a.owner), { roomId: a.roomId, inviteId: hashInviteCode(a.inv.code) }))).code).toBe("INVALID_ARGUMENT"); // 코드 해시(64자)로는 철회할 수 없다
    expect((await fail(handleRevokeInvite(deps(), ctx(a.owner), { roomId: a.roomId, inviteId: "abc" }))).code).toBe("INVALID_ARGUMENT");
    expect((await get(`invites/${hashInviteCode(a.inv.code)}`))!.revoked).toBe(false);
    expect((await get(`invites/${hashInviteCode(b.inv.code)}`))!.revoked).toBe(false);
  });
});

describe("listInvites (방장 전용 활성 초대 목록)", () => {
  it("방장은 활성 초대의 ID·만든 시각·만료·사용 횟수·철회 여부를 받고, 코드 원문·해시는 없다", async () => {
    const { owner, roomId, inv } = await mkRoomWith(0);
    const inv2 = await handleCreateInvite(deps(), ctx(owner), { roomId, ttlDays: 30 });
    const res = await handleListInvites(deps(), ctx(owner), { roomId });
    expect(res.roomId).toBe(roomId);
    expect(res.invites.map((i) => i.inviteId).sort()).toEqual([inv.inviteId, inv2.inviteId].sort());
    for (const i of res.invites) {
      expect(Object.keys(i).sort()).toEqual(["createdAt", "expiresAt", "inviteId", "maxUses", "revoked", "useCount"]);
      expect(i).toMatchObject({ revoked: false, useCount: 0, maxUses: null });
      expect(new Date(i.createdAt).getTime()).toBeLessThanOrEqual(new Date(i.expiresAt).getTime());
    }
    const text = JSON.stringify(res);
    for (const c of [inv, inv2]) { expect(text).not.toContain(c.code); expect(text).not.toContain(hashInviteCode(c.code)); }
  });
  it("철회·만료·사용 횟수 소진된 초대는 목록에 없고, 철회하면 목록에서 사라진다(화면을 나갔다 와도 철회 가능)", async () => {
    const { owner, roomId, inv } = await mkRoomWith(0);
    const T0 = new Date("2020-01-01T00:00:00Z");
    await handleCreateInvite(deps({ now: () => T0 }), ctx(owner), { roomId, ttlDays: 1 }); // 이미 만료된 초대
    const used = await handleCreateInvite(deps(), ctx(owner), { roomId });
    await db.doc(`invites/${hashInviteCode(used.code)}`).update({ maxUses: 1, useCount: 1 });
    const before = await handleListInvites(deps(), ctx(owner), { roomId });
    expect(before.invites.map((i) => i.inviteId)).toEqual([inv.inviteId]);
    await handleRevokeInvite(deps(), ctx(owner), { roomId, inviteId: before.invites[0].inviteId });
    expect((await handleListInvites(deps(), ctx(owner), { roomId })).invites).toEqual([]);
  });
  it("사용 횟수는 참여가 늘린 값이다", async () => {
    const { owner, roomId, inv } = await mkRoomWith(0);
    await handleJoinRoom(deps(), ctx(await mkUser()), { requestId: reqId(), code: inv.code });
    expect((await handleListInvites(deps(), ctx(owner), { roomId })).invites[0].useCount).toBe(1);
  });
  it("방장이 아니거나 방이 없으면 PERMISSION_DENIED, 로그인이 없으면 UNAUTHENTICATED, 형식 오류는 INVALID_ARGUMENT", async () => {
    const a = await mkRoomWith(1);
    const b = await mkRoomWith(0);
    expect((await fail(handleListInvites(deps(), ctx(a.members[0]), { roomId: a.roomId }))).code).toBe("PERMISSION_DENIED");
    expect((await fail(handleListInvites(deps(), ctx(b.owner), { roomId: a.roomId }))).code).toBe("PERMISSION_DENIED");
    expect((await fail(handleListInvites(deps(), ctx(a.owner), { roomId: "r_missing" }))).code).toBe("PERMISSION_DENIED");
    expect((await fail(handleListInvites(deps(), { uid: null }, { roomId: a.roomId }))).code).toBe("UNAUTHENTICATED");
    expect((await fail(handleListInvites(deps(), ctx(a.owner), { roomId: "../x" }))).code).toBe("INVALID_ARGUMENT");
    expect((await fail(handleListInvites(deps(), ctx(a.owner), { roomId: a.roomId, extra: 1 }))).code).toBe("INVALID_ARGUMENT");
  });
  it("닫힌 방은 빈 목록", async () => {
    const { owner, roomId } = await mkRoomWith(0);
    await handleCloseRoom(deps(), ctx(owner), { roomId, confirmName: "독서모임" });
    expect((await handleListInvites(deps(), ctx(owner), { roomId })).invites).toEqual([]);
  });
});

describe("renameRoom (방 이름 변경 + 멤버 roomIndex 사본 갱신, PRD 7.4)", () => {
  it("방과 모든 멤버의 roomIndex 이름이 함께 바뀐다", async () => {
    const { owner, members, roomId } = await mkRoomWith(2);
    expect(await handleRenameRoom(deps(), ctx(owner), { roomId, name: "  새 이름 " })).toEqual({ roomId, name: "새 이름", changed: true });
    expect((await get(`rooms/${roomId}`))!.name).toBe("새 이름");
    for (const u of [owner, ...members]) expect(await get(`users/${u}/roomIndex/${roomId}`)).toMatchObject({ roomId, name: "새 이름" });
    expect((await get(`users/${members[0]}/roomIndex/${roomId}`))!.role).toBe("member"); // 다른 필드는 그대로
    expect(await handleRenameRoom(deps(), ctx(owner), { roomId, name: "새 이름" })).toMatchObject({ changed: false }); // 멱등
  });
  it("멤버·남·방 없음은 PERMISSION_DENIED, 잘못된 이름은 INVALID_ARGUMENT, 닫힌 방은 ROOM_CLOSED이고 아무것도 바뀌지 않는다", async () => {
    const a = await mkRoomWith(1);
    expect((await fail(handleRenameRoom(deps(), ctx(a.members[0]), { roomId: a.roomId, name: "x" }))).code).toBe("PERMISSION_DENIED");
    expect((await fail(handleRenameRoom(deps(), ctx(await mkUser()), { roomId: a.roomId, name: "x" }))).code).toBe("PERMISSION_DENIED");
    expect((await fail(handleRenameRoom(deps(), ctx(a.owner), { roomId: "r_missing", name: "x" }))).code).toBe("PERMISSION_DENIED");
    for (const bad of ["", "   ", "가".repeat(31), "줄\n바꿈", 5]) expect((await fail(handleRenameRoom(deps(), ctx(a.owner), { roomId: a.roomId, name: bad }))).code).toBe("INVALID_ARGUMENT");
    expect((await get(`rooms/${a.roomId}`))!.name).toBe("독서모임");
    expect((await get(`users/${a.members[0]}/roomIndex/${a.roomId}`))!.name).toBe("독서모임");
    await handleCloseRoom(deps(), ctx(a.owner), { roomId: a.roomId, confirmName: "독서모임" });
    expect((await fail(handleRenameRoom(deps(), ctx(a.owner), { roomId: a.roomId, name: "닫힘 뒤" }))).code).toBe("ROOM_CLOSED");
  });
});

describe("transferOwnership roomIndex merge", () => {
  it("roomIndex 문서가 없어도 소유권 이전이 실패하지 않고 role이 반영된다", async () => {
    const { owner, members, roomId } = await mkRoomWith(1);
    await db.doc(`users/${members[0]}/roomIndex/${roomId}`).delete();
    await handleTransferOwnership(deps(), ctx(owner), { roomId, toUid: members[0] });
    expect(await get(`users/${members[0]}/roomIndex/${roomId}`)).toMatchObject({ roomId, role: "owner" });
    expect(await get(`users/${owner}/roomIndex/${roomId}`)).toMatchObject({ roomId, role: "member", name: "독서모임" });
  });
});

async function untilAvailable<T>(call: () => Promise<T>, tries = 6): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await call(); } catch (e) {
      if (!(e instanceof ServerError) || e.code !== "UNAVAILABLE" || i >= tries) throw e;
      await new Promise((r) => setTimeout(r, 20 * i));
    }
  }
}

describe("동시성: 나가기·내보내기와 참여가 겹쳐도 memberCount가 실제 멤버 수와 같다", () => {
  const consistent = async (roomId: string) => {
    const actual = (await db.collection(`rooms/${roomId}/members`).get()).size;
    const indexed = (await db.collectionGroup("roomIndex").where("roomId", "==", roomId).get()).size;
    const room = (await get(`rooms/${roomId}`))!;
    expect(room.memberCount).toBe(actual);
    expect(indexed).toBe(actual);
    expect(room.memberCount).toBeLessThanOrEqual(room.maxMembers);
    return actual;
  };
  it("나가기 3건 + 참여 3건을 동시에", async () => {
    const { owner, members, roomId, inv } = await mkRoomWith(4);
    const joiners = await Promise.all([mkUser(), mkUser(), mkUser()]);
    // 락 경합이 재시도 뒤에도 풀리지 않아 UNAVAILABLE이 되면 같은 호출을 다시 한다(나가기·참여는 멱등). 다른 실패는 그대로 실패로 센다.
    const res = await Promise.allSettled([
      ...members.slice(0, 3).map((u) => untilAvailable(() => handleLeaveRoom(deps(), ctx(u), { roomId }))),
      ...joiners.map((u) => { const requestId = reqId(); return untilAvailable(() => handleJoinRoom(deps(), ctx(u), { requestId, code: inv.code })); }),
    ]);
    expect(res.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await consistent(roomId)).toBe(1 + 1 + 3); // 방장 + 남은 1 + 새 3
    expect((await dataOf(roomId, owner)).member).toBe(true);
  }, 60_000);
  it("인원이 가득 찬 방에서 나가기와 참여가 겹치면 상한을 넘지 않는다(참여는 성공 또는 ROOM_FULL)", async () => {
    const cap = 4;
    const owner = await mkUser("방장");
    const { roomId } = await handleCreateRoom(deps({ maxMembers: cap }), ctx(owner), { requestId: reqId(), name: "작은방" });
    const inv = await handleCreateInvite(deps(), ctx(owner), { roomId });
    const members: string[] = [];
    for (let i = 0; i < cap - 1; i++) { const u = await mkUser(); await handleJoinRoom(deps(), ctx(u), { requestId: reqId(), code: inv.code }); members.push(u); }
    const joiners = await Promise.all([mkUser(), mkUser(), mkUser(), mkUser()]);
    // 락 경합이 재시도 뒤에도 UNAVAILABLE로 남으면 같은 호출을 다시 한다(requestId는 고정해 멱등). ROOM_FULL 등 다른 실패는 그대로 센다.
    const res = await Promise.allSettled([
      untilAvailable(() => handleLeaveRoom(deps(), ctx(members[0]), { roomId })),
      untilAvailable(() => handleRemoveMember(deps(), ctx(owner), { roomId, uid: members[1] })),
      ...joiners.map((u) => { const requestId = reqId(); return untilAvailable(() => handleJoinRoom(deps(), ctx(u), { requestId, code: inv.code })); }),
    ]);
    for (const r of res) if (r.status === "rejected") expect((r.reason as ServerError).code).toBe("ROOM_FULL");
    expect(res[0].status).toBe("fulfilled");
    expect(res[1].status).toBe("fulfilled");
    const total = await consistent(roomId);
    expect(total).toBeLessThanOrEqual(cap);
    expect(total).toBe(cap - 2 + res.slice(2).filter((r) => r.status === "fulfilled").length);
  });
  it("같은 사람의 나가기를 동시에 여러 번 해도 memberCount는 한 번만 줄고, 방 닫기와 겹쳐도 닫힌 상태가 유지된다", async () => {
    const { owner, members, roomId } = await mkRoomWith(2);
    await Promise.all([1, 2, 3].map(() => handleLeaveRoom(deps(), ctx(members[0]), { roomId })));
    expect((await get(`rooms/${roomId}`))!.memberCount).toBe(2);
    await Promise.all([
      handleCloseRoom(deps(), ctx(owner), { roomId, confirmName: "독서모임" }),
      handleLeaveRoom(deps(), ctx(members[1]), { roomId }),
    ]);
    const room = (await get(`rooms/${roomId}`))!;
    expect(room.status).toBe("closed");
    expect(room.memberCount).toBe((await db.collection(`rooms/${roomId}/members`).get()).size);
    expect(await dataOf(roomId, members[1])).toMatchObject({ freeBusy: false, titles: false, notes: [false, false] });
  });
});
