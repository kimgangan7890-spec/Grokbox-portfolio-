import { createElement, Children } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi } from "vitest";
import DepartureBanner from "./DepartureBanner.jsx";
import CalendarTab from "./CalendarTab.jsx";
import EventSheet from "./EventSheet.jsx";
import SettingsTab from "./SettingsTab.jsx";
import { calculateDay } from "../lib/depart.js";
import { calendarDepartures } from "../lib/calendarDay.js";
import { createSnapshot, readSnapshot, SNAPSHOT_PATH } from "../lib/snapshot.js";
import { createAppPersistence } from "../lib/appPersistence.js";
import { createLocalStore, emptyState, KEY, PREF_KEYS } from "../lib/store.js";
import { createAtomicFileStore, createMemoryFileAdapter } from "../lib/largeDataStore.js";
import { eventDraft, eventEditFields } from "../lib/eventEdit.js";
import { checkBring } from "../lib/taskItems.js";

const date = "2026-11-17", tz = "Asia/Seoul";
const at = (time) => new Date(`${date}T${time}+09:00`);
const event = { id: "e", title: "자료구조", date, start: "15:00", end: "16:00", travelMin: 35,
  bring: ["책", "노트북"], bringDone: ["책"], bringUpdatedAt: { 책: 1 }, note: "원문 메모" };
const state = (events = [event]) => ({ ...emptyState(), events });
const context = (data, now = at("13:33:00")) => ({ events: data.events, settings: data.settings, now, tz });
const render = (component, props) => renderToStaticMarkup(createElement(component, props));
const banner = (ctx, prefs = {}) => render(DepartureBanner, { ctx, prefs });
function button(tree, label) {
  const nodes = Children.toArray(tree?.props?.children);
  if (tree?.type === "button" && tree.props.children === label) return tree;
  for (const node of nodes) {
    const result = button(node, label);
    if (result) return result;
  }
}

