import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import { Dial } from "./Dial.jsx";
import CalendarTab from "./CalendarTab.jsx";
import TimeGrid from "./TimeGrid.jsx";
import EventSheet from "./EventSheet.jsx";
import AddTab from "./AddTab.jsx";
import SettingsTab from "./SettingsTab.jsx";
import { createAppPersistence } from "../lib/appPersistence.js";
import { createLocalStore, emptyState } from "../lib/store.js";
import { createAtomicFileStore, createMemoryFileAdapter } from "../lib/largeDataStore.js";
import { SNAPSHOT_PATH, readSnapshot } from "../lib/snapshot.js";
import { deviceTimeZone, readFreeTime } from "../lib/dayTime.js";
import { fmtDur, dayList, parseYmd } from "../lib/time.js";

const date = "2026-11-16", tz = deviceTimeZone();
const now = new Date(2026, 10, 16, 11, 45);
// 기존 데이터처럼 이동 필드가 남아 있어도 v3 화면·스냅샷은 읽지 않는다(7.13 규칙 3).
const event = (extra = {}) => ({ id: "e", title: "일정", date, start: "13:00", end: "14:00", travelMin: 35, travelQuality: "manual", ...extra });
const render = (component, props) => renderToStaticMarkup(createElement(component, props));
const DEPARTURE_UI = ["출발", "이동 시간", "준비 시간", "시간이 빠듯해요", "이동 준비", 'data-kind="travel"', 'data-kind="prep"'];
async function saveAndRead(events, time = now) {
  const values = new Map();
  const store = createLocalStore({ getItem: (k) => values.get(k), setItem: (k, v) => values.set(k, v), removeItem: (k) => values.delete(k) });
  const files = createAtomicFileStore(createMemoryFileAdapter());
  const app = createAppPersistence({ store, files, platform: "android", now: () => time, tz: () => tz });
  const initial = emptyState(), next = { ...initial, events };
  expect((await app.save(initial, next)).status).toBe("written");
  const data = await store.get();
  const ctx = { events: data.events, settings: data.settings, now: time, tz };
  const result = readSnapshot(await files.read(SNAPSHOT_PATH), { now: time, tz });
  expect(result.status).toBe("normal");
  return { data, ctx, result };
}
function calendar(data, ctx, mode = "ring", selKey = date, view = "day") {
  return render(CalendarTab, { data, ctx, prefs: { view, mode, ring: "24" }, selKey,
    viewMonth: parseYmd(date), storageOk: true, setPref() {}, goKey() {}, shiftMonth() {}, openSheet() {}, goTab() {} });
}
function center(markup, size = 26) {
  return markup.match(new RegExp(`<text[^>]*font-size="${size}"[^>]*>(.*?)</text>`))?.[1];
}

describe("실제 화면 렌더링과 저장된 SNAP v3 숫자 동일성", () => {
  it.each([
    // 11:45~13:00 75분 + 14:00~24:00 600분. 이동 35분은 빼지 않는다(REMOVE-3).
    ["이동 필드가 있어도 일정 시간만 바쁨", [event()], now, 675],
    ["준비 시간 필드도 무시", [event({ prepMin: 25 })], now, 675],
    ["내일 새벽 일정은 오늘을 차지하지 않음", [event({ date: "2026-11-17", start: "00:30", end: "01:30", travelMin: 60 })], now, 735],
    ["종일·이동 없음", [event({ allDay: true }), event({ id: "plain", travelMin: null })], now, 675],
    ["하루 끝 4분", [], new Date(2026, 10, 16, 23, 56), 4],
  ])("%s: Dial과 달력 일 보기의 빈 시간이 파일과 같다", async (_, events, time, expected) => {
    const { data, ctx, result } = await saveAndRead(events, time);
    expect(result.free.freeToday).toBe(expected);
    const dial = render(Dial, { dateKey: date, list: dayList(events, date), r0: 0, r1: 1440, ctx });
    expect(center(dial)).toBe(fmtDur(result.free.freeToday));
    expect(center(calendar(data, ctx))).toBe(fmtDur(result.free.freeToday));
  });
  it("12시간 고리 두 개의 빈 시간도 같은 구간을 잘라 표시한다", async () => {
    const { ctx, result } = await saveAndRead([event()]);
    for (const [r0, r1, name] of [[0, 720, "오전"], [720, 1440, "오후"]]) {
      const segments = result.snapshot.days[0].segments
        .map((s) => ({ ...s, from: Math.max(r0, s.from), to: Math.min(r1, s.to) })).filter((s) => s.to > s.from);
      const expected = readFreeTime(segments, Math.max(r0, 705)).freeToday;
      expect(center(render(Dial, { dateKey: date, list: ctx.events, r0, r1, name, ctx }), 34)).toBe(fmtDur(expected));
    }
  });
  it("L-1·REMOVE-3: 달력(월·주·일, 세로·원형)·시간표·일정 시트에 출발·이동·준비 표시가 없다", async () => {
    const events = [event(), event({ id: "b", start: "16:00", end: "17:00", travelMin: 40, prepMin: 20 }),
      event({ id: "c", start: "13:30", end: "15:00", travelQuality: "none" })];
    const { data, ctx } = await saveAndRead(events);
    const screens = [calendar(data, ctx), calendar(data, ctx, "vert"), calendar(data, ctx, "vert", date, "week"),
      calendar(data, ctx, "vert", date, "month"), render(TimeGrid, { keys: [date], ctx, selKey: date }),
      render(Dial, { dateKey: date, list: ctx.events, r0: 0, r1: 1440, ctx }),
      render(EventSheet, { ev: events[0], dateKey: date, data, ctx }), render(EventSheet, { dateKey: date, data, ctx })];
    for (const markup of screens) for (const word of DEPARTURE_UI) expect(markup).not.toContain(word);
    expect(calendar(data, ctx)).not.toContain('class="banner depart');
  });
  it("L-1·REMOVE-1·4: 추가 탭에 공유 받기 패널·이동 시간 칸·에브리타임/메일 버튼이 없다", async () => {
    const data = { ...emptyState(), pending: [{ id: "p", title: "대기", date, source: "eta", travelMin: 20 }] };
    const markup = render(AddTab, { data, ctx: { now }, commit() {}, selKey: date, openSheet() {} });
    for (const word of ["공유 받은 글", "에브리타임 시간표 읽기", "메일 확인", "이동 시간"]) expect(markup).not.toContain(word);
    expect(markup).toContain("직접 입력");
  });
  it("5.17: 설정 탭에 집 주소·여유 시간·이동 수단·출발 설정·개발용 모임방 입구가 없다", () => {
    const markup = render(SettingsTab, { data: emptyState(), commit() {}, getState: () => emptyState() });
    for (const word of ["집 주소", "여유 시간", "이동 수단", "출발", "에타", "모임방"]) expect(markup).not.toContain(word);
    expect(markup).toContain("배경화면 디자인");
  });
  it("잘못된 시작은 제외하고 이른 끝은 60분으로 대체하여 화면도 깨지지 않는다", async () => {
    const events = [event({ end: "12:00" }), event({ id: "bad", start: "bad" })];
    const { data, ctx, result } = await saveAndRead(events);
    expect(result.snapshot.upcoming[0].end).toBe(840);
    expect(center(calendar(data, ctx))).toBe(fmtDur(result.free.freeToday));
    expect(calendar(data, ctx, "vert")).not.toContain("NaN");
  });
});
