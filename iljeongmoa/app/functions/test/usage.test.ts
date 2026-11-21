import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { consume, refund } from "../src/usage";
import { DEFAULT_CONFIG, UsageConfig } from "../src/config";

const kst = (y: number, m: number, d: number, h = 12) => new Date(Date.UTC(y, m - 1, d, h - 9));
let db: FirebaseFirestore.Firestore;
let n = 0;
const rid = () => `req-${Date.now()}-${n++}-abcdefgh`;
let uid: string;

beforeAll(() => {
  if (!getApps().length) initializeApp({ projectId: "demo-ilmoa" });
  db = getFirestore();
});
beforeEach(() => { uid = `user-${Date.now()}-${n++}`; });

describe("월 15건 (free, ai_extract)", () => {
  it("1~15번째는 성공, 16번째는 LIMIT_EXCEEDED", async () => {
    const now = kst(2026, 11, 10);
    for (let i = 1; i <= 15; i++) {
      const r = await consume(db, uid, "ai_extract", rid(), { now });
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.used).toBe(i);
    }
    const over = await consume(db, uid, "ai_extract", rid(), { now });
    expect(over.ok).toBe(false);
    if (!over.ok) { expect(over.code).toBe("LIMIT_EXCEEDED"); expect(over.limit).toBe(15); expect(over.used).toBe(15); }
  });

  it("다음 달(KST)이 되면 다시 쓸 수 있다", async () => {
    for (let i = 0; i < 15; i++) await consume(db, uid, "ai_extract", rid(), { now: kst(2026, 11, 30, 23) });
    expect((await consume(db, uid, "ai_extract", rid(), { now: kst(2026, 11, 30, 23) })).ok).toBe(false);
    expect((await consume(db, uid, "ai_extract", rid(), { now: kst(2026, 12, 1, 0) })).ok).toBe(true);
  });
});

describe("OCR 학기 3장 (free)", () => {
  it("같은 학기 안에서는 달이 바뀌어도 이어서 센다", async () => {
    await consume(db, uid, "ocr", rid(), { now: kst(2027, 3, 5) });
    await consume(db, uid, "ocr", rid(), { now: kst(2027, 5, 5) });
    const third = await consume(db, uid, "ocr", rid(), { now: kst(2027, 7, 5) });
    expect(third.ok).toBe(true);
    const fourth = await consume(db, uid, "ocr", rid(), { now: kst(2027, 8, 31, 23) });
    expect(fourth.ok).toBe(false);
  });
  it("2학기(9월)가 되면 초기화된다", async () => {
    for (let i = 0; i < 3; i++) await consume(db, uid, "ocr", rid(), { now: kst(2027, 6, 1) });
    expect((await consume(db, uid, "ocr", rid(), { now: kst(2027, 9, 1, 0) })).ok).toBe(true);
  });
});

describe("멱등성과 되돌리기", () => {
  it("같은 requestId 재시도는 이중 차감하지 않는다", async () => {
    const now = kst(2026, 11, 10), id = rid();
    const a = await consume(db, uid, "ai_extract", id, { now });
    const b = await consume(db, uid, "ai_extract", id, { now });
    expect(a.ok && a.used).toBe(1);
    expect(b.ok && b.used).toBe(1);
    expect(b.ok && b.duplicated).toBe(true);
  });
  it("refund는 한 번만 되돌리고, 환불 후에는 다시 쓸 수 있다", async () => {
    const now = kst(2026, 11, 10), id = rid();
    await consume(db, uid, "ai_extract", id, { now });
    expect((await refund(db, uid, id)).refunded).toBe(true);
    expect((await refund(db, uid, id)).refunded).toBe(false);
    const again = await consume(db, uid, "ai_extract", rid(), { now });
    expect(again.ok && again.used).toBe(1);
  });
  it("한도가 가득 찬 뒤 refund하면 한 자리가 비다", async () => {
    const now = kst(2026, 11, 10); const ids: string[] = [];
    for (let i = 0; i < 15; i++) { const id = rid(); ids.push(id); await consume(db, uid, "ai_extract", id, { now }); }
    await refund(db, uid, ids[3]);
    expect((await consume(db, uid, "ai_extract", rid(), { now })).ok).toBe(true);
    expect((await consume(db, uid, "ai_extract", rid(), { now })).ok).toBe(false);
  });
  it("잘못된 requestId는 거부한다", async () => {
    await expect(consume(db, uid, "ai_extract", "x")).rejects.toThrow();
  });
});

