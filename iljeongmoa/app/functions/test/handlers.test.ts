import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { ApiError, ExtractRequest, Extractor, handleExtractFromImage, handleExtractFromText, handleGetUsage } from "../src/handlers";
import { consume, RESULT_TTL_MS, STALE_MS } from "../src/usage";

const kst = (y: number, m: number, d: number, h = 12) => new Date(Date.UTC(y, m - 1, d, h - 9));
const now = () => kst(2026, 11, 10);
let db: FirebaseFirestore.Firestore;
let n = 0;
let uid: string;
const rid = () => `req-${Date.now()}-${n++}-abcdefgh`;
const jpeg = (bytes = 300) => { const b = Buffer.alloc(bytes); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; return b.toString("base64"); };
const ok: Extractor = async () => [{ title: "팀플", date: "2026-11-12" }];
const text = (extra: object = {}) => ({ requestId: rid(), source: "kakao", text: "목요일 3시 팀플", ...extra });
const deps = (extractor?: Extractor) => ({ db, extractor, now });
const fail = async (p: Promise<unknown>) => { try { await p; } catch (e) { return e as ApiError; } throw new Error("실패해야 하는 호출이 성공했다"); };
const countDocs = async (kind: string) => (await db.collection(`users/${uid}/usage`).get()).docs.filter((d) => d.id.startsWith(kind)).map((d) => d.data().count as number);

beforeAll(() => { if (!getApps().length) initializeApp({ projectId: "demo-ilmoa" }); db = getFirestore(); });
beforeEach(() => { uid = `user-${Date.now()}-${n++}`; });

describe("공통: 로그인과 입력 검증", () => {
  it("로그인 없으면 UNAUTHENTICATED이고 아무것도 차감하지 않는다", async () => {
    for (const call of [() => handleExtractFromText(deps(ok), undefined, text()), () => handleExtractFromImage(deps(ok), null, { requestId: rid(), imageBase64: jpeg() }), () => handleGetUsage(deps(), "", {})]) {
      expect((await fail(call())).code).toBe("UNAUTHENTICATED");
    }
    expect((await db.collection(`users/${uid}/usage`).get()).size).toBe(0);
  });
  it("잘못된 입력은 INVALID_ARGUMENT이고 추출기도 차감도 일어나지 않는다", async () => {
    let called = 0; const spy: Extractor = async () => { called++; return []; };
    for (const bad of [text({ semesterFrom: "2026-03-01" }), text({ requestId: "짧음" }), text({ source: "x" }), text({ text: "  " }), "문자열", null]) {
      const e = await fail(handleExtractFromText(deps(spy), uid, bad)); expect(e.code).toBe("INVALID_ARGUMENT");
    }
    for (const bad of [{ requestId: rid(), imageBase64: "data:image/jpeg;base64," + jpeg() }, { requestId: rid(), imageBase64: Buffer.from("PNGDATA!!").toString("base64") }, { requestId: rid(), imageBase64: jpeg(), semesterUntil: "x" }]) {
      expect((await fail(handleExtractFromImage(deps(spy), uid, bad))).code).toBe("INVALID_ARGUMENT");
    }
    expect(called).toBe(0); expect((await db.collection(`users/${uid}/usage`).get()).size).toBe(0);
  });
});

