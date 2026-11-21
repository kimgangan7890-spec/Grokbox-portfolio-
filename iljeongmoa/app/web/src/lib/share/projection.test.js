import { describe, it, expect } from "vitest";
import {
  projectShare, toFreeBusyDoc, toTitlesDoc, serializeBlocks, parseBlocks, parseTitleItems, coarsen, mergeIntervals,
  BLOCKS_RE, HASH_RE, FREEBUSY_KEYS, MAX_BLOCKS, MAX_TITLE_ITEMS,
} from "./projection.js";

const NOW = new Date(2026, 10, 22, 10, 0); // 2026-11-22(일) 10:00, 기기 시간대
const min = (y, mo, d, h = 0, mi = 0) => Math.floor(new Date(y, mo - 1, d, h, mi).getTime() / 60000);
const ev = (o) => ({ id: Math.random().toString(36), title: "x", source: "manual", ...o });
const SERVER_TIME = { toJSON: () => ({ ".sv": "timestamp" }) }; // serverTimestamp() 자리표시자
const base = { roomId: "r1", visibility: "busy", now: NOW };

describe("투영 규칙(SHARE-4)", () => {
  it("매주 화 10~12시 반복, N=4: 정확한 epoch 분으로 4개 이내", () => {
    const e = ev({ recur: { dow: 2, from: "2026-01-01", until: "2027-01-01", skip: [] }, start: "10:00", end: "12:00" });
    const p = projectShare({ ...base, events: [e], weeks: 4 });
    expect(p.blocks).toEqual([[min(2026, 11, 24, 10), min(2026, 11, 24, 12)], [min(2026, 12, 1, 10), min(2026, 12, 1, 12)],
      [min(2026, 12, 8, 10), min(2026, 12, 8, 12)], [min(2026, 12, 15, 10), min(2026, 12, 15, 12)]]);
  });
  it("09:00~10:00, 10:00~11:00 → 09:00~11:00 하나", () => {
    const p = projectShare({ ...base, events: [ev({ date: "2026-11-23", start: "09:00", end: "10:00" }), ev({ date: "2026-11-23", start: "10:00", end: "11:00" })] });
    expect(p.blocks).toEqual([[min(2026, 11, 23, 9), min(2026, 11, 23, 11)]]);
  });
  it("14:00~15:00과 14:30~16:00 → 14:00~16:00", () => {
    const p = projectShare({ ...base, events: [ev({ date: "2026-11-23", start: "14:00", end: "15:00" }), ev({ date: "2026-11-23", start: "14:30", end: "16:00" })] });
    expect(p.blocks).toEqual([[min(2026, 11, 23, 14), min(2026, 11, 23, 16)]]);
  });
  it("종일만 있으면 0개, allDayBusy면 하루가 바쁨", () => {
    expect(projectShare({ ...base, events: [ev({ date: "2026-11-23" })] }).blocks).toEqual([]);
    const p = projectShare({ ...base, events: [ev({ date: "2026-11-23", share: { allDayBusy: true } })] });
    expect(p.blocks).toEqual([[min(2026, 11, 23), min(2026, 11, 24)]]);
  });
  it("오늘 지난 시간도 포함, 범위 밖(과거·N주 이후)은 제외", () => {
    const p = projectShare({ ...base, events: [ev({ date: "2026-11-22", start: "08:00", end: "09:00" }), ev({ date: "2026-11-21", start: "08:00" }), ev({ date: "2026-12-20", start: "08:00" })] });
    expect(p.blocks).toEqual([[min(2026, 11, 22, 8), min(2026, 11, 22, 9)]]);
    expect(p.coverageFrom).toBe(min(2026, 11, 22));
    expect(p.coverageTo).toBe(min(2026, 12, 20));
  });
  it("블록 700개 → 500개 이하, coarsened, 원래 바쁨을 모두 포함", () => {
    const list = Array.from({ length: 700 }, (_, i) => [1000 + i * 100, 1000 + i * 100 + 30 + (i % 7)]);
    const r = coarsen(mergeIntervals(list));
    expect(r.blocks.length).toBeLessThanOrEqual(MAX_BLOCKS);
    expect(r.coarsened).toBe(true);
    for (const [s, e] of list) expect(r.blocks.some(([bs, be]) => bs <= s && e <= be)).toBe(true);
  });
  it("방 기본 공개·일정별 덮어쓰기: titles 항목 수와 비공개 제목 미포함", () => {
    const events = [
      ev({ title: "재즈 공연", date: "2026-11-23", start: "19:00", end: "21:00", share: { titleByRoom: { r1: true } } }),
      ev({ title: "병원 진료", date: "2026-11-24", start: "09:00", end: "10:00" }),
      ev({ title: "숨김", date: "2026-11-25", start: "09:00", end: "10:00", share: { titleByRoom: { r1: false } } }),
    ];
    const busy = projectShare({ ...base, events });
    expect(busy.titleItems.map((i) => i.title)).toEqual(["재즈 공연"]);
    const withTitles = projectShare({ ...base, events, visibility: "title" });
    expect(withTitles.titleItems.map((i) => i.title)).toEqual(["재즈 공연", "병원 진료"]);
    const none = projectShare({ ...base, events: [events[1]] });
    expect(toTitlesDoc(none, { uid: "u", generation: 1, publishedAt: SERVER_TIME })).toBeNull();
  });
});

