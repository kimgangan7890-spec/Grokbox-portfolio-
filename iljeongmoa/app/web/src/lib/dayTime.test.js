import { describe, it, expect } from "vitest";
import * as dayTime from "./dayTime.js";
import { zonedParts, minuteTimestamp, shiftDate, compareId, dayOccurrences, buildDaySegments, readFreeTime,
  calculateDay, selectNextAppointment } from "./dayTime.js";
import * as legacy from "./depart.js";

const date = "2026-11-16", tz = "Asia/Seoul";
const event = (extra = {}) => ({ id: "e", date, title: "일정", start: "13:00", end: "14:00", ...extra });
const now = new Date("2026-11-16T11:45:00+09:00");

describe("17.3 depart.js 시간 유틸 분리", () => {
  it("dayTime.js에는 출발 계산이 없다", () => {
    for (const name of ["calculateDepartures", "readyTimestamp", "departMin", "upcomingDepartures", "departureDefaults"])
      expect(dayTime[name]).toBeUndefined();
  });
  it("레거시 depart.js는 같은 시간 유틸을 다시 내보낸다(남은 레거시 파일 호환)", () => {
    for (const name of ["deviceTimeZone", "zonedParts", "shiftDate", "minuteTimestamp", "compareId", "selectNextAppointment"])
      expect(legacy[name]).toBe(dayTime[name]);
  });
});

describe("시간대 유틸 (depart.test.js에서 옮김, 18.4)", () => {
  it("같은 instant의 시간대·날짜를 정확히 구분한다", () => {
    const t = new Date("2026-11-16T16:00:00Z");
    expect(zonedParts(t, tz)).toMatchObject({ date: "2026-11-17", minute: 60 });
    expect(zonedParts(t, "America/New_York")).toMatchObject({ date, minute: 660 });
    expect(minuteTimestamp(date, 660, "America/New_York")).toBe(+t);
  });
  it("DST 존재하지 않는 시각은 계산 불가, 중복 시각은 이른 회차", () => {
    expect(minuteTimestamp("2026-03-08", 150, "America/New_York")).toBeNaN();
    expect(new Date(minuteTimestamp("2026-11-01", 90, "America/New_York")).toISOString()).toBe("2026-11-01T05:30:00.000Z");
  });
  it("음수 분은 전날, shiftDate는 월·연 경계를 넘는다", () => {
    expect(new Date(minuteTimestamp("2026-11-17", -50, tz)).toISOString()).toBe("2026-11-16T14:10:00.000Z");
    expect(shiftDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDate("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("compareId는 대소문자 코드 순", () => {
    expect(["b", "A", "a"].map((eventId) => ({ eventId })).sort(compareId).map((r) => r.eventId)).toEqual(["A", "a", "b"]);
  });
});

describe("v3 하루 구간 (event/free만)", () => {
  it("이동·준비 필드가 있어도 회차에 출발 필드를 만들지 않는다", () => {
    const [row] = dayOccurrences([event({ travelMin: 35, prepMin: 20, travelQuality: "manual" })], date, tz);
    expect(row).toEqual({ eventId: "e", date, start: 780, end: 840, allDay: false, startAt: minuteTimestamp(date, 780, tz) });
  });
  it("겹치는 일정은 ID 순으로 앞선 쪽이 차지하고 빈 시간을 채운다", () => {
    const occ = dayOccurrences([event({ id: "b", start: "13:30", end: "15:00" }), event({ id: "a" })], date, tz);
    expect(buildDaySegments(date, occ)).toEqual([{ kind: "free", from: 0, to: 780 },
      { kind: "event", from: 780, to: 840, eventId: "a" }, { kind: "event", from: 840, to: 900, eventId: "b" },
      { kind: "free", from: 900, to: 1440 }]);
  });
  it("eventId 없는 방 약속 회차도 meetup 구간이 된다", () => {
    const segs = buildDaySegments(date, [{ eventId: null, meetupId: "m", meetup: true, date, start: 60, end: 120 }]);
    expect(segs[1]).toEqual({ kind: "event", from: 60, to: 120, meetup: true, meetupId: "m" });
  });
  it("calculateDay: 오늘은 지금부터, 다른 날은 8시부터 빈 시간을 센다", () => {
    const day = calculateDay({ events: [event({ travelMin: 60 })], date, now, tz });
    expect(day.from).toBe(705);
    expect(day.freeToday).toBe(75 + 600);
    expect(day.segments.every((s) => ["event", "free"].includes(s.kind))).toBe(true);
    expect(calculateDay({ events: [], date: "2026-11-18", now, tz }).freeToday).toBe(960);
  });
  it("readFreeTime: 지금 구간과 쓸 수 있는 시간", () => {
    const segs = calculateDay({ events: [event()], date, now, tz }).segments;
    expect(readFreeTime(segs, 771)).toMatchObject({ usableNow: 9, showUsable: false, current: { kind: "free" } });
    expect(readFreeTime(segs, 790)).toMatchObject({ usableNow: 0, current: { kind: "event", eventId: "e" } });
  });
  it("selectNextAppointment: 동시 시작은 ID순·개수, 분 올림", () => {
    const rows = dayOccurrences([event({ id: "b" }), event({ id: "a" })], date, tz);
    expect(selectNextAppointment(rows, now, tz)).toMatchObject({ nextEventId: "a", nextRemainingMin: 75, simultaneousCount: 2 });
    expect(selectNextAppointment([], now, tz, true).message).toBe("표시할 다음 약속 없음");
  });
});
