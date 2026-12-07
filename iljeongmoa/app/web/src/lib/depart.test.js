import { describe, it, expect } from "vitest";
import { calculateDepartures, calculateDay, readFreeTime, selectNextAppointment, minuteTimestamp, zonedParts, readyTimestamp } from "./depart.js";
// [레거시 · L-4 삭제 대상] P0-0에서 출발 함수는 time.js → depart.js로 옮겼다. 시간대 유틸 검사는 dayTime.test.js로 옮겼다(18.4).
import { departMin, upcomingDepartures } from "./depart.js";

const date = "2026-11-16", tz = "Asia/Seoul";
const event = (extra = {}) => ({ id: "e", date, title: "일정", start: "13:00", end: "14:00", travelMin: 35, ...extra });
const settings = { buffer: 10, departure: { prepMin: 20, prepFrom: "home" } };
const now = new Date("2026-11-16T11:45:00+09:00");
const day = (events, config = settings, time = now) => calculateDay({ events, settings: config, date, now: time, tz });

describe("DEP-1 출발과 준비", () => {
  it.each([true, false])("불리언 준비 시간 %s는 개별 값과 설정에서 모두 거른다", (prepMin) => {
    expect(day([event({ prepMin })]).occurrences[0].prepMin).toBe(20);
    expect(day([event({ prepMin })], { ...settings, departure: { prepFrom: "never" } }).occurrences[0].prepMin).toBe(0);
    expect(day([event()], { ...settings, departure: { prepFrom: "always", prepMin } }).occurrences[0].prepMin).toBe(20);
  });
  it("준비 시간 숫자 문자열은 유지하고 잘못된 값은 기존 기본값으로 돌아간다", () => {
    expect(day([event({ prepMin: "25" })]).occurrences[0].prepMin).toBe(25);
    expect(day([event({ prepMin: "0" })]).occurrences[0].prepMin).toBe(0);
    for (const prepMin of ["bad", " ", [], {}, -1, 121, 2.5])
      expect(day([event({ prepMin })]).occurrences[0].prepMin).toBe(20);
    expect(day([event()], { departure: { prepFrom: "bad" } }).occurrences[0].prepMin).toBe(0);
  });
  it("수용 예제: 11:45~11:55 빈 시간, 11:55~12:15 준비, 12:15~13:00 이동", () => {
    const result = day([event()]);
    expect(result).toMatchObject({ usableNow: 10, showUsable: true, freeToday: 610 });
    expect(result.segments).toEqual([
      { kind: "free", from: 0, to: 715 }, { kind: "prep", from: 715, to: 735, eventId: "e" },
      { kind: "travel", from: 735, to: 780, eventId: "e" }, { kind: "event", from: 780, to: 840, eventId: "e" },
      { kind: "free", from: 840, to: 1440 },
    ]);
  });
  it("준비 25분이면 5분 빈 구간은 표시 축소하되 계산에 남긴다", () => {
    expect(day([event({ prepMin: 25 })])).toMatchObject({ usableNow: 5, showUsable: false, compactLabel: "이동 준비", freeToday: 605 });
  });
  it.each([9, 10, 11])("%i분 빈 구간·하루 끝의 표시/합계 경계", (n) => {
    expect(readFreeTime([{ kind: "free", from: 0, to: 1440 }], 1440 - n))
      .toMatchObject({ usableNow: n, freeToday: n, showUsable: n >= 10 });
  });
  it("10→9분 및 준비 시작 경계", () => {
    const segments = day([event()]).segments;
    expect(readFreeTime(segments, 706)).toMatchObject({ usableNow: 9, showUsable: false });
    expect(readFreeTime(segments, 715)).toMatchObject({ usableNow: 0, current: { kind: "prep" } });
  });
  it("기존 departMin·upcomingDepartures와 3개 일정 출발 분이 일치한다", () => {
    const events = [event({ id: "a", start: "09:00", end: "10:00" }), event(), event({ id: "c", start: "18:00", end: "19:00" })];
    const rows = calculateDepartures(events, date, settings, tz);
    for (const row of rows) expect(row.leaveAt).toBe(departMin(events.find((e) => e.id === row.eventId), date, events, 10));
    // 기존 API는 기기 로컬 시각을 받으므로 같은 벽시계의 로컬 Date로 대조한다.
    const old = upcomingDepartures({ events, buffer: 10, now: new Date(2026, 10, 16, 8) });
    expect(old.map((r) => r.dm)).toEqual(rows.map((r) => r.leaveAt));
  });
  it.each([0, 60, 61])("연강 간격 %i분", (gap) => {
    const first = event({ id: "first", start: "09:00", end: "10:00" });
    const second = event({ id: "second", start: `11:${gap === 61 ? "01" : "00"}` });
    if (gap === 0) second.start = "10:00";
    const r = calculateDepartures([first, second], date, settings, tz)[1];
    expect(r.leaveAt === null).toBe(gap <= 60);
    if (gap <= 60) expect(r).toMatchObject({ prepMin: 0, prepAt: null });
  });
  it("종일·이동 시간 없음·품질 none, 이동 0분을 구분한다", () => {
    expect(day([event({ start: null })]).segments).toEqual([{ kind: "free", from: 0, to: 1440 }]);
    expect(calculateDepartures([event({ allDay: true })], date, settings, tz)).toEqual([]);
    for (const e of [event({ travelMin: null }), event({ travelMin: "" }), event({ travelQuality: "none" }), event({ travelQuality: "live" })])
      expect(calculateDepartures([e], date, settings, tz)[0]).toMatchObject({ leaveAt: null, prepAt: null, travelQuality: "none" });
    expect(calculateDepartures([event({ travelMin: 0 })], date, settings, tz)[0].leaveAt).toBe(770);
  });
  it("home의 미정 간격은 첫 출발만, 명시 간격·always·never·개별 0을 적용한다", () => {
    const events = [event({ id: "a", start: "09:00", end: "10:00" }), event()];
    const calc = (departure) => calculateDepartures(events, date, { ...settings, departure: { ...settings.departure, ...departure } }, tz).map((r) => r.prepMin);
    expect(calc({})).toEqual([20, 0]);
    expect(calc({ prepGapMin: 135 })).toEqual([20, 20]);
    expect(calc({ prepGapMin: 136 })).toEqual([20, 0]);
    expect(calc({ prepFrom: "always" })).toEqual([20, 20]);
    expect(calc({ prepFrom: "never" })).toEqual([0, 0]);
    expect(day([event({ prepMin: 0 })]).occurrences[0].prepAt).toBeNull();
    expect(day([event({ prepMin: 15 })], { departure: { prepFrom: "never" } }).occurrences[0].prepMin).toBe(15);
  });
  it("준비·이동이 앞 일정과 겹치면 앞 일정이 이기고 tight를 남긴다", () => {
    const events = [event({ id: "a", start: "10:00", end: "11:00", travelMin: null }), event({ travelMin: 120, prepMin: 30 })];
    const r = day(events);
    expect(r.occurrences.find((e) => e.eventId === "e").tight).toBe(true);
    expect(r.segments.find((s) => s.from <= 640 && 640 < s.to)).toMatchObject({ kind: "event", eventId: "a" });
    expect(r.segments.filter((s) => s.kind === "travel")).toEqual([{ kind: "travel", from: 660, to: 780, eventId: "e", tight: true }]);
  });
  it("내일 00:30 출발을 전날 23:10부터 넣는다", () => {
    const e = event({ date: "2026-11-17", start: "00:30", end: "01:30", travelMin: 60 });
    const r = day([e], { buffer: 20, departure: { prepFrom: "never" } });
    expect(r.segments.at(-1)).toEqual({ kind: "travel", from: 1390, to: 1440, eventId: "e" });
    expect(r.occurrences[0].leaveAt).toBe(-50);
    expect(new Date(minuteTimestamp(e.date, -50, tz)).toISOString()).toBe("2026-11-16T14:10:00.000Z");
  });
  it("전날 일정에 막힌 내일 출발도 tight이고 구간을 중복 차감하지 않는다", () => {
    const events = [event({ id: "previous", start: "23:00", end: null, travelMin: null }),
      event({ date: "2026-11-17", start: "00:30", end: "01:30", travelMin: 60 })];
    const result = day(events, { buffer: 20, departure: { prepFrom: "never" } });
    expect(result.occurrences.find((r) => r.date === "2026-11-17").tight).toBe(true);
    expect(result.segments.at(-1)).toEqual({ kind: "event", eventId: "previous", from: 1380, to: 1440 });
  });
  it("하루 끝의 9분 빈 시간에는 이동 준비라고 쓰지 않는다", () => {
    expect(readFreeTime([{ kind: "free", from: 0, to: 1440 }], 1431)).toMatchObject({ freeToday: 9, compactLabel: null });
  });
  it("never는 출발 구간까지 바쁨으로 치고 겹침을 중복 차감하지 않는다", () => {
    // v3 time.freeTime은 출발 구간을 빼지 않으므로(REMOVE-3) 손 계산값과 대조한다:
    // 12:15(=13:00−35−10)~15:00 바쁨 → 11:45~12:15 30분 + 15:00~24:00 540분.
    const events = [event(), event({ id: "b", start: "13:30", end: "15:00" })];
    expect(day(events, { buffer: 10, departure: { prepFrom: "never" } }).freeToday).toBe(570);
  });
  it("끝이 이르면 60분, 잘못된 시작은 제외, 입력을 변경하지 않는다", () => {
    const e = Object.freeze(event({ end: "12:00" }));
    expect(day([e]).occurrences[0].end).toBe(840);
    expect(day([event({ start: "bad" })]).occurrences).toEqual([]);
  });
  it("반복 일정 skip 회차를 제외한다", () => {
    const e = event({ date: null, recur: { dow: 1, from: date, until: "2026-12-01", skip: [date] } });
    expect(day([e]).occurrences).toEqual([]);
  });
});

