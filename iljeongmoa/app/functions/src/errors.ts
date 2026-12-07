/**
 * v3 서버 함수 공통 오류. Firebase에 의존하지 않는다(순수 로직 테스트용).
 * 래퍼(index.ts)가 SERVER_ERROR_STATUS로 HttpsError 코드를 정한다.
 */
export type ServerErrorCode =
  | "UNAUTHENTICATED"
  | "INVALID_ARGUMENT"
  | "FAILED_PRECONDITION"
  | "RESOURCE_EXHAUSTED"
  | "PERMISSION_DENIED"
  // 방·초대(ROOM-1~6). 클라이언트는 details.code로 문구를 고른다(4.3 표).
  | "INVITE_INVALID" // 없음·만료·철회를 구별하지 않는다(ROOM-2 규칙 4)
  | "ROOM_CLOSED"
  | "ROOM_FULL"
  | "BANNED"
  | "OWNER_MUST_TRANSFER" // 방장은 다른 멤버가 있으면 나갈 수 없다(ROOM-4 규칙 3)
  | "APP_CHECK_REQUIRED"
  // 계정 삭제(AUTH-3 규칙 2)
  | "REAUTH_REQUIRED" // 최근 재인증이 없다
  | "OWNER_PLAN_REQUIRED" // 방장 방의 이전·닫기 계획이 빠졌다(details.roomIds)
  | "UNAVAILABLE"; // 트랜잭션 락 경합이 재시도 뒤에도 풀리지 않음(txRetry.ts). 잠시 후 다시 시도.

export class ServerError extends Error {
  readonly code: ServerErrorCode;
  readonly details: Record<string, unknown>;
  constructor(code: ServerErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.code = code;
    // 기존 함수(ApiError)와 같은 모양: details에는 항상 code가 들어간다.
    this.details = { ...details, code };
  }
}

export const SERVER_ERROR_STATUS = {
  UNAUTHENTICATED: "unauthenticated",
  INVALID_ARGUMENT: "invalid-argument",
  FAILED_PRECONDITION: "failed-precondition",
  RESOURCE_EXHAUSTED: "resource-exhausted",
  PERMISSION_DENIED: "permission-denied",
  INVITE_INVALID: "failed-precondition",
  ROOM_CLOSED: "failed-precondition",
  ROOM_FULL: "failed-precondition",
  BANNED: "permission-denied",
  OWNER_MUST_TRANSFER: "failed-precondition",
  APP_CHECK_REQUIRED: "failed-precondition",
  REAUTH_REQUIRED: "failed-precondition",
  OWNER_PLAN_REQUIRED: "failed-precondition",
  UNAVAILABLE: "unavailable",
} as const satisfies Record<ServerErrorCode, string>;

export function needUid(uid: string | null | undefined): string {
  if (!uid) throw new ServerError("UNAUTHENTICATED", "로그인이 필요하다");
  return uid;
}

export function asPlainObject(data: unknown, allowed: string[]): Record<string, unknown> {
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new ServerError("INVALID_ARGUMENT", "요청 본문이 객체가 아니다");
  }
  for (const k of Object.keys(data)) {
    if (!allowed.includes(k)) throw new ServerError("INVALID_ARGUMENT", `허용되지 않은 필드: ${k}`);
  }
  return data as Record<string, unknown>;
}
