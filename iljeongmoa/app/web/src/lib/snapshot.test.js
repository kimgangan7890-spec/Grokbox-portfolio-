import { describe, it, expect } from "vitest";
import { emptyState } from "./store.js";
import { createSnapshot, isSnapshot, readSnapshot } from "./snapshot.js";
import { calculateDay, calculateDepartures, selectNextAppointment } from "./depart.js";
import { upcomingDepartures } from "./time.js";

const now = new Date("2026-11-16T11:45:00+09:00"), tz = "Asia/Seoul", date = "2026-11-16";
const ev = (extra = {}) => ({ id: "e", title: "비밀면접", date, start: "13:00", end: "14:00", travelMin: 35, source: "manual", ...extra });
const state = () => ({ ...emptyState(), events: [ev()], settings: { buffer: 10, departure: { prepMin: 20 } } });
const snapshot = (s = state()) => createSnapshot(s, { now, tz });
const read = (s, time = now, zone = tz) => readSnapshot(s, { now: time, tz: zone });

describe("SNAP-1 작성 계약", () => {
  it("12개 이상 동시 시작의 대소문자 ID 정렬과 다음 약속 선정을 통일한다", () => {
    const s = state();
    s.events = ["z", "y", "x", "w", "v", "u", "t", "s", "r", "q", "p", "Z", "A"].map((id) => ev({ id }));
    const result = snapshot(s);
    expect(result.upcoming.map((r) => r.eventId)).toEqual(["A", "Z", "p", "q", "r", "s", "t", "u", "v", "w"]);
    const next = selectNextAppointment(calculateDay({ ...s, date, now, tz }).occurrences, now, tz);
    expect(read(result).next.nextEventId).toBe(next.nextEventId);
    expect(result.upcoming.some((r) => r.eventId === next.nextEventId)).toBe(true);
  });
  it("v2·생성 시각·24시간·오늘 내일·확인 일정만 담는다", () => {
    const s = state();
    s.pending = [ev({ id: "pending", title: "미확인" })];
    s.todos = [{ done: true }, { done: false }];
    const result = snapshot(s);
    expect(isSnapshot(result)).toBe(true);
    expect(result).toMatchObject({ schema: "ilmoa.snapshot", version: 2, generatedAt: now.toISOString(),
      validUntil: "2026-11-17T02:45:00.000Z", tz, meeting: null, counts: { todoOpen: 1 } });
    expect(result.days.map((d) => d.date)).toEqual([date, "2026-11-17"]);
    expect(JSON.stringify(result)).not.toContain("미확인");
    expect(result.upcoming[0]).toMatchObject({ eventId: "e", leaveAt: 735, prepAt: 715, travelQuality: "manual" });
  });
  it("3개 일정의 출발은 기존 앱 배너와 같고 빈 시간은 새 계산과 같다", () => {
    const s = state();
    s.events = [ev({ id: "a" }), ev({ id: "b", start: "16:00", end: "17:00" }), ev({ id: "c", start: "20:00", end: "21:00" })];
    const result = snapshot(s);
    const old = upcomingDepartures({ events: s.events, buffer: 10, now: new Date(2026, 10, 16, 11, 45) });
    expect(result.upcoming.map((r) => r.leaveAt)).toEqual(old.map((r) => r.dm));
    expect(read(result).free.freeToday).toBe(calculateDay({ ...s, date, now, tz }).freeToday);
  });
  it.each(["color", "short", "title"])("%s에서는 허용 필드만 직렬화한다", (privacy) => {
    const s = state();
    s.settings.wallpaper = { privacy };
    s.settings.home = "비밀집주소";
    s.events = [ev({ title: "😀 병원 예약", location: "비밀도로주소", placeName: "공학관", note: "비밀메모", bring: ["비밀준비물"],
      excerpt: "비밀발췌", lat: 37.123456, participants: [{ nickname: "타인닉네임", lat: 37.234567 }] })];
    s.meeting = { participants: [{ nickname: "타인닉네임" }], myEtaAt: 100 };
    const result = snapshot(s), text = JSON.stringify(result);
    for (const forbidden of ["비밀집주소", "비밀도로주소", "비밀메모", "비밀준비물", "비밀발췌", "타인닉네임", "37.123456", "37.234567"])
      expect(text).not.toContain(forbidden);
    if (privacy === "color") {
      expect(text).not.toContain("병");
      expect(text).not.toContain('"title"');
      expect(text).not.toContain('"source"');
    } else expect(result.upcoming[0].title).toBe(privacy === "short" ? "병" : "😀 병원 예약");
    expect(result.upcoming[0].place).toBe(privacy === "title" ? "공학관" : undefined);
    expect(result.meeting).toBeNull();
  });
  it("개별 숨김은 제목 표시 단계에서도 색만, 반복 회차에도 적용한다", () => {
    const s = state();
    s.events[0].recur = { dow: 1, from: date, until: "2026-12-01" };
    s.settings.wallpaper = { privacy: "title", hiddenEventIds: ["e"] };
    const text = JSON.stringify(snapshot(s));
    expect(text).not.toContain("비밀면접");
    expect(text).not.toContain('"source"');
  });
  it("자정 넘김 구간과 앱을 열지 않은 다음 날 선택", () => {
    const s = state();
    s.events = [ev({ date: "2026-11-17", start: "00:30", end: "01:30", travelMin: 60 })];
    s.settings.buffer = 20;
    const result = snapshot(s);
    expect(result.days[0].segments.at(-1)).toMatchObject({ kind: "travel", from: 1390, to: 1440 });
    const nextDay = read(result, new Date("2026-11-17T00:00:00+09:00"));
    expect(nextDay.status).toBe("normal");
    expect(nextDay.next).toMatchObject({ nextEventId: "e", nextRemainingMin: 30 });
    expect(nextDay.free.current.kind).toBe("travel");
  });
  it("48시간 목록은 모레를 포함하며 최대 10개, 구간은 목록 제한에 잘리지 않는다", () => {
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
    snapshot(s);
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe("SNAP-3 읽기·실패 상태", () => {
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
    (s) => { s.upcoming[0].leaveAt = "12:00"; }, (s) => { s.upcoming[0].prepAt = NaN; },
    (s) => { s.upcoming[0].start = 1500; }, (s) => { s.tz = "not/a-zone"; },
    (s) => { s.counts.todoOpen = -1; }, (s) => { delete s.upcoming; },
    (s) => { s.upcoming[0].travelQuality = "none"; }, (s) => { s.upcoming[0].leaveAt += 1; },
    (s) => { s.upcoming[0].prepAt += 1; }, (s) => { s.upcoming[0].tight = "yes"; },
  ])("필수/중첩 필드 훼손을 거절한다 %#", (mutate) => {
    const s = snapshot(); mutate(s);
    expect(read(s).status).toBe("broken");
  });
  it("만료 직전은 정상, 정확히 validUntil부터 일정·카운트다운 제거", () => {
    const s = snapshot(), end = Date.parse(s.validUntil);
    expect(read(s, new Date(end - 1)).status).toBe("normal");
    const result = read(s, new Date(end));
    expect(result).toMatchObject({ status: "expired", snapshot: null, next: null, departure: null, free: null, showClock: true });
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
  it("ready가 L-60보다 빨라도 경계에 바뀌고 만료 시각을 갱신 대상으로 제공한다", () => {
    const s = state(); s.events[0].prepMin = 120;
    const early = new Date("2026-11-16T09:00:00+09:00");
    const result = createSnapshot(s, { now: early, tz });
    const readyAt = calculateDepartures(s.events, date, s.settings, tz)[0].prepAt;
    expect(readyAt).toBe(615);
    expect(read(result, new Date("2026-11-16T10:14:59+09:00")).departure.ready).toBe(false);
    expect(read(result, new Date("2026-11-16T10:15:00+09:00")).departure.ready).toBe(true);
    expect(read(result, new Date("2026-11-16T12:15:00+09:00")).departure.ready).toBe(false);
    const end = Date.parse(result.validUntil);
    expect(read(result, new Date(end - 1)).refreshAt).toBe(end);
  });
});
