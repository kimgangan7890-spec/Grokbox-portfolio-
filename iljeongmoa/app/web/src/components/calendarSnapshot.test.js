import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import { Dial } from "./Dial.jsx";
import CalendarTab from "./CalendarTab.jsx";
import TimeGrid from "./TimeGrid.jsx";
import EventSheet from "./EventSheet.jsx";
import { createAppPersistence } from "../lib/appPersistence.js";
import { createLocalStore, emptyState } from "../lib/store.js";
import { createAtomicFileStore, createMemoryFileAdapter } from "../lib/largeDataStore.js";
import { SNAPSHOT_PATH, readSnapshot } from "../lib/snapshot.js";
import { deviceTimeZone, readFreeTime } from "../lib/depart.js";
import { fmtDur, hhmm, dayList, parseYmd } from "../lib/time.js";
import { calendarDay, calendarDisplaySegments } from "../lib/calendarDay.js";

const date = "2026-11-16", tz = deviceTimeZone();
const now = new Date(2026, 10, 16, 11, 45);
const event = (extra = {}) => ({ id: "e", title: "일정", date, start: "13:00", end: "14:00", travelMin: 35, ...extra });
const settings = { buffer: 10, departure: { prepFrom: "home", prepMin: 20 } };
const render = (component, props) => renderToStaticMarkup(createElement(component, props));
async function saveAndRead(events, config = settings, time = now) {
  const values = new Map();
  const store = createLocalStore({ getItem: (k) => values.get(k), setItem: (k, v) => values.set(k, v) });
  const files = createAtomicFileStore(createMemoryFileAdapter());
  const app = createAppPersistence({ store, files, platform: "android", now: () => time, tz: () => tz });
  const initial = emptyState(), next = { ...initial, events, settings: { ...initial.settings, ...config } };
  expect((await app.save(initial, next)).status).toBe("written");
  const data = await store.get();
  const ctx = { events: data.events, settings: data.settings, buffer: data.settings.buffer, now: time, tz };
  const result = readSnapshot(await files.read(SNAPSHOT_PATH), { now: time, tz });
  expect(result.status).toBe("normal");
  return { data, ctx, result };
}
function calendar(data, ctx, mode = "ring", selKey = date) {
  return render(CalendarTab, { data, ctx, prefs: { view: "day", mode, ring: "24" }, selKey,
    viewMonth: parseYmd(date), storageOk: true });
}
function center(markup, size = 26) {
  return markup.match(new RegExp(`<text[^>]*font-size="${size}"[^>]*>(.*?)</text>`))?.[1];
}

