import { describe, it, expect } from "vitest";
import { createMockServer } from "./mock.js";
import { describeRoomError, RoomError, checkRoomName, cleanInviteCode, createRoomsClient } from "./rooms.js";
import { describeRenameError, RenameError } from "./rename.js";
import { ApiClientError, toApiError } from "../functionsClient.js";

const fbErr = (status, code, details = {}) => Object.assign(new Error("서버 문구(화면에 쓰지 않음)"), { code: `functions/${status}`, details: { ...details, ...(code ? { code } : {}) } });
const ME = { uid: "u-me", displayName: "나" };

async function setup(opts = {}) {
  const m = createMockServer({ user: ME, rooms: true, ...opts });
  m.backends.docs.set("users/u-me", { displayName: "나", schemaRev: 3 });
  return m;
}

describe("방 오류 문구(PRD 4.2·4.3·4.16)", () => {
  it.each([
    [fbErr("failed-precondition", "INVITE_INVALID"), "초대가 만료됐어요. 초대한 사람에게 새 링크를 요청해 주세요"],
    [fbErr("failed-precondition", "ROOM_CLOSED"), "이 방은 닫혔어요"],
    [fbErr("failed-precondition", "ROOM_FULL"), "방 인원이 가득 찼어요"],
    [fbErr("permission-denied", "BANNED"), "이 방에 다시 참여하려면 방장에게 문의해 주세요"],
    [fbErr("failed-precondition", "APP_CHECK_REQUIRED"), "앱을 최신 버전으로 업데이트해 주세요"],
    [fbErr("failed-precondition", "OWNER_MUST_TRANSFER"), "나가기 전에 새 방장을 골라 주세요."],
    [fbErr("resource-exhausted", "RESOURCE_EXHAUSTED", { reason: "RATE_LIMITED", retryAfterSeconds: 30 }), "잠시 후 다시 시도해 주세요"],
    [fbErr("resource-exhausted", "RESOURCE_EXHAUSTED", { reason: "ROOM_LIMIT", limit: 20 }), "방은 최대 20개까지 참여할 수 있어요"],
    [fbErr("invalid-argument", "INVALID_ARGUMENT", { reason: "CONFIRM_NAME_MISMATCH" }), "방 이름이 달라요. 다시 입력해 주세요."],
    [fbErr("unavailable", "UNAVAILABLE", { reason: "CONTENTION" }), "잠시 후 다시 시도해 주세요"], // 서버 트랜잭션 경합(details.code 우선)
    [fbErr("unavailable"), "연결되면 다시 시도해 주세요"],
    [new TypeError("Failed to fetch"), "연결되면 다시 시도해 주세요"],
    [new Error("???"), "문제가 생겼어요. 잠시 후 다시 시도해 주세요."],
  ])("%#", (err, message) => { expect(describeRoomError(err).message).toBe(message); });

  it("RESOURCE_EXHAUSTED는 '사용 한도'로 나오지 않는다", () => {
    const e = fbErr("resource-exhausted", "RESOURCE_EXHAUSTED", { reason: "RATE_LIMITED" });
    expect(describeRoomError(e).message).not.toContain("사용 한도");
    expect(toApiError(e).message).toContain("사용 한도"); // 공용 매핑은 이렇게 되므로 방 함수는 쓰지 않는다
  });

  it("App Check를 강제하는 함수의 details 없는 unauthenticated 거절은 앱 업데이트 안내", () => {
    const platform = Object.assign(new Error("Unauthenticated"), { code: "functions/unauthenticated" });
    expect(describeRoomError(platform, { fn: "joinRoom" }).code).toBe("APP_CHECK_REQUIRED");
    expect(describeRoomError(platform, { fn: "joinRoom" }).message).toBe("앱을 최신 버전으로 업데이트해 주세요");
    expect(describeRoomError(platform, { fn: "leaveRoom" }).code).toBe("UNAUTHENTICATED");
    // 서버가 details.code로 로그인 필요를 알렸다면 그대로 둔다.
    expect(describeRoomError(fbErr("unauthenticated", "UNAUTHENTICATED"), { fn: "joinRoom" }).code).toBe("UNAUTHENTICATED");
  });
});

describe("방 이름·코드 입력", () => {
  it("방 이름 1~30자, 줄바꿈·제어문자 금지", () => {
    expect(checkRoomName("  독서모임 ")).toEqual({ ok: true, value: "독서모임" });
    expect(checkRoomName("가".repeat(31)).ok).toBe(false);
    expect(checkRoomName("가".repeat(30)).ok).toBe(true);
    expect(checkRoomName("  ").ok).toBe(false);
    expect(checkRoomName("a\nb").ok).toBe(false);
  });
  it("초대 코드는 공백·하이픈을 지우고 대문자로", () => { expect(cleanInviteCode(" abcde-fghjk ")).toBe("ABCDEFGHJK"); });
});

