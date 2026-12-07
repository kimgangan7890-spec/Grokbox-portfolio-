import { describe, it, expect } from "vitest";
import { createFunctionsClient, describeError, toApiError, newRequestId, ApiClientError, LIMITS } from "./functionsClient.js";

const usage = { used: 1, limit: 15, remaining: 14, resetsAt: "2026-11-30T15:00:00.000Z" };
const jpeg = (bytes = 300) => { const b = Buffer.alloc(bytes); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; return b.toString("base64"); };
function make(reply) { const calls = []; const client = createFunctionsClient({ call: async (n, d) => { calls.push([n, d]); return typeof reply === "function" ? reply(n, d) : reply; }, newId: () => "id-abcdefgh-1" }); return { client, calls }; }
const err = async (p) => { try { await p; } catch (e) { return e; } throw new Error("성공하면 안 됨"); };

describe("requestId", () => {
  it("API.md 형식(8~128자 영문·숫자·_·-)이다", () => { for (let i = 0; i < 20; i++) expect(newRequestId()).toMatch(/^[A-Za-z0-9_-]{8,128}$/); });
  it("crypto.randomUUID가 없어도 만들어진다", () => expect(newRequestId({ getRandomValues: (a) => a.fill(7) })).toMatch(/^[a-f0-9]{32}$/));
});

describe("extractFromText", () => {
  it("정해진 필드만 보낸다(집 주소·학기 구간 같은 다른 값은 싣지 않음)", async () => {
    const { client, calls } = make({ items: [{ title: "a" }], usage });
    const r = await client.extractFromText({ source: "kakao", text: "목 3시", received: "2026-11-09", home: "서울시 ...", semesterFrom: "2026-03-01" });
    expect(calls).toEqual([["extractFromText", { requestId: "id-abcdefgh-1", source: "kakao", text: "목 3시", received: "2026-11-09" }]]);
    expect(r).toMatchObject({ items: [{ title: "a" }], usage, requestId: "id-abcdefgh-1", truncated: false });
  });
  it("received가 없으면 키 자체를 보내지 않는다", async () => {
    const { client, calls } = make({ items: [], usage }); await client.extractFromText({ source: "text", text: "x" });
    expect("received" in calls[0][1]).toBe(false);
  });
  it("재시도할 때 같은 requestId를 넘길 수 있다", async () => {
    const { client, calls } = make({ items: [], usage }); await client.extractFromText({ source: "mail", text: "x", requestId: "retry-1234567" });
    expect(calls[0][1].requestId).toBe("retry-1234567");
  });
  it("4000자 넘는 글은 잘라 보내고 truncated로 알린다", async () => {
    const { client, calls } = make({ items: [], usage }); const r = await client.extractFromText({ source: "mail", text: "가".repeat(4500) });
    expect([...calls[0][1].text].length).toBe(LIMITS.maxTextChars); expect(r.truncated).toBe(true);
  });
  it("잘못된 입력은 서버를 부르지 않고 INVALID_ARGUMENT", async () => {
    const { client, calls } = make({ items: [], usage });
    for (const bad of [{ source: "x", text: "a" }, { source: "mail", text: "  " }, { source: "mail", text: 5 }, { source: "mail", text: "a", received: "11/09" }]) expect((await err(client.extractFromText(bad))).code).toBe("INVALID_ARGUMENT");
    expect(calls.length).toBe(0);
  });
});

describe("extractFromImage", () => {
  it("순수 base64 JPEG만 보낸다", async () => {
    const { client, calls } = make({ items: [], usage }); const data = jpeg();
    await client.extractFromImage({ imageBase64: data }); expect(calls[0]).toEqual(["extractFromImage", { requestId: "id-abcdefgh-1", imageBase64: data }]);
  });
  it("data: 접두사, JPEG 아님, 깨진 base64, 3MB 초과는 보내지 않는다", async () => {
    const { client, calls } = make({ items: [], usage });
    for (const bad of ["data:image/jpeg;base64," + jpeg(), btoa("PNGPNGPNG"), "abc", "", jpeg(LIMITS.maxImageBytes + 10)]) expect((await err(client.extractFromImage({ imageBase64: bad }))).code, bad.slice(0, 20)).toBe("INVALID_ARGUMENT");
    expect(calls.length).toBe(0);
  });
  it("정확히 3MB는 통과한다", async () => {
    const { client, calls } = make({ items: [], usage }); await client.extractFromImage({ imageBase64: jpeg(LIMITS.maxImageBytes) }); expect(calls.length).toBe(1);
  });
});

describe("getUsage", () => {
  it("종류별 남은 횟수를 돌려준다", async () => {
    const { client, calls } = make({ usage: { ai_extract: usage, ocr: { ...usage, limit: 3, remaining: 2 } } });
    expect((await client.getUsage()).ocr.remaining).toBe(2); expect(calls[0]).toEqual(["getUsage", {}]);
  });
});

describe("오류 처리", () => {
  it("API.md의 details.code를 우선해 코드로 바꾼다", async () => {
    const { client } = make(() => { throw Object.assign(new Error("x"), { code: "functions/resource-exhausted", details: { code: "LIMIT_EXCEEDED", kind: "ai_extract", used: 15, limit: 15, resetsAt: "2026-11-30T15:00:00.000Z" } }); });
    const e = await err(client.extractFromText({ source: "mail", text: "a" }));
    expect(e).toBeInstanceOf(ApiClientError); expect(e.code).toBe("LIMIT_EXCEEDED"); expect(e.details.limit).toBe(15);
    expect(describeError(e)).toMatchObject({ action: "wait", message: "사용 한도를 다 썼어요. 12월 1일에 초기화돼요." }); // 한국 시간 기준
  });
  it("Firebase 코드만 있어도 매핑한다", () => {
    expect(toApiError({ code: "functions/unauthenticated" }).code).toBe("UNAUTHENTICATED");
    expect(toApiError({ code: "unavailable" }).code).toBe("NETWORK");
    expect(toApiError(new TypeError("Failed to fetch")).code).toBe("NETWORK");
    expect(toApiError(new Error("???")).code).toBe("UNKNOWN");
  });
  it("안내 문구에 서버 원문을 그대로 쓰지 않고, 동작을 정한다", () => {
    expect(describeError({ code: "UNAUTHENTICATED" }).action).toBe("login");
    expect(describeError({ code: "INVALID_ARGUMENT" }).action).toBe("fix-input");
    expect(describeError({ code: "EXTRACTION_FAILED" })).toMatchObject({ action: "retry" });
    expect(describeError(toApiError({ message: "stack: secret", code: "internal" })).message).not.toContain("secret");
    expect(describeError({ code: "LIMIT_EXCEEDED", details: {} }).message).toBe("사용 한도를 다 썼어요.");
  });
  it("서버 응답 모양이 이상하면 UNKNOWN", async () => {
    for (const reply of [{}, { items: "x", usage }, { items: [], usage: { used: "1" } }, null]) expect((await err(make(reply).client.extractFromText({ source: "mail", text: "a" }))).code).toBe("UNKNOWN");
  });
  it("call을 주지 않으면 만들 수 없다", () => expect(() => createFunctionsClient({})).toThrow());
});
