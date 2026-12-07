import { createHash, randomInt } from "node:crypto";

/**
 * 초대 코드(ROOM-2 규칙 1). Firebase에 의존하지 않는다.
 * 사람이 입력하는 짧은 코드: 헷갈리는 글자(0 O 1 I L)를 뺀 영문 대문자·숫자 10자(31^10 ≈ 2^49.5, 8자리 이상 [제안]).
 * 짧은 코드는 시도 제한(rateLimit.ts)과 App Check를 전제로 한다.
 * TODO(DQ-25): 링크용 128비트 토큰은 링크 도메인이 정해진 뒤 추가한다(지금은 코드 입력만).
 */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 10;

export function generateInviteCode(rand: (max: number) => number = (m) => randomInt(m)): string {
  let s = "";
  for (let i = 0; i < CODE_LENGTH; i++) s += CODE_ALPHABET[rand(CODE_ALPHABET.length)];
  return s;
}

/** 읽기 쉬운 묶음 표시: ABCDE-FGHJK */
export const formatInviteCode = (code: string): string => `${code.slice(0, 5)}-${code.slice(5)}`;

/** 입력 정규화(대소문자·공백·하이픈 무시). 형식이 맞지 않으면 null(호출부가 존재하지 않는 코드와 똑같이 다룬다). */
export function normalizeInviteCode(raw: string): string | null {
  const s = raw.normalize("NFC").replace(/[\s-]/g, "").toUpperCase();
  if (s.length < 8 || s.length > 64) return null;
  for (const ch of s) if (!CODE_ALPHABET.includes(ch)) return null;
  return s;
}

/** invites/{hash}의 문서 ID. 원문 코드는 어디에도 저장하지 않는다. */
export const hashInviteCode = (code: string): string => createHash("sha256").update(code).digest("hex");