describe("다음 약속·시간대·ready 계약", () => {
  it("동시 시작은 ID순·개수, 분 올림·시작 경계 재선정", () => {
    const rows = calculateDepartures([event({ id: "b" }), event({ id: "a" }), event({ id: "c", start: "16:00", end: "17:00" })], date, settings, tz);
    expect(selectNextAppointment(rows, new Date("2026-11-16T11:40:01+09:00"), tz)).toMatchObject({ nextEventId: "a", nextRemainingMin: 80, simultaneousCount: 2 });
    expect(selectNextAppointment(rows, new Date("2026-11-16T13:00:00+09:00"), tz).nextEventId).toBe("c");
  });
  it("목록 없음과 24시간 이상 호를 구분한다", () => {
    expect(selectNextAppointment([], now, tz, true).message).toBe("표시할 다음 약속 없음");
    const rows = calculateDepartures([event({ date: "2026-11-17" })], "2026-11-17", settings, tz);
    expect(selectNextAppointment(rows, now, tz)).toMatchObject({ wholeDays: 1, arcMinutes: 1440, nextRemainingMin: 1515 });
  });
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
  it("긴 준비는 L-60보다 먼저 ready, 준비 0도 L-10 경계", () => {
    const long = calculateDepartures([event({ prepMin: 120 })], date, settings, tz)[0];
    expect(readyTimestamp(long, tz)).toBe(minuteTimestamp(date, 615, tz));
    const zero = calculateDepartures([event({ prepMin: 0 })], date, settings, tz)[0];
    expect(readyTimestamp(zero, tz)).toBe(minuteTimestamp(date, 725, tz));
  });
});
