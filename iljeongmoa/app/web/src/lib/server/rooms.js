/*
 * 방·초대 함수 호출 래퍼(PRD_v3 ROOM-1~6, 4.2·4.3·4.16). 화면·컨트롤러는 server.rooms만 쓴다.
 * 서버 오류는 details.code(ServerError)로 구별해 한국어 문구로 바꾼다. 서버가 보낸 message는 화면에 쓰지 않는다.
 * 공용 toApiError(추출 함수용)를 거치지 않는다: RESOURCE_EXHAUSTED가 "사용 한도"로 나오기 때문이다.
 */
import { hasForbidden } from "./users.js";
import { newRequestId } from "../functionsClient.js";

export const ROOM_NAME_MAX = 30;
export const INVITE_TTL_DAYS = Object.freeze([1, 7, 30]);
export const DEFAULT_INVITE_TTL_DAYS = 7;

export class RoomError extends Error {
  /** code: UNAUTHENTICATED | INVALID_ARGUMENT | FAILED_PRECONDITION | RESOURCE_EXHAUSTED | PERMISSION_DENIED | INVITE_INVALID | ROOM_CLOSED | ROOM_FULL | BANNED | OWNER_MUST_TRANSFER | APP_CHECK_REQUIRED | UNAVAILABLE | NETWORK | UNKNOWN */
  constructor(code, message, details = {}) { super(message); this.name = "RoomError"; this.code = code; this.details = details; }
}

