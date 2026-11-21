import { describe, it, expect } from "vitest";
import { eventDraft, eventEditFields } from "./eventEdit.js";

const event = { id: "e", title: "  원본 제목  ", date: "2026-11-17", start: "9:00", end: "10:00",
  location: "  원본 장소  ", detail: " 설명 ", note: " 원문 ", travelMin: 35, travelQuality: "route",
  travelMode: "transit", travelUpdatedAt: 1, prepMin: 15, source: "mail",
  bring: ["책", "노트북"], bringDone: ["책"], bringUpdatedAt: { 책: 123 }, custom: { keep: true } };

describe("일정 편집 원본 보존 (v3, 이동 칸 없음)", () => {
  it("편집 초안에 이동 시간·이동 수단 칸이 없다(REMOVE-3)", () => {
    const draft = eventDraft(event);
    expect(draft).not.toHaveProperty("travel");
    expect(draft).not.toHaveProperty("travelMode");
  });
  it("고친 칸만 패치하고 기존 출발 필드·준비물·모르는 필드는 그대로 둔다(7.13 규칙 3)", () => {
    const before = structuredClone(event);
    expect(eventEditFields(event, eventDraft(event), new Set())).toEqual({});
    const fields = eventEditFields(event, { ...eventDraft(event), note: "새 메모" }, new Set(["note"]));
    expect(fields).toEqual({ note: "새 메모" });
    const updated = { ...event, ...fields };
    for (const key of Object.keys(event).filter((k) => k !== "note")) expect(updated[key]).toBe(event[key]);
    expect(event).toEqual(before);
  });
  it("travel 칸을 dirty로 넘겨도 이동 필드를 만들지 않는다", () => {
    expect(eventEditFields(event, { ...eventDraft(event), travel: "40" }, new Set(["travel", "travelMode"]))).toEqual({});
  });
  it("새 일정은 모든 칸을 정규화하고 반복 일정은 날짜를 건드리지 않는다", () => {
    const fresh = { ...eventDraft(null, event.date), title: "새 일정", start: "13:00" };
    expect(eventEditFields(null, fresh, new Set())).toEqual({ title: "새 일정", location: null, detail: null, note: null,
      start: "13:00", end: null, date: event.date });
    const recurring = { ...event, date: null, recur: { dow: 2, from: event.date, until: "2026-12-01", skip: [] } };
    expect(eventEditFields(recurring, { ...eventDraft(recurring), date: "2026-12-24" }, new Set(["date"]))).toEqual({});
  });
});
