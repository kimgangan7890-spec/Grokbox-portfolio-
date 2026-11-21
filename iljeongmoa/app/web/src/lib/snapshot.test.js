import { describe, it, expect } from "vitest";
import { emptyState } from "./store.js";
import { createSnapshot, isSnapshot, readSnapshot, rowKey, v3Segments, SNAPSHOT_VERSION } from "./snapshot.js";
import { calculateDay, selectNextAppointment } from "./dayTime.js";
import { sampleSnapshotV2 } from "./design/samples.js";

const now = new Date("2026-11-16T11:45:00+09:00"), tz = "Asia/Seoul", date = "2026-11-16";
const ev = (extra = {}) => ({ id: "e", title: "비밀면접", date, start: "13:00", end: "14:00", travelMin: 35, source: "manual", ...extra });
const state = () => ({ ...emptyState(), events: [ev()] });
const snapshot = (s = state(), meetups = []) => createSnapshot(s, { now, tz, meetups });
const read = (s, time = now, zone = tz) => readSnapshot(s, { now: time, tz: zone });
// 방 확정 약속(7.9 모양에서 스냅샷 재료만). 시각은 UTC.
const meetup = (extra = {}) => ({ meetupId: "m_1", title: "12월 모임", placeName: "합정 북카페", status: "confirmed", cancelledAt: null,
  startAt: "2026-11-16T09:00:00Z", endAt: "2026-11-16T10:30:00Z", ...extra }); // 18:00~19:30 KST
const DEPARTURE_KEYS = ["travelMin", "bufferMin", "prepMin", "leaveAt", "prepAt", "travelQuality", "tight", "confirmPending"];