describe("server.rooms 래퍼 + 모의 서버", () => {
  it("createRoom → 방 만들기·같은 requestId는 같은 방", async () => {
    const { server, backends } = await setup();
    const a = await server.rooms.createRoom({ name: " 독서모임 ", requestId: "req-00000001" });
    const b = await server.rooms.createRoom({ name: "독서모임", requestId: "req-00000001" });
    expect(a.roomId).toBe(b.roomId);
    expect(b.created).toBe(false);
    expect(backends.log.functions[0]).toEqual(["createRoom", { requestId: "req-00000001", name: "독서모임", defaultVisibility: "busy" }]);
    expect((await server.firestore.listRoomIndex("u-me")).map((r) => r.name)).toEqual(["독서모임"]);
  });

  it("잘못된 입력은 서버를 부르기 전에 막는다", async () => {
    const { server, backends } = await setup();
    await expect(server.rooms.createRoom({ name: "" })).rejects.toBeInstanceOf(RoomError);
    await expect(server.rooms.createInvite({ roomId: "r1", ttlDays: 3 })).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    await expect(server.rooms.previewInvite("  - ")).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    await expect(server.rooms.revokeInvite("r1", "nothex")).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    await expect(server.rooms.closeRoom("r1", " ")).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    expect(backends.log.functions).toEqual([]);
  });

  it("초대 만들기·미리보기·참여·철회", async () => {
    const m = await setup();
    const { server, backends } = m;
    const { roomId } = await server.rooms.createRoom({ name: "방" });
    const inv = await server.rooms.createInvite({ roomId, ttlDays: 1 });
    expect(inv.codeDisplay).toMatch(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/);
    // 다른 사람이 참여
    backends.docs.set("users/u-b", { displayName: "비" });
    backends.setUser({ uid: "u-b", displayName: "비" });
    const p = await server.rooms.previewInvite(inv.codeDisplay.toLowerCase());
    expect(p).toMatchObject({ roomName: "방", ownerName: "나", memberCount: 1, alreadyMember: false });
    expect(await server.rooms.joinRoom({ code: inv.code })).toMatchObject({ roomId, alreadyMember: false });
    expect(await server.rooms.joinRoom({ code: inv.code })).toMatchObject({ alreadyMember: true });
    expect((await server.firestore.listMembers(roomId)).map((x) => x.uid)).toEqual(["u-me", "u-b"]);
    // 방장이 철회하면 이후 미리보기는 거절(만료와 같은 문구)
    backends.setUser(ME);
    await server.rooms.revokeInvite(roomId, inv.inviteId);
    backends.docs.set("users/u-c", { displayName: "씨" });
    backends.setUser({ uid: "u-c", displayName: "씨" });
    const err = await server.rooms.previewInvite(inv.code).catch((e) => e);
    expect(err).toBeInstanceOf(RoomError);
    expect(err.code).toBe("INVITE_INVALID");
    expect(err.message).toBe("초대가 만료됐어요. 초대한 사람에게 새 링크를 요청해 주세요");
  });

  it("방장 나가기 거절 → 소유권 이전 → 나가기, 내보내기, 방 닫기", async () => {
    const m = await setup();
    const { server, backends } = m;
    const { roomId } = await server.rooms.createRoom({ name: "모임" });
    const inv = await server.rooms.createInvite({ roomId });
    for (const u of ["u-b", "u-c"]) { backends.docs.set(`users/${u}`, { displayName: u }); backends.setUser({ uid: u, displayName: u }); await server.rooms.joinRoom({ code: inv.code }); }
    backends.setUser(ME);
    await expect(server.rooms.leaveRoom(roomId)).rejects.toMatchObject({ code: "OWNER_MUST_TRANSFER" });
    await server.rooms.transferOwnership(roomId, "u-b");
    expect(await server.rooms.leaveRoom(roomId)).toMatchObject({ left: true, closed: false });
    backends.setUser({ uid: "u-b" });
    await server.rooms.removeMember(roomId, "u-c");
    backends.docs.set("users/u-c", { displayName: "u-c" }); backends.setUser({ uid: "u-c" });
    await expect(server.rooms.joinRoom({ code: inv.code })).rejects.toMatchObject({ code: "BANNED" });
    backends.setUser({ uid: "u-b" });
    await expect(server.rooms.closeRoom(roomId, "다른 이름")).rejects.toMatchObject({ code: "INVALID_ARGUMENT", message: "방 이름이 달라요. 다시 입력해 주세요." });
    expect(await server.rooms.closeRoom(roomId, " 모임 ")).toMatchObject({ closed: true });
    await expect(server.rooms.createInvite({ roomId })).rejects.toMatchObject({ code: "ROOM_CLOSED" });
  });

  it("인원 상한·방 수 상한", async () => {
    const m = await setup({ rooms: { maxMembers: 1, maxRoomsPerUser: 1 } });
    const { server, backends } = m;
    const { roomId } = await server.rooms.createRoom({ name: "하나" });
    await expect(server.rooms.createRoom({ name: "둘" })).rejects.toMatchObject({ code: "RESOURCE_EXHAUSTED", message: "방은 최대 1개까지 참여할 수 있어요" });
    const inv = await server.rooms.createInvite({ roomId });
    backends.docs.set("users/u-b", { displayName: "비" }); backends.setUser({ uid: "u-b" });
    await expect(server.rooms.joinRoom({ code: inv.code })).rejects.toMatchObject({ code: "ROOM_FULL" });
  });

  it("주입한 시도 제한·App Check 오류가 한국어 문구로 나온다", async () => {
    const { server, backends } = await setup();
    backends.failNext("callable", fbErr("resource-exhausted", "RESOURCE_EXHAUSTED", { reason: "RATE_LIMITED" }));
    await expect(server.rooms.previewInvite("ABCDEFGHJK")).rejects.toMatchObject({ code: "RESOURCE_EXHAUSTED", message: "잠시 후 다시 시도해 주세요" });
    backends.failNext("callable", Object.assign(new Error("x"), { code: "functions/unauthenticated" }));
    await expect(server.rooms.previewInvite("ABCDEFGHJK")).rejects.toMatchObject({ code: "APP_CHECK_REQUIRED", message: "앱을 최신 버전으로 업데이트해 주세요" });
  });
});

