import { describe, it, expect } from "vitest";
import { manualTravelFields, travelQuality, travelQualityLabel } from "./travel.js";
import { eventDraft, eventEditFields } from "./eventEdit.js";

const now = Date.parse("2026-11-17T12:00:00+09:00");
const event = { id: "e", title: "  원본 제목  ", date: "2026-11-17", start: "9:00", end: "10:00",
  location: "  원본 장소  ", detail: " 설명 ", note: " 원문 ", travelMin: 35, travelQuality: "route",
  travelMode: "transit", travelUpdatedAt: 1, prepMin: 15, source: "mail",
  bring: ["책", "노트북"], bringDone: ["책"], bringUpdatedAt: { 책: 123 }, custom: { keep: true } };

describe("DEP-6 직접 입력과 편집 원본 보존", () => {
  it.each([0, 40, 600])("%i분은 manual과 입력 시각·수단을 저장", (value) => {
    expect(manualTravelFields(String(value), "walk", now)).toEqual({ travelMin: value, travelQuality: "manual", travelUpdatedAt: now, travelMode: "walk" });
  });
  it.each(["", "  ", null, undefined])("빈 입력 %s는 0분이 아닌 none", (value) => {
    expect(manualTravelFields(value, "", now)).toMatchObject({ travelMin: null, travelQuality: "none", travelUpdatedAt: now });
    expect(manualTravelFields(value, "", now).travelMode).toBeUndefined();
  });
  it.each([-1, 601, "2.5", "bad", Infinity, NaN])("잘못된 입력 %s는 거절", (value) => {
    expect(() => manualTravelFields(value, "car", now)).toThrow("0~600 사이의 정수");
  });
  it("이동 입력은 원본 제목·시각·준비물 체크와 모르는 필드를 그대로 둔다", () => {
    const before = structuredClone(event);
    const fields = eventEditFields(event, { ...eventDraft(event), travel: "40" }, new Set(["travel"]), now);
    expect(fields).toEqual({ travelMin: 40, travelQuality: "manual", travelUpdatedAt: now, travelMode: "transit" });
    const updated = { ...event, ...fields };
    for (const key of Object.keys(event).filter((key) => !key.startsWith("travel"))) expect(updated[key]).toBe(event[key]);
    expect(event).toEqual(before);
  });
  it("다른 칸을 고치거나 그대로 저장해도 직접 입력값·품질·시각을 덮지 않는다", () => {
    expect(eventEditFields(event, eventDraft(event), new Set(), now)).toEqual({});
    expect(eventEditFields(event, { ...eventDraft(event), note: "새 메모" }, new Set(["note"]), now)).toEqual({ note: "새 메모" });
    expect(eventEditFields(event, { ...eventDraft(event), travelMode: "walk" }, new Set(["travelMode"]), now)).toEqual({ travelMode: "walk" });
  });
  it("새 일정·반복 일정도 같은 직접 입력 경계를 쓴다", () => {
    const fresh = { ...eventDraft(null, event.date), title: "새 일정", start: "13:00", travel: "0" };
    expect(eventEditFields(null, fresh, new Set(), now)).toMatchObject({ title: "새 일정", date: event.date, start: "13:00", travelMin: 0, travelQuality: "manual" });
    const recurring = { ...event, date: null, recur: { dow: 2, from: event.date, until: "2026-12-01", skip: [] } };
    expect(eventEditFields(recurring, { ...eventDraft(recurring), travel: "50" }, new Set(["travel"]), now))
      .toEqual({ travelMin: 50, travelQuality: "manual", travelUpdatedAt: now, travelMode: "transit" });
  });
  it("옛 값·0분은 직접 입력, none은 이전 숫자가 있어도 빈 입력", () => {
    expect(travelQualityLabel({ travelMin: 0 }, now)).toBe("직접 입력");
    expect(travelQualityLabel({ travelMin: 40, travelQuality: "manual", travelUpdatedAt: 1 }, now)).toBe("직접 입력");
    expect(eventDraft({ ...event, travelQuality: "none" }).travel).toBe("");
    for (const value of [null, "", undefined]) expect(travelQuality({ travelMin: value })).toBe("none");
  });
  it("기존 approx는 예상, route는 24시간 경계부터 예상", () => {
    expect(travelQualityLabel({ ...event, travelQuality: "approx" }, now)).toBe("예상");
    expect(travelQualityLabel({ ...event, travelUpdatedAt: now - 86400000 + 1 }, now)).toBe("");
    expect(travelQualityLabel({ ...event, travelUpdatedAt: now - 86400000 }, now)).toBe("예상");
  });
});
