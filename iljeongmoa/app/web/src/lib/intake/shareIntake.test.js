import { describe, it, expect } from "vitest";
import { findDateExpr, findTime, resolveDateExpr } from "./relativeDate.js";
import { createMockExtractCall, ruleExtract, MAX_CACHED_RESULTS } from "./mockExtractor.js";
import { createFunctionsClient, ApiClientError } from "../functionsClient.js";
import { createIntakeController, checkPayload, intakeRequestId, mergeIntoPending, rebaseCandidate, toCandidates, kstYmd,
  previewDates, INTAKE_LIMITS, JOURNAL_KEY } from "./shareIntake.js";
import { toPayload, createShareBridge } from "./shareBridge.js";
import { emptyState } from "../store.js";

// 2026-11-15 10:00 KST
const AT = Date.UTC(2026, 10, 15, 1, 0);
const memStore = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

function setup({ fail, delay, journal = memStore(), clock = { t: AT } } = {}) {
  const mock = createMockExtractCall({ fail, delay });
  const client = createFunctionsClient({ call: mock.call });
  let state = emptyState();
  let n = 0, discards = 0;
  const discardedIds = [];
  const sent = [];
  const c = createIntakeController({
    extract: (req) => { sent.push(req); return client.extractFromText({ source: "text", ...req }); },
    commit: (fn) => { state = fn(state); }, journal, now: () => clock.t, newId: () => `id${++n}`,
    onDiscard: async (id) => { discards += 1; discardedIds.push(id); },
  });
  return { c, mock, sent, journal, clock, discardedIds, get state() { return state; }, get discards() { return discards; } };
}
const share = (text, receivedAt = AT) => ({ origin: "share", receivedAt, items: [{ type: "text", mime: "text/plain", text }] });