describe("이름 변경 전용 오류 매핑", () => {
  it("RESOURCE_EXHAUSTED(방이 너무 많음)는 '사용 한도'가 아니다", () => {
    const e = fbErr("resource-exhausted", "RESOURCE_EXHAUSTED", { rooms: 600 });
    expect(describeRenameError(e).message).toBe("참여 중인 방이 너무 많아 이름을 한 번에 바꿀 수 없어요. 방을 정리한 뒤 다시 시도해 주세요.");
    expect(describeRenameError(e).message).not.toContain("사용 한도");
  });
  it("FAILED_PRECONDITION(사용자 문서 없음)은 '문제가 생겼어요'가 아니다", () => {
    const m = describeRenameError(fbErr("failed-precondition", "FAILED_PRECONDITION")).message;
    expect(m).toBe("계정 정보를 아직 찾지 못했어요. 다시 로그인한 뒤 시도해 주세요.");
    expect(m).not.toContain("문제가 생겼어요");
  });
  it.each([
    [fbErr("unauthenticated", "UNAUTHENTICATED"), "UNAUTHENTICATED", "로그인이 필요해요."],
    [fbErr("invalid-argument", "INVALID_ARGUMENT"), "INVALID_ARGUMENT", "이름은 줄바꿈 없이 1~20자로 입력해 주세요."],
    [fbErr("unavailable"), "NETWORK", "연결되면 다시 시도해 주세요"],
    [fbErr("unavailable", "UNAVAILABLE", { reason: "CONTENTION" }), "UNAVAILABLE", "잠시 후 다시 시도해 주세요."],
    [new Error("?"), "UNKNOWN", "문제가 생겼어요. 잠시 후 다시 시도해 주세요."],
  ])("%#", (err, code, message) => { expect(describeRenameError(err)).toMatchObject({ code, message }); });

  it("server.rename: 입력 검사 후 서버 호출, 서버 오류는 RenameError", async () => {
    const { server, backends } = await setup();
    backends.results.renameDisplayName = (d) => ({ displayName: d.displayName, changed: true, updatedMembers: 2 });
    expect(await server.rename.renameDisplayName("  새 이름 ")).toMatchObject({ displayName: "새 이름" });
    expect(backends.log.functions.at(-1)).toEqual(["renameDisplayName", { displayName: "새 이름" }]);
    await expect(server.rename.renameDisplayName("줄\n바꿈")).rejects.toBeInstanceOf(RenameError);
    expect(backends.log.functions).toHaveLength(1);
    backends.failNext("callable", fbErr("resource-exhausted", "RESOURCE_EXHAUSTED", { rooms: 600 }));
    const err = await server.rename.renameDisplayName("새 이름").catch((e) => e);
    expect(err).toBeInstanceOf(RenameError);
    expect(err).not.toBeInstanceOf(ApiClientError);
    expect(err.code).toBe("RESOURCE_EXHAUSTED");
    expect(err.message).toContain("방이 너무 많아");
  });
});

