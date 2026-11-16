import { describe, it, expect } from "vitest";
import { createSnapshot } from "./snapshot.js";
import { createAlarmPlan, deliveryDecision, reserveDelivery, reschedulePlan, recordOccurrence, emptyHistory, alarmKey } from "./departurePlan.js";

const tz = "Asia/Seoul", date = "2027-03-04";
const kst = (time, d = date) => new Date(`${d}T${time}+09:00`);
const iso = (time, d = date) => kst(time, d).toISOString();
const base = (events, settings = {}) => ({ events, settings: { buffer: 20, departure: { prepFrom: "never" }, wallpaper: { privacy: "title", hiddenEventIds: [] }, ...settings } });
const ev = (extra = {}) => ({ id: "e1", date, title: "자료구조", start: "15:00", end: "16:00", travelMin: 35, ...extra });
function plan(state, now = kst("09:00"), opts = {}) {
  const snapshot = createSnapshot(state, { now, tz });
  return createAlarmPlan(state, snapshot, { now, tz, ...opts });
}
const sounds = (p) => p.items.filter((i) => ["go", "over"].includes(i.kind));
const pick = (p, kind, id = "e1") => p.items.find((i) => i.kind === kind && i.eventId === id);

describe("DEP-2 예약표 생성", () => {
  it("PRD 예: 15:00·이동 35·여유 20 → go 14:05, over 14:10(손 계산), 키에 판 포함", () => {
    const p = plan(base([ev()]));
    expect(sounds(p).map((i) => [i.kind, i.fireAt])).toEqual([["go", iso("14:05")], ["over", iso("14:10")]]);
    const go = pick(p, "go");
    expect(go).toMatchObject({ eventId: "e1", date, occurrenceId: "e1@2027-03-04", calcVersion: 1, startAt: iso("15:00"), title: "자료구조" });
    expect(go.key).toBe(alarmKey("e1", "e1@2027-03-04", "go", 1));
    expect(p).toMatchObject({ schema: "ilmoa.alarmplan", version: 1, tz, generatedAt: kst("09:00").toISOString() });
  });
  it("무음 항목: ongoingStart=L−60, ongoingEnd=T", () => {
    const p = plan(base([ev()]));
    expect(pick(p, "ongoingStart").fireAt).toBe(iso("13:05"));
    expect(pick(p, "ongoingEnd").fireAt).toBe(iso("15:00"));
    expect(plan(base([ev()], { departure: { prepFrom: "never", persistent: false } })).items.some((i) => i.kind === "ongoingStart")).toBe(false);
  });
  it.each([
    [0, "15:00", 0], [3, "14:57", 1], [5, "14:55", 1],
  ])("이동+여유 %i분 → L=%s, go %i회·over 0회 (PRD 경계)", (total, leave, goCount) => {
    const p = plan(base([ev({ travelMin: total })], { buffer: 0 }));
    expect(p.occurrences[0]).toBeDefined();
    expect(sounds(p).filter((i) => i.kind === "go").length).toBe(goCount);
    if (goCount) expect(pick(p, "go").fireAt).toBe(iso(leave));
    expect(sounds(p).filter((i) => i.kind === "over")).toEqual([]);
  });
  it("이동+여유 6분이면 over(14:59)가 T 전 후보", () => {
    const p = plan(base([ev({ travelMin: 6 })], { buffer: 0 }));
    expect(pick(p, "over").fireAt).toBe(iso("14:59"));
  });
  it("연강·이동 시간 없음·종일 일정은 항목 0개", () => {
    const chained = [ev({ id: "a", start: "13:00", end: "14:30" }), ev({ id: "b", start: "15:00", end: "16:00" })];
    expect(plan(base(chained)).items.filter((i) => i.eventId === "b")).toEqual([]);
    expect(plan(base([ev({ travelMin: undefined })])).items).toEqual([]);
    expect(plan(base([{ id: "d", date, title: "종일", allDay: true, travelMin: 30 }])).items).toEqual([]);
  });
  it("직선거리 어림값(approx)은 소리 없음 (DQ-50)", () => {
    expect(sounds(plan(base([ev({ travelQuality: "approx" })])))).toEqual([]);
  });
  it("두 번째 알림 끄기(notifyOver=false, DQ-51 기본 켬)", () => {
    expect(sounds(plan(base([ev()], { departure: { prepFrom: "never", notifyOver: false } }))).map((i) => i.kind)).toEqual(["go"]);
    expect(sounds(plan(base([ev()], { departure: { prepFrom: "never", notifyGo: false } }))).map((i) => i.kind)).toEqual(["over"]);
  });
  it("이미 출발 시각이 지난 뒤 저장: go 건너뜀, L+5도 지났으면 소리 0", () => {
    expect(sounds(plan(base([ev()]), kst("14:07"))).map((i) => i.kind)).toEqual(["over"]);
    expect(sounds(plan(base([ev()]), kst("14:11")))).toEqual([]);
  });
  it("자정 넘김: 00:30 일정, 이동 40 → 전날 23:30 go, 23:35 over", () => {
    const p = plan(base([ev({ id: "n", date: "2027-03-05", start: "00:30", end: "01:30", travelMin: 40 })]), kst("20:00"));
    expect(sounds(p).map((i) => [i.kind, i.fireAt])).toEqual([["go", iso("23:30")], ["over", iso("23:35")]]);
    expect(pick(p, "go", "n").date).toBe("2027-03-05");
  });
  it("준비 겹침(prepAt)은 소리 시각을 바꾸지 않는다", () => {
    const p = plan(base([ev({ prepMin: 30 })], { departure: { prepFrom: "always", prepMin: 30 } }));
    expect(sounds(p).map((i) => i.fireAt)).toEqual([iso("14:05"), iso("14:10")]);
  });
  it("7일 범위: now+7일 뒤 회차는 넣지 않는다", () => {
    const recur = { id: "r", title: "수업", start: "15:00", end: "16:00", travelMin: 35, recur: { dow: 4, from: "2027-03-01", until: "2027-06-30" } };
    expect([...new Set(sounds(plan(base([recur]))).map((i) => i.occurrenceId))]).toEqual(["r@2027-03-04"]); // 03-11 15:00 > 03-11 09:00
    const daily = [0, 1, 2, 3, 4, 5, 6].map((dow) => ({ ...recur, id: `d${dow}`, recur: { ...recur.recur, dow } }));
    const p = plan(base(daily));
    expect(new Set(sounds(p).map((i) => i.date)).size).toBe(7);
    expect(Math.max(...p.items.map((i) => Date.parse(i.fireAt)))).toBeLessThanOrEqual(Date.parse(p.validUntil));
  });
  it("가리기 단계: color·숨김 일정은 제목 없음, short는 한 글자, 좌표·주소 없음", () => {
    const withPlace = ev({ location: "서울시 어딘가 123", placeName: "공학관" });
    const color = plan(base([withPlace], { wallpaper: { privacy: "color", hiddenEventIds: [] } }));
    expect(JSON.stringify(color)).not.toContain("자료구조");
    expect(color.items.every((i) => !("title" in i))).toBe(true);
    expect(pick(plan(base([withPlace], { wallpaper: { privacy: "short", hiddenEventIds: [] } })), "go").title).toBe("자");
    const hidden = plan(base([withPlace], { wallpaper: { privacy: "title", hiddenEventIds: ["e1"] } }));
    expect(JSON.stringify(hidden)).not.toContain("자료구조");
    expect(JSON.stringify(plan(base([withPlace])))).not.toMatch(/서울시|공학관/);
  });
  it("원본 상태·스냅샷을 바꾸지 않는다", () => {
    const state = base([ev()]);
    const snapshot = createSnapshot(state, { now: kst("09:00"), tz });
    const before = [JSON.stringify(state), JSON.stringify(snapshot)];
    createAlarmPlan(Object.freeze(state), Object.freeze(snapshot), { now: kst("09:00"), tz });
    expect([JSON.stringify(state), JSON.stringify(snapshot)]).toEqual(before);
  });
});

