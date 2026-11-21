import { describe, expect, it } from "vitest";
import { CODE_ALPHABET, CODE_LENGTH, formatInviteCode, generateInviteCode, hashInviteCode, normalizeInviteCode } from "../src/invite";
import { rateDocId, rateKeys } from "../src/rateLimit";
import { SERVER_ERROR_STATUS } from "../src/errors";

// 에뮬레이터 없이 도는 단위 테스트
describe("초대 코드 (ROOM-2 규칙 1)", () => {
  it("헷갈리는 글자(0 O 1 I L)가 없고 8자리 이상이다", () => {
    expect(CODE_LENGTH).toBeGreaterThanOrEqual(8);
    for (const ch of "01OIL") expect(CODE_ALPHABET).not.toContain(ch);
    for (let i = 0; i < 200; i++) {
      const c = generateInviteCode();
      expect(c).toHaveLength(CODE_LENGTH);
      for (const ch of c) expect(CODE_ALPHABET).toContain(ch);
    }
  });
  it("무작위: 200개가 모두 다르다", () => {
    expect(new Set(Array.from({ length: 200 }, () => generateInviteCode())).size).toBe(200);
  });
  it("정규화: 대소문자·공백·하이픈 무시, 형식이 틀리면 null", () => {
    expect(normalizeInviteCode(" abcde-fghjk ")).toBe("ABCDEFGHJK");
    expect(normalizeInviteCode(formatInviteCode("ABCDEFGHJK"))).toBe("ABCDEFGHJK");
    expect(normalizeInviteCode("ABC")).toBeNull();
    expect(normalizeInviteCode("ABCDEFGHI0")).toBeNull(); // I, 0은 알파벳에 없다
    expect(normalizeInviteCode("가".repeat(10))).toBeNull();
  });
  it("해시는 고정 길이 hex이고 원문을 포함하지 않는다", () => {
    const h = hashInviteCode("ABCDEFGHJK");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain("ABCDEFGHJK");
  });
});

describe("rateLimits 키", () => {
  it("문서 ID는 uid·IP 원문을 담지 않고, 범위와 솔트가 다르면 달라진다", () => {
    const a = rateDocId("salt", "uid", "user-1");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toContain("user-1");
    expect(rateDocId("salt", "ip", "user-1")).not.toBe(a);
    expect(rateDocId("salt2", "uid", "user-1")).not.toBe(a);
  });
  it("IP가 없으면 uid 키만 쓴다. 수치는 uid 10·IP 30", () => {
    expect(rateKeys("u", null).map((k) => [k.scope, k.max])).toEqual([["uid", 10]]);
    expect(rateKeys("u", "1.2.3.4").map((k) => [k.scope, k.max])).toEqual([["uid", 10], ["ip", 30]]);
  });
});

describe("오류 상태 매핑", () => {
  it("새 코드가 모두 HttpsError 상태로 매핑된다", () => {
    expect(SERVER_ERROR_STATUS.INVITE_INVALID).toBe("failed-precondition");
    expect(SERVER_ERROR_STATUS.PERMISSION_DENIED).toBe("permission-denied");
    expect(SERVER_ERROR_STATUS.APP_CHECK_REQUIRED).toBe("failed-precondition");
  });
});