describe("상대 날짜(기준일 계산)", () => {
  it("내일·모레·다음 주 화·이번 주 금·M월 D일을 기준일로 계산한다", () => {
    const ref = "2026-11-10"; // 화
    expect(findDateExpr("내일 15시 회의", ref).date).toBe("2026-11-11");
    expect(findDateExpr("모레 보자", ref).date).toBe("2026-11-12");
    expect(findDateExpr("다음 주 화 7시 저녁", ref).date).toBe("2026-11-17");
    expect(findDateExpr("담주 화요일 발표", ref).date).toBe("2026-11-17");
    expect(findDateExpr("이번 주 금요일 마감", ref).date).toBe("2026-11-13");
    expect(findDateExpr("다다음 주 월 시험", ref).date).toBe("2026-11-23");
    expect(findDateExpr("3일 후 제출", ref).date).toBe("2026-11-13");
    expect(findDateExpr("1월 3일 모임", ref).date).toBe("2027-01-03"); // 연도 없음 → 기준일 이후 가장 가까운 날
    expect(findDateExpr("12/24 파티", ref).date).toBe("2026-12-24");
  });
  it("요일만 있는 표현은 애매로 표시하고 일요일 한 글자('할 일')는 날짜로 보지 않는다", () => {
    expect(findDateExpr("토 3시 만나", "2026-11-10")).toMatchObject({ date: "2026-11-14", unsure: true });
    expect(findDateExpr("오늘 할 일 정리", "2026-11-10")).toMatchObject({ expr: "오늘", date: "2026-11-10" });
    expect(findDateExpr("할 일 있어", "2026-11-10")).toBeNull();
  });
  it("시간 표현", () => {
    expect(findTime("내일 오후 3시 반")?.time).toBe("15:30");
    expect(findTime("15:00 회의")?.time).toBe("15:00");
    expect(findTime("2시간 걸려")).toBeNull();
    expect(findTime("다음 주 화 7시 3인 저녁")).toMatchObject({ time: "07:00", unsure: true });
    expect(findTime("3시 5명")).toMatchObject({ time: "03:00", unsure: true });
    expect(findTime("7시 30분")).toMatchObject({ time: "07:30" });
    expect(findTime("7:30")).toMatchObject({ time: "07:30" });
    expect(findTime("오후 7시 30 저녁")).toMatchObject({ time: "19:30", unsure: false });
    expect(findTime("오후 7시30")).toMatchObject({ time: "19:30", unsure: false });
    expect(findTime("오후 7시 30분")).toMatchObject({ time: "19:30", unsure: false });
    expect(findTime("오후 7시 3인")).toMatchObject({ time: "19:00", unsure: true });
    expect(findTime("오후 3시 5명")).toMatchObject({ time: "15:00", unsure: true });
    expect(findTime("오후 7시 75")).toMatchObject({ time: "19:00", unsure: true });
    // 조사가 붙은 분("30에", "30부터")은 분으로 읽는다
    expect(findTime("저녁 7시 30에 만나")).toMatchObject({ time: "19:30", unsure: false });
    for (const t of ["오후 7시 30부터", "오후 7시 30까지", "오후 7시 30쯤", "오후 7시 30경", "오후 7시 30에서 봐", "오후 7시 30부터는"])
      expect(findTime(t)).toMatchObject({ time: "19:30", unsure: false });
    expect(findTime("오후 7시 75에")).toMatchObject({ time: "19:00", unsure: true });
    expect(ruleExtract("다음 주 화 7시 3인 저녁", "2026-11-15")[0]).toMatchObject({ title: "3인 저녁", start: null, timeUnsure: true });
    expect(findTime("밤 12시")).toMatchObject({ time: "00:00", dayOffset: 1 });
    expect(findTime("오전 12시")?.time).toBe("00:00");
    expect(findTime("낮 12시")?.time).toBe("12:00");
    expect(findTime("오후 12시")?.time).toBe("12:00");
  });
  it("연도 없는 지난 월일은 다음 해 날짜를 유지하되 애매로 표시한다", () => {
    expect(findDateExpr("11/10 회의", "2026-11-15")).toMatchObject({ date: "2027-11-10", unsure: true });
    expect(findDateExpr("11월 10일 회의", "2026-11-15")).toMatchObject({ date: "2027-11-10", unsure: true });
  });
  it("PRD 2.7 예: 11-10 작성 공지 '내일 15시'를 11-15에 받아도 기준일 11-10이면 11-11, 지난 날짜로 애매", async () => {
    const t = setup();
    await t.c.open(share("내일 15시 동아리 회의", Date.UTC(2026, 10, 15, 3)));
    expect(t.c.view().referenceDate).toBe("2026-11-15"); // 받은 날은 기본 후보일 뿐
    t.c.setReference("2026-11-10");
    await t.c.confirm();
    expect(t.state.pending).toHaveLength(1);
    expect(t.state.pending[0]).toMatchObject({ date: "2026-11-11", start: "15:00", received: "2026-11-10", unsure: false, dateExpr: "내일" });
    expect(t.state.pending[0].date < "2026-11-15").toBe(true); // 확인함 카드가 "이미 지난 날짜"와 기준일을 글자로 보여 준다
  });
  it("미리보기에서 기준일을 바꾸면 다시 계산된다", async () => {
    const t = setup();
    await t.c.open(share("다음 주 화 7시 저녁"));
    expect(t.c.view().dates[0]).toMatchObject({ expr: "다음 주 화", date: "2026-11-17" }); // 기준 11-15(일)
    t.c.setReference("2026-11-20");
    expect(t.c.view().dates[0].date).toBe("2026-11-24");
    expect(t.sent).toHaveLength(0); // 기준일 확인 전 전송 0
  });
  it("확인함 후보의 받은 날을 고치면 날짜가 다시 계산된다", () => {
    const p = { title: "회의", date: "2026-11-16", dateExpr: "내일", received: "2026-11-15", unsure: false };
    expect(rebaseCandidate(p, "2026-11-20")).toMatchObject({ date: "2026-11-21", received: "2026-11-20", unsure: false });
    expect(resolveDateExpr("다음 주 화", "2026-11-20")).toBe("2026-11-24");
    expect(rebaseCandidate(p, "잘못")).toBe(p);
    expect(rebaseCandidate({ ...p, date: "2026-11-17", timeDayOffset: 1 }, "2026-11-20").date).toBe("2026-11-22");
  });
  it("받은 시각은 KST 날짜로 기준일 기본값이 된다", () => {
    expect(kstYmd(Date.UTC(2026, 10, 14, 15, 30))).toBe("2026-11-15"); // UTC 14일 15:30 = KST 15일 00:30
  });
});