describe("DEP-2 재계산과 회차 예산", () => {
  it("발송 전 16:00으로 고치면 옛 14:05·14:10 없음, 새 판 15:05·15:10만", () => {
    const first = plan(base([ev()]));
    const moved = plan(base([ev({ start: "16:00", end: "17:00" })]), kst("09:01"), { previous: first });
    expect(sounds(moved).map((i) => i.fireAt)).toEqual([iso("15:05"), iso("15:10")]);
    expect(pick(moved, "go").calcVersion).toBe(2);
    expect(pick(moved, "go").occurrenceId).toBe("e1@2027-03-04");
    expect(deliveryDecision(pick(first, "go"), moved, emptyHistory(), [], +kst("14:05"), true, tz)).toBe("obsolete");
  });
  it("제목·설정만 바뀌면 계산 판 유지", () => {
    const first = plan(base([ev()]));
    const renamed = plan(base([ev({ title: "새 이름" })], { departure: { prepFrom: "never", notifyOver: false } }), kst("09:01"), { previous: first });
    expect(pick(renamed, "go").calcVersion).toBe(1);
  });
  it("날짜를 옮긴 단발 일정은 같은 회차(occurrenceId 유지)", () => {
    const first = plan(base([ev()]));
    const moved = plan(base([ev({ date: "2027-03-05" })]), kst("09:01"), { previous: first });
    expect(pick(moved, "go")).toMatchObject({ occurrenceId: "e1@2027-03-04", date: "2027-03-05", calcVersion: 2 });
  });
  it("첫 소리 뒤 여러 번 재계산·중복/옛 판 전달 → 총 최대 2회, 남은 예산은 DQ-75 전까지 보류", () => {
    let p = plan(base([ev()]));
    let history = emptyHistory();
    const r1 = reserveDelivery(pick(p, "go"), p, history, [], +kst("14:05"), true, tz);
    expect(r1.decision).toBe("allow"); history = r1.history;
    expect(reserveDelivery(pick(p, "go"), p, history, [], +kst("14:05:20"), true, tz).decision).toBe("duplicate");
    const oldGo = pick(p, "go");
    for (const travel of [30, 40, 25]) p = plan(base([ev({ travelMin: travel })]), kst("14:06"), { previous: p });
    expect(deliveryDecision(oldGo, p, history, [], +kst("14:06"), true, tz)).toBe("obsolete");
    // travel 25 → L=14:15. 새 판 go는 이미 go를 울렸으므로 중복, over는 DQ-75 전이라 보류.
    expect(pick(p, "go").calcVersion).toBe(4);
    expect(reserveDelivery(pick(p, "go"), p, history, [], +kst("14:15"), true, tz).decision).toBe("duplicate");
    expect(reserveDelivery(pick(p, "over"), p, history, [], +kst("14:20"), true, tz).decision).toBe("recalculated");
    expect(history.occurrences["e1@2027-03-04"]).toMatchObject({ sentCount: 1, sentKinds: ["go"], deliveryState: "unknown" });
    // 이력 복원 없이 같은 판이면 over 1회 뒤 0회
    const same = plan(base([ev()]));
    let h2 = reserveDelivery(pick(same, "go"), same, emptyHistory(), [], +kst("14:05"), true, tz).history;
    const second = reserveDelivery(pick(same, "over"), same, h2, [], +kst("14:10"), true, tz);
    expect(second.decision).toBe("allow"); h2 = second.history;
    expect(h2.occurrences["e1@2027-03-04"].sentCount).toBe(2);
    expect(deliveryDecision(pick(same, "over"), same, h2, [], +kst("14:10"), true, tz)).toBe("budget");
  });
  it("반복의 두 회차는 각자 예산", () => {
    const recur = { id: "r", title: "수업", start: "15:00", end: "16:00", travelMin: 35, recur: { dow: 4, from: "2027-03-01", until: "2027-06-30" } };
    const p = plan(base([recur]), kst("09:00"));
    let history = emptyHistory();
    history = reserveDelivery(pick(p, "go", "r"), p, history, [], +kst("14:05"), true, tz).history;
    history = reserveDelivery(pick(p, "over", "r"), p, history, [], +kst("14:10"), true, tz).history;
    expect(history.occurrences["r@2027-03-04"].sentCount).toBe(2);
    const next = plan(base([recur]), kst("09:00", "2027-03-11"), { previous: p });
    const go = pick(next, "go", "r");
    expect(go.occurrenceId).toBe("r@2027-03-11");
    expect(reserveDelivery(go, next, history, [], +kst("14:05", "2027-03-11"), true, tz).decision).toBe("allow");
  });
  it("재시작(재예약)은 이력을 지우지 않고 그 이력으로 거른다", () => {
    const p = plan(base([ev()]));
    const h = reserveDelivery(pick(p, "go"), p, emptyHistory(), [], +kst("14:05"), true, tz).history;
    expect(reschedulePlan(p, { now: +kst("14:05:30"), tz, history: h }).map((i) => i.kind)).toEqual(["over", "ongoingEnd"]);
    expect(reschedulePlan(p, { now: +kst("14:05:30"), tz: "UTC", history: h })).toEqual([]);
  });
});

