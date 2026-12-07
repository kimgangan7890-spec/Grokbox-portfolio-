/* [레거시 · REMOVE-3 · L-4 삭제 대상] DEP-1 출발 계산. 앱 화면·스냅샷·디자인 번들은 이 파일을 쓰지 않는다
 * (P0-0 L-1 진입점 분리, scripts/staticCheck.mjs가 검사). 시간대·구간 유틸은 dayTime.js로 옮겼다(17.3).
 * 이 파일과 짝 테스트(depart.test.js 등)는 사용자 확인 후 별도 커밋으로 지운다(17.1, 18.3 L-4).
 * time.js·store.js에서 뺀 출발 전용 함수(chained·departMin·upcomingDepartures·bufferOf·departureDefaults)도
 * 남은 레거시 파일(departurePlan·departureStages·departureWidget)이 쓰므로 여기로 옮겨 두었다.
 */
import { dayList, span, mins, normTime, normMin, addDays, day0, ymd } from "./time.js";
import { travelQuality } from "./travel.js";
import { deviceTimeZone, zonedParts, shiftDate, minuteTimestamp, compareId, selectNextAppointment } from "./dayTime.js";

export { deviceTimeZone, zonedParts, shiftDate, minuteTimestamp, compareId, selectNextAppointment };
const MINUTE = 60000;

// TODO(DQ-47): PRD 제안대로 여유 20분과 기존 연강 생략 규칙을 유지한다.
export const DEFAULT_BUFFER = 20;
export const bufferOf = (settings) => normMin(settings?.buffer) ?? DEFAULT_BUFFER;

export const departureDefaults = () => ({
  // TODO(DQ-48): 제안값 20분·home. 간격은 미정(null)이므로 첫 출발에만 적용한다.
  prepMin: 20, prepFrom: "home", prepGapMin: null,
  // TODO(DQ-52): 기본값 결정 전에는 PRD STO-1 예시 true를 사용한다.
  persistent: true,
  // TODO(DQ-4): 기본 이동수단은 답이 없어 미설정으로 보존한다.
  mode: null,
});

/** 바로 앞 일정이 60분 안에 끝나는 경우(연강)는 이미 밖에 있으니 출발 계산을 하지 않는다 */
export function chained(ev, key, events) {
  if (!key || !ev.start) return false;
  const s = mins(ev.start);
  return dayList(events, key).some((o) => {
    if (o === ev || !o.start) return false;
    const [os, oe] = span(o);
    return os < s && oe <= s && s - oe <= 60;
  });
}

/** 출발 분 = 시작 − 이동 시간 − 여유. 이동 시간 없음·연강이면 null */
export function departMin(ev, key, events, buffer) {
  if (!ev.start || ev.travelMin == null) return null;
  if (chained(ev, key, events)) return null;
  return mins(ev.start) - ev.travelMin - buffer;
}

/** 앞으로 24시간 안의 출발 (약속 시각이 지나면 빠짐). ctx = {events, buffer, now} */
export function upcomingDepartures(ctx) {
  const { events, buffer, now } = ctx;
  const out = [];
  for (let i = 0; i < 2; i++) {
    const day = addDays(day0(now), i), key = ymd(day);
    for (const ev of dayList(events, key)) {
      const dm = departMin(ev, key, events, buffer);
      if (dm == null) continue;
      const start = new Date(day);
      start.setMinutes(mins(ev.start));
      const dep = new Date(day);
      dep.setMinutes(dm);
      if (start > now && dep - now < 24 * 3600e3) out.push({ ev, key, dep, dm: ((dm % 1440) + 1440) % 1440, late: dep <= now });
    }
  }
  return out.sort((a, b) => a.dep - b.dep);
}

const prepValue = (v) => (typeof v === "number" || typeof v === "string") && String(v).trim() !== ""
  && Number.isInteger(Number(v)) && +v >= 0 && +v <= 120 ? +v : null;

