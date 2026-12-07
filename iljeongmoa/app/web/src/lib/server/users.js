/*
 * 표시 이름 규칙(PRD_v3 AUTH-1 규칙 5). 서버 app/functions/src/displayName.ts와 같은 규칙·같은 예시를 쓴다.
 * 1~20자(코드 포인트), 줄바꿈·제어문자·방향 제어 문자 금지, NFC·앞뒤 공백 제거.
 */
export const DISPLAY_NAME_MAX = 20;
// C0·C1 제어문자, 줄·문단 구분자(U+2028·2029), 방향 제어 문자(U+202A~202E, U+2066~2069).
// 정규식 리터럴 안에 줄 구분자 글자가 그대로 들어가면 문법 오류라서, 코드 포인트 범위를 숫자로 비교한다.
const RANGES = [[0x00, 0x1f], [0x7f, 0x9f], [0x2028, 0x2029], [0x202a, 0x202e], [0x2066, 0x2069]];
export const hasForbidden = (s) => { for (const ch of s) { const c = ch.codePointAt(0); if (RANGES.some(([a, b]) => c >= a && c <= b)) return true; } return false; };

/** 정규화한 이름 또는 문제 종류("type" | "empty" | "too-long" | "control"). */
export function checkDisplayName(raw) {
  if (typeof raw !== "string") return { ok: false, problem: "type" };
  if (hasForbidden(raw)) return { ok: false, problem: "control" };
  const value = raw.normalize("NFC").trim();
  if (!value) return { ok: false, problem: "empty" };
  if ([...value].length > DISPLAY_NAME_MAX) return { ok: false, problem: "too-long" };
  return { ok: true, value };
}
