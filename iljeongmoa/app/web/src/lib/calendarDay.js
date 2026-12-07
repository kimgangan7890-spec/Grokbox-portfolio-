import { calculateDay, deviceTimeZone } from "./dayTime.js";

/** 화면용 인자를 공통 계산에 전달한다. 구간/빈 시간은 여기서 재계산하지 않는다.
 * v3(REMOVE-3): 출발 배너용 calendarDepartures·모임 변경 대기 calendarPendingConfirmations,
 * 준비/이동 구간 표시(calendarDisplaySegments)는 없앴다. 구간은 event/free뿐이다. */
export function calendarDay(date, ctx) {
  return calculateDay({ events: ctx.events, date, now: ctx.now, tz: ctx.tz ?? deviceTimeZone() });
}
