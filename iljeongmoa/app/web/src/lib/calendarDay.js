import { calculateDay, compareId, deviceTimeZone, minuteTimestamp, zonedParts } from "./depart.js";

/** 화면용 인자를 공통 계산에 전달한다. 구간/빈 시간/출발 분은 여기서 재계산하지 않는다. */
export function calendarDay(date, ctx) {
  return calculateDay({ events: ctx.events, settings: ctx.settings ?? { buffer: ctx.buffer },
    date, now: ctx.now, tz: ctx.tz ?? deviceTimeZone() });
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