const SERVER_CODES = new Set(["UNAUTHENTICATED", "INVALID_ARGUMENT", "FAILED_PRECONDITION", "RESOURCE_EXHAUSTED", "PERMISSION_DENIED", "INVITE_INVALID", "ROOM_CLOSED", "ROOM_FULL", "BANNED", "OWNER_MUST_TRANSFER", "APP_CHECK_REQUIRED", "UNAVAILABLE", "REAUTH_REQUIRED", "OWNER_PLAN_REQUIRED"]);
const FB = { unauthenticated: "UNAUTHENTICATED", "invalid-argument": "INVALID_ARGUMENT", "failed-precondition": "FAILED_PRECONDITION", "resource-exhausted": "RESOURCE_EXHAUSTED", "permission-denied": "PERMISSION_DENIED", unavailable: "NETWORK", "deadline-exceeded": "NETWORK" };
/** App Check를 강제하는 함수(ROOM-2 규칙 7). 플랫폼이 토큰 없는 호출을 details 없이 거절하므로 이 함수들의 그 거절은 "앱 업데이트" 안내로 본다. */
const APP_CHECK_FUNCTIONS = new Set(["createInvite", "previewInvite", "joinRoom"]);
const isPlatform401 = (e) => !SERVER_CODES.has(e?.details?.code) && String(e?.code ?? "").replace(/^functions\//, "") === "unauthenticated";

/**
 * 서버·SDK 오류 → { code, message, details }. fn은 호출한 함수 이름(선택).
 * signedIn: 플랫폼이 details 없이 401을 돌려준 경우에만 쓴다. 같은 401이 App Check 토큰 문제와 로그인 만료 두 가지라서,
 * 호출자가 로그인 상태를 확인해 알려 준다(false면 "다시 로그인", 그 밖(true·모름)이면 "앱 업데이트").
 */
export function describeRoomError(err, { fn, signedIn } = {}) {
  const d = err?.details && typeof err.details === "object" ? err.details : {};
  const fbCode = String(err?.code ?? "").replace(/^functions\//, "");
  let code = SERVER_CODES.has(d.code) ? d.code : FB[fbCode];
  if (!code) code = err?.name === "TypeError" || /network|fetch/i.test(err?.message ?? "") ? "NETWORK" : "UNKNOWN";
  if (code === "UNAUTHENTICATED" && !SERVER_CODES.has(d.code) && APP_CHECK_FUNCTIONS.has(fn) && signedIn !== false) code = "APP_CHECK_REQUIRED";
  return { code, message: roomMessage(code, d), details: d };
}

function roomMessage(code, d) {
  switch (code) {
    case "INVITE_INVALID": return "초대가 만료됐어요. 초대한 사람에게 새 링크를 요청해 주세요"; // 만료·철회·없는 코드를 구별하지 않는다(4.3)
    case "ROOM_CLOSED": return "이 방은 닫혔어요";
    case "ROOM_FULL": return "방 인원이 가득 찼어요";
    case "BANNED": return "이 방에 다시 참여하려면 방장에게 문의해 주세요";
    case "APP_CHECK_REQUIRED": return "앱을 최신 버전으로 업데이트해 주세요";
    case "OWNER_MUST_TRANSFER": return "나가기 전에 새 방장을 골라 주세요.";
    case "REAUTH_REQUIRED": return "본인 확인이 필요해요. Google 계정으로 다시 확인해 주세요."; // 계정 삭제(AUTH-3 규칙 2)
    case "OWNER_PLAN_REQUIRED": return "방장인 방마다 새 방장을 정하거나 방을 닫아 주세요.";
    case "RESOURCE_EXHAUSTED":
      if (d.reason === "ROOM_LIMIT" && Number.isInteger(d.limit)) return `방은 최대 ${d.limit}개까지 참여할 수 있어요`; // 4.2
      return "잠시 후 다시 시도해 주세요"; // 시도 횟수 제한(4.3, ROOM-2 규칙 5)
    case "UNAVAILABLE": return "잠시 후 다시 시도해 주세요"; // 서버 트랜잭션 경합이 재시도 뒤에도 풀리지 않음
    case "PERMISSION_DENIED": return "이 작업을 할 수 있는 권한이 없어요.";
    case "INVALID_ARGUMENT": return d.reason === "CONFIRM_NAME_MISMATCH" ? "방 이름이 달라요. 다시 입력해 주세요." : "입력을 확인해 주세요.";
    case "FAILED_PRECONDITION": return "지금은 이 작업을 할 수 없어요. 계정을 확인한 뒤 다시 시도해 주세요.";
    case "UNAUTHENTICATED": return "로그인이 풀렸어요. 다시 로그인해 주세요.";
    case "NETWORK": return "연결되면 다시 시도해 주세요"; // 4.2: 서버 작업은 대기열에 넣지 않는다
    default: return "문제가 생겼어요. 잠시 후 다시 시도해 주세요.";
  }
}

const fail = (m, d) => { throw new RoomError("INVALID_ARGUMENT", m, d); };
const ROOM_ID = /^[A-Za-z0-9_-]{1,64}$/;
const UID = /^[A-Za-z0-9_-]{1,128}$/;
const INVITE_ID = /^[0-9a-f]{32}$/; // 서버가 주는 무작위 초대 ID(코드 해시가 아니다)

/** 방 이름 규칙(서버 parseRoomName과 같다): 1~30자, 줄바꿈·제어문자 금지. */
export function checkRoomName(raw) {
  if (typeof raw !== "string") return { ok: false, problem: "type" };
  if (hasForbidden(raw)) return { ok: false, problem: "control" };
  const value = raw.normalize("NFC").trim();
  if (!value) return { ok: false, problem: "empty" };
  if ([...value].length > ROOM_NAME_MAX) return { ok: false, problem: "too-long" };
  return { ok: true, value };
}

/** 사람이 입력한 초대 코드 모양 정리(공백·하이픈 제거, 대문자). 서버가 다시 검사한다. */
export const cleanInviteCode = (raw) => String(raw ?? "").normalize("NFC").replace(/[\s-]/g, "").toUpperCase();

/**
 * isSignedIn: (선택) 로그인이 아직 유효한지 확인하는 비동기 함수. App Check 강제 함수가 details 없이 401을 받았을 때만 부른다.
 */
export function createRoomsClient({ call, newId = newRequestId, isSignedIn = null } = {}) {
  if (typeof call !== "function") throw new Error("call 함수가 필요하다");
  const invoke = async (name, data) => {
    try { return await call(name, data); } catch (e) {
      if (e instanceof RoomError) throw e;
      let signedIn;
      if (isSignedIn && APP_CHECK_FUNCTIONS.has(name) && isPlatform401(e)) { try { signedIn = await isSignedIn(); } catch { signedIn = undefined; } }
      const r = describeRoomError(e, { fn: name, signedIn });
      throw new RoomError(r.code, r.message, r.details);
    }
  };
  const roomId = (id) => { if (typeof id !== "string" || !ROOM_ID.test(id)) fail("방을 확인해 주세요."); return id; };
  const shape = (r, keys) => { if (!r || keys.some((k) => !(k in r))) throw new RoomError("UNKNOWN", "서버 응답 형식이 올바르지 않아요."); return r; };

  return {
    /** 같은 requestId로 다시 보내면 같은 방이 돌아온다(중복 방 방지). 재시도하려면 돌려받은 requestId를 넘긴다. */
    async createRoom({ name, defaultVisibility = "busy", requestId = newId() }) {
      const n = checkRoomName(name);
      if (!n.ok) fail("방 이름은 줄바꿈 없이 1~30자로 입력해 주세요.");
      if (defaultVisibility !== "busy" && defaultVisibility !== "title") fail("공개 범위를 확인해 주세요.");
      const r = shape(await invoke("createRoom", { requestId, name: n.value, defaultVisibility }), ["roomId"]);
      return { ...r, requestId };
    },
    /** 반환 code는 이 응답에서만 볼 수 있다(원문은 서버에 저장되지 않는다). */
    async createInvite({ roomId: id, ttlDays = DEFAULT_INVITE_TTL_DAYS }) {
      if (!INVITE_TTL_DAYS.includes(ttlDays)) fail("만료 기간은 1일·7일·30일 중에서 골라 주세요.");
      return shape(await invoke("createInvite", { roomId: roomId(id), ttlDays }), ["inviteId", "code", "codeDisplay", "expiresAt"]);
    },
    async previewInvite(code) {
      const c = cleanInviteCode(code);
      if (!c) fail("초대 코드를 입력해 주세요.");
      return shape(await invoke("previewInvite", { code: c }), ["roomName", "memberCount", "maxMembers"]);
    },
    async joinRoom({ code, requestId = newId() }) {
      const c = cleanInviteCode(code);
      if (!c) fail("초대 코드를 입력해 주세요.");
      return shape(await invoke("joinRoom", { requestId, code: c }), ["roomId"]);
    },
    leaveRoom: async (id) => invoke("leaveRoom", { roomId: roomId(id) }),
    async removeMember(id, uid) {
      if (typeof uid !== "string" || !UID.test(uid)) fail("멤버를 확인해 주세요.");
      return invoke("removeMember", { roomId: roomId(id), uid });
    },
    async transferOwnership(id, toUid) {
      if (typeof toUid !== "string" || !UID.test(toUid)) fail("새 방장을 골라 주세요.");
      return invoke("transferOwnership", { roomId: roomId(id), toUid });
    },
    /** confirmName: 사용자가 다시 입력한 방 이름(서버가 비교한다). */
    async closeRoom(id, confirmName) {
      if (typeof confirmName !== "string" || !confirmName.trim()) fail("방 이름을 다시 입력해 주세요.");
      return invoke("closeRoom", { roomId: roomId(id), confirmName });
    },
    /** 방장 전용 활성 초대 목록. 코드 원문은 없다(만든 직후에만 알 수 있다). { roomId, invites:[{inviteId, createdAt, expiresAt, maxUses, useCount, revoked}] } */
    async listInvites(id) {
      const r = shape(await invoke("listInvites", { roomId: roomId(id) }), ["invites"]);
      if (!Array.isArray(r.invites)) throw new RoomError("UNKNOWN", "서버 응답 형식이 올바르지 않아요.");
      return r;
    },
    /** 방장 전용. 방과 모든 멤버의 방 목록 이름 사본이 함께 바뀐다. */
    async renameRoom(id, name) {
      const n = checkRoomName(name);
      if (!n.ok) fail("방 이름은 줄바꿈 없이 1~30자로 입력해 주세요.");
      return shape(await invoke("renameRoom", { roomId: roomId(id), name: n.value }), ["roomId", "name"]);
    },
    /**
     * 계정 삭제(AUTH-3, S-23). 서버가 모두 처리한다: 클라이언트는 문서를 지우지 않는다(규칙 1).
     * ownerPlans: [{ roomId, action:"transfer", toUid } | { roomId, action:"close" }] — 다른 멤버가 있는 내 방장 방마다 하나.
     * 최근 재인증이 없으면 REAUTH_REQUIRED, 계획이 빠지면 OWNER_PLAN_REQUIRED(details.roomIds).
     */
    async deleteAccount(ownerPlans = []) {
      if (!Array.isArray(ownerPlans)) fail("방 처리 계획을 확인해 주세요.");
      const plans = ownerPlans.map((p) => {
        const id = roomId(p?.roomId);
        if (p.action === "close") return { roomId: id, action: "close" };
        if (p.action === "transfer" && typeof p.toUid === "string" && UID.test(p.toUid)) return { roomId: id, action: "transfer", toUid: p.toUid };
        return fail("방 처리 계획을 확인해 주세요.");
      });
      return invoke("deleteAccount", { ownerPlans: plans });
    },
    async revokeInvite(id, inviteId) {
      if (typeof inviteId !== "string" || !INVITE_ID.test(inviteId)) fail("초대를 확인해 주세요.");
      return invoke("revokeInvite", { roomId: roomId(id), inviteId });
    },
  };
}