describe("extractFromText", () => {
  it("결과가 저장된 같은 요청은 추출기를 한 번만 부르고 저장된 결과를 반환한다", async () => {
    let called = 0;
    const spy: Extractor = async () => [{ title: `일정 ${++called}` }];
    const body = text();
    const first = await handleExtractFromText(deps(spy), uid, body);
    const second = await handleExtractFromText(deps(spy), uid, body);
    expect(called).toBe(1);
    expect(second.items).toEqual(first.items);
    expect(second.usage.used).toBe(1);
    expect(await countDocs("ai_extract")).toEqual([1]);
    const saved = (await db.doc(`users/${uid}/usageRequests/${body.requestId}`).get()).data()!;
    expect(saved.items).toEqual(first.items);
    expect(saved.completedAt.toDate()).toEqual(now());
    expect(saved.refunded).toBe(false);
  });
  it("결과가 없는 중복 요청은 ALREADY_IN_PROGRESS이고 추출기를 부르지 않는다", async () => {
    let called = 0;
    const spy: Extractor = async () => { called++; return []; };
    const body = text();
    await consume(db, uid, "ai_extract", body.requestId, { now: now() });
    const e = await fail(handleExtractFromText(deps(spy), uid, body));
    expect(e.code).toBe("ALREADY_IN_PROGRESS");
    expect(e.message).toBe("같은 요청을 처리하고 있다. 잠시 후 다시 시도해 달라");
    expect(called).toBe(0);
    expect(await countDocs("ai_extract")).toEqual([1]);
  });
  it("환불된 같은 요청은 추출기를 다시 부르고 성공 결과를 저장한다", async () => {
    const body = text();
    const boom: Extractor = async () => { throw new Error("추출 실패"); };
    expect((await fail(handleExtractFromText(deps(boom), uid, body))).code).toBe("EXTRACTION_FAILED");
    expect(await countDocs("ai_extract")).toEqual([0]);
    const requestRef = db.doc(`users/${uid}/usageRequests/${body.requestId}`);
    await requestRef.set({ items: [{ title: "이전 결과" }], completedAt: kst(2026, 11, 9) }, { merge: true });
    let called = 0;
    const spy: Extractor = async () => { called++; return [{ title: "새 결과" }]; };
    const result = await handleExtractFromText(deps(spy), uid, body);
    expect(called).toBe(1);
    expect(result.items).toEqual([{ title: "새 결과" }]);
    expect(result.usage.used).toBe(1);
    expect(await countDocs("ai_extract")).toEqual([1]);
    const saved = (await requestRef.get()).data()!;
    expect(saved.items).toEqual(result.items);
    expect(saved.completedAt.toDate()).toEqual(now());
    expect(saved.refunded).toBe(false);
  });
  it("성공하면 항목과 남은 횟수를 돌려주고 ai_extract 1회만 차감한다", async () => {
    const r = await handleExtractFromText(deps(ok), uid, text());
    expect(r.items).toEqual([{ title: "팀플", date: "2026-11-12" }]);
    expect(r.usage).toMatchObject({ used: 1, limit: 15, remaining: 14 });
    expect(r.usage.resetsAt).toBe("2026-11-30T15:00:00.000Z");
    expect(await countDocs("ai_extract")).toEqual([1]);
  });
  it("같은 requestId로 재시도해도 이중 차감되지 않는다", async () => {
    const body = text(); await handleExtractFromText(deps(ok), uid, body); const again = await handleExtractFromText(deps(ok), uid, body);
    expect(again.usage.used).toBe(1); expect(await countDocs("ai_extract")).toEqual([1]);
  });
  it("추출기가 연결되지 않았거나 실패하면 EXTRACTION_FAILED이고 차감을 되돌린다", async () => {
    const e1 = await fail(handleExtractFromText(deps(), uid, text()));
    expect(e1.code).toBe("EXTRACTION_FAILED"); expect(await countDocs("ai_extract")).toEqual([0]);
    const boom: Extractor = async () => { throw new Error("secret detail"); };
    const e2 = await fail(handleExtractFromText(deps(boom), uid, text()));
    expect(e2.code).toBe("EXTRACTION_FAILED"); expect(e2.message).not.toContain("secret"); expect(await countDocs("ai_extract")).toEqual([0]);
    const bad = (async () => ({ nope: 1 })) as unknown as Extractor;
    expect((await fail(handleExtractFromText(deps(bad), uid, text()))).code).toBe("EXTRACTION_FAILED"); expect(await countDocs("ai_extract")).toEqual([0]);
  });
  it("실패 뒤 같은 requestId로 다시 보내면 정상 처리되고 한 번만 차감된다", async () => {
    const body = text(); await fail(handleExtractFromText(deps(), uid, body));
    const r = await handleExtractFromText(deps(ok), uid, body); expect(r.usage.used).toBe(1); expect(await countDocs("ai_extract")).toEqual([1]);
  });
  it("16번째는 LIMIT_EXCEEDED와 details를 주고 추출기를 부르지 않는다", async () => {
    for (let i = 0; i < 15; i++) await handleExtractFromText(deps(ok), uid, text());
    let called = 0; const spy: Extractor = async () => { called++; return []; };
    const e = await fail(handleExtractFromText(deps(spy), uid, text()));
    expect(e.code).toBe("LIMIT_EXCEEDED"); expect(e.details).toEqual({ kind: "ai_extract", used: 15, limit: 15, resetsAt: "2026-11-30T15:00:00.000Z" });
    expect(called).toBe(0);
  });
  it("4000자를 넘는 본문은 잘라서 추출기에 넘긴다", async () => {
    let seen: ExtractRequest | null = null; const spy: Extractor = async (r) => { seen = r; return []; };
    await handleExtractFromText(deps(spy), uid, text({ text: "가".repeat(5000), received: "2026-11-09" }));
    expect(seen).toMatchObject({ kind: "text", source: "kakao", received: "2026-11-09" });
    expect([...(seen as unknown as { text: string }).text].length).toBe(4000);
  });
});