describe("미리보기 확인 뒤에만 추출·확인함만", () => {
  it("공유 도착만으로는 전송 0·저장 일정 0, 확인하면 확인함에만 들어간다", async () => {
    const t = setup();
    await t.c.open(share("내일 3시 스터디\n모레 저녁 7시 회식"));
    expect(t.sent).toHaveLength(0);
    expect(t.c.view()).toMatchObject({ state: "preview", referenceConfirmed: false, previewConfirmed: false });
    await t.c.confirm();
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({ received: "2026-11-15" });
    expect(t.state.events).toHaveLength(0);
    expect(t.state.pending.map((p) => [p.title, p.date, p.start, p.unsure, p.timeUnsure])).toEqual([["스터디", "2026-11-16", null, true, true], ["회식", "2026-11-17", "19:00", false, false]]);
    expect(t.c.view()).toMatchObject({ state: "done", result: { added: 2, skipped: 0 }, text: "" });
  });
  it("미리보기에서 글을 고치면 고친 글만 보낸다(새 revision)", async () => {
    const t = setup();
    await t.c.open(share("내일 3시 스터디 010-1234-5678 김OO"));
    const rev = t.c.view().inputRevision;
    t.c.setText("내일 3시 스터디");
    expect(t.c.view().inputRevision).toBe(rev + 1);
    await t.c.confirm();
    expect(t.sent[0].text).toBe("내일 3시 스터디");
  });
});

describe("취소/재실행", () => {
  it("미리보기 취소: 전송 0, 원문 폐기·네이티브 해제, 재실행 세션에 이전 원문이 섞이지 않는다", async () => {
    const t = setup();
    await t.c.open(share("내일 비밀 약속"));
    await t.c.cancel();
    expect(t.sent).toHaveLength(0);
    expect(t.c.view()).toMatchObject({ state: "cancelled", text: "", cleanup: "ok" });
    expect(t.c.hasResidue()).toBe(false);
    expect(t.discards).toBe(1);
    const first = t.c.view().inputSessionId;
    await t.c.open(share("모레 2시 면접"));
    expect(t.c.view().inputSessionId).not.toBe(first);
    expect(t.c.view().text).toBe("모레 2시 면접");
    await t.c.confirm();
    expect(t.sent.map((x) => x.text)).toEqual(["모레 2시 면접"]);
    expect(t.state.pending.map((p) => p.title)).toEqual(["면접"]);
  });
  it("추출 중 취소하면 늦게 온 결과는 확인함에 넣지 않는다", async () => {
    let release;
    const t = setup({ delay: () => new Promise((r) => { release = r; }) });
    await t.c.open(share("내일 3시 스터디"));
    const p = t.c.confirm();
    await Promise.resolve();
    await t.c.cancel();
    release();
    await p;
    expect(t.state.pending).toHaveLength(0);
    expect(t.c.view().state).toBe("cancelled");
  });
  it("추출 중 새 공유가 오면 이전 세션은 취소·폐기되고 결과가 섞이지 않는다", async () => {
    let release;
    const t = setup({ delay: () => new Promise((r) => { release = r; }) });
    await t.c.open(share("내일 3시 스터디"));
    const p = t.c.confirm();
    await Promise.resolve();
    await t.c.open(share("모레 회식"));
    release(); await p;
    expect(t.state.pending).toHaveLength(0);
    expect(t.c.view()).toMatchObject({ state: "preview", text: "모레 회식" });
  });
  it("이전 세션 정리는 수신 ID로 한정해 새 공유를 남긴다", async () => {
    const t = setup();
    await t.c.open({ ...share("내일 회의"), inputSessionId: "old" });
    await t.c.open({ ...share("모레 면접"), inputSessionId: "new" });
    expect(t.discardedIds).toEqual(["old"]);
    expect(t.c.view()).toMatchObject({ inputSessionId: "new", text: "모레 면접" });
    await t.c.cancel();
    expect(t.discardedIds).toEqual(["old", "new"]);
  });
  it("같은 수신 ID가 재전달되어도 새 미리보기로 만들지 않는다", async () => {
    const t = setup();
    await t.c.open({ ...share("내일 회의"), inputSessionId: "one" });
    await t.c.cancel();
    await t.c.open({ ...share("내일 회의"), inputSessionId: "one" });
    expect(t.c.view()).toMatchObject({ state: "cancelled", text: "" });
  });
  it("추출 중 확인을 또 눌러도 한 번만 보낸다", async () => {
    let release;
    const t = setup({ delay: () => new Promise((r) => { release = r; }) });
    await t.c.open(share("내일 3시 스터디"));
    const p = t.c.confirm(); await Promise.resolve();
    await t.c.confirm();
    release(); await p;
    expect(t.sent).toHaveLength(1);
  });
});