describe("SNAP-1 작성 계약 (v3, 12.3)", () => {
  it("12개 이상 동시 시작의 대소문자 ID 정렬과 다음 약속 선정을 통일한다", () => {
    const s = state();
    s.events = ["z", "y", "x", "w", "v", "u", "t", "s", "r", "q", "p", "Z", "A"].map((id) => ev({ id }));
    const result = snapshot(s);
    expect(result.upcoming.map((r) => r.eventId)).toEqual(["A", "Z", "p", "q", "r", "s", "t", "u", "v", "w"]);
    const next = selectNextAppointment(calculateDay({ ...s, date, now, tz }).occurrences, now, tz);
    expect(read(result).next.nextEventId).toBe(next.nextEventId);
  });
  it("v3·생성 시각·24시간·오늘 내일·확인 일정만 담는다", () => {
    const s = state();
    s.pending = [ev({ id: "pending", title: "미확인" })];
    s.todos = [{ done: true }, { done: false }];
    const result = snapshot(s);
    expect(isSnapshot(result)).toBe(true);
    expect(result).toMatchObject({ schema: "ilmoa.snapshot", version: 3, generatedAt: now.toISOString(),
      validUntil: "2026-11-17T02:45:00.000Z", tz, counts: { todoOpen: 1 } });
    expect(SNAPSHOT_VERSION).toBe(3);
    expect(result.days.map((d) => d.date)).toEqual([date, "2026-11-17"]);
    expect(JSON.stringify(result)).not.toContain("미확인");
    expect(result.upcoming[0]).toEqual({ eventId: "e", date, start: 780, end: 840, allDay: false, kind: "event", title: "비밀면접", source: "manual" });
  });
  it("12.7: travelMin·leaveAt·prepAt·meeting 키가 없고 구간은 event/free뿐이다", () => {
    const s = state();
    s.settings = { ...s.settings, buffer: 10, departure: { prepMin: 20 } }; // v2 잔재가 있어도 무시
    s.events = [ev(), ev({ id: "b", start: "16:00", end: "17:00", travelQuality: "manual" })];
    const result = snapshot(s), text = JSON.stringify(result);
    for (const key of [...DEPARTURE_KEYS, "meeting"]) expect(text).not.toContain(`"${key}"`);
    for (const d of result.days) for (const seg of d.segments) expect(["event", "free"]).toContain(seg.kind);
    expect(result.days[0].segments).toEqual([
      { kind: "free", from: 0, to: 780 }, { kind: "event", from: 780, to: 840, eventId: "e", title: "비밀면접", source: "manual" },
      { kind: "free", from: 840, to: 960 }, { kind: "event", from: 960, to: 1020, eventId: "b", title: "비밀면접", source: "manual" },
      { kind: "free", from: 1020, to: 1440 }]);
  });
  it.each(["color", "short", "title"])("%s에서는 허용 필드만 직렬화한다", (privacy) => {
    const s = state();
    s.settings.wallpaper = { privacy };
    s.legacy = { kept: { home: "비밀집주소" } };
    s.events = [ev({ title: "😀 병원 예약", location: "비밀도로주소", placeName: "공학관", note: "비밀메모", bring: ["비밀준비물"],
      excerpt: "비밀발췌", lat: 37.123456, participants: [{ nickname: "타인닉네임", lat: 37.234567 }] })];
    const result = snapshot(s), text = JSON.stringify(result);
    for (const forbidden of ["비밀집주소", "비밀도로주소", "비밀메모", "비밀준비물", "비밀발췌", "타인닉네임", "37.123456", "37.234567"])
      expect(text).not.toContain(forbidden);
    if (privacy === "color") {
      expect(text).not.toContain("병");
      expect(text).not.toContain('"title"');
      expect(text).not.toContain('"source"');
    } else expect(result.upcoming[0].title).toBe(privacy === "short" ? "병" : "😀 병원 예약");
    expect(result.upcoming[0].place).toBe(privacy === "title" ? "공학관" : undefined);
  });
  it("개별 숨김은 제목 표시 단계에서도 색만, 반복 회차에도 적용한다", () => {
    const s = state();
    s.events[0].recur = { dow: 1, from: date, until: "2026-12-01" };
    s.settings.wallpaper = { privacy: "title", hiddenEventIds: ["e"] };
    const text = JSON.stringify(snapshot(s));
    expect(text).not.toContain("비밀면접");
    expect(text).not.toContain('"source"');
  });
  it("자정 넘김 없는 다음 날 선택: 앱을 열지 않은 다음 날에도 읽힌다", () => {
    const s = state();
    s.events = [ev({ date: "2026-11-17", start: "00:30", end: "01:30", travelMin: 60 })];
    const result = snapshot(s);
    // v2에서는 23:10~24:00이 travel이었다. v3에서는 오늘 끝까지 빈 시간이다.
    expect(result.days[0].segments).toEqual([{ kind: "free", from: 0, to: 1440 }]);
    const nextDay = read(result, new Date("2026-11-17T00:00:00+09:00"));
    expect(nextDay.status).toBe("normal");
    expect(nextDay.next).toMatchObject({ nextEventId: "e", nextRemainingMin: 30 });
    expect(nextDay.free.current.kind).toBe("free");
  });
  it("48시간 목록은 모레를 포함하며 최대 10개", () => {
    const s = state();
    s.events = Array.from({ length: 12 }, (_, i) => ev({ id: `e${i}`, start: "13:00" }));
    expect(snapshot(s).upcoming).toHaveLength(10);
    s.events = [ev({ date: "2026-11-18", start: "10:00", end: "11:00" })];
    expect(snapshot(s).upcoming[0].date).toBe("2026-11-18");
    s.events = [ev({ date: "2026-11-18", start: "12:00", end: "13:00" })];
    expect(snapshot(s).upcoming).toEqual([]);
  });
  it("입력 상태를 변경하지 않는다", () => {
    const s = state(), before = JSON.stringify(s);
    snapshot(s, [meetup()]);
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe("방 확정 약속 (4.15·12.7)", () => {
  it("12.7: 내 일정에 추가하지 않은 확정 약속이 upcoming과 그 날 segments에 있다", () => {
    const result = snapshot(state(), [meetup()]);
    expect(isSnapshot(result)).toBe(true);
    expect(result.upcoming.find((r) => r.meetupId === "m_1")).toEqual({ eventId: null, date, start: 1080, end: 1170, allDay: false,
      kind: "meetup", meetupId: "m_1", title: "12월 모임", source: "room", place: "합정 북카페" });
    expect(result.days[0].segments).toContainEqual({ kind: "event", from: 1080, to: 1170, meetup: true, title: "12월 모임", source: "room" });
    // 렌더러가 그 약속을 다음 일정으로 고를 수 있다(eventId null → rowKey).
    expect(read(result, new Date("2026-11-16T15:00:00+09:00")).next.nextEventId).toBe(rowKey({ eventId: null, meetupId: "m_1" }));
  });
  it("12.7: 같은 약속을 내 일정에도 추가하면 upcoming에 그 meetupId가 1번만, 연결 일정으로 있다", () => {
    const s = state();
    s.events.push(ev({ id: "linked", title: "12월 모임(내 메모)", start: "18:00", end: "19:30", source: "meetup",
      meetupLink: { roomId: "r_1", meetupId: "m_1", version: 1, uid: "u", linkedAt: 1, localEdited: true } }));
    const result = snapshot(s, [meetup()]);
    const rows = result.upcoming.filter((r) => r.meetupId === "m_1");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ eventId: "linked", kind: "meetup", title: "12월 모임(내 메모)", source: "meetup" });
    expect(result.days[0].segments).toContainEqual(expect.objectContaining({ kind: "event", eventId: "linked", meetup: true }));
  });
  it("4.15: 방 약속 2개 중 1개만 내 일정에 추가 → 두 약속이 각각 한 번씩", () => {
    const s = state();
    s.events.push(ev({ id: "linked", start: "18:00", end: "19:30", source: "meetup", meetupLink: { meetupId: "m_1" } }));
    const result = snapshot(s, [meetup(), meetup({ meetupId: "m_2", title: "송년회", startAt: "2026-11-17T10:00:00Z", endAt: "2026-11-17T12:00:00Z" })]);
    expect(result.upcoming.filter((r) => r.kind === "meetup").map((r) => [r.meetupId, r.eventId])).toEqual([["m_1", "linked"], ["m_2", null]]);
  });
  it("4.15: 취소된 약속·끝난 약속·나간 방의 약속(목록에 없음)은 들어가지 않는다", () => {
    const result = snapshot(state(), [meetup({ status: "cancelled", cancelledAt: "2026-11-16T00:00:00Z" }),
      meetup({ meetupId: "m_old", startAt: "2026-11-16T00:00:00Z", endAt: "2026-11-16T01:00:00Z" })]);
    expect(result.upcoming.some((r) => r.kind === "meetup")).toBe(false);
    expect(result.days[0].segments.some((sg) => sg.meetup)).toBe(false);
  });
  it("12.7: 가리기 '색만'이면 약속 제목이 스냅샷에 없다", () => {
    const s = state(); s.settings.wallpaper = { privacy: "color" };
    const text = JSON.stringify(snapshot(s, [meetup()]));
    expect(text).not.toContain("12월 모임");
    expect(text).not.toContain("합정");
    expect(text).toContain('"meetupId":"m_1"');
  });
  it("4.15: 다른 멤버 이름·바쁨·메모·방 이름은 받아도 넣지 않는다", () => {
    const text = JSON.stringify(snapshot(state(), [meetup({ roomName: "비밀방이름", createdBy: "uid_junho", members: [{ displayName: "준호" }],
      notes: [{ text: "18:10쯤 도착" }], busy: ["900-960"], description: "책: 2장까지" })]));
    for (const forbidden of ["비밀방이름", "uid_junho", "준호", "18:10쯤", "900-960", "책: 2장"]) expect(text).not.toContain(forbidden);
  });
  it("WP-10: 숨김 목록의 meetupId는 그 약속 제목을 가린다", () => {
    const s = state(); s.settings.wallpaper = { privacy: "title", hiddenEventIds: ["m_1"] };
    expect(JSON.stringify(snapshot(s, [meetup()]))).not.toContain("12월 모임");
  });
});

describe("SNAP-3 읽기·실패 상태 (v2·v3)", () => {
  it("없음 상태도 시계 표시 데이터는 유지한다", () => {
    expect(read(null)).toMatchObject({ status: "missing", showClock: true, showSchedule: false,
      message: "일정모아를 열어 일정을 불러와 주세요", snapshot: null });
  });
  it.each(["", "{", "null", "[]", "42", '{"schema":"wrong"}'])("깨진 파일 %s는 크래시 없이 숨긴다", (input) => {
    expect(read(input)).toMatchObject({ status: "broken", showClock: true, showSchedule: false, snapshot: null, message: "앱을 열어 주세요" });
  });
  it.each([
    (s) => { s.schema = "wrong"; }, (s) => { s.generatedAt = "today"; }, (s) => { s.validUntil = "bad"; },
    (s) => { s.days[0].segments[0].from = -1; }, (s) => { s.days[0].segments = [null]; },
    (s) => { s.upcoming[0].start = 1500; }, (s) => { s.tz = "not/a-zone"; },
    (s) => { s.counts.todoOpen = -1; }, (s) => { delete s.upcoming; },
    (s) => { s.upcoming[0].eventId = null; }, (s) => { s.upcoming[0].kind = "travel"; },
    (s) => { s.days[0].segments[1].meetup = "yes"; }, (s) => { delete s.days[0].segments[1].eventId; },
    (s) => { s.version = 1; }, (s) => { s.meeting = "x"; },
  ])("필수/중첩 필드 훼손을 거절한다 %#", (mutate) => {
    const s = snapshot(); mutate(s);
    expect(read(s).status).toBe("broken");
  });
  it("12.5 규칙 3: v3에 출발 필드가 있어도 오류가 아니라 무시한다", () => {
    const s = snapshot();
    Object.assign(s.upcoming[0], { leaveAt: "12:00", travelMin: -5, travelQuality: "bogus", tight: "yes" });
    s.meeting = null;
    const r = read(s);
    expect(r.status).toBe("normal");
    expect(r).not.toHaveProperty("departure");
  });
  it("12.7·SNAP-3: v2 파일은 출발 표시 없이 일정만 읽는다(travel/prep은 빈 시간으로)", () => {
    const v2 = sampleSnapshotV2("2026-11-16", tz, "2026-11-16T00:00:00+09:00");
    expect(v2.version).toBe(2);
    const r = read(v2, new Date("2026-11-16T12:40:00+09:00"));
    expect(r.status).toBe("normal");
    expect(r).not.toHaveProperty("departure");
    expect(r.snapshot.days[0].segments).toEqual([{ kind: "free", from: 0, to: 780 },
      { kind: "event", from: 780, to: 840, eventId: "sample1", title: "샘플 약속" }, { kind: "free", from: 840, to: 1440 }]);
    expect(r.next).toMatchObject({ nextEventId: "sample1", nextRemainingMin: 20 });
    expect(r.free.freeToday).toBe(20 + 600);
  });
  it("v3Segments는 travel/prep을 이웃 free와 합치고 tight를 버린다", () => {
    expect(v3Segments([{ kind: "free", from: 0, to: 10 }, { kind: "prep", from: 10, to: 20, eventId: "a" },
      { kind: "travel", from: 20, to: 30, eventId: "a", tight: true }, { kind: "event", from: 30, to: 40, eventId: "a", tight: true }]))
      .toEqual([{ kind: "free", from: 0, to: 30 }, { kind: "event", from: 30, to: 40, eventId: "a" }]);
  });
  it("만료 직전은 정상, 정확히 validUntil부터 일정·카운트다운 제거", () => {
    const s = snapshot(), end = Date.parse(s.validUntil);
    expect(read(s, new Date(end - 1)).status).toBe("normal");
    expect(read(s, new Date(end - 1)).refreshAt).toBe(end);
    const result = read(s, new Date(end));
    expect(result).toMatchObject({ status: "expired", snapshot: null, next: null, free: null, showClock: true });
    expect(JSON.stringify(result)).not.toContain("비밀면접");
  });
  it("시간대 변경과 시계가 생성 이전으로 되돌아가면 만료", () => {
    expect(read(snapshot(), now, "UTC")).toMatchObject({ status: "expired", reason: "timezone-changed" });
    expect(read(snapshot(), new Date(+now - 1)).status).toBe("expired");
  });
  it("미래 버전의 모르는 필드는 무시하고 알려진 필수 필드가 없으면 깨짐", () => {
    const s = { ...snapshot(), version: 9, future: { custom: true } };
    expect(read(s).status).toBe("normal");
    delete s.days;
    expect(read(s).status).toBe("broken");
  });
  it("빈 날은 정상+오늘 일정 없음, 제한 목록의 다음 약속 없음", () => {
    const result = read(snapshot(emptyState()));
    expect(result).toMatchObject({ status: "normal", message: "오늘 일정 없음", showSchedule: true,
      next: { nextEventId: null, message: "표시할 다음 약속 없음" } });
  });
});
