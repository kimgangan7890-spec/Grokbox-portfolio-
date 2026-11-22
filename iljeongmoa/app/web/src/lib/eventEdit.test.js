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
  it("연결 일정의 제목·날짜·시작·끝이 실제로 바뀌면 localEdited가 켜지고, 메모만 바꾸면 그대로다(MEETUP-3 규칙 6)", () => {
    const link = { roomId: "r", meetupId: "m_1", version: 1, uid: "u", linkedAt: "x", localEdited: false };
    const linked = { ...event, source: "meetup", meetupLink: link };
    const f = eventEditFields(linked, { ...eventDraft(linked), title: "새 제목" }, new Set(["title"]));
    expect(f.meetupLink).toEqual({ ...link, localEdited: true });
    expect(eventEditFields(linked, { ...eventDraft(linked), start: "09:30" }, new Set(["start"])).meetupLink.localEdited).toBe(true);
    expect(eventEditFields(linked, { ...eventDraft(linked), date: "2026-11-18" }, new Set(["date"])).meetupLink.localEdited).toBe(true);
    expect(eventEditFields(linked, { ...eventDraft(linked), note: "메모" }, new Set(["note"]))).toEqual({ note: "메모" });
    expect(eventEditFields(linked, { ...eventDraft(linked), location: "다른 곳" }, new Set(["location"]))).not.toHaveProperty("meetupLink");
    // 같은 값으로 되돌리거나(9:00 → 09:00 정규화 포함) 이미 켜져 있으면 패치하지 않는다
    expect(eventEditFields(linked, { ...eventDraft(linked), start: "09:00" }, new Set(["start"]))).not.toHaveProperty("meetupLink");
    const edited = { ...linked, meetupLink: { ...link, localEdited: true } };
    expect(eventEditFields(edited, { ...eventDraft(edited), title: "또 바꿈" }, new Set(["title"]))).not.toHaveProperty("meetupLink");
  });
  it("연결 없는 일정은 meetupLink를 만들지 않는다", () => {
    expect(eventEditFields(event, { ...eventDraft(event), title: "바꿈" }, new Set(["title"]))).not.toHaveProperty("meetupLink");
  });
  it("가린 약속 카드(meetupId)는 일정을 지워도 가리기 목록에서 빠지지 않는다", async () => {
    const { pruneHiddenIds } = await import("./wallpaperPrivacy.js");
    const s = { events: [{ id: "keep" }], settings: { wallpaper: { privacy: "title", hiddenEventIds: ["keep", "gone", "m_u_abc"] } } };
    expect(pruneHiddenIds(s).settings.wallpaper.hiddenEventIds).toEqual(["keep", "m_u_abc"]);
  });
  it("두 번 추가해도 일정은 1건이다(App의 addMeetupEvent가 쓰는 addLinkedEvent)", async () => {
    const { addLinkedEvent } = await import("./meetups/meetupModel.js");
    const m = { meetupId: "m_1", title: "약속", description: "", placeName: "", startAt: Date.UTC(2026, 10, 27, 1), endAt: Date.UTC(2026, 10, 27, 2), version: 1 };
    const a = addLinkedEvent([], m, { roomId: "r", uid: "u" });
    const b = addLinkedEvent(a.events, m, { roomId: "r", uid: "u" });
    expect([a.added, b.added, b.events.length]).toEqual([true, false, 1]);
    expect(a.events[0].source).toBe("meetup");
  });
  it("새 일정은 모든 칸을 정규화하고 반복 일정은 날짜를 건드리지 않는다", () => {
    const fresh = { ...eventDraft(null, event.date), title: "새 일정", start: "13:00" };
    expect(eventEditFields(null, fresh, new Set())).toEqual({ title: "새 일정", location: null, detail: null, note: null,
      start: "13:00", end: null, date: event.date });
    const recurring = { ...event, date: null, recur: { dow: 2, from: event.date, until: "2026-12-01", skip: [] } };
    expect(eventEditFields(recurring, { ...eventDraft(recurring), date: "2026-12-24" }, new Set(["date"]))).toEqual({});
  });
});