describe("중복 재시도", () => {
  it("네트워크 실패 뒤 같은 요청 ID로 재시도, 차감 1회·확인함 중복 0", async () => {
    let failOnce = true;
    const t = setup({ fail: () => (failOnce ? ((failOnce = false), Object.assign(new TypeError("fetch failed"))) : null) });
    await t.c.open(share("내일 3시 스터디"));
    await t.c.confirm();
    expect(t.c.view()).toMatchObject({ state: "failed", error: { code: "NETWORK", action: "retry" } });
    expect(t.c.hasResidue()).toBe(true); // 재시도 기간에는 메모리에만 유지
    await t.c.retry();
    expect(t.sent).toHaveLength(2);
    expect(t.sent[0].requestId).toBe(t.sent[1].requestId);
    expect(t.mock.stats.charged).toBe(1);
    expect(t.state.pending).toHaveLength(1);
  });
  it("같은 글·같은 기준일을 다시 공유해도 같은 requestId → 서버 재차감 0, 확인함 중복 0", async () => {
    const t = setup();
    await t.c.open(share("내일 3시 스터디\n모레 7시 회식")); await t.c.confirm();
    await t.c.open(share("내일 3시 스터디\n모레 7시 회식")); await t.c.confirm();
    expect(t.sent[0].requestId).toBe(t.sent[1].requestId);
    expect(t.mock.stats.charged).toBe(1);
    expect(t.state.pending).toHaveLength(2);
    expect(t.c.view().result).toMatchObject({ added: 0, skipped: 2 });
  });
  it("기준일이 다르면 새 요청이다", () => {
    expect(intakeRequestId("내일", "2026-11-10")).not.toBe(intakeRequestId("내일", "2026-11-11"));
    expect(intakeRequestId("내일", "2026-11-10")).toMatch(/^[A-Za-z0-9_-]{8,128}$/);
  });
  it("mergeIntoPending은 같은 요청의 같은 후보를 한 번만 넣고 다른 출처 후보는 건드리지 않는다", () => {
    const c = toCandidates([{ title: "a", date: "2026-11-16" }, { title: "a", date: "2026-11-16" }], { intakeKey: "k", referenceDate: "2026-11-15", newId: () => "x" });
    const r = mergeIntoPending([{ id: "old", title: "a", date: "2026-11-16" }], c);
    expect(r).toMatchObject({ added: 1, skipped: 1 });
    expect(r.pending.map((p) => p.id)).toEqual(["x", "old"]);
  });
  it("재시도 기간이 지나면 원문을 지우고 재선택을 안내한다", async () => {
    const t = setup({ fail: () => new TypeError("fetch failed") });
    await t.c.open(share("내일 3시 스터디"));
    await t.c.confirm();
    t.clock.t += INTAKE_LIMITS.retryWindowMs + 1;
    await t.c.retry();
    expect(t.sent).toHaveLength(1);
    expect(t.c.view()).toMatchObject({ state: "expired", text: "" });
    expect(t.c.hasResidue()).toBe(false);
  });
  it("기준일을 바꾸면 실패 상태가 풀리고 다시 확인해야 보낸다", async () => {
    const t = setup({ fail: () => new TypeError("fetch failed") });
    await t.c.open(share("내일 3시 스터디")); await t.c.confirm();
    t.c.setReference("2026-11-01");
    expect(t.c.view()).toMatchObject({ state: "preview", requestId: null, referenceConfirmed: false });
    expect(t.sent).toHaveLength(1);
  });
  it("한도 초과 오류는 안내 문구를 보여 주고 확인함은 비어 있다", async () => {
    const t = setup({ fail: () => Object.assign(new Error("x"), { code: "functions/resource-exhausted", details: { code: "LIMIT_EXCEEDED", resetsAt: "2026-11-30T15:00:00.000Z" } }) });
    await t.c.open(share("내일 3시")); await t.c.confirm();
    expect(t.c.view().error).toMatchObject({ code: "LIMIT_EXCEEDED" });
    expect(t.state.pending).toHaveLength(0);
  });
});