describe("listInvites·renameRoom 래퍼(P0-2 후속)", () => {
  it("listInvites: 활성 초대 목록(코드·해시 없음), 철회하면 사라진다", async () => {
    const { server, backends } = await setup();
    const { roomId } = await server.rooms.createRoom({ name: "방" });
    const inv = await server.rooms.createInvite({ roomId });
    expect(inv.inviteId).toMatch(/^[0-9a-f]{32}$/);
    const r = await server.rooms.listInvites(roomId);
    expect(r.invites).toHaveLength(1);
    expect(r.invites[0]).toMatchObject({ inviteId: inv.inviteId, useCount: 0, maxUses: null, revoked: false });
    expect(JSON.stringify(r)).not.toContain(inv.code);
    expect(backends.log.functions.at(-1)).toEqual(["listInvites", { roomId }]);
    await server.rooms.revokeInvite(roomId, inv.inviteId);
    expect((await server.rooms.listInvites(roomId)).invites).toEqual([]);
  });
  it("listInvites: 방장이 아니면 PERMISSION_DENIED, 잘못된 roomId는 서버를 부르기 전에 막는다", async () => {
    const { server, backends } = await setup();
    const { roomId } = await server.rooms.createRoom({ name: "방" });
    backends.docs.set("users/u-b", { displayName: "비" }); backends.setUser({ uid: "u-b" });
    await expect(server.rooms.listInvites(roomId)).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    const n = backends.log.functions.length;
    await expect(server.rooms.listInvites("../x")).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    expect(backends.log.functions.length).toBe(n);
  });
  it("renameRoom: 입력 검사 뒤 서버 호출, 멤버의 방 목록 이름도 바뀐다", async () => {
    const { server, backends } = await setup();
    const { roomId } = await server.rooms.createRoom({ name: "옛 이름" });
    const inv = await server.rooms.createInvite({ roomId });
    backends.docs.set("users/u-b", { displayName: "비" }); backends.setUser({ uid: "u-b" });
    await server.rooms.joinRoom({ code: inv.code });
    await expect(server.rooms.renameRoom(roomId, "x")).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    backends.setUser(ME);
    await expect(server.rooms.renameRoom(roomId, "  ")).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    expect(await server.rooms.renameRoom(roomId, " 새 이름 ")).toMatchObject({ roomId, name: "새 이름" });
    for (const u of ["u-me", "u-b"]) expect((await server.firestore.listRoomIndex(u)).map((x) => x.name)).toEqual(["새 이름"]);
  });
  it("revokeInvite는 64자 해시 모양을 서버로 보내지 않는다(초대 ID는 32자)", async () => {
    const { server, backends } = await setup();
    await expect(server.rooms.revokeInvite("r1", "a".repeat(64))).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    expect(backends.log.functions).toEqual([]);
  });
});

describe("401 구분: App Check(앱 업데이트) vs 로그인 만료(다시 로그인)", () => {
  const platform = () => Object.assign(new Error("Unauthenticated"), { code: "functions/unauthenticated" });
  const client = (isSignedIn) => createRoomsClient({ call: async () => { throw platform(); }, isSignedIn });
  it("로그인이 만료됐으면 다시 로그인 안내", async () => {
    const e = await client(async () => false).previewInvite("ABCDEFGHJK").catch((x) => x);
    expect(e).toMatchObject({ code: "UNAUTHENTICATED", message: "로그인이 풀렸어요. 다시 로그인해 주세요." });
  });
  it("로그인이 유효하면 앱 업데이트 안내", async () => {
    const e = await client(async () => true).joinRoom({ code: "ABCDEFGHJK" }).catch((x) => x);
    expect(e).toMatchObject({ code: "APP_CHECK_REQUIRED", message: "앱을 최신 버전으로 업데이트해 주세요" });
  });
  it("로그인 확인이 없거나 실패하면 이전처럼 앱 업데이트 안내", async () => {
    expect((await client(null).createInvite({ roomId: "r1" }).catch((x) => x)).code).toBe("APP_CHECK_REQUIRED");
    expect((await client(async () => { throw new Error("x"); }).createInvite({ roomId: "r1" }).catch((x) => x)).code).toBe("APP_CHECK_REQUIRED");
  });
  it("App Check를 강제하지 않는 함수의 401은 로그인 확인 없이 다시 로그인 안내", async () => {
    let asked = 0;
    const e = await client(async () => { asked++; return true; }).leaveRoom("r1").catch((x) => x);
    expect(e.code).toBe("UNAUTHENTICATED");
    expect(asked).toBe(0);
  });
  it("서버가 details.code로 알린 UNAUTHENTICATED는 그대로", () => {
    expect(describeRoomError(fbErr("unauthenticated", "UNAUTHENTICATED"), { fn: "joinRoom", signedIn: true }).code).toBe("UNAUTHENTICATED");
    expect(describeRoomError(platform(), { fn: "joinRoom", signedIn: false }).code).toBe("UNAUTHENTICATED");
    expect(describeRoomError(platform(), { fn: "joinRoom" }).code).toBe("APP_CHECK_REQUIRED");
  });
});
