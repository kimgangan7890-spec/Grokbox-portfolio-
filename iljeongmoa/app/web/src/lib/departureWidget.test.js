import { describe, it, expect } from "vitest";
import { createSnapshot } from "./snapshot.js";
import { widgetModel, compileWidget, widgetReservations, readWidget } from "./departureWidget.js";

const tz = "Asia/Seoul", date = "2027-03-04";
const kst = (time, d = date) => new Date(`${d}T${time}+09:00`);
const state = (events, privacy = "title", hiddenEventIds = []) => ({ events,
  settings: { buffer: 20, departure: { prepFrom: "never" }, wallpaper: { privacy, hiddenEventIds } } });
const ev = (extra = {}) => ({ id: "e1", date, title: "자료구조", start: "15:00", end: "16:00", travelMin: 35, ...extra });
const snap = (s, now = kst("09:00")) => createSnapshot(s, { now, tz });
const model = (s, time, records = [], d = date) => widgetModel(snap(s), { now: kst(time, d), tz, records });

describe("DEP-3 위젯 표시 모델", () => {
  it.each([
    ["13:04:59", "idle", "", "15:00 자료구조"],
    ["13:05:00", "ahead", "15:00 자료구조", ""],
    ["13:55:00", "ready", "15:00 자료구조", "곧 나갈 준비 · 14:05 출발"],
    ["14:05:00", "go", "15:00 자료구조", "지금 나가요 · 15:00 자료구조"],
    ["14:10:00", "over", "15:00 자료구조", "출발 시각에서 5분 지났어요 · 지금 출발하면 14:45 도착"],
    ["14:50:00", "soon", "15:00 자료구조", "10분 뒤 시작"],
  ])("%s → %s (단계 경계)", (time, stage, header, message) => {
    expect(model(state([ev()]), time)).toMatchObject({ stage, header, message });
  });
  it("ahead·ready만 시스템 숫자(countdownAt=L), 아래 줄은 출발 시각+품질", () => {
    const m = model(state([ev()]), "13:30");
    expect(m.countdownAt).toBe(+kst("14:05"));
    expect(m.footer).toBe("14:05 출발 · 직접 입력");
    expect(model(state([ev({ travelQuality: "route" })]), "13:30").footer).toBe("14:05 출발 · 예상");
    expect(model(state([ev()]), "14:10").countdownAt).toBeNull();
  });
  it("출발했어요 뒤 이동 중, 도착/취소 뒤 다음 일정", () => {
    const departed = [{ eventId: "e1", date, occurrenceId: "e1@2027-03-04", departedAt: kst("14:06").toISOString() }];
    expect(model(state([ev()]), "14:07", departed)).toMatchObject({ stage: "moving", message: "이동 중 · 15:00 시작" });
    const arrived = [{ eventId: "e1", date, occurrenceId: "e1@2027-03-04", arrivedAt: kst("14:50").toISOString() }];
    expect(model(state([ev(), ev({ id: "e2", title: "운영체제", start: "18:00", end: "19:00", travelMin: undefined })]), "14:51", arrived))
      .toMatchObject({ stage: "idle", message: "18:00 운영체제" });
  });
  it("60분 안에 출발이 없으면 더 이른 다음 일정 한 줄(이동 시간 없는 일정은 시각만)", () => {
    const s = state([ev({ start: "20:00", end: "21:00" }), ev({ id: "x", title: "면담", start: "11:00", end: "11:30", travelMin: undefined })]);
    expect(model(s, "10:00")).toMatchObject({ stage: "idle", header: "", message: "11:00 면담", footer: "", countdownAt: null });
  });
  it("내일 일정 한 줄과 자정 넘김 출발(00:30 일정 → 23:30 go)", () => {
    const s = state([ev({ id: "n", date: "2027-03-05", title: "야간", start: "00:30", end: "01:30", travelMin: 40 })]);
    expect(model(s, "21:00")).toMatchObject({ stage: "idle", message: "내일 00:30 야간" });
    expect(model(s, "23:30")).toMatchObject({ stage: "go", header: "내일 00:30 야간", message: "지금 나가요 · 00:30 야간" });
    expect(widgetModel(snap(s), { now: kst("00:25", "2027-03-05"), tz })).toMatchObject({ stage: "soon", header: "00:30 야간" });
  });
  it("종일 일정·이동 시간 없음만 있으면 출발 숫자 없음", () => {
    const s = state([{ id: "d", date, title: "종일", allDay: true }]);
    expect(model(s, "10:00")).toMatchObject({ stage: "none", message: "출발할 일정 없음", countdownAt: null });
  });
  it("가리기: color는 제목 없음, short는 한 글자, 숨김 일정은 제목 없음", () => {
    expect(JSON.stringify(model(state([ev()], "color"), "13:30"))).not.toContain("자료구조");
    expect(model(state([ev()], "color"), "13:30").header).toBe("15:00");
    expect(model(state([ev()], "short"), "14:05").message).toBe("지금 나가요 · 15:00 자");
    expect(model(state([ev()], "title", ["e1"]), "13:30").header).toBe("15:00");
    // 앞단 버그로 color 스냅샷에 제목이 들어와도 위젯은 버린다
    const leaked = snap(state([ev()], "color"));
    leaked.upcoming[0].title = "자료구조";
    expect(JSON.stringify(widgetModel(leaked, { now: kst("13:30"), tz }))).not.toContain("자료구조");
  });
  it("스냅샷 없음·만료·시간대 다름·깨짐", () => {
    expect(widgetModel(null, { now: kst("10:00"), tz })).toMatchObject({ status: "missing", message: "설정 필요 — 눌러서 일정모아 열기" });
    expect(widgetModel(snap(state([ev()])), { now: kst("09:00", "2027-03-05"), tz })).toMatchObject({ status: "expired", message: "앱을 열어 주세요", header: "" });
    expect(widgetModel(snap(state([ev()])), { now: kst("10:00"), tz: "UTC" })).toMatchObject({ status: "expired" });
    expect(widgetModel("{broken", { now: kst("10:00"), tz })).toMatchObject({ status: "broken", message: "앱을 열어 주세요" });
  });
  it("2×2에는 보이는 버튼 없음(길찾기 DEP-7 미구현)", () => {
    expect(model(state([ev()]), "13:30").actions.every((a) => a.visible === false)).toBe(true);
  });
});