describe("[P0-3 필수] freeBusy 문서에 숫자 외 값 0개", () => {
  const emoji = "🎷🎉 병원 진료 \n 비밀";
  const events = Array.from({ length: 100 }, (_, i) => ev({
    title: `${emoji} ${i}`, place: `장소 ${i} 합정 🍜`, memo: `메모 ${i} 비밀번호`, note: "노트",
    ...(i % 4 === 0
      ? { recur: { dow: i % 7, from: "2026-10-01", until: "2027-03-01", skip: [] } }
      : { date: `2026-11-${String(22 + (i % 7)).padStart(2, "0")}` }),
    start: i % 10 === 9 ? undefined : `${String(8 + (i % 10)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`,
    end: i % 3 ? `${String(10 + (i % 10)).padStart(2, "0")}:45` : undefined,
    share: i % 5 === 0 ? { titleByRoom: { r1: true } } : undefined,
  }));

  it("uid 값·키 이름을 뺀 모든 값이 숫자·불리언·서버 시각·blocks/hash 형식 문자열", () => {
    const p = projectShare({ ...base, events, visibility: "title" });
    const doc = toFreeBusyDoc(p, { uid: "uid_suyeon", generation: 3, publishedAt: SERVER_TIME });
    const parsed = JSON.parse(JSON.stringify(doc));
    expect(Object.keys(parsed).every((k) => FREEBUSY_KEYS.includes(k))).toBe(true);
    const bad = [];
    for (const [k, v] of Object.entries(parsed)) {
      if (k === "uid") continue;
      if (k === "blocks") { if (!(typeof v === "string" && BLOCKS_RE.test(v) && v.length <= 8999)) bad.push([k, v]); }
      else if (k === "hash") { if (!(typeof v === "string" && HASH_RE.test(v))) bad.push([k, v]); }
      else if (k === "publishedAt") { if (JSON.stringify(v) !== '{".sv":"timestamp"}') bad.push([k, v]); }
      else if (!(typeof v === "number" || typeof v === "boolean")) bad.push([k, v]);
    }
    expect(bad).toEqual([]);
    expect(p.blocks.length).toBeGreaterThan(0);
    // 어떤 입력 문자열도 문서에 없다
    const text = JSON.stringify(doc).replace("uid_suyeon", "");
    for (const needle of ["병원", "진료", "합정", "메모", "비밀", "🎷", "노트"]) expect(text).not.toContain(needle);
  });
  it("blocks는 숫자·-·,만이고 s<e·오름차순·범위 안", () => {
    const p = projectShare({ ...base, events, visibility: "title" });
    const doc = toFreeBusyDoc(p, { uid: "u", generation: 1, publishedAt: SERVER_TIME });
    expect(doc.blocks).toMatch(/^[0-9,-]*$/);
    const r = parseBlocks(doc.blocks, { coverageFrom: doc.coverageFrom, coverageTo: doc.coverageTo });
    expect(r.ok).toBe(true);
    let prev = -1;
    for (const [s, e] of r.blocks) { expect(s).toBeLessThan(e); expect(s).toBeGreaterThan(prev); prev = e; }
    expect(serializeBlocks(r.blocks)).toBe(doc.blocks);
  });
  it("빈 블록은 빈 문자열이고 정규식을 통과한다", () => {
    const doc = toFreeBusyDoc(projectShare({ ...base, events: [] }), { uid: "u", generation: 1, publishedAt: SERVER_TIME });
    expect(doc.blocks).toBe("");
    expect(parseBlocks("", { coverageFrom: 0, coverageTo: 9 })).toEqual({ ok: true, blocks: [] });
  });
});

