/*
 * 표시 이름 변경(AUTH-1 규칙 6, 서버 renameDisplayName) 호출과 오류 문구.
 * 공용 toApiError는 추출 함수용이라 이 함수의 오류를 잘못 번역한다(RESOURCE_EXHAUSTED → "사용 한도", FAILED_PRECONDITION → "문제가 생겼어요").
 * 그래서 이름 변경 전용 매핑을 따로 둔다. PRD_v3에는 이 오류의 문구가 없어 아래는 [제안] 문구다.
 *  - FAILED_PRECONDITION: users/{uid} 문서가 아직 없음(첫 로그인 생성 전).
 *  - RESOURCE_EXHAUSTED(details.rooms): 내 방이 너무 많아 한 번에(500쓰기) 못 바꿈.
 */
import { checkDisplayName } from "./users.js";

export class RenameError extends Error {
  /** code: UNAUTHENTICATED | INVALID_ARGUMENT | FAILED_PRECONDITION | RESOURCE_EXHAUSTED | NETWORK | UNKNOWN */
  constructor(code, message, details = {}) { super(message); this.name = "RenameError"; this.code = code; this.details = details; }
}

const CODES = new Set(["UNAUTHENTICATED", "INVALID_ARGUMENT", "FAILED_PRECONDITION", "RESOURCE_EXHAUSTED", "UNAVAILABLE"]);
// details.code가 UNAVAILABLE이면 서버의 경합 재시도 실패(잠시 후 재시도). SDK 코드만 unavailable이면 연결 문제(NETWORK).
const FB = { unauthenticated: "UNAUTHENTICATED", "invalid-argument": "INVALID_ARGUMENT", "failed-precondition": "FAILED_PRECONDITION", "resource-exhausted": "RESOURCE_EXHAUSTED", unavailable: "NETWORK", "deadline-exceeded": "NETWORK" };

const MESSAGES = {
  UNAUTHENTICATED: "로그인이 필요해요.",
  INVALID_ARGUMENT: "이름은 줄바꿈 없이 1~20자로 입력해 주세요.",
  FAILED_PRECONDITION: "계정 정보를 아직 찾지 못했어요. 다시 로그인한 뒤 시도해 주세요.",
  RESOURCE_EXHAUSTED: "참여 중인 방이 너무 많아 이름을 한 번에 바꿀 수 없어요. 방을 정리한 뒤 다시 시도해 주세요.",
  UNAVAILABLE: "잠시 후 다시 시도해 주세요.",
  NETWORK: "연결되면 다시 시도해 주세요",
  UNKNOWN: "문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
};

export function describeRenameError(err) {
  const d = err?.details && typeof err.details === "object" ? err.details : {};
  let code = CODES.has(d.code) ? d.code : FB[String(err?.code ?? "").replace(/^functions\//, "")];
  if (!code) code = err?.name === "TypeError" || /network|fetch/i.test(err?.message ?? "") ? "NETWORK" : "UNKNOWN";
  return { code, message: MESSAGES[code], details: d };
}

export function createRenameClient({ call }) {
  if (typeof call !== "function") throw new Error("call 함수가 필요하다");
  return {
    /** 반환: { displayName, changed, updatedMembers }. 실패는 RenameError. */
    async renameDisplayName(raw) {
      const n = checkDisplayName(raw);
      if (!n.ok) throw new RenameError("INVALID_ARGUMENT", MESSAGES.INVALID_ARGUMENT, { problem: n.problem });
      try { return await call("renameDisplayName", { displayName: n.value }); } catch (e) {
        const r = describeRenameError(e);
        throw new RenameError(r.code, r.message, r.details);
      }
    },
  };
}
