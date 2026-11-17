import { calculateDay, compareId, deviceTimeZone, minuteTimestamp, zonedParts } from "./depart.js";

/** 화면용 인자를 공통 계산에 전달한다. 구간/빈 시간/출발 분은 여기서 재계산하지 않는다. */
export function calendarDay(date, ctx) {
  return calculateDay({ events: ctx.events, settings: ctx.settings ?? { buffer: ctx.buffer },
    date, now: ctx.now, tz: ctx.tz ?? deviceTimeZone() });
}

/** DQ-76의 기존 표시 후보: 10분 미만 빈 시간은 뒤 준비/이동에 붙이되 계산값은 보존한다. */
export function calendarDisplaySegments(day) {
  const segments = day.segments.map((s) => ({ ...s }));
  for (let i = 0; i < segments.length - 1; i++) {
    const s = segments[i], next = segments[i + 1];
    const from = Math.max(s.from, day.from);
    if (s.kind === "free" && s.to > from && s.to - from < 10 && ["prep", "travel"].includes(next.kind)) {
      next.from = from;
      next.compactLabel = "이동 준비";
    }
  }
  return segments.filter((s) => ["prep", "travel"].includes(s.kind));
}

/** C14: 모임 변경 승인 대기 중인 오늘 이후 일정. 출발 시각·카운트다운 없이 "변경 확인 필요"만 보여 준다. */
export function calendarPendingConfirmations(ctx) {
  const tz = ctx.tz ?? deviceTimeZone();
  const today = zonedParts(ctx.now, tz).date;
  const events = new Map(ctx.events.map((e) => [e.id, e]));
  return calendarDay(today, ctx).occurrences.filter((r) => r.confirmPending && r.startAt > +ctx.now)
    .map((r) => ({ ...r, ev: events.get(r.eventId) })).sort((a, b) => a.startAt - b.startAt || compareId(a, b));
}

/** 기존 배너의 24시간 출발 범위와 모양을 유지한다. */
export function calendarDepartures(ctx) {
  const tz = ctx.tz ?? deviceTimeZone();
  const today = zonedParts(ctx.now, tz).date;
  const events = new Map(ctx.events.map((e) => [e.id, e]));
  return calendarDay(today, ctx).occurrences.filter((r) => r.leaveAt !== null && r.startAt > +ctx.now)
    .map((r) => ({ ...r, ev: events.get(r.eventId), key: r.date, dm: r.leaveAt,
      dep: minuteTimestamp(r.date, r.leaveAt, tz) }))
    .filter((r) => r.dep - +ctx.now < 24 * 3600000)
    .sort((a, b) => a.dep - b.dep || compareId(a, b))
    .map((r) => ({ ...r, late: r.dep <= +ctx.now }));
}