describe("여러 건·혼합·한도(TODO DQ-74 임시값)", () => {
  it("한 글의 여러 약속은 여러 후보가 되고, 날짜 없는 줄은 후보가 아니다", () => {
    const items = ruleExtract("공지입니다\n내일 3시 회의\n다음 주 화 6시 회식\n감사합니다", "2026-11-10");
    expect(items.map((x) => x.date)).toEqual(["2026-11-11", "2026-11-17"]);
  });
  it("숫자로 시작하는 제목과 밤 12시의 다음 날을 유지한다", () => {
    expect(ruleExtract("내일 2차 면접\n내일 밤 12시 점검", "2026-11-15")).toMatchObject([
      { title: "2차 면접" }, { title: "점검", date: "2026-11-17", start: "00:00" },
    ]);
  });
  it("모의 추출 결과 메모리는 오래된 요청부터 상한 내로 정리한다", async () => {
    const mock = createMockExtractCall();
    for (let i = 0; i < MAX_CACHED_RESULTS + 2; i++) await mock.call("extractFromText", { requestId: `r${i}`, text: "내일 회의", received: "2026-11-15", source: "text" });
    expect(mock.stats.cacheSize).toBe(MAX_CACHED_RESULTS);
  });
  it("글 여러 개는 한도 안에서 합쳐 하나의 요청이 된다", async () => {
    const t = setup();
    await t.c.open({ origin: "share", receivedAt: AT, items: [{ type: "text", text: "내일 3시 회의" }, { type: "text", text: "모레 7시 회식" }] });
    expect(t.c.view()).toMatchObject({ state: "preview", count: 2 });
    await t.c.confirm();
    expect(t.sent).toHaveLength(1);
    expect(t.state.pending).toHaveLength(2);
  });
  it("글+사진 혼합, 사진만, 개수 초과, 빈 공유는 전체 거절(일부만 추출하지 않음)·전송 0·원문 0", async () => {
    const cases = [
      [[{ type: "text", text: "내일 3시" }, { type: "image", mime: "image/jpeg" }], "MIXED_UNSUPPORTED"],
      [[{ type: "image", mime: "image/jpeg" }], "IMAGE_UNSUPPORTED"],
      [Array.from({ length: INTAKE_LIMITS.maxTextItems + 1 }, (_, i) => ({ type: "text", text: `내일 ${i}시` })), "TOO_MANY"],
      [[{ type: "text", text: "   " }], "EMPTY"],
    ];
    for (const [items, reason] of cases) {
      const t = setup();
      await t.c.open({ origin: "share", receivedAt: AT, items });
      expect(t.c.view()).toMatchObject({ state: "rejected", reason, text: "" });
      expect(t.c.view().rejectMessage).toBeTruthy();
      await t.c.confirm();
      expect(t.sent).toHaveLength(0);
      expect(t.c.hasResidue()).toBe(false);
    }
  });
  it("4,000자 넘는 글은 잘리고 잘림이 표시된다", () => {
    const r = checkPayload({ items: [{ type: "text", text: "가".repeat(4500) }] });
    expect(r).toMatchObject({ ok: true, truncated: true });
    expect([...r.text]).toHaveLength(INTAKE_LIMITS.maxTextChars);
  });
  it("미리보기 날짜 목록은 날짜 표현이 있는 줄만", () => {
    expect(previewDates("안녕\n내일 3시", "2026-11-10")).toEqual([{ line: "내일 3시", expr: "내일", date: "2026-11-11", unsure: true }]);
  });
});