describe("titles 계약(40자·항목 모양·200개)", () => {
  it("쓰는 쪽: 41자 제목은 40자로 자르고 항목 키는 s,e,title뿐", () => {
    const long = "가".repeat(41);
    const p = projectShare({ ...base, events: [ev({ title: long, date: "2026-11-23", start: "09:00", end: "10:00", place: "비밀", share: { titleByRoom: { r1: true } } })] });
    const doc = toTitlesDoc(p, { uid: "u", generation: 2, publishedAt: SERVER_TIME });
    expect(doc.items).toHaveLength(1);
    expect(Array.from(doc.items[0].title)).toHaveLength(40);
    expect(Object.keys(doc.items[0]).sort()).toEqual(["e", "s", "title"]);
    expect(Object.keys(doc).sort()).toEqual(["generation", "items", "publishedAt", "uid"]);
  });
  it("이모지 제목도 코드 포인트 40개로 자른다", () => {
    const p = projectShare({ ...base, events: [ev({ title: "😀".repeat(50), date: "2026-11-23", start: "09:00", end: "10:00", share: { titleByRoom: { r1: true } } })] });
    expect(Array.from(p.titleItems[0].title)).toHaveLength(40);
  });
  it("최대 200개", () => {
    const e = ev({ title: "매일", recur: { dow: 1, from: "2026-01-01", until: "2027-01-01" }, start: "09:00", end: "09:30", share: { titleByRoom: { r1: true } } });
    const many = Array.from({ length: 300 }, (_, i) => ev({ title: `t${i}`, date: "2026-11-23", start: "09:00", end: "09:30", share: { titleByRoom: { r1: true } } }));
    expect(projectShare({ ...base, events: [e, ...many] }).titleItems.length).toBeLessThanOrEqual(MAX_TITLE_ITEMS);
  });
  it("읽는 쪽: 40자 초과·모양이 다른 항목은 버린다", () => {
    const ok = { s: 100, e: 200, title: "재즈" };
    const items = [
      ok,
      { s: 100, e: 200, title: "a".repeat(41) },
      { s: 100, e: 200, title: "a".repeat(40) },
      { s: 100, e: 200, title: "x", place: "비밀" },
      { s: 100, e: 200 },
      { s: 200, e: 200, title: "x" },
      { s: "100", e: 200, title: "x" },
      { s: 100, e: 200, title: "" },
      null, "문자열", [1, 2, 3],
    ];
    expect(parseTitleItems(items)).toEqual([ok, { s: 100, e: 200, title: "a".repeat(40) }]);
    expect(parseTitleItems("x")).toEqual([]);
  });
  it("읽는 쪽: blocks 밖 항목은 표시하지 않는다", () => {
    const items = [{ s: 100, e: 150, title: "안" }, { s: 100, e: 250, title: "밖" }];
    expect(parseTitleItems(items, [[90, 200]])).toEqual([items[0]]);
  });
});

describe("blocks 해석(읽는 쪽)", () => {
  const range = { coverageFrom: 10000000, coverageTo: 20000000 };
  it("정상", () => expect(parseBlocks("10000100-10000200,10000300-10000400", range)).toEqual({ ok: true, blocks: [[10000100, 10000200], [10000300, 10000400]] }));
  it.each([
    ["글자", "10000100-10000200,병원 진료"],
    ["s>=e", "10000200-10000200"],
    ["순서 틀림", "10000300-10000400,10000100-10000200"],
    ["겹침", "10000100-10000300,10000200-10000400"],
    ["범위 밖", "00000100-00000200"],
    ["8자리 아님", "100-200"],
  ])("정보 오류: %s", (_n, s) => expect(parseBlocks(s, range).ok).toBe(false));
  it("문자열이 아니면 오류", () => expect(parseBlocks([["a"]], range).ok).toBe(false));
});
