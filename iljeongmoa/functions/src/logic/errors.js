/**
 * v3 서버 함수 공통 오류. Firebase에 의존하지 않는다(순수 로직 테스트용).
 * 래퍼(index.js)가 SERVER_ERROR_STATUS로 HttpsError 코드를 정한다.
 */
export class ServerError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

export const SERVER_ERROR_STATUS = {
  UNAUTHENTICATED: "unauthenticated",
  INVALID_ARGUMENT: "invalid-argument",
  FAILED_PRECONDITION: "failed-precondition",
  RESOURCE_EXHAUSTED: "resource-exhausted",
};

export function needUid(uid) {
  if (!uid) throw new ServerError("UNAUTHENTICATED", "로그인이 필요하다");
  return uid;
}

export function asPlainObject(data, allowed) {
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new ServerError("INVALID_ARGUMENT", "요청 본문이 객체가 아니다");
  }
  for (const k of Object.keys(data)) {
    if (!allowed.includes(k)) throw new ServerError("INVALID_ARGUMENT", `허용되지 않은 필드: ${k}`);
  }
  return data;
}