describe("출발했어요 기록", () => {
  const row = { eventId: "e1", date, occurrenceId: "e1@2027-03-04" };
  it("한 번만 기록, 다른 동작은 같은 기록에 더함, 원본 불변", () => {
    const records = Object.freeze([]);
    const a = recordOccurrence(records, row, kst("14:06:10"));
    expect(a).toEqual([{ ...row, departedAt: iso("14:06:10") }]);
    expect(recordOccurrence(a, row, kst("14:07"))).toBe(a);
    const b = recordOccurrence(a, row, kst("14:50"), "arrived");
    expect(b).toEqual([{ ...row, departedAt: iso("14:06:10"), arrivedAt: iso("14:50") }]);
    expect(records).toEqual([]);
    expect(() => recordOccurrence(a, row, kst("14:50"), "share")).toThrow("INVALID_ACTION");
  });
  it("출발 뒤 예약표에서 그 회차 소리·무음 항목이 빠진다(위치 공유 없음)", () => {
    const records = recordOccurrence([], row, kst("14:06"));
    const p = plan(base([ev()]), kst("14:06:30"), { records });
    expect(p.items.filter((i) => i.eventId === "e1")).toEqual([]);
    expect(p.occurrences.map((o) => o.occurrenceId)).toEqual(["e1@2027-03-04"]);
    expect(JSON.stringify(p)).not.toMatch(/lat|lng|location/);
  });
});
