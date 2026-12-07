import { describe, it, expect } from "vitest";
import { dayPeriod, monthPeriod, periodFor, semesterPeriod } from "../src/period";
import { DEFAULT_LIMITS, DEFAULT_SEMESTERS } from "../src/config";

// KST 기준 시각을 UTC로 만드는 도우미
const kst = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(Date.UTC(y, m - 1, d, h - 9, mi));

describe("일 기간 (KST, PRD 10.7)", () => {
  it("23:59 KST는 그날, 키는 YYYY-MM-DD", () => expect(dayPeriod(kst(2026, 11, 20, 23, 59)).key).toBe("2026-11-20"));
  it("00:00 KST부터 다음 날 (UTC로는 아직 전날 15:00)", () => expect(dayPeriod(kst(2026, 11, 21, 0, 0)).key).toBe("2026-11-21"));
  it("resetsAt은 다음 날 00:00 KST", () =>
    expect(dayPeriod(kst(2026, 11, 20, 13)).resetsAt.toISOString()).toBe("2026-11-20T15:00:00.000Z"));
  it("월말·연말 넘김", () => {
    expect(dayPeriod(kst(2026, 12, 31, 23, 59)).resetsAt.toISOString()).toBe("2026-12-31T15:00:00.000Z");
    expect(dayPeriod(kst(2027, 1, 1, 0, 0)).key).toBe("2027-01-01");
  });
  it("윤일", () => expect(dayPeriod(kst(2028, 2, 29, 12)).key).toBe("2028-02-29"));
  it("한 자리 월·일은 0으로 채운다", () => expect(dayPeriod(kst(2026, 3, 5, 9)).key).toBe("2026-03-05"));
  it("periodFor('day')는 dayPeriod와 같다", () => {
    const now = kst(2026, 11, 20, 8);
    expect(periodFor("day", now, DEFAULT_SEMESTERS)).toEqual(dayPeriod(now));
  });
});

describe("config 일 창", () => {
  it("무료 assistant_parse는 하루 5회", () => expect(DEFAULT_LIMITS.free.assistant_parse).toEqual({ limit: 5, window: "day" }));
  it("기존 종류·창은 그대로", () => {
    expect(DEFAULT_LIMITS.free.ai_extract).toEqual({ limit: 15, window: "month" });
    expect(DEFAULT_LIMITS.free.ocr).toEqual({ limit: 3, window: "semester" });
  });
  it("모든 요금제에 assistant_parse가 있다", () => {
    for (const plan of ["free", "premium", "trial"] as const) expect(DEFAULT_LIMITS[plan].assistant_parse.window).toBe("day");
  });
  it("23:59에 소진해도 00:00 KST 이후에는 새 키", () => {
    expect(dayPeriod(kst(2026, 11, 20, 23, 59)).key).not.toBe(dayPeriod(kst(2026, 11, 21, 0, 0)).key);
  });
});

describe("월 기간 (KST)", () => {
  it("월말 한국 23:59는 같은 달", () => expect(monthPeriod(kst(2026, 11, 30, 23, 59)).key).toBe("2026-11"));
  it("한국 자정이 넘으면 다음 달 (UTC로는 아직 전날)", () => expect(monthPeriod(kst(2026, 12, 1, 0, 0)).key).toBe("2026-12"));
  it("12월은 다음 해 1월 1일 KST에 초기화", () =>
    expect(monthPeriod(kst(2026, 12, 15)).resetsAt.toISOString()).toBe("2026-12-31T15:00:00.000Z"));
});

describe("학기 기간 (KST, 기본 1학기 3~8월 / 2학기 9~2월)", () => {
  const s = DEFAULT_SEMESTERS;
  it("3/1 00:00 KST는 1학기", () => expect(semesterPeriod(kst(2027, 3, 1), s).key).toBe("2027-1H"));
  it("2/28 23:59 KST는 전년도 2학기", () => expect(semesterPeriod(kst(2027, 2, 28, 23, 59), s).key).toBe("2026-2H"));
  it("1월은 전년도 2학기", () => expect(semesterPeriod(kst(2027, 1, 20), s).key).toBe("2026-2H"));
  it("9월은 2학기, 초기화는 3/1 KST", () => {
    const p = semesterPeriod(kst(2027, 9, 1), s);
    expect(p.key).toBe("2027-2H");
    expect(p.resetsAt.toISOString()).toBe("2028-02-29T15:00:00.000Z"); // 2028-03-01 00:00 KST
  });
  it("8/31 23:59 KST는 아직 1학기", () => expect(semesterPeriod(kst(2027, 8, 31, 23, 59), s).key).toBe("2027-1H"));
});