describe("DEP-5 배너와 DEP-6 저장 통합", () => {
  it.each(["13:04:59", "13:33:00", "13:34:00", "13:45:00", "14:05:00", "14:10:00", "14:50:00"])(
    "%s의 단계·출발·빈 시간은 공통 계산과 SNAP 결과를 따른다", (time) => {
      const data = state(), ctx = context(data, at(time));
      const snapshot = createSnapshot(data, { now: ctx.now, tz });
      const read = readSnapshot(snapshot, { now: ctx.now, tz });
      const day = calculateDay({ ...ctx, date });
      const html = banner(ctx);
      expect(html).toContain(`data-stage="${read.departure.stage}"`);
      expect(day.usableNow).toBe(read.free.usableNow);
      expect(day.occurrences[0].leaveAt).toBe(snapshot.upcoming[0].leaveAt);
      if (read.departure.stage === "idle") {
        expect(html).toContain("다음 출발 · 오늘 15:00 자료구조");
        expect(html).not.toContain('class="big"');
      } else {
        expect(html).toContain(read.departure.message);
        expect(html).toContain("14:05 출발");
        expect(html).toContain(day.compactLabel || `지금 쓸 수 있는 시간 ${day.usableNow}분`);
        expect(html).toContain("직접 입력");
      }
    });
  it("T에 도달하면 다음 출발로 넘어가고 남은 출발이 없으면 배너를 없앤다", () => {
    const data = state([event, { ...event, id: "next", title: "다음 일정", start: "18:00", end: "19:00" }]);
    expect(banner(context(data))).toContain("외 1개");
    const html = banner(context(data, at("15:00:00")));
    expect(html).toContain("다음 일정");
    expect(html).not.toContain("자료구조");
    expect(banner(context(data, at("18:00:00")))).toBe("");
  });
  it("동일 출발의 선택은 일정 시작순과 무관하게 앱·SNAP 모두 ID순", () => {
    const data = state([{ ...event, id: "z" }, { ...event, id: "a", start: "15:30", travelMin: 65 }]);
    const ctx = context(data);
    expect(calendarDepartures(ctx)[0].eventId).toBe("a");
    expect(readSnapshot(createSnapshot(data, { now: ctx.now, tz }), { now: ctx.now, tz }).departure.eventId).toBe("a");
  });
  it.each(["month", "week", "day"])("quality none은 %s 보기에서 일정 옆 입력 안내만 표시", (view) => {
    const data = state([{ ...event, travelQuality: "none" }]), ctx = context(data);
    const html = render(CalendarTab, { data, ctx, prefs: { view, mode: "ring", ring: "24" }, selKey: date,
      viewMonth: new Date(2026, 10, 1), storageOk: true });
    expect(html).toContain("이동 시간을 넣으면 출발 시각을 알려 드려요");
    expect(html).toContain("이동 시간 입력");
    expect(html).not.toContain('class="banner depart');
    expect(html).not.toContain("14:05 출발");
  });
  it("approx 품질 표시와 준비 겹침 안내를 유지한다", () => {
    expect(banner(context(state([{ ...event, travelQuality: "approx" }])))).toContain("예상");
    const data = state([{ ...event, id: "before", start: "12:00", end: "13:00", travelMin: null },
      { ...event, travelMin: 120, prepMin: 30 }]);
    expect(banner(context(data, at("12:30:00")))).toContain("시간이 빠듯해요");
  });
  it("알림 거부도 go를 표시하고 설정·닫기 버튼은 원본과 독립적으로 동작", async () => {
    const values = new Map(), store = createLocalStore({ getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) });
    const data = state();
    await store.save(data);
    const original = values.get(KEY), ctx = { ...context(data, at("14:05:00")), notificationPermission: "denied" };
    const prefs = await store.getPrefs(), goTab = vi.fn(), setPref = vi.fn((name, value) => store.savePref(name, value));
    const tree = DepartureBanner({ ctx, prefs, goTab, setPref });
    expect(renderToStaticMarkup(tree)).toContain("지금 나가요");
    expect(renderToStaticMarkup(tree)).toContain("알림이 꺼져 있어 앱을 열어야 볼 수 있어요");
    button(tree, "설정").props.onClick();
    expect(goTab).toHaveBeenCalledWith("settings");
    button(tree, "닫기").props.onClick();
    const restored = await createLocalStore({ getItem: (key) => values.get(key) }).getPrefs();
    expect(banner(ctx, restored)).not.toContain("알림이 꺼져 있어");
    expect(values.get(KEY)).toBe(original);
    expect(values.get(PREF_KEYS.departureNoticeDismissed)).toBe("true");
    expect(render(SettingsTab, { data, notificationPermission: "denied" })).toContain("알림이 꺼져 있어요");
  });
  it("출발 버튼은 보조 기록만 저장하며 T9 체크·원본·다음 회차를 바꾸지 않는다", async () => {
    const values = new Map(), store = createLocalStore({ getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) });
    const data = state(), before = structuredClone(data), ctx = context(data, at("14:06:00"));
    await store.save(data);
    const original = values.get(KEY), prefs = await store.getPrefs();
    const setPref = (name, value) => store.savePref(name, value);
    button(DepartureBanner({ ctx, prefs, setPref }), "출발했어요").props.onClick();
    const restored = await store.getPrefs();
    expect(banner(ctx, restored)).toContain("이동 중 · 15:00 시작");
    expect(banner(ctx, restored)).not.toContain("출발했어요");
    expect(readSnapshot(createSnapshot(data, { now: ctx.now, tz }), { now: ctx.now, tz, records: restored.departureRecords }).departure.stage).toBe("moving");
    expect(data).toEqual(before);
    expect(values.get(KEY)).toBe(original);
  });
  it("직접 입력→저장→SNAP→배너, T9 체크 후 재편집도 원본 필드 보존", async () => {
    const values = new Map(), store = createLocalStore({ getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) });
    const files = createAtomicFileStore(createMemoryFileAdapter());
    let now = at("13:33:00");
    const app = createAppPersistence({ store, files, platform: "android", now: () => now, tz: () => tz });
    let previous = state([{ ...event, title: "  원본 제목  ", travelMin: null, travelQuality: "none" }]);
    await store.save(previous);
    const original = structuredClone(previous.events[0]);
    const trigger = vi.spyOn(app.writer, "trigger");
    for (const travel of ["40", "50", ""]) {
      now = new Date(+now + 1000);
      const ev = previous.events[0];
      const fields = eventEditFields(ev, { ...eventDraft(ev), travel, travelMode: "walk" }, new Set(["travel", "travelMode"]), now);
      const next = { ...previous, events: [{ ...ev, ...fields }] };
      expect((await app.save(previous, next)).status).toBe("written");
      expect(trigger).toHaveBeenLastCalledWith("travel-updated");
      const data = await store.get(), ctx = context(data, now);
      const read = readSnapshot(await files.read(SNAPSHOT_PATH), { now, tz });
      expect(read.snapshot.generatedAt).toBe(now.toISOString());
      const calculated = calculateDay({ ...ctx, date });
      expect(read.snapshot.upcoming[0].leaveAt).toBe(calculated.occurrences[0].leaveAt);
      if (travel) {
        expect(read.snapshot.upcoming[0]).toMatchObject({ travelMin: +travel, travelQuality: "manual" });
        expect(banner(ctx)).toContain(read.departure.message);
        expect(render(EventSheet, { ev: data.events[0], dateKey: date, data, ctx })).toContain("직접 입력");
      } else {
        expect(read.departure).toBeNull();
        expect(banner(ctx)).toBe("");
      }
      const expected = { ...original, ...fields, bringDone: ev.bringDone, bringUpdatedAt: ev.bringUpdatedAt };
      expect(data.events[0]).toEqual(expected);
      const checked = checkBring(data, "e", "노트북", true, () => +now);
      await app.save(data, checked);
      expect(checked.events[0].bringDone).toEqual(["책", "노트북"]);
      expect(checked.events[0].travelMin).toBe(data.events[0].travelMin);
      previous = checked;
    }
  });
});
