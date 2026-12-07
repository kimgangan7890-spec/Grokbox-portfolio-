import { beforeAll, describe, expect, it } from "vitest";
import { getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { ServerError } from "../src/errors";
import { handleRenameDisplayName } from "../src/rename";
import { createRenameStore } from "../src/renameStore";
import { hashInviteCode } from "../src/invite";
import { DEV_SALT, rateDocId } from "../src/rateLimit";
import { handleCreateInvite, handleCreateRoom, handleJoinRoom, handlePreviewInvite, MAX_MEMBERS, type CallContext, type RoomDeps } from "../src/rooms";

/** 에뮬레이터용(FIRESTORE_EMULATOR_HOST). ROOM-1·2·6 수용 기준, 동시 참여, 시도 제한, App Check, T-61 전제. */
let db: FirebaseFirestore.Firestore;
let n = 0;
const uniq = () => `${Date.now().toString(36)}${(n++).toString(36)}`;
const APP = { appId: "test-app" };
const deps = (extra: Partial<RoomDeps> = {}): RoomDeps => ({ db, ...extra });
const ctx = (uid: string, extra: Partial<CallContext> = {}): CallContext => ({ uid, app: APP, ip: null, ...extra });
const randIp = () => `10.${n++ % 250}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const reqId = () => `req-${uniq()}-abcdefgh`;
const WRONG = "ZZZZZZZZZZ"; // 알파벳에는 있지만 발급된 적 없는 코드

const mkUser = async (name = "수연") => {
  const uid = `u-${uniq()}`;
  await db.doc(`users/${uid}`).set({ displayName: name, createdAt: new Date(), schemaRev: 3 });
  return uid;
};
const fail = async (p: Promise<unknown>): Promise<ServerError> => {
  try { await p; } catch (e) { if (e instanceof ServerError) return e; throw e; }
  throw new Error("실패해야 하는 호출이 성공했다");
};
const mkRoom = async (extra: { name?: string; defaultVisibility?: string; deps?: Partial<RoomDeps>; ownerName?: string } = {}) => {
  const owner = await mkUser(extra.ownerName ?? "방장");
  const room = await handleCreateRoom(deps(extra.deps), ctx(owner), { requestId: reqId(), name: extra.name ?? "독서모임", defaultVisibility: extra.defaultVisibility });
  return { owner, roomId: room.roomId };
};
const mkInvite = async (owner: string, roomId: string, ttlDays?: number, extra: Partial<RoomDeps> = {}) =>
  handleCreateInvite(deps(extra), ctx(owner), { roomId, ttlDays });
const join = (uid: string, code: string, extra: Partial<RoomDeps> = {}, c: Partial<CallContext> = {}) =>
  handleJoinRoom(deps(extra), ctx(uid, c), { requestId: reqId(), code });
const get = async (path: string) => (await db.doc(path).get()).data();

beforeAll(() => { if (!getApps().length) initializeApp({ projectId: "demo-ilmoa" }); db = getFirestore(); });

describe("ROOM-1 createRoom", () => {
  it("방·방장 멤버·roomIndex 문서가 초기값 그대로 만들어진다(sharing 초기값 포함, T-61·T-80 전제)", async () => {
    const owner = await mkUser("준호");
    const r = await handleCreateRoom(deps(), ctx(owner), { requestId: reqId(), name: "  독서모임 " });
    expect(r).toMatchObject({ name: "독서모임", defaultVisibility: "busy", maxMembers: MAX_MEMBERS, created: true });
    const room = (await get(`rooms/${r.roomId}`))!;
    expect(room).toMatchObject({ name: "독서모임", ownerUid: owner, status: "active", defaultVisibility: "busy", memberCount: 1, sharingCount: 0, maxMembers: MAX_MEMBERS, upcomingMeetupCount: 0, nextMeetup: null, closedAt: null });
    expect(typeof room.maxMembers).toBe("number");
    const m = (await get(`rooms/${r.roomId}/members/${owner}`))!;
    expect(m).toMatchObject({ uid: owner, role: "owner", displayName: "준호", sharing: { state: "off", visibility: "busy", generation: 0, publishedAt: null } });
    expect(m.sharing).toEqual({ state: "off", visibility: "busy", generation: 0, publishedAt: null });
    expect(await get(`users/${owner}/roomIndex/${r.roomId}`)).toMatchObject({ roomId: r.roomId, name: "독서모임", role: "owner" });
    expect((await db.doc(`rooms/${r.roomId}/freeBusy/${owner}`).get()).exists).toBe(false);
  });
  it("defaultVisibility title이면 방장 sharing.visibility도 title", async () => {
    const { owner, roomId } = await mkRoom({ defaultVisibility: "title" });
    expect((await get(`rooms/${roomId}/members/${owner}`))!.sharing.visibility).toBe("title");
  });
  it("이름 31자·빈 이름·제어문자·잘못된 공개 범위·여분 필드는 INVALID_ARGUMENT, 방이 생기지 않는다", async () => {
    const owner = await mkUser();
    for (const bad of [
      { name: "가".repeat(31) }, { name: "   " }, { name: "a\nb" }, { name: 3 }, { name: "ok", defaultVisibility: "all" }, { name: "ok", ownerUid: "x" },
    ]) {
      expect((await fail(handleCreateRoom(deps(), ctx(owner), { requestId: reqId(), ...bad }))).code).toBe("INVALID_ARGUMENT");
    }
    expect((await fail(handleCreateRoom(deps(), ctx(owner), { requestId: "짧음", name: "ok" }))).code).toBe("INVALID_ARGUMENT");
    expect((await fail(handleCreateRoom(deps(), ctx(owner), null))).code).toBe("INVALID_ARGUMENT");
    expect((await db.collection(`users/${owner}/roomIndex`).get()).size).toBe(0);
    // 30자는 허용
    await handleCreateRoom(deps(), ctx(owner), { requestId: reqId(), name: "가".repeat(30) });
  });
  it("같은 requestId는 같은 방을 돌려주고 방은 하나만 생긴다", async () => {
    const owner = await mkUser();
    const requestId = reqId();
    const a = await handleCreateRoom(deps(), ctx(owner), { requestId, name: "한 번" });
    const b = await handleCreateRoom(deps(), ctx(owner), { requestId, name: "한 번" });
    expect(b.roomId).toBe(a.roomId);
    expect(b.created).toBe(false);
    expect((await db.collection(`users/${owner}/roomIndex`).get()).size).toBe(1);
    expect((await get(`rooms/${a.roomId}`))!.memberCount).toBe(1);
  });
  it("참여 방 수가 상한이면 RESOURCE_EXHAUSTED와 상한 숫자", async () => {
    const owner = await mkUser();
    const d = deps({ maxRoomsPerUser: 2 });
    await handleCreateRoom(d, ctx(owner), { requestId: reqId(), name: "1" });
    await handleCreateRoom(d, ctx(owner), { requestId: reqId(), name: "2" });
    const e = await fail(handleCreateRoom(d, ctx(owner), { requestId: reqId(), name: "3" }));
    expect(e.code).toBe("RESOURCE_EXHAUSTED");
    expect(e.details).toMatchObject({ code: "RESOURCE_EXHAUSTED", reason: "ROOM_LIMIT", limit: 2 });
  });
  it("로그인 없으면 UNAUTHENTICATED, users 문서가 없으면 FAILED_PRECONDITION", async () => {
    expect((await fail(handleCreateRoom(deps(), { uid: null }, { requestId: reqId(), name: "a" }))).code).toBe("UNAUTHENTICATED");
    expect((await fail(handleCreateRoom(deps(), ctx(`ghost-${uniq()}`), { requestId: reqId(), name: "a" }))).code).toBe("FAILED_PRECONDITION");
  });
});

describe("ROOM-2 createInvite", () => {
  it("방장만 만들 수 있다. 멤버·남은 PERMISSION_DENIED", async () => {
    const { owner, roomId } = await mkRoom();
    const code = (await mkInvite(owner, roomId)).code;
    const member = await mkUser();
    await join(member, code);
    expect((await fail(handleCreateInvite(deps(), ctx(member), { roomId }))).code).toBe("PERMISSION_DENIED");
    expect((await fail(handleCreateInvite(deps(), ctx(await mkUser()), { roomId }))).code).toBe("PERMISSION_DENIED");
    expect((await fail(handleCreateInvite(deps(), ctx(owner), { roomId: "r_없는방" }))).code).toBe("INVALID_ARGUMENT");
    expect((await fail(handleCreateInvite(deps(), ctx(owner), { roomId: "r_missing" }))).code).toBe("PERMISSION_DENIED");
  });
  it("코드는 헷갈리는 글자 없는 8자 이상이고, 문서 어디에도 원문이 없다(해시만 저장)", async () => {
    const { owner, roomId } = await mkRoom();
    const inv = await mkInvite(owner, roomId);
    expect(inv.code.length).toBeGreaterThanOrEqual(8);
    expect(inv.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]+$/);
    // inviteId는 무작위 공개 ID(128비트). 코드 해시와 달라서 목록·응답에 나가도 코드를 추측할 수 없다.
    expect(inv.inviteId).toMatch(/^[0-9a-f]{32}$/);
    expect(inv.inviteId).not.toContain(hashInviteCode(inv.code));
    const doc = (await get(`invites/${hashInviteCode(inv.code)}`))!;
    expect(doc).toMatchObject({ roomId, publicId: inv.inviteId, createdBy: owner, revoked: false, useCount: 0, maxUses: null });
    expect(JSON.stringify(doc)).not.toContain(inv.code);
    // 컬렉션 전체 어디에도 원문이 없다
    const all = (await db.collection("invites").get()).docs.map((d) => d.id + JSON.stringify(d.data())).join("\n");
    expect(all).not.toContain(inv.code);
  });
  it("만료는 1·7·30일 중 선택(기본 7일), 그 밖은 INVALID_ARGUMENT", async () => {
    const { owner, roomId } = await mkRoom();
    const T0 = new Date("2026-11-22T00:00:00Z");
    const exp = async (ttl?: number) => new Date((await mkInvite(owner, roomId, ttl, { now: () => T0 })).expiresAt).getTime() - T0.getTime();
    const DAY = 86400000;
    expect(await exp()).toBe(7 * DAY);
    expect(await exp(1)).toBe(DAY);
    expect(await exp(30)).toBe(30 * DAY);
    expect((await fail(mkInvite(owner, roomId, 3))).code).toBe("INVALID_ARGUMENT");
  });
});

describe("ROOM-2 previewInvite", () => {
  it("방 이름·방장 이름·인원·기본 공개 범위만 돌려주고 멤버 명단은 없다", async () => {
    const { owner, roomId } = await mkRoom({ ownerName: "준호", name: "독서모임" });
    const { code } = await mkInvite(owner, roomId);
    const p = await handlePreviewInvite(deps(), ctx(await mkUser()), { code });
    expect(p).toMatchObject({ roomName: "독서모임", ownerName: "준호", memberCount: 1, maxMembers: MAX_MEMBERS, defaultVisibility: "busy", alreadyMember: false });
    expect(Object.keys(p).sort()).toEqual(["alreadyMember", "defaultVisibility", "expiresAt", "maxMembers", "memberCount", "ownerName", "roomName"]);
  });
  it("소문자·묶음 표시로 입력해도 같은 초대다", async () => {
    const { owner, roomId } = await mkRoom();
    const inv = await mkInvite(owner, roomId);
    const p = await handlePreviewInvite(deps(), ctx(await mkUser()), { code: inv.codeDisplay.toLowerCase() });
    expect(p.memberCount).toBe(1);
  });
  it("preview는 아무것도 쓰지 않는다(참여 전)", async () => {
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    const u = await mkUser();
    await handlePreviewInvite(deps(), ctx(u), { code });
    expect((await db.doc(`rooms/${roomId}/members/${u}`).get()).exists).toBe(false);
    expect((await get(`rooms/${roomId}`))!.memberCount).toBe(1);
  });
});

describe("ROOM-2 joinRoom", () => {
  it("참여: 멤버 문서(sharing 초기값)·roomIndex·memberCount·useCount, freeBusy는 없다(T-61 전제)", async () => {
    const { owner, roomId } = await mkRoom({ defaultVisibility: "title" });
    const inv = await mkInvite(owner, roomId);
    const u = await mkUser("수연");
    expect(await join(u, inv.code)).toEqual({ roomId, alreadyMember: false });
    const m = (await get(`rooms/${roomId}/members/${u}`))!;
    expect(m).toMatchObject({ uid: u, role: "member", displayName: "수연" });
    expect(m.sharing).toEqual({ state: "off", visibility: "title", generation: 0, publishedAt: null }); // 방 기본값 복사
    expect(Object.keys(m.sharing).sort()).toEqual(["generation", "publishedAt", "state", "visibility"]);
    expect(await get(`users/${u}/roomIndex/${roomId}`)).toMatchObject({ roomId, role: "member" });
    expect((await get(`rooms/${roomId}`))!.memberCount).toBe(2);
    expect((await get(`invites/${hashInviteCode(inv.code)}`))!.useCount).toBe(1);
    expect((await db.doc(`rooms/${roomId}/freeBusy/${u}`).get()).exists).toBe(false);
  });
  it("이미 멤버면 멱등: 그대로 방을 돌려주고 인원·사용 횟수가 늘지 않는다", async () => {
    const { owner, roomId } = await mkRoom();
    const inv = await mkInvite(owner, roomId);
    const u = await mkUser();
    await join(u, inv.code);
    expect(await join(u, inv.code)).toEqual({ roomId, alreadyMember: true });
    expect(await join(owner, inv.code)).toEqual({ roomId, alreadyMember: true });
    expect((await get(`rooms/${roomId}`))!.memberCount).toBe(2);
    expect((await get(`invites/${hashInviteCode(inv.code)}`))!.useCount).toBe(1);
  });
  it("없는 코드·만료·철회·사용 횟수 소진은 오류 코드·문구가 모두 같고 멤버 문서가 생기지 않는다", async () => {
    const { owner, roomId } = await mkRoom();
    const T0 = new Date("2026-11-22T00:00:00Z");
    const expired = await mkInvite(owner, roomId, 1, { now: () => T0 });
    const revoked = await mkInvite(owner, roomId);
    await db.doc(`invites/${hashInviteCode(revoked.code)}`).update({ revoked: true }); // ROOM-6: revokeInvite(다음 단계)와 같은 상태
    const used = await mkInvite(owner, roomId);
    await db.doc(`invites/${hashInviteCode(used.code)}`).update({ maxUses: 1, useCount: 1 });
    // 호출은 사용자를 모두 만든 뒤에 한꺼번에 시작한다(먼저 시작한 promise가 핸들러 없이 reject되는 것을 막는다).
    const [u1, u2, u3, u4, u5] = await Promise.all([mkUser(), mkUser(), mkUser(), mkUser(), mkUser()]);
    const later = deps({ now: () => new Date(T0.getTime() + 2 * 86400000) });
    const errs = await Promise.all([
      fail(join(u1, WRONG)),
      fail(join(u2, "짧")),
      fail(handleJoinRoom(later, ctx(u3), { requestId: reqId(), code: expired.code })),
      fail(join(u4, revoked.code)),
      fail(join(u5, used.code)),
    ]);
    for (const e of errs) {
      expect(e.code).toBe("INVITE_INVALID");
      expect(e.message).toBe(errs[0].message);
      expect(e.details).toEqual({ code: "INVITE_INVALID" });
    }
    expect((await get(`rooms/${roomId}`))!.memberCount).toBe(1);
  });
  it("방 인원이 가득 차면 ROOM_FULL", async () => {
    const { owner, roomId } = await mkRoom({ deps: { maxMembers: 2 } });
    const { code } = await mkInvite(owner, roomId);
    await join(await mkUser(), code);
    const e = await fail(join(await mkUser(), code));
    expect(e.code).toBe("ROOM_FULL");
    expect((await get(`rooms/${roomId}`))!.memberCount).toBe(2);
  });
  it("동시 참여: 마지막 한 자리에 여러 명이 동시에 → 정확히 한 명만 성공", async () => {
    const { owner, roomId } = await mkRoom({ deps: { maxMembers: 3 } });
    const { code } = await mkInvite(owner, roomId);
    await join(await mkUser(), code); // 이제 2/3: 남은 자리 1
    const users = await Promise.all(Array.from({ length: 4 }, () => mkUser()));
    const results = await Promise.allSettled(users.map((u) => join(u, code)));
    const ok = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(rejected).toHaveLength(3);
    for (const r of rejected) expect((r.reason as ServerError).code).toBe("ROOM_FULL");
    expect((await get(`rooms/${roomId}`))!.memberCount).toBe(3);
    expect((await db.collection(`rooms/${roomId}/members`).get()).size).toBe(3);
  });
  it("방이 닫혔으면 ROOM_CLOSED, 내보내진 사람은 BANNED이며 쓰기가 없다", async () => {
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    const banned = await mkUser();
    await db.doc(`rooms/${roomId}/bans/${banned}`).set({ bannedAt: new Date() });
    expect((await fail(join(banned, code))).code).toBe("BANNED");
    expect((await db.doc(`rooms/${roomId}/members/${banned}`).get()).exists).toBe(false);
    await db.doc(`rooms/${roomId}`).update({ status: "closed" });
    const u = await mkUser();
    expect((await fail(join(u, code))).code).toBe("ROOM_CLOSED");
    expect((await fail(handlePreviewInvite(deps(), ctx(u), { code }))).code).toBe("ROOM_CLOSED");
    expect((await db.doc(`rooms/${roomId}/members/${u}`).get()).exists).toBe(false);
    expect((await fail(handleCreateInvite(deps(), ctx(owner), { roomId }))).code).toBe("ROOM_CLOSED");
  });
  it("참여 방 수 상한이면 RESOURCE_EXHAUSTED(ROOM_LIMIT)", async () => {
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    const u = await mkUser();
    await handleCreateRoom(deps(), ctx(u), { requestId: reqId(), name: "내 방" });
    const e = await fail(join(u, code, { maxRoomsPerUser: 1 }));
    expect(e.details).toMatchObject({ code: "RESOURCE_EXHAUSTED", reason: "ROOM_LIMIT", limit: 1 });
  });
  it("입력 검사: 로그인 없음·requestId 없음·여분 필드", async () => {
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    const u = await mkUser();
    expect((await fail(handleJoinRoom(deps(), { uid: null, app: APP }, { requestId: reqId(), code }))).code).toBe("UNAUTHENTICATED");
    expect((await fail(handleJoinRoom(deps(), ctx(u), { code }))).code).toBe("INVALID_ARGUMENT");
    expect((await fail(handleJoinRoom(deps(), ctx(u), { requestId: reqId(), code, role: "owner" }))).code).toBe("INVALID_ARGUMENT");
    expect((await fail(handleJoinRoom(deps(), ctx(u), { requestId: reqId() }))).code).toBe("INVALID_ARGUMENT");
  });
});

describe("ROOM-2 규칙 5: 초대 시도 제한", () => {
  it("한 uid가 틀린 코드 10회 → 11번째는(맞는 코드여도) RESOURCE_EXHAUSTED이고 멤버 문서가 없다", async () => {
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    const u = await mkUser();
    for (let i = 0; i < 10; i++) expect((await fail(join(u, WRONG))).code).toBe("INVITE_INVALID");
    const e = await fail(join(u, code));
    expect(e.code).toBe("RESOURCE_EXHAUSTED");
    expect(e.details).toMatchObject({ reason: "RATE_LIMITED" });
    expect(e.details.retryAfterSeconds).toBeGreaterThan(0);
    expect((await fail(handlePreviewInvite(deps(), ctx(u), { code }))).code).toBe("RESOURCE_EXHAUSTED"); // preview도 같은 카운터
    expect((await db.doc(`rooms/${roomId}/members/${u}`).get()).exists).toBe(false);
    expect((await get(`rooms/${roomId}`))!.memberCount).toBe(1);
  });
  it("10분이 지나면 다시 시도할 수 있다", async () => {
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    const u = await mkUser();
    const T0 = new Date();
    for (let i = 0; i < 10; i++) await fail(join(u, WRONG));
    const later = { now: () => new Date(T0.getTime() + 11 * 60 * 1000) };
    expect((await join(u, code, later)).roomId).toBe(roomId);
  });
  it("실패 9회까지는 막지 않는다. 성공한 시도는 세지 않는다", async () => {
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    const u = await mkUser();
    for (let i = 0; i < 9; i++) await fail(join(u, WRONG));
    await join(u, code); // 10번째 시도(성공)
    for (let i = 0; i < 20; i++) await handlePreviewInvite(deps(), ctx(u), { code }); // 성공 시도는 몇 번이든 센 값이 늘지 않는다
    expect((await get(`rateLimits/${rateDocId(DEV_SALT, "uid", u)}`))!.count).toBe(9);
  });
  it("서로 다른 uid가 같은 IP에서 틀린 코드 30회 → 31번째는 거절", async () => {
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    const ip = randIp();
    for (let i = 0; i < 30; i++) expect((await fail(join(await mkUser(), WRONG, {}, { ip }))).code).toBe("INVITE_INVALID");
    const fresh = await mkUser();
    expect((await fail(join(fresh, code, {}, { ip }))).code).toBe("RESOURCE_EXHAUSTED");
    expect((await db.doc(`rooms/${roomId}/members/${fresh}`).get()).exists).toBe(false);
    // 다른 IP의 같은 사람은 괜찮다
    expect((await join(fresh, code, {}, { ip: randIp() })).roomId).toBe(roomId);
  });
  it("rateLimits 문서에 uid·IP 원문이 없고 expiresAt이 1일 뒤다", async () => {
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    expect(roomId).toBeTruthy();
    const u = await mkUser();
    const ip = randIp();
    // 실행마다 고유한 시각(같은 에뮬레이터 재실행 격리). 문서는 uid·ip 해시 키로 직접 찾는다.
    const T0 = new Date(Date.UTC(2031, 0, 1) + Math.floor(Math.random() * 1e8) * 1000);
    const d = { now: () => T0 };
    await fail(join(u, WRONG, d, { ip }));
    await fail(handlePreviewInvite(deps(d), ctx(u, { ip }), { code: WRONG }));
    const docs = (await db.collection("rateLimits").get()).docs;
    const text = docs.map((x) => x.id + JSON.stringify(x.data())).join("\n");
    expect(text).not.toContain(u);
    expect(text).not.toContain(ip);
    expect(text).not.toContain(owner);
    const myIds = [rateDocId(DEV_SALT, "uid", u), rateDocId(DEV_SALT, "ip", ip)];
    const mine = docs.filter((x) => myIds.includes(x.id));
    expect(mine.length).toBe(2); // uid 키, ip 키
    for (const x of mine) {
      expect(x.id).toMatch(/^[0-9a-f]{64}$/);
      expect(x.data().expiresAt.toMillis()).toBe(T0.getTime() + 86400000);
      expect(x.data().count).toBe(2);
      expect(Object.keys(x.data()).sort()).toEqual(["blockedUntil", "count", "expiresAt", "inflight", "kind", "scope", "updatedAt", "windowStart"]);
      expect(x.data().inflight).toBe(0); // 정산이 끝나면 예약이 남지 않는다
    }
  });
  it("동시 요청: 틀린 코드 14건을 한꺼번에 보내도 한도(10)를 넘는 시도는 처리되지 않는다", async () => {
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    const u = await mkUser();
    const res = await Promise.allSettled(Array.from({ length: 14 }, () => join(u, WRONG)));
    const codes = res.map((r) => (r.status === "rejected" ? (r.reason as ServerError).code : "OK"));
    expect(codes.filter((c) => c === "INVITE_INVALID").length).toBeLessThanOrEqual(10); // 본체까지 간 시도는 최대 10건
    expect(codes.filter((c) => c === "RESOURCE_EXHAUSTED").length).toBeGreaterThanOrEqual(4);
    expect(codes.every((c) => c === "INVITE_INVALID" || c === "RESOURCE_EXHAUSTED")).toBe(true);
    const doc = (await get(`rateLimits/${rateDocId(DEV_SALT, "uid", u)}`))!;
    expect(doc.count).toBeLessThanOrEqual(10);
    expect(doc.inflight).toBe(0);
    // 한도가 찬 뒤에는 맞는 코드도 막힌다
    if (doc.count >= 10) expect((await fail(join(u, code))).code).toBe("RESOURCE_EXHAUSTED");
  }, 60000);
  it("동시 요청: 성공 시도(맞는 코드)는 자리를 돌려주므로 한도에 영향이 없다", async () => {
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    const u = await mkUser();
    const res = await Promise.allSettled(Array.from({ length: 8 }, () => handlePreviewInvite(deps(), ctx(u), { code })));
    expect(res.every((r) => r.status === "fulfilled")).toBe(true);
    const doc = (await get(`rateLimits/${rateDocId(DEV_SALT, "uid", u)}`))!;
    expect(doc).toMatchObject({ count: 0, inflight: 0 });
  });
  it("시간 경계: 차단 10분은 한도에 닿은(10번째 실패) 시점부터 센다 — 첫 실패 시점이 아니다", async () => {
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    const u = await mkUser();
    const T0 = new Date("2026-11-22T03:00:00Z").getTime();
    const at = (ms: number) => ({ now: () => new Date(T0 + ms) });
    for (let i = 0; i < 9; i++) await fail(join(u, WRONG, at(i * 1000))); // 0~8초: 실패 9회
    const T10 = 9 * 60 * 1000; // 9분에 10번째 실패 → 여기서부터 10분 차단
    await fail(join(u, WRONG, at(T10)));
    const doc = (await get(`rateLimits/${rateDocId(DEV_SALT, "uid", u)}`))!;
    expect(doc.blockedUntil.toMillis()).toBe(T0 + T10 + 10 * 60 * 1000);
    // 첫 실패 기준이었다면 T0+10분에 풀린다. 지금은 아직 막혀 있다.
    const e = await fail(join(u, code, at(10 * 60 * 1000 + 1000)));
    expect(e.code).toBe("RESOURCE_EXHAUSTED");
    expect(e.details.retryAfterSeconds).toBe(Math.ceil((T10 + 10 * 60 * 1000 - (10 * 60 * 1000 + 1000)) / 1000));
    // 차단 종료 1ms 전은 막히고, 종료 시각 정확히에는 풀린다
    expect((await fail(join(u, code, at(T10 + 10 * 60 * 1000 - 1)))).code).toBe("RESOURCE_EXHAUSTED");
    expect((await join(u, code, at(T10 + 10 * 60 * 1000))).roomId).toBe(roomId);
  });
  it("창이 끝나기 전 9회 실패는 차단하지 않고, 창이 끝나면 카운터가 처음부터 다시 시작한다", async () => {
    const u = await mkUser();
    const T0 = new Date("2026-11-22T04:00:00Z").getTime();
    const at = (ms: number) => ({ now: () => new Date(T0 + ms) });
    for (let i = 0; i < 9; i++) await fail(join(u, WRONG, at(i)));
    await fail(join(u, WRONG, at(10 * 60 * 1000))); // 창 경계(첫 실패+10분): 새 창의 1회째
    expect((await get(`rateLimits/${rateDocId(DEV_SALT, "uid", u)}`))!.count).toBe(1);
  });
  it("IP 키도 한 트랜잭션에서 같이 예약·정산된다(동시 요청, 한 IP)", async () => {
    const { owner, roomId } = await mkRoom();
    await mkInvite(owner, roomId);
    const ip = randIp();
    // IP 한도(30)는 deps로 줄일 수 없어, 카운터를 한도 직전(20)으로 미리 채워 두고 동시 12건만 보낸다(한 문서 락 경합 완화).
    const now = new Date();
    const ref = db.doc(`rateLimits/${rateDocId(DEV_SALT, "ip", ip)}`);
    await ref.set({ kind: "invite", scope: "ip", count: 20, inflight: 0, blockedUntil: null, windowStart: now, updatedAt: now, expiresAt: new Date(now.getTime() + 86400000) });
    const users = await Promise.all(Array.from({ length: 12 }, () => mkUser()));
    const res = await Promise.allSettled(users.map((x) => join(x, WRONG, {}, { ip })));
    // 락 경합으로 던진 ABORTED 등은 실패로만 센다(성공·한도 초과로 분류하지 않음)
    const codes = res.map((r) => (r.status === "rejected" ? ((r.reason as ServerError).code ?? "OTHER") : "OK"));
    expect(codes.filter((c) => c === "INVITE_INVALID").length).toBeLessThanOrEqual(10); // 남은 자리 10
    expect(codes.filter((c) => c === "RESOURCE_EXHAUSTED").length).toBeGreaterThanOrEqual(2);
    // 락 경합 등 INVITE_INVALID·RESOURCE_EXHAUSTED가 아닌 실패는 1건 이하만 허용
    expect(codes.filter((c) => c !== "INVITE_INVALID" && c !== "RESOURCE_EXHAUSTED").length).toBeLessThanOrEqual(1);
    const d = (await ref.get()).data()!;
    expect(d.count).toBeLessThanOrEqual(30);
    expect(d.inflight).toBe(0);
  }, 60000);
});

describe("방 수 상한(DQ-5): 닫힌 방은 상한에서 뺀다 · 이름 없는 방 문서", () => {
  it("상한 2: 방 2개면 3번째 생성은 거절, 하나가 닫히면 다시 만들 수 있다", async () => {
    const lim = { maxRoomsPerUser: 2 };
    const u = await mkUser();
    const mk = () => handleCreateRoom(deps(lim), ctx(u), { requestId: reqId(), name: "방" });
    const a = await mk();
    await mk();
    const e = await fail(mk());
    expect(e.code).toBe("RESOURCE_EXHAUSTED");
    expect(e.details).toMatchObject({ reason: "ROOM_LIMIT", limit: 2 });
    await db.doc(`rooms/${a.roomId}`).update({ status: "closed" }); // 닫힌 방(색인은 남아 있다)
    expect((await db.collection(`users/${u}/roomIndex`).get()).size).toBe(2);
    expect((await mk()).created).toBe(true);
    await fail(mk()); // 활성 방 2개로 다시 상한
  });
  it("참여도 같은 기준: 닫힌 방이 있으면 상한이어도 참여할 수 있다", async () => {
    const lim = { maxRoomsPerUser: 1 };
    const u = await mkUser();
    const mine = await handleCreateRoom(deps(lim), ctx(u), { requestId: reqId(), name: "내 방" });
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    expect((await fail(join(u, code, lim))).code).toBe("RESOURCE_EXHAUSTED");
    await db.doc(`rooms/${mine.roomId}`).update({ status: "closed" });
    expect((await join(u, code, lim)).alreadyMember).toBe(false);
  });
  it("방 문서에 name이 없어도 joinRoom이 undefined 쓰기로 실패하지 않는다", async () => {
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    await db.doc(`rooms/${roomId}`).update({ name: FieldValue.delete() });
    const u = await mkUser();
    expect((await join(u, code)).roomId).toBe(roomId);
    expect(await get(`users/${u}/roomIndex/${roomId}`)).toMatchObject({ roomId, role: "member", name: "" });
  });
});

describe("ROOM-2 규칙 7: App Check", () => {
  it("App Check 정보가 없으면 previewInvite·joinRoom·createInvite를 거절하고 아무것도 쓰지 않는다", async () => {
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    const u = await mkUser();
    const noApp = { uid: u, app: null, ip: null };
    expect((await fail(handleJoinRoom(deps(), noApp, { requestId: reqId(), code }))).code).toBe("APP_CHECK_REQUIRED");
    expect((await fail(handlePreviewInvite(deps(), { uid: u }, { code }))).code).toBe("APP_CHECK_REQUIRED");
    expect((await fail(handleCreateInvite(deps(), { uid: owner, app: null }, { roomId }))).code).toBe("APP_CHECK_REQUIRED");
    expect((await db.doc(`rooms/${roomId}/members/${u}`).get()).exists).toBe(false);
    expect((await get(`rooms/${roomId}`))!.memberCount).toBe(1);
    // 거절은 시도 횟수로 세지 않는다(코드를 맞춰 본 것이 아니다)
    expect((await db.collection("rateLimits").get()).docs.some((d) => JSON.stringify(d.data()).includes(u))).toBe(false);
  });
  it("개발용으로 requireAppCheck:false(에뮬레이터)면 통과한다", async () => {
    const { owner, roomId } = await mkRoom();
    const { code } = await mkInvite(owner, roomId);
    const u = await mkUser();
    expect((await handleJoinRoom(deps({ requireAppCheck: false }), { uid: u }, { requestId: reqId(), code })).roomId).toBe(roomId);
  });
});

describe("renameDisplayName과의 연결 (AUTH-1 규칙 6)", () => {
  it("방 참여 후 renameDisplayName 하면 그 방 멤버 이름도 바뀐다", async () => {
    const a = await mkRoom();
    const b = await mkRoom();
    const u = await mkUser("옛이름");
    await join(u, (await mkInvite(a.owner, a.roomId)).code);
    await join(u, (await mkInvite(b.owner, b.roomId)).code);
    expect((await get(`rooms/${a.roomId}/members/${u}`))!.displayName).toBe("옛이름");
    const r = await handleRenameDisplayName(createRenameStore(db), u, { displayName: "새이름" });
    expect(r).toEqual({ displayName: "새이름", changed: true, updatedMembers: 2 });
    expect((await get(`users/${u}`))!.displayName).toBe("새이름");
    expect((await get(`rooms/${a.roomId}/members/${u}`))!.displayName).toBe("새이름");
    expect((await get(`rooms/${b.roomId}/members/${u}`))!.displayName).toBe("새이름");
    // 방장 이름은 건드리지 않는다
    expect((await get(`rooms/${a.roomId}/members/${a.owner}`))!.displayName).toBe("방장");
  });
});