describe("OS 중단 후 정리·폐기", () => {
  it("기기 기록(journal)에는 원문이 없고 세션 ID·상태만 있다", async () => {
    const t = setup();
    await t.c.open(share("내일 3시 비밀 스터디"));
    const raw = t.journal.getItem(JOURNAL_KEY);
    expect(JSON.parse(raw)).toMatchObject({ state: "preview" });
    expect(raw).not.toContain("비밀");
  });
  it("앱이 추출 중 중단되면 다음 시작 때 재전송 없이 정리하고 알린다", async () => {
    const journal = memStore();
    let release;
    const before = setup({ journal, delay: () => new Promise((r) => { release = r; }) });
    await before.c.open(share("내일 3시 스터디"));
    void before.c.confirm(); await Promise.resolve();
    expect(JSON.parse(journal.getItem(JOURNAL_KEY)).state).toBe("extracting");
    const interruptedId = JSON.parse(journal.getItem(JOURNAL_KEY)).inputSessionId;
    // 프로세스 중단 → 새 컨트롤러(메모리 원문 없음)
    const after = setup({ journal });
    const r = await after.c.recover();
    expect(r).toMatchObject({ interrupted: true, state: "extracting", resent: 0 });
    expect(after.sent).toHaveLength(0);
    expect(after.c.view()).toBeNull();
    expect(r.inputSessionId).toBe(interruptedId);
    expect(journal.getItem(JOURNAL_KEY)).toBeNull();
    expect(await after.c.recover()).toMatchObject({ interrupted: false });
    void release;
  });
  it("완료·취소·만료·거절 뒤에는 기록이 지워지고 원문이 메모리에 남지 않는다", async () => {
    const t = setup();
    await t.c.open(share("내일 3시 스터디")); await t.c.confirm();
    expect(t.journal.getItem(JOURNAL_KEY)).toBeNull();
    expect(t.c.hasResidue()).toBe(false);
    expect(t.discards).toBe(1);
    expect(t.c.view().cleanup).toBe("ok");
    t.c.dismiss();
    expect(t.c.view()).toBeNull();
  });
  it("네이티브 정리가 실패하면 정리 완료로 표시하지 않는다", async () => {
    let state = emptyState();
    const c = createIntakeController({ extract: async () => ({ items: [] }), commit: (fn) => { state = fn(state); }, newId: () => "i",
      onDiscard: async () => { throw new Error("x"); } });
    await c.open(share("내일"));
    await c.cancel();
    expect(c.view()).toMatchObject({ state: "cancelled", cleanup: "failed", text: "" });
  });
  it("확인함 후보에는 원문 전체가 아니라 근거 구절(160자)만 남는다", async () => {
    const t = setup();
    const long = `내일 3시 회의 ${"가".repeat(300)}`;
    await t.c.open(share(long)); await t.c.confirm();
    expect(t.state.pending[0].note.length).toBe(160);
    expect(JSON.stringify(t.state)).not.toContain(long);
  });
});

describe("공유 브리지", () => {
  it("네이티브 응답을 세션 입력으로 바꾸고, 없으면 null", () => {
    expect(toPayload({ status: "none" })).toBeNull();
    expect(toPayload({ status: "ok", receivedAt: 5, items: [{ type: "text", text: "a" }, { type: "image", mime: "image/png", uri: "content://x" }, { foo: 1 }] }))
      .toEqual({ origin: "share", inputSessionId: null, receivedAt: 5, items: [{ type: "text", mime: "text/plain", text: "a" }, { type: "image", mime: "image/png" }, { type: "unknown" }] });
  });
  it("웹에서는 아무 것도 받지 않고 오류도 없다", async () => {
    const b = createShareBridge({}, () => false);
    expect(b.available()).toBe(false);
    expect(await b.take()).toBeNull();
    await b.discard();
    expect(typeof b.listen(() => {})).toBe("function");
  });
  it("Android에서는 take/discard를 네이티브로 넘긴다", async () => {
    const calls = [];
    const b = createShareBridge({ take: async () => { calls.push("take"); return { status: "ok", receivedAt: 1, items: [{ type: "text", text: "x" }] }; },
      discard: async (arg) => { calls.push(["discard", arg]); }, addListener: () => ({ remove() {} }) }, () => true);
    expect((await b.take()).items).toHaveLength(1);
    await b.discard("old");
    expect(calls).toEqual(["take", ["discard", { inputSessionId: "old" }]]);
  });
  it("알 수 없는 항목도 조용히 버리지 않고 거절로 이어진다", () => {
    expect(checkPayload({ items: [{ type: "unknown" }] })).toMatchObject({ ok: false, reason: "UNKNOWN_UNSUPPORTED" });
    expect(checkPayload({ items: [{ type: "text", text: "내일 회의" }, { type: "unknown" }] })).toMatchObject({ ok: false, reason: "UNKNOWN_UNSUPPORTED" });
  });
  it("글과 알 수 없는 항목이 섞이면 미리보기에 이유를 표시하고 전송하지 않는다", async () => {
    const t = setup();
    await t.c.open({ origin: "share", items: [{ type: "text", text: "내일 회의" }, { type: "unknown" }] });
    expect(t.c.view()).toMatchObject({ state: "rejected", reason: "UNKNOWN_UNSUPPORTED", text: "" });
    expect(t.c.view().rejectMessage).toContain("읽을 수 없는 항목");
    expect(t.sent).toHaveLength(0);
  });
  it("ApiClientError도 실패 상태로 전환된다", async () => {
    const t = setup({ fail: () => new ApiClientError("EXTRACTION_FAILED", "x") });
    await t.c.open(share("내일")); await t.c.confirm();
    expect(t.c.view().state).toBe("failed");
  });
});
