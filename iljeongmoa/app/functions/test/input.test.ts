import { describe, it, expect } from "vitest";
import { parseTextInput, parseImageInput } from "../src/input";
import { INPUT_LIMITS, DEFAULT_LIMITS } from "../src/config";
import { UsageError } from "../src/usage";

const rid = "req-12345678";
const jpeg = (bytes: number) => {
  const b = Buffer.alloc(bytes, 1); b[0] = 0xff; b[1] = 0xd8;
  return b.toString("base64");
};
const bad = (fn: () => unknown) => {
  try { fn(); } catch (e) { expect(e).toBeInstanceOf(UsageError); expect((e as UsageError).code).toBe("INVALID_ARGUMENT"); return; }
  throw new Error("거절되지 않았다");
};

describe("extractFromImage 입력", () => {
  it("정상 입력과 정확히 3MB는 통과", () => {
    expect(parseImageInput({ requestId: rid, imageBase64: jpeg(1000) }).bytes).toBe(1000);
    expect(parseImageInput({ requestId: rid, imageBase64: jpeg(INPUT_LIMITS.maxImageBytes) }).bytes).toBe(INPUT_LIMITS.maxImageBytes);
  });
  it("3MB를 1바이트라도 넘으면 INVALID_ARGUMENT", () => {
    bad(() => parseImageInput({ requestId: rid, imageBase64: jpeg(INPUT_LIMITS.maxImageBytes + 1) }));
    bad(() => parseImageInput({ requestId: rid, imageBase64: jpeg(INPUT_LIMITS.maxImageBytes * 3) }));
  });
  it("semesterFrom·semesterUntil을 보내면 거절", () => {
    bad(() => parseImageInput({ requestId: rid, imageBase64: jpeg(100), semesterFrom: "2026-03-01", semesterUntil: "2026-08-31" }));
    bad(() => parseImageInput({ requestId: rid, imageBase64: jpeg(100), semesterFrom: "2026-03-01" }));
  });
  it("그 밖의 잘못된 입력은 거절", () => {
    bad(() => parseImageInput({ requestId: "짧음", imageBase64: jpeg(100) }));
    bad(() => parseImageInput({ requestId: rid }));
    bad(() => parseImageInput({ requestId: rid, imageBase64: "data:image/jpeg;base64," + jpeg(100) }));
    bad(() => parseImageInput({ requestId: rid, imageBase64: Buffer.from("not a jpeg at all").toString("base64") }));
    bad(() => parseImageInput(null));
  });
});

describe("extractFromText 입력", () => {
  it("4000자까지는 그대로, 넘으면 4000자로 자르고 표시", () => {
    expect(parseTextInput({ requestId: rid, source: "mail", text: "가".repeat(4000) }).truncated).toBe(false);
    const r = parseTextInput({ requestId: rid, source: "mail", text: "가".repeat(4001) });
    expect([...r.text].length).toBe(4000); expect(r.truncated).toBe(true);
  });
  it("잘못된 source·빈 본문·알 수 없는 필드·학기 필드는 거절", () => {
    bad(() => parseTextInput({ requestId: rid, source: "sms", text: "a" }));
    bad(() => parseTextInput({ requestId: rid, source: "mail", text: "  " }));
    bad(() => parseTextInput({ requestId: rid, source: "mail", text: "a", homeAddress: "x" }));
    bad(() => parseTextInput({ requestId: rid, source: "mail", text: "a", semesterFrom: "2026-03-01" }));
    bad(() => parseTextInput({ requestId: rid, source: "mail", text: "a", received: "11/5" }));
  });
});

describe("sonnet_recheck 한도 기본값", () => {
  it("무료 월 5건, 프리미엄 월 30건", () => {
    expect(DEFAULT_LIMITS.free.sonnet_recheck).toEqual({ limit: 5, window: "month" });
    expect(DEFAULT_LIMITS.premium.sonnet_recheck).toEqual({ limit: 30, window: "month" });
  });
});