describe("DEP-3 위젯 판·갱신 예약", () => {
  const s = snap(state([ev()]));
  const compiled = compileWidget(s, { now: Date.parse(s.generatedAt), tz });
  it("일정 원본을 담지 않는다(제목은 가리기 반영 값, 장소·주소 없음)", () => {
    const withPlace = snap(state([ev({ location: "서울시 어딘가 123", placeName: "공학관" })], "short"));
    const text = JSON.stringify(compileWidget(withPlace, { now: Date.parse(withPlace.generatedAt), tz }));
    expect(text).not.toMatch(/자료구조|서울시|공학관|travelMin/);
  });
  it("판 갱신 시각: L−60·ready·L·L+1(over)·T−10·T·validUntil(손 계산)", () => {
    const stageTimes = widgetReservations(compiled).filter((r) => r.reason !== "text").map((r) => [r.fireAt, r.reason]);
    expect(stageTimes).toEqual([
      [kst("13:05").toISOString(), "stage"], [kst("13:55").toISOString(), "stage"], [kst("14:05").toISOString(), "stage"],
      [kst("14:06").toISOString(), "stage"], [kst("14:50").toISOString(), "stage"], [kst("15:00").toISOString(), "stage"],
      [kst("09:00", "2027-03-05").toISOString(), "expiry"],
    ]);
    expect(widgetReservations(compiled).every((r) => r.kind === "widget" && r.snapshotVersion === s.generatedAt)).toBe(true);
  });
  it("무조작 만료: validUntil에서 앱을 열지 않아도 제목이 사라진다", () => {
    const end = Date.parse(s.validUntil);
    expect(readWidget(compiled, s, { now: end - 1, tz }).message).not.toBe("앱을 열어 주세요");
    expect(readWidget(compiled, s, { now: end, tz })).toMatchObject({ status: "expired", header: "", message: "앱을 열어 주세요" });
  });
  it("옛 스냅샷의 위젯 판은 새 스냅샷에 쓰지 않는다", () => {
    const newer = snap(state([ev()]), kst("09:30"));
    expect(readWidget(compiled, newer, { now: kst("10:00"), tz })).toMatchObject({ status: "broken", message: "앱을 열어 주세요" });
  });
  it("모든 분에서 판 읽기 = 직접 계산(기록 없음)", () => {
    for (let t = +kst("12:00"); t <= +kst("15:10"); t += 60000)
      expect(readWidget(compiled, s, { now: t, tz })).toEqual(widgetModel(s, { now: t, tz }));
  });
  it("원본 스냅샷 불변", () => {
    const frozen = structuredClone(s);
    compileWidget(Object.freeze(s), { now: Date.parse(s.generatedAt), tz });
    expect(s).toEqual(frozen);
  });
});