describe("동시 호출 경쟁", () => {
  // 에뮬레이터는 한 문서에 몰린 트랜잭션이 락 타임아웃(ABORTED)으로 끝날 수 있다.
  // 그래서 '동시에 몇 개가 성공하는가'가 아니라 '동시 차감이 한도를 넘지 않고 이중 차감이 없는가'를 검사한다.
  // ABORTED 등으로 던진 호출은 실패(미차감)로만 집계한다.
  it("한도 15에 20개를 동시에 보내도 성공 수 ≤ 15이고 문서 count == 성공 수, 이후 순차로 정확히 15까지 찬다", async () => {
    const now = kst(2026, 11, 10);
    const settled = await Promise.allSettled(Array.from({ length: 20 }, () => consume(db, uid, "ai_extract", rid(), { now })));
    const okCount = settled.filter((s) => s.status === "fulfilled" && s.value.ok).length;
    const ref = db.doc(`users/${uid}/usage/ai_extract__2026-11`);
    const count = async () => ((await ref.get()).data()?.count ?? 0) as number;
    expect(okCount).toBeGreaterThan(0);
    expect(okCount).toBeLessThanOrEqual(15);
    expect(await count()).toBe(okCount); // 이중 차감·유실 차감 없음
    // 경합 없이 남은 자리를 채우면 정확히 한도에서 멈춘다
    for (let i = okCount; i < 15; i++) expect((await consume(db, uid, "ai_extract", rid(), { now })).ok).toBe(true);
    expect((await consume(db, uid, "ai_extract", rid(), { now })).ok).toBe(false);
    expect(await count()).toBe(15);
  }, 60000);
});

describe("플랜과 설정값", () => {
  it("premium은 300건 한도, OCR은 월 10장", async () => {
    await db.doc(`users/${uid}`).set({ plan: "premium" });
    const r = await consume(db, uid, "ai_extract", rid(), { now: kst(2026, 11, 10) });
    expect(r.ok && r.limit).toBe(300);
    const o = await consume(db, uid, "ocr", rid(), { now: kst(2026, 11, 10) });
    expect(o.ok && o.limit).toBe(10);
  });
  it("체험 기간(trialEndsAt 이전)에는 trial 한도를 쓴다", async () => {
    await db.doc(`users/${uid}`).set({ trialEndsAt: Timestamp.fromDate(kst(2027, 3, 15)) });
    const r = await consume(db, uid, "ai_extract", rid(), { now: kst(2027, 3, 3) });
    expect(r.ok && r.limit).toBe(300);
    const after = await consume(db, uid, "ai_extract", rid(), { now: kst(2027, 3, 16) });
    expect(after.ok && after.limit).toBe(15);
  });
  it("설정값만 바꾸면 코드 수정 없이 한도와 단위가 바뀐다", async () => {
    const cfg: UsageConfig = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    cfg.limits.free.ai_extract = { limit: 2, window: "semester" };
    const now = kst(2026, 11, 10);
    await consume(db, uid, "ai_extract", rid(), { now, config: cfg });
    await consume(db, uid, "ai_extract", rid(), { now, config: cfg });
    const third = await consume(db, uid, "ai_extract", rid(), { now, config: cfg });
    expect(third.ok).toBe(false);
    // 학기 키로 저장되었는지
    expect((await db.doc(`users/${uid}/usage/ai_extract__2026-2H`).get()).exists).toBe(true);
  });
  it("sonnet_recheck 무료는 월 5건: 5번째까지 성공, 6번째 거절", async () => {
    const now = kst(2026, 11, 10);
    for (let i = 0; i < 5; i++) expect((await consume(db, uid, "sonnet_recheck", rid(), { now })).ok).toBe(true);
    const sixth = await consume(db, uid, "sonnet_recheck", rid(), { now });
    expect(sixth.ok).toBe(false);
    expect((await consume(db, uid, "sonnet_recheck", rid(), { now: kst(2026, 12, 1) })).ok).toBe(true); // 다음 달 초기화
  });
  it("sonnet_recheck 프리미엄은 월 30건", async () => {
    await db.doc(`users/${uid}`).set({ plan: "premium" });
    const now = kst(2026, 11, 10);
    for (let i = 0; i < 30; i++) expect((await consume(db, uid, "sonnet_recheck", rid(), { now })).ok).toBe(true);
    expect((await consume(db, uid, "sonnet_recheck", rid(), { now })).ok).toBe(false);
  }, 60000);
  it("한도를 null로 두면 집계만 한다(설정값)", async () => {
    const cfg: UsageConfig = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    cfg.limits.free.sonnet_recheck = { limit: null, window: "month" };
    for (let i = 0; i < 10; i++) await consume(db, uid, "sonnet_recheck", rid(), { now: kst(2026, 11, 10), config: cfg });
    const r = await consume(db, uid, "sonnet_recheck", rid(), { now: kst(2026, 11, 10), config: cfg });
    expect(r.ok && r.used).toBe(11);
    expect(r.ok && r.limit).toBeNull();
  });
});
