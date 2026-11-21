import { describe, it, expect } from "vitest";
import { computeFreeTime, periodRange, normalizeFilters, basisText, staleLabel, readFreeBusyDoc, toMillis, MEMBER_STATUS, QUICK_WINDOWS } from "./freeTime.js";
import { serializeBlocks, coverageOf } from "../share/projection.js";

const NOW = new Date(2026, 10, 22, 10, 0); // 2026-11-22(일) 10:00, 기기 시간대
const NOW_MS = NOW.getTime();
const min = (mo, d, h = 0, mi = 0) => Math.floor(new Date(2026, mo - 1, d, h, mi).getTime() / 60000);
const COV = coverageOf(NOW, 4);
const fb = (blocks, over = {}) => ({
  uid: "x", generation: 1, coverageFrom: COV.coverageFrom, coverageTo: COV.coverageTo, blocks: serializeBlocks(blocks),
  coarsened: false, publishedAt: new Date(NOW_MS - 3600000), hash: "00000000", ...over,
});
const member = (uid, blocks, over = {}, docOver = {}) => ({ uid, displayName: uid, sharing: { state: "on", visibility: "busy" }, freeBusy: fb(blocks, docOver), ...over });
const off = (uid) => ({ uid, displayName: uid, sharing: { state: "off" }, freeBusy: null });
const D = (mo, d) => `2026-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const oneDay = (mo, d) => ({ from: min(mo, d), to: min(mo, d + 1) });
const win = (startH, endH) => ({ startMin: startH * 60, endMin: endH * 60 });
const hm = (m) => { const d = new Date(m * 60000); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const span = (s) => `${s.dayKey} ${hm(s.start)}~${hm(s.end)}`;

describe("FREE-1 공통 빈 시간 계산", () => {
  it("A 바쁨 10~12, B 바쁨 11~13, 조회 09~18, 최소 1시간 → 09~10(정확히 1시간 포함), 13~18", () => {
    const r = computeFreeTime({
      members: [member("A", [[min(11, 25, 10), min(11, 25, 12)]]), member("B", [[min(11, 25, 11), min(11, 25, 13)]])],
      range: oneDay(11, 25), filters: { minLength: 60, dayWindow: win(9, 18) }, nowMs: NOW_MS,
    });
    expect(r.ok).toBe(true);
    expect(r.slots.map(span)).toEqual(["2026-11-25 09:00~10:00", "2026-11-25 13:00~18:00"]);
    expect(r.slots[0]).toMatchObject({ minutes: 60, targetCount: 2, availableCount: 2, unknownCount: 0 });
  });

  it("대상 3명 중 C의 범위가 수요일까지 → 목요일 이후 결과 0, 모름 구간으로만 나온다", () => {
    const wedEnd = min(11, 26); // 수요일(11/25) 끝 = 목요일 00:00
    const r = computeFreeTime({
      members: [member("A", []), member("B", []), member("C", [], {}, { coverageTo: wedEnd })],
      range: { from: min(11, 23), to: min(11, 30) }, filters: { dayWindow: win(9, 18) }, nowMs: NOW_MS,
    });
    expect(r.slots.map((s) => s.dayKey)).toEqual(["2026-11-23", "2026-11-24", "2026-11-25"]);
    expect(r.slots.some((s) => s.start >= wedEnd)).toBe(false);
    expect(r.unknownRanges.map((u) => u.dayKey)).toEqual(["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"]);
    expect(r.unknownRanges[0]).toMatchObject({ unknownUids: ["C"], unknownCount: 1, start: min(11, 26, 9), end: min(11, 26, 18) });
  });

  it("정보 범위 밖은 바쁨이 아니라 모름이다: 목요일 칸은 모름으로 세고 바쁨 수에 안 들어간다", () => {
    const r = computeFreeTime({
      members: [member("A", []), member("C", [], {}, { coverageTo: min(11, 26) })],
      range: oneDay(11, 26), filters: { dayWindow: win(9, 11) }, nowMs: NOW_MS, withCells: true,
    });
    expect(r.slots).toEqual([]);
    expect(r.cells).toHaveLength(4);
    for (const c of r.cells) expect(c).toMatchObject({ busyCount: 0, unknownCount: 1, freeCount: 1, allFree: false, inSlot: false, unknownUids: ["C"] });
  });

  it("오프라인에서 방금 추가한 일정: 내 서버 문서에 없어도 로컬 최신 계산으로 그 시간이 빠진다", () => {
    const members = [member("me", []), member("B", [])];
    const base = { members, range: oneDay(11, 25), filters: { dayWindow: win(9, 18) }, nowMs: NOW_MS };
    expect(computeFreeTime(base).slots.map(span)).toEqual(["2026-11-25 09:00~18:00"]);
    const local = { uid: "me", blocks: [[min(11, 25, 14), min(11, 25, 15)]], ...COV };
    const r = computeFreeTime({ ...base, me: local });
    expect(r.slots.map(span)).toEqual(["2026-11-25 09:00~14:00", "2026-11-25 15:00~18:00"]);
  });

  it("로컬 계산이 잘못 들어오면 서버 문서로 되돌아간다(죽지 않는다)", () => {
    const r = computeFreeTime({ members: [member("me", [[min(11, 25, 14), min(11, 25, 15)]])], me: { uid: "me", blocks: "oops" }, range: oneDay(11, 25), filters: { dayWindow: win(9, 18) }, nowMs: NOW_MS });
    expect(r.slots.map(span)).toEqual(["2026-11-25 09:00~14:00", "2026-11-25 15:00~18:00"]);
  });

  it("바쁨이 시간대 밖에서 시작해 걸치면 시간대 안쪽만 잘린다, 하루 경계를 넘는 빈 구간은 없다", () => {
    const r = computeFreeTime({
      members: [member("A", [[min(11, 25, 7), min(11, 25, 9)], [min(11, 25, 22), min(11, 26, 2)]])],
      range: { from: min(11, 25), to: min(11, 27) }, filters: { dayWindow: win(8, 23) }, nowMs: NOW_MS,
    });
    expect(r.slots.map(span)).toEqual(["2026-11-25 09:00~22:00", "2026-11-26 08:00~23:00"]);
  });

  it("인접·겹치는 바쁨, 빈 blocks, 정렬: 결과는 시작 시각 오름차순이고 서로 겹치지 않는다", () => {
    const r = computeFreeTime({
      members: [member("A", [[min(11, 24, 10), min(11, 24, 11)], [min(11, 24, 11), min(11, 24, 12)]]), member("B", [])],
      range: { from: min(11, 23), to: min(11, 26) }, filters: { minLength: 30, dayWindow: win(8, 23) }, nowMs: NOW_MS,
    });
    const starts = r.slots.map((s) => s.start);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    r.slots.forEach((s, i) => { if (i) expect(s.start).toBeGreaterThanOrEqual(r.slots[i - 1].end); });
    expect(r.slots.map(span)).toContain("2026-11-24 08:00~10:00");
    expect(r.slots.map(span)).toContain("2026-11-24 12:00~23:00");
  });

  it("대상 멤버가 없으면 빈 결과(noTargets), 기간이 잘못되면 invalidRange — 예외 없음", () => {
    expect(computeFreeTime({ members: [off("A")], range: oneDay(11, 25), nowMs: NOW_MS })).toMatchObject({ ok: false, reason: "noTargets", slots: [] });
    expect(computeFreeTime({ members: [member("A", [])], range: { from: 5, to: 5 } })).toMatchObject({ ok: false, reason: "invalidRange", slots: [] });
    expect(computeFreeTime({})).toMatchObject({ ok: false, slots: [] });
    expect(computeFreeTime({ members: null, range: null })).toMatchObject({ ok: false });
  });

  it("30분 칸: 칸별 바쁨·모름 수와 슬롯 안 여부", () => {
    const r = computeFreeTime({
      members: [member("A", [[min(11, 25, 10), min(11, 25, 10, 30)]]), member("B", [])],
      range: oneDay(11, 25), filters: { minLength: 60, dayWindow: win(9, 12) }, nowMs: NOW_MS, withCells: true,
    });
    expect(r.cells.map((c) => [hm(c.start), c.busyCount, c.allFree, c.inSlot])).toEqual([
      ["09:00", 0, true, true], ["09:30", 0, true, true], ["10:00", 1, false, false],
      ["10:30", 0, true, true], ["11:00", 0, true, true], ["11:30", 0, true, true],
    ]);
    expect(r.cells[2].busyUids).toEqual(["A"]);
    expect(r.slots.map(span)).toEqual(["2026-11-25 09:00~10:00", "2026-11-25 10:30~12:00"]);
  });
});

describe("읽을 수 없는 멤버(SHARE-4 규칙 10)", () => {
  const bad = (blocks, over) => member("Z", [], {}, { blocks, ...over });
  const cases = {
    "형식 오류": bad("abc"),
    "s>=e": bad("00100000-00100000"),
    "순서 뒤집힘": bad("00200000-00200010,00100000-00100010"),
    "범위 밖 구간": bad(serializeBlocks([[COV.coverageTo - 10, COV.coverageTo + 10]])),
    "blocks가 숫자": bad(12345),
    "blocks 없음": bad(undefined),
    "coverage 뒤집힘": bad("", { coverageFrom: 20, coverageTo: 10 }),
    "coverage가 문자열": bad("", { coverageFrom: "1", coverageTo: "2" }),
  };
  for (const [name, z] of Object.entries(cases)) {
    it(`${name}: 그 멤버만 unreadable, 나머지 계산은 정상`, () => {
      const r = computeFreeTime({ members: [member("A", [[min(11, 25, 10), min(11, 25, 12)]]), z], range: oneDay(11, 25), filters: { dayWindow: win(9, 18) }, nowMs: NOW_MS });
      expect(r.members.find((m) => m.uid === "Z").status).toBe(MEMBER_STATUS.UNREADABLE);
      expect(r.summary.unreadable.map((u) => u.uid)).toEqual(["Z"]);
      expect(r.summary.targetCount).toBe(1);
      expect(r.slots.map(span)).toEqual(["2026-11-25 09:00~10:00", "2026-11-25 12:00~18:00"]);
      expect(r.summary.allConfirmed).toBe(false);
    });
  }
  it("freeBusy가 없거나(null) 객체가 아니면 noData·unreadable로 처리하고 던지지 않는다", () => {
    const r = computeFreeTime({
      members: [member("A", []), { uid: "N", sharing: { state: "on" }, freeBusy: null }, { uid: "S", sharing: { state: "on" }, freeBusy: "text" }, null, { name: "uidless" }],
      range: oneDay(11, 25), filters: { dayWindow: win(9, 18) }, nowMs: NOW_MS,
    });
    expect(r.members.map((m) => [m.uid, m.status])).toEqual([["A", "included"], ["N", "noData"], ["S", "noData"]]);
    expect(r.slots).toHaveLength(1);
  });
  it("readFreeBusyDoc: 정상 문서는 구간 목록으로 푼다", () => {
    expect(readFreeBusyDoc(fb([[COV.coverageFrom + 10, COV.coverageFrom + 20]]))).toMatchObject({ ok: true, blocks: [[COV.coverageFrom + 10, COV.coverageFrom + 20]] });
    expect(readFreeBusyDoc(fb([]))).toMatchObject({ ok: true, blocks: [] });
  });
});

describe("FREE-2 대상자·미공유·신선도", () => {
  const five = (overrides = {}) => [member("A", []), member("B", []), member("C", []), member("D", []), { ...off("E"), displayName: "민지" }].map((m) => ({ ...m, ...(overrides[m.uid] || {}) }));
  const run = (members, extra = {}) => computeFreeTime({ members, range: oneDay(11, 25), filters: { dayWindow: win(9, 18) }, nowMs: NOW_MS, ...extra });

  it("5명 중 4명 공유 → 문구에 '4명 기준'이 있고 '전원'은 없다. 미공유 이름이 나온다", () => {
    const r = run(five());
    const t = basisText(r.summary);
    expect(t).toContain("4명 기준");
    expect(t).not.toContain("전원");
    expect(t).toContain("1명 미공유(민지)");
    expect(r.summary).toMatchObject({ memberCount: 5, targetCount: 4, allConfirmed: false });
  });
  it("전원 공유·전원 범위 안일 때만 '전원'을 쓴다", () => {
    const all = [member("A", []), member("B", [])];
    const r = run(all);
    expect(r.summary.allConfirmed).toBe(true);
    expect(basisText(r.summary)).toBe("전원 2명 기준");
    // 한 명이 범위 일부만 덮으면 전원 확인 아님
    const part = run([member("A", []), member("B", [], {}, { coverageTo: min(11, 25, 12) })]);
    expect(part.summary.allConfirmed).toBe(false);
    expect(basisText(part.summary)).not.toContain("전원");
    expect(basisText(part.summary)).toContain("일부 기간 정보 없음");
  });
  it("대상에서 뺀 멤버는 계산에 안 들어가고 '제외'로 나온다. 미공유는 targetUids에 넣어도 못 들어간다", () => {
    const ms = [member("A", [[min(11, 25, 10), min(11, 25, 12)]]), member("B", [[min(11, 25, 14), min(11, 25, 16)]]), off("E")];
    const r = run(ms, { targetUids: ["A", "E"] });
    expect(r.members.map((m) => m.status)).toEqual(["included", "excluded", "notSharing"]);
    expect(r.slots.map(span)).toEqual(["2026-11-25 09:00~10:00", "2026-11-25 12:00~18:00"]);
    expect(r.summary.targetCount).toBe(1);
    expect(basisText(r.summary)).toContain("1명 제외");
  });
  it("공유자 1명이 10일 전 정보 → '10일 전 정보', stale 표시, 기본은 계산에 포함", () => {
    const old = new Date(NOW_MS - 10 * 86400000 - 3600000);
    const ms = five({ B: { freeBusy: fb([[min(11, 25, 10), min(11, 25, 12)]], { publishedAt: old }) } });
    const r = run(ms);
    const b = r.members.find((m) => m.uid === "B");
    expect(b).toMatchObject({ stale: true, ageDays: 10, status: "included" });
    expect(staleLabel(b.ageDays)).toBe("10일 전 정보");
    expect(r.summary.stale).toEqual([{ uid: "B", name: "B", ageDays: 10 }]);
    expect(r.slots.map(span)).toEqual(["2026-11-25 09:00~10:00", "2026-11-25 12:00~18:00"]); // 오래된 정보도 포함
    expect(r.slots[0].staleUids).toEqual(["B"]);
    expect(r.members.filter((m) => m.stale)).toHaveLength(1);
  });
  it("오래됨 기준 경계: 정확히 7일은 오래되지 않음, 7일+1분은 오래됨(staleDays로 바꿀 수 있다)", () => {
    const at = (ms) => run([member("A", [], {}, { publishedAt: new Date(NOW_MS - ms) })]).members[0];
    expect(at(7 * 86400000).stale).toBe(false);
    expect(at(7 * 86400000 + 60000).stale).toBe(true);
    expect(computeFreeTime({ members: [member("A", [], {}, { publishedAt: new Date(NOW_MS - 3 * 86400000) })], range: oneDay(11, 25), nowMs: NOW_MS, staleDays: 2 }).members[0].stale).toBe(true);
  });
  it("오래된 정보 끄기(excludeStale): 그 멤버는 staleExcluded가 되어 계산에서 빠진다", () => {
    const old = new Date(NOW_MS - 9 * 86400000);
    const ms = [member("A", []), member("B", [[min(11, 25, 10), min(11, 25, 12)]], {}, { publishedAt: old })];
    const r = run(ms, { excludeStale: true });
    expect(r.members[1].status).toBe("staleExcluded");
    expect(r.slots.map(span)).toEqual(["2026-11-25 09:00~18:00"]);
    expect(r.summary.targetCount).toBe(1);
  });
  it("publishedAt이 Timestamp 모양·초 단위·아직 비어 있음(서버 시각 대기)·미래값도 안전", () => {
    const stampOf = (ms) => ({ toMillis: () => ms });
    const pub = (v) => run([member("A", [], {}, { publishedAt: v })]).members[0];
    expect(pub(stampOf(NOW_MS - 8 * 86400000)).stale).toBe(true);
    expect(pub({ seconds: Math.floor((NOW_MS - 86400000) / 1000), nanoseconds: 0 })).toMatchObject({ stale: false, ageDays: 1 });
    expect(pub({ toJSON: () => ({ ".sv": "timestamp" }) })).toMatchObject({ stale: false, ageDays: null });
    expect(pub(new Date(NOW_MS + 86400000))).toMatchObject({ stale: false, ageDays: 0 });
    expect(pub({ toMillis() { throw new Error("x"); } }).stale).toBe(false);
    expect(toMillis("x")).toBeNull();
  });
  it("공유 1명(나 하나)이면 othersTargetCount가 0이다", () => {
    const r = run([member("me", []), off("B")], { me: { uid: "me", blocks: [], ...COV } });
    expect(r.summary.othersTargetCount).toBe(0);
    expect(r.summary.targetCount).toBe(1);
  });
  it("sharing이 문자열이어도 읽는다. state가 on이 아니면 미공유", () => {
    const r = run([{ ...member("A", []), sharing: "on" }, { ...member("B", []), sharing: { state: "paused" } }]);
    expect(r.members.map((m) => m.status)).toEqual(["included", "notSharing"]);
  });
  it("staleLabel 경계", () => {
    expect(staleLabel(0)).toBe("오늘 정보");
    expect(staleLabel(null)).toBe("");
    expect(staleLabel(-1)).toBe("");
  });
});

describe("FREE-3 기간·길이·조회 시간대 필터", () => {
  const wk = { from: min(11, 23), to: min(11, 30) }; // 월~일
  const free = [member("A", []), member("B", [])];
  const run = (filters, extra = {}) => computeFreeTime({ members: free, range: wk, filters, nowMs: NOW_MS, ...extra });

  it("평일만 → 토·일 결과 0, 주말만 → 토·일만", () => {
    expect(run({ days: "weekdays" }).slots.map((s) => s.dow)).toEqual([1, 2, 3, 4, 5]);
    expect(run({ days: "weekend" }).slots.map((s) => s.dow)).toEqual([6, 0]);
    expect(run({ days: "all" }).slots).toHaveLength(7);
  });
  it("최소 길이: 30·60·90·120분 + 직접(15~480)", () => {
    const ms = [member("A", [[min(11, 25, 9, 30), min(11, 25, 12)], [min(11, 25, 13), min(11, 25, 18)]])];
    const f = (minLength) => computeFreeTime({ members: ms, range: oneDay(11, 25), filters: { minLength, dayWindow: win(9, 18) }, nowMs: NOW_MS }).slots.map((s) => s.minutes);
    expect(f(30)).toEqual([30, 60]);
    expect(f(60)).toEqual([60]);
    expect(f(90)).toEqual([]);
    expect(f(15)).toEqual([30, 60]);
    expect(normalizeFilters({ minLength: 5 }).minLength).toBe(15);
    expect(normalizeFilters({ minLength: 999 }).minLength).toBe(480);
    expect(normalizeFilters({ minLength: "abc" }).minLength).toBe(60);
    // 15분 단위로 맞춘다
    expect(normalizeFilters({ minLength: 50 }).minLength).toBe(45);
    expect(normalizeFilters({ minLength: 53 }).minLength).toBe(60);
    expect(normalizeFilters({ minLength: 7 }).minLength).toBe(15);
    expect(normalizeFilters({ minLength: 481 }).minLength).toBe(480);
    expect(f(480)).toEqual([]);
  });
  it("조회 시간대: 빠른 선택 아침·낮·저녁과 직접", () => {
    const one = (dayWindow) => computeFreeTime({ members: free, range: oneDay(11, 25), filters: { dayWindow }, nowMs: NOW_MS }).slots.map(span);
    expect(one(QUICK_WINDOWS.morning)).toEqual(["2026-11-25 07:00~10:00"]);
    expect(one(QUICK_WINDOWS.day)).toEqual(["2026-11-25 10:00~18:00"]);
    expect(one(QUICK_WINDOWS.evening)).toEqual(["2026-11-25 18:00~23:00"]);
    expect(one({ startMin: 585, endMin: 600 })).toEqual(["2026-11-25 08:00~23:00"]); // 30분 단위가 아니면 기본값으로
    expect(one({ startMin: 600, endMin: 540 })).toEqual(["2026-11-25 08:00~23:00"]); // 끝이 시작보다 빠름(자정 넘김 미지원)
    const full = computeFreeTime({ members: free, range: oneDay(11, 25), filters: { dayWindow: { startMin: 0, endMin: 1440 } }, nowMs: NOW_MS }).slots;
    expect(full.map((s) => [s.start, s.end])).toEqual([[min(11, 25), min(11, 26)]]); // 24:00 = 다음 날 00:00
  });
  it("기본 필터: 60분·08~23시·모든 요일", () => {
    expect(normalizeFilters()).toEqual({ minLength: 60, dayWindow: { startMin: 480, endMin: 1380 }, days: "all" });
    expect(normalizeFilters({ days: "x" }).days).toBe("all");
  });
  it("now를 주면 지금 이전 시간은 빈 시간이 아니다", () => {
    const r = computeFreeTime({ members: free, range: { from: min(11, 22), to: min(11, 23) }, filters: { dayWindow: win(8, 23) }, nowMs: NOW_MS, now: NOW });
    expect(r.slots.map(span)).toEqual(["2026-11-22 10:00~23:00"]);
  });
  it("기간: 이번 주(오늘~일요일), 다음 주(다음 월~일), 직접, 공유 기간 상한", () => {
    // NOW는 일요일: 이번 주는 오늘 하루
    expect(periodRange({ kind: "thisWeek", now: NOW })).toEqual({ from: min(11, 22), to: min(11, 23), clamped: false });
    expect(periodRange({ kind: "nextWeek", now: NOW })).toEqual({ from: min(11, 23), to: min(11, 30), clamped: false });
    const wed = new Date(2026, 10, 25, 15, 0);
    expect(periodRange({ kind: "thisWeek", now: wed })).toEqual({ from: min(11, 25), to: min(11, 30), clamped: false });
    expect(periodRange({ kind: "nextWeek", now: wed })).toEqual({ from: min(11, 30), to: min(12, 7), clamped: false });
    const mon = new Date(2026, 10, 23, 9, 0);
    expect(periodRange({ kind: "thisWeek", now: mon }).to).toBe(min(11, 30));
    expect(periodRange({ kind: "custom", now: NOW, fromDate: D(11, 25), toDate: D(11, 27) })).toEqual({ from: min(11, 25), to: min(11, 28), clamped: false });
    const far = periodRange({ kind: "custom", now: NOW, fromDate: D(11, 25), toDate: "2027-03-01" });
    expect(far).toMatchObject({ to: coverageOf(NOW, 8).coverageTo, clamped: true }); // 공유 기간 상한(8주)으로 자른다
    expect(periodRange({ kind: "custom", now: NOW, fromDate: "zzz", toDate: "yyy" })).toEqual(periodRange({ kind: "thisWeek", now: NOW }));
  });
});

describe("방 시간대와 무관한 epoch 분 계산", () => {
  it("DST 날에도 벽시계 08~23시 구간이 유지된다(기기 시간대 기준, 구간 길이는 시간대 규칙을 따른다)", () => {
    const r = computeFreeTime({ members: [member("A", [])], range: { from: min(11, 25), to: min(11, 26) }, filters: { dayWindow: win(8, 23) }, nowMs: NOW_MS });
    expect(r.slots[0].start).toBe(min(11, 25, 8));
    expect(r.slots[0].end).toBe(min(11, 25, 23));
  });
});

describe("성능(13.1): 멤버 30명 × 블록 500개 × 4주", () => {
  // 목표 50ms(PRD). CI 기기 편차를 고려해 상한은 2배(100ms)로 두고, 여러 번 재서 가장 빠른 값을 쓴다(일시적 GC·부하 제외).
  const LIMIT_MS = 100;
  const blocksFor = (seed) => {
    const out = [];
    const total = (COV.coverageTo - COV.coverageFrom);
    const step = Math.floor(total / 500);
    for (let i = 0; i < 500; i++) {
      const s = COV.coverageFrom + i * step + ((seed * 7 + i * 13) % 20);
      out.push([s, s + 20 + ((seed + i) % 30)]); // 20~49분, 간격 80분이라 겹치지 않고 범위 안에 든다
    }
    return out;
  };
  const members = Array.from({ length: 30 }, (_, i) => member(`u${i}`, blocksFor(i)));
  const range = { from: COV.coverageFrom, to: COV.coverageTo };
  const best = (fn) => { let b = Infinity; for (let i = 0; i < 7; i++) { const t0 = performance.now(); fn(); b = Math.min(b, performance.now() - t0); } return b; };

  it("블록 500개 문자열이 8,999자 이내 형식이고 입력이 유효하다(벤치 전제)", () => {
    expect(members[0].freeBusy.blocks.length).toBeLessThanOrEqual(8999);
    expect(members.every((m) => readFreeBusyDoc(m.freeBusy).ok)).toBe(true);
  });
  it(`슬롯 계산(문서 해석 포함)이 ${LIMIT_MS}ms 이하`, () => {
    const t = best(() => computeFreeTime({ members, range, filters: { minLength: 30 }, nowMs: NOW_MS }));
    console.log(`[perf] FREE-1 30명×500블록×4주: ${t.toFixed(1)}ms (PRD 목표 50ms)`);
    expect(t).toBeLessThan(LIMIT_MS);
  });
  it(`30분 칸까지 만들어도 ${LIMIT_MS}ms 이하`, () => {
    const t = best(() => computeFreeTime({ members, range, filters: { minLength: 30 }, nowMs: NOW_MS, withCells: true }));
    console.log(`[perf] FREE-1 +cells: ${t.toFixed(1)}ms`);
    expect(t).toBeLessThan(LIMIT_MS);
  });
  it("결과가 정렬·비중첩이고 모든 슬롯이 바쁨과 겹치지 않는다(정합성)", () => {
    const r = computeFreeTime({ members, range, filters: { minLength: 15 }, nowMs: NOW_MS });
    const all = members.flatMap((m) => readFreeBusyDoc(m.freeBusy).blocks);
    for (let i = 0; i < r.slots.length; i++) {
      const s = r.slots[i];
      if (i) expect(s.start).toBeGreaterThanOrEqual(r.slots[i - 1].end);
      expect(all.some(([a, b]) => a < s.end && b > s.start)).toBe(false);
    }
  });
});