describe("실제 화면 렌더링과 저장된 SNAP 숫자 동일성", () => {
  it.each([
    ["준비 20분", [event()], settings, now, 610],
    ["준비 25분·짧은 빈 구간", [event({ prepMin: 25 })], settings, now, 605],
    ["준비 never", [event()], { ...settings, departure: { prepFrom: "never" } }, now, 630],
    ["4분도 합계 유지", [event({ prepMin: 26 })], settings, now, 604],
    ["준비 중", [event()], settings, new Date(2026, 10, 16, 12), 600],
    ["내일 출발이 오늘을 차지함", [event({ date: "2026-11-17", start: "00:30", end: "01:30", travelMin: 60 })],
      { buffer: 20, departure: { prepFrom: "never" } }, now, 685],
    ["종일·이동 없음", [event({ allDay: true }), event({ id: "plain", travelMin: null })], settings, now, 675],
    ["하루 끝 4분", [], settings, new Date(2026, 10, 16, 23, 56), 4],
  ])("%s: Dial과 달력 일 보기의 빈 시간이 파일과 같다", async (_, events, config, time, expected) => {
    const { data, ctx, result } = await saveAndRead(events, config, time);
    expect(result.free.freeToday).toBe(expected);
    const dial = render(Dial, { dateKey: date, list: dayList(events, date), r0: 0, r1: 1440, ctx });
    expect(center(dial)).toBe(fmtDur(result.free.freeToday));
    expect(center(calendar(data, ctx))).toBe(fmtDur(result.free.freeToday));
  });
  it("12시간 고리 두 개의 빈 시간도 같은 구간을 잘라 표시한다", async () => {
    const { ctx, result } = await saveAndRead([event({ prepMin: 26 })]);
    for (const [r0, r1, name] of [[0, 720, "오전"], [720, 1440, "오후"]]) {
      const segments = result.snapshot.days[0].segments
        .map((s) => ({ ...s, from: Math.max(r0, s.from), to: Math.min(r1, s.to) })).filter((s) => s.to > s.from);
      const expected = readFreeTime(segments, Math.max(r0, 705)).freeToday;
      expect(center(render(Dial, { dateKey: date, list: ctx.events, r0, r1, name, ctx }), 34)).toBe(fmtDur(expected));
    }
  });
  it("일정 3개의 배너·범례·세로 시간표·편집 미리보기 출발 분이 파일과 같다", async () => {
    const events = [event(), event({ id: "b", start: "16:00", end: "17:00", travelMin: 40 }),
      event({ id: "c", start: "20:00", end: "21:00", travelMin: 60 })];
    const { data, ctx, result } = await saveAndRead(events);
    const ring = calendar(data, ctx), vertical = calendar(data, ctx, "vert");
    const grid = render(TimeGrid, { keys: [date], ctx, selKey: date });
    expect(ring).toContain(`<div class="big">${hhmm(result.snapshot.upcoming[0].leaveAt)} 출발</div>`);
    for (const row of result.snapshot.upcoming) {
      const label = `${hhmm(row.leaveAt)} 출발`;
      expect(ring).toContain(label);
      expect(vertical).toContain(label);
      expect(grid).toContain(label);
      const ev = events.find((e) => e.id === row.eventId);
      expect(render(EventSheet, { ev, dateKey: date, data, ctx })).toContain(`출발 ${hhmm(row.leaveAt)}`);
    }
  });
  it("품질 none·연강은 화면에서도 출발 표시를 만들지 않는다", async () => {
    for (const events of [[event({ travelQuality: "none" })],
      [event({ id: "first", start: "11:00", end: "12:00", travelMin: null }), event()]]) {
      const { data, ctx, result } = await saveAndRead(events);
      expect(result.snapshot.upcoming.every((r) => r.leaveAt === null)).toBe(true);
      expect(calendar(data, ctx)).not.toContain('class="banner depart');
      expect(calendar(data, ctx, "vert")).not.toContain('class="banner depart');
      expect(calendar(data, ctx)).toContain("이동 시간을 넣으면 출발 시각을 알려 드려요");
    }
  });
  it("자정 전 출발은 내일의 음수 분을 파일과 동일한 시각으로 표시한다", async () => {
    const events = [event({ date: "2026-11-17", start: "00:30", end: "01:30", travelMin: 60 })];
    const { data, ctx, result } = await saveAndRead(events, { buffer: 20, departure: { prepFrom: "never" } }, new Date(2026, 10, 16, 22, 38));
    expect(result.snapshot.upcoming[0].leaveAt).toBe(-50);
    expect(calendar(data, ctx)).toContain('<div class="big">23:10 출발</div>');
    expect(render(TimeGrid, { keys: ["2026-11-17"], ctx })).toContain("23:10 출발");
  });
  it("H: Dial·세로 시간표에 준비 구간을 이동과 구분해 그리고, G: 준비 시간 안내 한 줄을 보인다", async () => {
    const { data, ctx, result } = await saveAndRead([event()]);
    const prep = result.snapshot.days[0].segments.find((s) => s.kind === "prep");
    expect(prep).toMatchObject({ from: 715, to: 735 });
    const dial = render(Dial, { dateKey: date, list: ctx.events, r0: 0, r1: 1440, ctx });
    expect(dial).toContain('data-kind="prep" data-from="715" data-to="735"');
    expect(dial).toContain('data-kind="travel" data-from="735" data-to="780"');
    expect(dial).toContain("<title>준비 11:55–12:15</title>");
    const grid = render(TimeGrid, { keys: [date], ctx, selKey: date });
    expect(grid).toMatch(/class="prep"[^>]*data-kind="prep" data-from="715" data-to="735"/);
    expect(grid).toContain("11:55 준비");
    expect(grid).toMatch(/class="go"[^>]*data-from="735" data-to="780"/);
    for (const mode of ["ring", "vert"]) expect(calendar(data, ctx, mode)).toContain("준비 시간 20분을 빼고 계산했어요");
    const never = await saveAndRead([event()], { ...settings, departure: { prepFrom: "never" } });
    expect(calendar(never.data, never.ctx)).not.toContain("빼고 계산했어요");
    expect(render(Dial, { dateKey: date, list: never.ctx.events, r0: 0, r1: 1440, ctx: never.ctx })).not.toContain('data-kind="prep"');
  });
  it("H: 10분 미만 빈 시간은 뒤 준비 구간에 붙여 그리되 합계는 그대로다", async () => {
    const { ctx, result } = await saveAndRead([event({ prepMin: 26 })]);
    expect(result.free.freeToday).toBe(604);
    const day = calendarDay(date, ctx);
    expect(calendarDisplaySegments(day).find((s) => s.kind === "prep")).toMatchObject({ from: 705, to: 735, compactLabel: "이동 준비" });
    expect(day.segments.find((s) => s.kind === "prep")).toMatchObject({ from: 709, to: 735 });
    expect(render(TimeGrid, { keys: [date], ctx, selKey: date })).toContain("이동 준비");
  });
  it("잘못된 시작은 제외하고 이른 끝은 60분으로 대체하여 화면도 깨지지 않는다", async () => {
    const events = [event({ end: "12:00" }), event({ id: "bad", start: "bad" })];
    const { data, ctx, result } = await saveAndRead(events);
    expect(result.snapshot.upcoming[0].end).toBe(840);
    expect(center(calendar(data, ctx))).toBe(fmtDur(result.free.freeToday));
    expect(calendar(data, ctx, "vert")).not.toContain("NaN");
  });
});
