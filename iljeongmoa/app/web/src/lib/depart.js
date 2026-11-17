/* DEP-1: 확인 일정만 입력받는 공통 순수 계산. 시각 단위는 날짜 자정 기준 분이다.
 * 출발은 기존 departMin을 재사용한다. 앱 화면과 스냅샷은 calculateDay 결과를 함께 쓴다.
 */
import { dayList, departMin, span, normTime, normMin, bufferOf } from "./time.js";
import { departureDefaults } from "./store.js";
import { travelQuality } from "./travel.js";

export const deviceTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const MINUTE = 60000;
const formatters = new Map();
export function zonedParts(now, tz) {
  if (!formatters.has(tz)) formatters.set(tz, new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }));
  const p = Object.fromEntries(formatters.get(tz).formatToParts(new Date(now)).map(({ type, value }) => [type, value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minute: +p.hour * 60 + +p.minute, second: +p.second };
}
export function shiftDate(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 날짜+벽시계 분을 timestamp(ms)로 변환. 음수 분은 전날이다.
 * DST 중복 시각은 이른 회차, 존재하지 않는 시각은 NaN(계산 불가)이다.
 */
export function minuteTimestamp(date, minute, tz) {
  const target = Date.parse(`${date}T00:00:00Z`) + minute * MINUTE;
  const offsets = new Set();
  for (const delta of [-86400000, 0, 86400000]) {
    const t = target + delta, p = zonedParts(t, tz);
    offsets.add(Date.parse(`${p.date}T00:00:00Z`) + p.minute * MINUTE - t);
  }
  const matches = [...offsets].map((offset) => target - offset).filter((t) => {
    const p = zonedParts(t, tz);
    return Date.parse(`${p.date}T00:00:00Z`) + p.minute * MINUTE === target;
  });
  return matches.length ? Math.min(...matches) : NaN;
}

const prepValue = (v) => (typeof v === "number" || typeof v === "string") && String(v).trim() !== ""
  && Number.isInteger(Number(v)) && +v >= 0 && +v <= 120 ? +v : null;
export const compareId = (a, b) => String(a.eventId) < String(b.eventId) ? -1 : String(a.eventId) > String(b.eventId) ? 1 : 0;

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

/** 다음 약속은 출발 순서와 별개. 스냅샷도 동일 함수를 사용한다. */
export function selectNextAppointment(occurrences, now, tz = deviceTimeZone(), limited = false) {
  // TODO(DQ-79): 미래 비종일·동시 ID순·분 올림·최대 한 바퀴 호는 PRD 후보이다.
  const future = occurrences.filter((r) => !r.allDay && r.start !== null)
    .map((r) => ({ ...r, startAt: minuteTimestamp(r.date, r.start, tz) }))
    .filter((r) => r.startAt > +now).sort((a, b) => a.startAt - b.startAt || compareId(a, b));
  const next = future[0];
  if (!next) return { nextEventId: null, nextStartAt: null, nextRemainingMin: null, simultaneousCount: 0,
    arcMinutes: 0, wholeDays: 0, message: limited ? "표시할 다음 약속 없음" : "다음 약속 없음" };
  const remaining = Math.ceil((next.startAt - +now) / MINUTE);
  return { nextEventId: next.eventId, nextStartAt: next.startAt, nextRemainingMin: remaining,
    simultaneousCount: future.filter((r) => r.startAt === next.startAt).length,
    arcMinutes: Math.min(1440, remaining), wholeDays: Math.floor(remaining / 1440), message: null };
}

export function readyTimestamp(row, tz) {
  if (row.leaveAt === null) return null;
  // TODO(DQ-61): ready는 min(P, L-10) 후보. L-60보다 빨라도 ready 경계를 유지한다.
  return minuteTimestamp(row.date, Math.min(row.prepAt ?? row.leaveAt, row.leaveAt - 10), tz);
}
