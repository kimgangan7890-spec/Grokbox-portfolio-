import { ServerError } from "./errors";

/**
 * PRD_v3 AUTH-1 규칙 5: 표시 이름 1~20자, 줄바꿈·제어문자 금지.
 * 길이는 코드 포인트 수로 센다. Firestore 규칙 size()와 이모지 결합 문자에서 셈이 다를 수 있다(확인 필요).
 * 규칙이 더 엄격하면 규칙이 거절하므로 안전한 쪽이다.
 */
export const DISPLAY_NAME_MAX = 20;
// C0·C1 제어문자, 줄·문단 구분자(U+2028·2029), 방향 제어 문자(U+202A-202E, U+2066-2069).
// 소스에 줄 구분자 문자가 그대로 들어가면 정규식 리터럴이 깨지므로 이스케이프 문자열로 만든다.
const FORBIDDEN = new RegExp("[\\u0000-\\u001F\\u007F-\\u009F\\u2028\\u2029\\u202A-\\u202E\\u2066-\\u2069]");

export const hasForbiddenChar = (s: string): boolean => FORBIDDEN.test(s);

/** 정규화(NFC, 앞뒤 공백 제거)한 이름 또는 문제 종류("type"|"empty"|"too-long"|"control") */
export type DisplayNameCheck =
  | { ok: true; value: string }
  | { ok: false; problem: "type" | "empty" | "too-long" | "control" };

export function checkDisplayName(raw: unknown): DisplayNameCheck {
  if (typeof raw !== "string") return { ok: false, problem: "type" };
  if (FORBIDDEN.test(raw)) return { ok: false, problem: "control" };
  const value = raw.normalize("NFC").trim();
  if (!value) return { ok: false, problem: "empty" };
  if ([...value].length > DISPLAY_NAME_MAX) return { ok: false, problem: "too-long" };
  return { ok: true, value };
}

export function validateDisplayName(raw: unknown): string {
  const r = checkDisplayName(raw);
  if (!r.ok) {
    throw new ServerError("INVALID_ARGUMENT", "표시 이름은 줄바꿈·제어문자 없이 1~20자여야 한다", { problem: r.problem });
  }
  return r.value;
}
