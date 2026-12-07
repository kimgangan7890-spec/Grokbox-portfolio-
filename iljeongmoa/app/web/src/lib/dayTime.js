/* P0-0: depart.js에서 분리한 시간대·하루 구간 유틸(17.3). 출발 계산은 들어 있지 않다.
 * 달력·스냅샷 v3·디자인 미리보기가 이 모듈만 쓴다. 시각 단위는 날짜 자정 기준 분이다.
 * TODO(PRD확인): PRD 17.3은 "새 모듈"이라고만 적었다. 파일 이름 dayTime.js는 임시 이름이다.
 */
import { dayList, span, normTime } from "./time.js";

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

export const compareId = (a, b) => String(a.eventId) < String(b.eventId) ? -1 : String(a.eventId) > String(b.eventId) ? 1 : 0;

/** 하루의 시각 있는 일정 회차. 출발 필드(travelMin·leaveAt 등)는 만들지 않는다(12.3). */
export function dayOccurrences(events, date, tz = deviceTimeZone()) {
  return dayList(events, date).filter((ev) => !ev.allDay && normTime(ev.start))
    .map((ev) => {
      const [start, end] = span({ ...ev, start: normTime(ev.start), end: normTime(ev.end) });
      return { eventId: ev.id, date, start, end, allDay: false, startAt: minuteTimestamp(date, start, tz) };
    })
    .filter((r) => Number.isFinite(r.startAt))
    .sort((a, b) => a.start - b.start || compareId(a, b));
}

/** v3 구간은 event와 free뿐이다. 겹치는 일정은 ID 순으로 앞선 쪽이 차지하고 빈 부분을 free로 채운다.
 * meetup:true 회차(방 약속)는 eventId 없이 meetup 표식만 단 event 구간이 될 수 있다(12.3). */
export function buildDaySegments(date, occurrences) {
  const intervals = [];
  for (const r of occurrences) {
    const offset = (Date.parse(`${r.date}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / MINUTE;
    const a = Math.max(0, offset + r.start), b = Math.min(1440, offset + r.end);
    if (a < b) intervals.push({ kind: "event", from: a, to: b,
      ...(typeof r.eventId === "string" ? { eventId: r.eventId } : {}), ...(r.meetup ? { meetup: true } : {}),
      ...(typeof r.meetupId === "string" ? { meetupId: r.meetupId } : {}),
      key: r.eventId ?? `meetup:${r.meetupId}` });
  }
  intervals.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const points = [...new Set([0, 1440, ...intervals.flatMap((s) => [s.from, s.to])])].sort((a, b) => a - b);
  const segments = [];
  let prevKey = null;
  for (let i = 0; i < points.length - 1; i++) {
    const from = points[i], to = points[i + 1];
    const owner = intervals.find((s) => s.from <= from && s.to >= to);
    const key = owner ? owner.key : null;
    const prev = segments.at(-1);
    if (prev && prevKey === key) prev.to = to;
    else if (owner) { const { key: _k, ...rest } = owner; segments.push({ ...rest, from, to }); }
    else segments.push({ kind: "free", from, to });
    prevKey = key;
  }
  return segments;
}

/** 지금 구간·지금부터 쓸 수 있는 빈 시간·오늘 남은 빈 시간 합. TODO(DQ-76): 10분 미만은 합계에서 빼지 않는다. */
export function readFreeTime(segments, minute) {
  const current = segments.find((s) => s.from <= minute && minute < s.to) ?? null;
  const usableNow = current?.kind === "free" ? current.to - minute : 0;
  return { current, usableNow, freeToday: segments.filter((s) => s.kind === "free")
    .reduce((sum, s) => sum + Math.max(0, s.to - Math.max(s.from, minute)), 0),
  showUsable: usableNow >= 10 };
}

/** 달력·스냅샷 공통 하루 계산. 자정 넘김을 위해 다음 날 회차까지 읽는다. */
export function calculateDay({ events, date, now, tz = deviceTimeZone() }) {
  const occurrences = [date, shiftDate(date, 1)].flatMap((key) => dayOccurrences(events, key, tz));
  const segments = buildDaySegments(date, occurrences);
  const current = zonedParts(now, tz);
  const from = current.date === date ? current.minute : 480;
  return { date, from, segments, occurrences, ...readFreeTime(segments, from) };
}

/** 다음 약속 고르기. eventId가 없는 행(방 약속)은 rowKey로 비교한다. */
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