describe("extractFromImage", () => {
  it("ocr 횟수를 따로 차감한다(무료 학기 3장)", async () => {
    for (let i = 1; i <= 3; i++) { const r = await handleExtractFromImage(deps(ok), uid, { requestId: rid(), imageBase64: jpeg() }); expect(r.usage).toMatchObject({ used: i, limit: 3 }); }
    const e = await fail(handleExtractFromImage(deps(ok), uid, { requestId: rid(), imageBase64: jpeg() }));
    expect(e.code).toBe("LIMIT_EXCEEDED"); expect(e.details.kind).toBe("ocr");
    expect(await countDocs("ai_extract")).toEqual([]);
  });
  it("실패하면 되돌린다", async () => {
    expect((await fail(handleExtractFromImage(deps(), uid, { requestId: rid(), imageBase64: jpeg() }))).code).toBe("EXTRACTION_FAILED");
    expect(await countDocs("ocr")).toEqual([0]);
  });
});

describe("getUsage", () => {
  it("차감 없이 종류별 남은 횟수를 보여 주고 문서를 만들지 않는다", async () => {
    const r = await handleGetUsage(deps(), uid, {});
    expect(r.usage.ai_extract).toMatchObject({ used: 0, limit: 15, remaining: 15 });
    expect(r.usage.ocr).toMatchObject({ used: 0, limit: 3, remaining: 3 });
    expect((await db.collection(`users/${uid}/usage`).get()).size).toBe(0);
    await handleExtractFromText(deps(ok), uid, text());
    expect((await handleGetUsage(deps(), uid, undefined)).usage.ai_extract).toMatchObject({ used: 1, remaining: 14 });
  });
  it("입력이 있으면 거절한다", async () => {
    expect((await fail(handleGetUsage(deps(), uid, { kind: "ocr" }))).code).toBe("INVALID_ARGUMENT");
  });
});

