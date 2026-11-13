import { describe, it, expect } from "vitest";
import { monthPeriod, semesterPeriod } from "../src/period";
import { DEFAULT_SEMESTERS } from "../src/config";

// KST 기준 시각을 UTC로 만드는 도우미
const kst = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(Date.UTC(y, m - 1, d, h - 9, mi));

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
