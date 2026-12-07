import { describe, it, expect } from "vitest";
import { calculateDepartures } from "./depart.js";
import { DEPARTURE_STAGES, departureStage, recordDeparture } from "./departureStages.js";

const date = "2026-11-17", tz = "Asia/Seoul";
const at = (time) => new Date(`${date}T${time}+09:00`);
const event = { id: "e", date, title: "자료구조", start: "15:00", end: "16:00", travelMin: 35 };
const row = (extra = {}, settings = {}) => ({ ...calculateDepartures([{ ...event, ...extra }], date,
  { buffer: 20, departure: { prepMin: 20, prepFrom: "home" }, ...settings }, tz)[0], title: event.title });
const stage = (time, r = row(), records = []) => departureStage(r, { now: at(time), tz, records });

describe("DEP-2 공통 단계표 (DQ-61 후보 경계)", () => {
  it.each([
    ["13:04:59", "idle", null],
    ["13:05:00", "ahead", "14:05 출발 · 60분 남음"],
    ["13:33:00", "ahead", "14:05 출발 · 32분 남음"],
    ["13:44:59", "ahead", "14:05 출발 · 21분 남음"],
    ["13:45:00", "ready", "곧 나갈 준비 · 14:05 출발"],
    ["14:04:59", "ready", "곧 나갈 준비 · 14:05 출발"],
    ["14:05:00", "go", "지금 나가요 · 15:00 자료구조"],
    ["14:05:59", "go", "지금 나가요 · 15:00 자료구조"],
    ["14:06:00", "over", "출발 시각에서 1분 지났어요 · 지금 출발하면 14:41 도착"],
    ["14:10:00", "over", "출발 시각에서 5분 지났어요 · 지금 출발하면 14:45 도착"],
    ["14:49:59", "over", "출발 시각에서 44분 지났어요 · 지금 출발하면 15:24 도착"],
    ["14:50:00", "soon", "10분 뒤 시작"],
    ["14:59:59", "soon", "1분 뒤 시작"],
    ["15:00:00", "end", null],
  ])("%s → %s", (time, expected, message) => {
    expect(stage(time)).toMatchObject({ stage: expected, message });
  });
  it("표는 불변이며 어떤 문구에도 지각을 단정하지 않는다", () => {
    expect(Object.isFrozen(DEPARTURE_STAGES)).toBe(true);
    expect(DEPARTURE_STAGES.every(Object.isFrozen)).toBe(true);
    for (let minute = 12 * 60; minute <= 15 * 60; minute++) {
      const result = departureStage(row(), { now: at("00:00:00").getTime() + minute * 60000, tz });
      expect(result.message || "").not.toContain("지각");
    }
  });
  it("70분 이동은 T가 아닌 L의 60분 전부터 ahead", () => {
    const r = row({ travelMin: 70, prepMin: 0 });
    expect(stage("12:29:59", r).stage).toBe("idle");
    expect(stage("12:30:00", r)).toMatchObject({ stage: "ahead", remainingMin: 60 });
  });
  it("긴 준비는 L−60보다 빨라도 ready, 준비 0은 L−10", () => {
    expect(stage("12:04:59", row({ prepMin: 120 })).stage).toBe("idle");
    expect(stage("12:05:00", row({ prepMin: 120 })).stage).toBe("ready");
    expect(stage("13:54:59", row({ prepMin: 0 })).stage).toBe("ahead");
    expect(stage("13:55:00", row({ prepMin: 0 })).stage).toBe("ready");
  });
  it.each([0, 3, 5, 6, 10])("이동+여유 %i분: ready → go → soon, T에서는 end 우선", (travelMin) => {
    const r = row({ travelMin, prepMin: 0 }, { buffer: 0 });
    const start = +at("15:00:00"), leave = start - travelMin * 60000;
    const read = (now) => departureStage(r, { now, tz }).stage;
    expect(read(leave - 1)).toBe("ready");
    expect(read(leave)).toBe(travelMin === 0 ? "end" : "go");
    if (travelMin > 0) expect(read(leave + 60000)).toBe("soon");
    expect(read(start)).toBe("end");
  });
  it("출발 기록은 회차에만 적용하고 재계산·재시작에도 유지한다", () => {
    const r = row();
    const records = recordDeparture([], r, at("14:06:00"));
    expect(recordDeparture(records, r, at("14:10:00"))).toBe(records);
    expect(stage("14:05:00", r, records).stage).toBe("go");
    expect(stage("14:10:00", r, records).message).toBe("이동 중 · 15:00 시작");
    expect(stage("14:50:00", row({ start: "15:30", travelMin: 40 }), JSON.parse(JSON.stringify(records))).stage).toBe("moving");
    expect(stage("15:00:00", r, records).stage).toBe("end");
    expect(departureStage({ ...r, date: "2026-11-18" }, { now: new Date("2026-11-18T14:10:00+09:00"), tz, records }).stage).toBe("over");
  });
  it("종일·연강·이동 없음에는 단계가 없다", () => {
    for (const r of [null, { ...row(), allDay: true }, { ...row(), leaveAt: null }, row({ travelQuality: "none" })])
      expect(stage("14:10:00", r)).toEqual({ stage: "none", message: null });
  });
  it("자정 전 출발과 자정 뒤 예상 도착을 날짜와 함께 읽는다", () => {
    const r = { ...row(), date: "2026-11-18", start: 30, leaveAt: -50, prepAt: -70, travelMin: 60 };
    expect(stage("23:10:00", r)).toMatchObject({ stage: "go", message: "지금 나가요 · 00:30 자료구조" });
    expect(stage("23:15:00", r).message).toBe("출발 시각에서 5분 지났어요 · 지금 출발하면 2026-11-18 00:15 도착");
  });
});