describe("requestId 중복 처리 보완", () => {
  const reqDoc = (id: string) => db.doc(`users/${uid}/usageRequests/${id}`);
  // 결과 저장(set)만 실패시키는 db. 나머지는 실제 Firestore로 위임한다.
  const failingSetDb = () => new Proxy(db, {
    get: (t, k) => k === "doc"
      ? (path: string) => new Proxy(t.doc(path), { get: (r, p) => p === "set" ? async () => { throw new Error("저장 실패"); } : Reflect.get(r, p, r) })
      : Reflect.get(t, k, t),
  });
  const stale = () => new Date(now().getTime() - STALE_MS - 1000);

  it("결과 저장이 실패하면 환불하고 처리 중 표시를 지우며, 같은 requestId로 다시 처리할 수 있다", async () => {
    const body = text();
    const e = await fail(handleExtractFromText({ db: failingSetDb(), extractor: ok, now }, uid, body));
    expect(e.code).toBe("EXTRACTION_FAILED");
    expect(await countDocs("ai_extract")).toEqual([0]);
    const left = (await reqDoc(body.requestId).get()).data()!;
    expect(left.refunded).toBe(true);
    expect(left.startedAt).toBeUndefined();
    const r = await handleExtractFromText(deps(ok), uid, body);
    expect(r.usage.used).toBe(1);
    expect(await countDocs("ai_extract")).toEqual([1]);
  });

  it("5분 넘게 멈춘 요청은 추가 차감 없이 다시 추출하고 startedAt을 갱신한다", async () => {
    const body = text();
    await consume(db, uid, "ai_extract", body.requestId, { now: stale() });
    let called = 0; const spy: Extractor = async () => { called++; return [{ title: "재실행" }]; };
    const r = await handleExtractFromText(deps(spy), uid, body);
    expect(called).toBe(1);
    expect(r.items).toEqual([{ title: "재실행" }]);
    expect(r.usage.used).toBe(1);
    expect(await countDocs("ai_extract")).toEqual([1]);
    expect((await reqDoc(body.requestId).get()).data()!.startedAt.toDate()).toEqual(now());
  });

  it("멈춘 요청을 동시에 재실행해도 한 번만 추출한다", async () => {
    const body = text();
    await consume(db, uid, "ai_extract", body.requestId, { now: stale() });
    let called = 0; const spy: Extractor = async () => { called++; await new Promise((r) => setTimeout(r, 50)); return [{ title: "x" }]; };
    const results = await Promise.allSettled([handleExtractFromText(deps(spy), uid, body), handleExtractFromText(deps(spy), uid, body)]);
    expect(called).toBe(1);
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect(await countDocs("ai_extract")).toEqual([1]);
  });

  it("5분 안의 처리 중 요청은 ALREADY_IN_PROGRESS이고 추출기를 부르지 않는다", async () => {
    const body = text();
    await consume(db, uid, "ai_extract", body.requestId, { now: new Date(now().getTime() - STALE_MS + 1000) });
    let called = 0; const spy: Extractor = async () => { called++; return []; };
    expect((await fail(handleExtractFromText(deps(spy), uid, body))).code).toBe("ALREADY_IN_PROGRESS");
    expect(called).toBe(0);
  });

  it("결과와 함께 expiresAt(now+24시간)을 저장한다", async () => {
    const body = text();
    await handleExtractFromText(deps(ok), uid, body);
    expect((await reqDoc(body.requestId).get()).data()!.expiresAt.toDate()).toEqual(new Date(now().getTime() + RESULT_TTL_MS));
  });

  it("expiresAt이 지난 결과는 돌려주지 않고 추가 차감 없이 다시 추출한다", async () => {
    const body = text();
    await handleExtractFromText(deps(ok), uid, body);
    let called = 0; const spy: Extractor = async () => { called++; return [{ title: "새 결과" }]; };
    const later = () => new Date(now().getTime() + RESULT_TTL_MS + 1000);
    const r = await handleExtractFromText({ db, extractor: spy, now: later }, uid, body);
    expect(called).toBe(1);
    expect(r.items).toEqual([{ title: "새 결과" }]);
    expect(await countDocs("ai_extract")).toEqual([1]);
    expect((await reqDoc(body.requestId).get()).data()!.expiresAt.toDate()).toEqual(new Date(later().getTime() + RESULT_TTL_MS));
  });

  it("보관 기간 안의 결과는 그대로 돌려준다", async () => {
    const body = text();
    await handleExtractFromText(deps(ok), uid, body);
    const soon = () => new Date(now().getTime() + RESULT_TTL_MS - 1000);
    let called = 0; const spy: Extractor = async () => { called++; return []; };
    const r = await handleExtractFromText({ db, extractor: spy, now: soon }, uid, body);
    expect(called).toBe(0);
    expect(r.items).toEqual([{ title: "팀플", date: "2026-11-12" }]);
  });
});
