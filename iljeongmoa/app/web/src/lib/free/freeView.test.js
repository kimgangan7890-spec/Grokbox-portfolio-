import { describe, it, expect } from "vitest";
import { koTime, clockOf, dayLabel, weekdayName, durationLabel, buildFreeGrid, buildFreeList, pickedRange } from "./freeView.js";
import { computeFreeTime } from "./freeTime.js";
import { serializeBlocks } from "../share/projection.js";

const mn = (mo, d, h = 0, mi = 0) => Math.floor(new Date(2026, mo - 1, d, h, mi).getTime() / 60000);
const doc = (uid, blocks, cf = mn(11, 23), ct = mn(12, 21)) => ({ uid, coverageFrom: cf, coverageTo: ct, blocks: serializeBlocks(blocks), publishedAt: Date.UTC(2026, 10, 23) });
const member = (uid, name, freeBusy, on = true) => ({ uid, displayName: name, sharing: { state: on ? "on" : "off" }, freeBusy });

describe("문구 변환", () => {
  it("한국어 시각·날짜·길이", () => {
    expect(koTime(mn(11, 26, 15))).toBe("오후 3시");
    expect(koTime(mn(11, 26, 15, 30))).toBe("오후 3시 30분");
    expect(koTime(mn(11, 26, 0))).toBe("오전 12시");
    expect(koTime(mn(11, 26, 12, 30))).toBe("오후 12시 30분");
    expect(clockOf(mn(11, 26, 9, 5))).toBe("09:05");
    expect(dayLabel("2026-11-26")).toBe("11월 26일 (목)");
    expect(weekdayName("2026-11-26")).toBe("목요일");
    expect(durationLabel(30)).toBe("30분"); expect(durationLabel(60)).toBe("1시간"); expect(durationLabel(90)).toBe("1시간 30분");
  });
});

describe("격자·목록 일치(여러 필터 조합)", () => {
  const range = { from: mn(11, 23), to: mn(11, 30) };
  const members = [
    member("a", "가", doc("a", [[mn(11, 24, 9, 10), mn(11, 24, 11, 40)], [mn(11, 26, 13), mn(11, 26, 14)]])),
    member("b", "나", doc("b", [[mn(11, 24, 11), mn(11, 24, 13)]], mn(11, 23), mn(11, 27))),
    member("c", "다", null, false),
  ];
  for (const filters of [{ minLength: 30 }, { minLength: 90 }, { minLength: 60, days: "weekdays" }, { minLength: 60, dayWindow: { startMin: 600, endMin: 1080 } }]) {
    it(`모두 줄의 빈 칸은 목록 구간(30분 눈금에 맞는 부분)과 같다 ${JSON.stringify(filters)}`, () => {
      const result = computeFreeTime({ members, range, filters, nowMs: Date.UTC(2026, 10, 23), withCells: true });
      const grid = buildFreeGrid(result);
      const list = buildFreeList(result);
      const free = new Set(grid.days.flatMap((d) => d.rows[0].cells.filter((c) => c.state === "free" || c.state === "freeSoft").map((c) => c.start)));
      const fromList = new Set();
      for (const s of result.slots) for (let t = s.start; t < s.end; t += 30) if (t + 30 <= s.end) fromList.add(t);
      expect(free).toEqual(fromList);
      expect(list).toHaveLength(result.slots.length);
      // 정보 범위 밖은 어떤 경우에도 빈 칸이 아니다
      for (const t of free) expect(t < mn(11, 27)).toBe(true);
      expect(grid.days.every((d) => d.rows.length === 3 && d.rows[0].name === "모두")).toBe(true); // 모두 + 공유 중 두 명(미공유 다는 줄 없음)
    });
  }

  it("멤버 줄: 바쁨·모름·빔이 칸 단위로 나오고 모두 줄 숫자는 바쁜 사람 수", () => {
    const result = computeFreeTime({ members, range, filters: { minLength: 30 }, nowMs: Date.UTC(2026, 10, 23), withCells: true });
    const grid = buildFreeGrid(result);
    const tue = grid.days.find((d) => d.dayKey === "2026-11-24");
    const cellAt = (row, h, m = 0) => row.cells.find((c) => c.start === mn(11, 24, h, m));
    expect(cellAt(tue.rows[1], 9, 30).state).toBe("busy");
    expect(cellAt(tue.rows[1], 8).state).toBe("free");
    expect(cellAt(tue.rows[0], 11).glyph).toBe("2");
    const fri = grid.days.find((d) => d.dayKey === "2026-11-27");
    expect(fri.rows[2].cells.every((c) => c.state === "unknown")).toBe(true); // 나(b): 금요일은 정보 범위 밖
    expect(fri.rows[0].cells.every((c) => c.state === "unknown")).toBe(true);
  });
});

describe("pickedRange", () => {
  it("빈 시간의 앞에서부터 최소 길이만큼, 빈 시간이 최소 길이와 같으면 그 끝까지", () => {
    const result = computeFreeTime({ members: [member("a", "가", doc("a", [[mn(11, 24, 10), mn(11, 24, 22)]]))], range: { from: mn(11, 24), to: mn(11, 25) }, filters: { minLength: 60 }, nowMs: Date.UTC(2026, 10, 23) });
    expect(pickedRange(result, mn(11, 24, 8))).toMatchObject({ start: mn(11, 24, 8), end: mn(11, 24, 9), slotEnd: mn(11, 24, 10), targetUids: ["a"] });
    expect(pickedRange(result, mn(11, 24, 22))).toMatchObject({ start: mn(11, 24, 22), end: mn(11, 24, 23) });
    expect(pickedRange(result, mn(11, 24, 10))).toBeNull();
  });

  it("계산 실패·칸이 없으면 격자는 null, 목록은 빈 배열", () => {
    const r = computeFreeTime({ members: [], range: { from: 1, to: 2 } });
    expect(buildFreeGrid(r)).toBeNull();
    expect(buildFreeList(r)).toEqual([]);
  });
});