export function calculateDepartures(events, date, settings = {}, tz = deviceTimeZone()) {
  const departure = { ...departureDefaults(), ...settings.departure };
  const list = dayList(events, date).filter((ev) => !ev.allDay && normTime(ev.start));
  const previousDay = dayList(events, shiftDate(date, -1))
    .filter((ev) => !ev.allDay && normTime(ev.start))
    .map((ev) => span({ ...ev, start: normTime(ev.start), end: normTime(ev.end) }))
    .map(([start, end]) => ({ start: start - 1440, end: end - 1440 }));
  // 잘못된 시각은 기존 span의 60분 대안을 사용하되 NaN 전파를 막는다.
  const valid = list.map((ev) => ({ ...ev, start: normTime(ev.start), end: normTime(ev.end) }));
  const rows = valid.map((ev) => {
    // TODO(DQ-60): 옛 품질명을 임의 치환하지 않는다. 품질 없는 기존 분 값만 manual로 읽는다.
    const quality = travelQuality(ev);
    // R1: 종료·도착·연결 해제된 모임 일정은 일정으로만 남기고 출발 카운트다운(leaveAt)은 만들지 않는다.
    const spent = Boolean(ev.meetingInactive || ev.arrivedAt);
    // C14(MEET-7 규칙 3, [제안]): 모임 변경 승인 대기 중에는 옛 목적지 기준 출발 시각(카운트다운·알림)을 만들지 않고
    // confirmPending만 표시한다. 승인하면 새 기준으로 다시 계산, 거절(옛 버전 유지)이면 acceptedVersion이 같아 그대로다.
    // TODO(DQ-16·DQ-32·DQ-38): 대기 중 계산 무효화·스냅샷·예약 취소의 공통 규칙과 만료 시 동작은 결정 전.
    const confirmPending = !spent && Boolean(ev.meetingId && ev.acceptedVersion != null && ev.acceptedVersion !== ev.version);
    const travelMin = !spent && !confirmPending && ["manual", "route", "approx"].includes(quality) ? normMin(ev.travelMin) : null;
    const [start, end] = span(ev);
    const leaveAt = departMin({ ...ev, travelMin }, date, valid, bufferOf(settings));
    return { eventId: ev.id, date, start, end, allDay: false, travelMin,
      bufferMin: bufferOf(settings), prepMin: 0, leaveAt, prepAt: null,
      travelQuality: travelMin === null ? "none" : quality, ...(confirmPending ? { confirmPending: true } : {}),
      startAt: minuteTimestamp(date, start, tz), tight: false };
  }).sort((a, b) => a.start - b.start || compareId(a, b));
  const departures = rows.filter((r) => r.leaveAt !== null).sort((a, b) => a.leaveAt - b.leaveAt || compareId(a, b));
  for (const row of departures) {
    const ev = valid.find((e) => e.id === row.eventId);
    const previous = rows.filter((r) => r !== row && r.start < row.start);
    const previousEnd = previous.length ? Math.max(...previous.map((r) => r.end)) : null;
    const gap = departure.prepGapMin;
    const home = row === departures[0] || (Number.isInteger(gap) && gap >= 0 && previousEnd !== null && row.leaveAt - previousEnd >= gap);
    const applies = departure.prepFrom === "always" || (departure.prepFrom === "home" && home);
    row.prepMin = prepValue(ev.prepMin) ?? (applies ? prepValue(departure.prepMin) ?? 20 : 0);
    row.prepAt = row.prepMin > 0 ? row.leaveAt - row.prepMin : null;
    row.tight = [...previousDay, ...previous].some((r) => r.start < row.start && r.end > (row.prepAt ?? row.leaveAt));
  }
  return rows.filter((r) => Number.isFinite(r.startAt));
}

/** 구간은 겹치지 않는다. event > travel > prep 순으로 차지하고 빈 부분을 free로 채운다. */
export function buildDaySegments(date, occurrences) {
  const intervals = [];
  for (const r of occurrences) {
    const offset = (Date.parse(`${r.date}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / MINUTE;
    for (const [kind, from, to] of [["event", r.start, r.end], ["travel", r.leaveAt, r.start], ["prep", r.prepAt, r.leaveAt]]) {
      if (from === null || to === null) continue;
      const a = Math.max(0, offset + from), b = Math.min(1440, offset + to);
      if (a < b) intervals.push({ kind, from: a, to: b, eventId: r.eventId, ...(r.tight ? { tight: true } : {}) });
    }
  }
  const priority = { event: 3, travel: 2, prep: 1 };
  intervals.sort((a, b) => priority[b.kind] - priority[a.kind] || compareId(a, b));
  const points = [...new Set([0, 1440, ...intervals.flatMap((s) => [s.from, s.to])])].sort((a, b) => a - b);
  const segments = [];
  for (let i = 0; i < points.length - 1; i++) {
    const from = points[i], to = points[i + 1];
    const owner = intervals.find((s) => s.from <= from && s.to >= to);
    const next = owner ? { ...owner, from, to } : { kind: "free", from, to };
    const prev = segments.at(-1);
    if (prev && prev.kind === next.kind && prev.eventId === next.eventId && prev.tight === next.tight) prev.to = to;
    else segments.push(next);
  }
  return segments;
}

/** DQ-76 결정 전 계산 합계는 기존 freeTime처럼 모든 빈 분을 센다. */
export function readFreeTime(segments, minute) {
  const current = segments.find((s) => s.from <= minute && minute < s.to) ?? null;
  const usableNow = current?.kind === "free" ? current.to - minute : 0;
  const following = current ? segments[segments.indexOf(current) + 1] : null;
  // TODO(DQ-76): 10분 미만은 표시만 축소하는 후보. 합계에서는 제외하지 않는다.
  return { current, usableNow, freeToday: segments.filter((s) => s.kind === "free")
    .reduce((sum, s) => sum + Math.max(0, s.to - Math.max(s.from, minute)), 0),
  showUsable: usableNow >= 10,
  compactLabel: usableNow > 0 && usableNow < 10 && ["prep", "travel"].includes(following?.kind) ? "이동 준비" : null };
}

export function calculateDay({ events, settings = {}, date, now, tz = deviceTimeZone() }) {
  const occurrences = [date, shiftDate(date, 1)].flatMap((key) => calculateDepartures(events, key, settings, tz));
  const segments = buildDaySegments(date, occurrences);
  const current = zonedParts(now, tz);
  const from = current.date === date ? current.minute : 480;
  return { date, from, segments, occurrences, ...readFreeTime(segments, from) };
}

export function readyTimestamp(row, tz) {
  if (row.leaveAt === null) return null;
  // TODO(DQ-61): ready는 min(P, L-10) 후보. L-60보다 빨라도 ready 경계를 유지한다.
  return minuteTimestamp(row.date, Math.min(row.prepAt ?? row.leaveAt, row.leaveAt - 10), tz);
}
