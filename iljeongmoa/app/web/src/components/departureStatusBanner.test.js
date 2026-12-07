import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import DepartureBanner from "./DepartureBanner.jsx";
import SettingsTab from "./SettingsTab.jsx";
import { emptyState } from "../lib/store.js";

const date = "2026-11-17", tz = "Asia/Seoul";
const at = (time) => new Date(`${date}T${time}+09:00`);
const event = { id: "e", title: "자료구조", date, start: "15:00", end: "16:00", travelMin: 35 };
const ctxOf = (events, extra = {}) => { const d = { ...emptyState(), events };
  return { events: d.events, settings: d.settings, now: at("13:33:00"), tz, ...extra }; };
const render = (component, props) => renderToStaticMarkup(createElement(component, props));
const banner = (ctx) => render(DepartureBanner, { ctx, prefs: {} });

describe("출발 알림 예약 실패·기기 상태 표시", () => {
  it("예약 실패면 배너에 문구가 보이고, 성공 뒤(플래그 해제)에는 사라진다", () => {
    expect(banner(ctxOf([event], { departureFailed: true }))).toContain("출발 알림을 걸지 못했어요");
    expect(banner(ctxOf([event], { departureFailed: false }))).not.toContain("출발 알림을 걸지 못했어요");
  });
  it("출발할 일정이 없어도 실패 문구는 보인다", () => {
    expect(banner(ctxOf([], { departureFailed: true }))).toContain("출발 알림을 걸지 못했어요");
    expect(banner(ctxOf([], { departureFailed: false }))).toBe("");
  });
  it("정확한 알람 불가면 늦을 수 있다고 알린다", () => {
    expect(banner(ctxOf([event], { exactAlarm: false }))).toContain("알림이 몇 분 늦을 수 있어요");
    expect(banner(ctxOf([event], { exactAlarm: true }))).not.toContain("몇 분 늦을 수");
  });
  it("설정 탭: Android는 폰 설정 문구, 웹은 브라우저 문구", () => {
    const data = { ...emptyState() };
    const android = render(SettingsTab, { data, commit() {}, notificationPermission: "denied", android: true, exactAlarm: false });
    expect(android).toContain("폰 설정에서");
    expect(android).toContain("몇 분 늦을 수");
    expect(render(SettingsTab, { data, commit() {}, notificationPermission: "denied" })).toContain("브라우저의 사이트 설정");
  });
});
