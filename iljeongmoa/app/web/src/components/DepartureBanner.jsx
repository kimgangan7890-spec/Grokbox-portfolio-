import { calendarDay, calendarDepartures, calendarPendingConfirmations } from "../lib/calendarDay.js";
import { deviceTimeZone, zonedParts, shiftDate, minuteTimestamp } from "../lib/depart.js";
import { departureStage, recordDeparture } from "../lib/departureStages.js";
import { travelQualityLabel } from "../lib/travel.js";
import { hhmm } from "../lib/time.js";

export default function DepartureBanner({ ctx, prefs, setPref, goTab }) {
  const tz = ctx.tz ?? deviceTimeZone();
  const today = zonedParts(ctx.now, tz).date;
  const deps = calendarDepartures(ctx), dep = deps[0];
  // 예약 실패는 다음 성공 작성 때 사라진다(DEP-2). 출발할 일정이 없어도 보인다.
  const failed = ctx.departureFailed && <div className="note" role="alert" data-testid="departure-failed">출발 알림을 걸지 못했어요</div>;
  const pending = calendarPendingConfirmations(ctx)[0];
  // C14: 승인 대기 중인 모임이 더 이르면 카운트다운 대신 "변경 확인 필요"만 보인다. TODO(DQ-16·DQ-32·DQ-38)
  if (pending && (!dep || pending.startAt < minuteTimestamp(dep.date, dep.start, tz))) return (
    <div className="banner depart warn" data-stage="confirm"><div role="status">변경 확인 필요 · {pending.ev?.title}</div>{failed}</div>);
  if (!dep) return failed ? <div className="banner depart warn" data-stage="idle">{failed}</div> : null;
  const { stage, message } = departureStage({ ...dep, title: dep.ev.title }, { now: ctx.now, tz, records: prefs.departureRecords });
  const day = calendarDay(today, ctx);
  const quality = travelQualityLabel(dep.ev, ctx.now);
  const dateLabel = dep.date === today ? "오늘" : dep.date === shiftDate(today, 1) ? "내일" : dep.date;
  const leaveDate = zonedParts(dep.dep, tz).date;
  return (
    <div className={`banner depart${["go", "over"].includes(stage) ? " warn" : ""}`} data-stage={stage}>
      <div role="status">{message || `다음 출발 · ${dateLabel} ${dep.ev.start} ${dep.ev.title}`}{deps.length > 1 && ` · 외 ${deps.length - 1}개`}</div>
      {stage !== "idle" && <>
        <div className="big">{hhmm(dep.dm)} 출발</div>
        {leaveDate !== dep.date && <div className="note">{leaveDate} 출발 · {dateLabel} {dep.ev.start} 시작</div>}
        <div className="note">이동 약 {dep.travelMin}분 + 여유 {dep.bufferMin}분{dep.ev.location ? ` · ${dep.ev.location}` : ""}{quality && ` · ${quality}`}</div>
        {/* TODO(DQ-79): 기존 달력 배너에 빈 시간 문구를 추가하는 임시 배치. */}
        {/* TODO(DQ-76): calculateDay의 짧은 빈 시간 표시 축소 후보를 그대로 따른다. */}
        <div className="note">{day.compactLabel || `지금 쓸 수 있는 시간 ${day.usableNow}분`}</div>
        {dep.tight && <div className="note">시간이 빠듯해요</div>}
        {/* TODO(DQ-56): PRD 제안대로 버튼을 둔다. 출발 기록으로 네이티브 후속 알림을 중지한다. TODO(DQ-54): 위치 공유는 시작하지 않는다. */}
        {stage !== "moving" && <button className="small" onClick={() => setPref("departureRecords",
          recordDeparture(prefs.departureRecords || [], dep, ctx.now))}>출발했어요</button>}
      </>}
      {failed}
      {ctx.exactAlarm === false && <div className="note">알림이 몇 분 늦을 수 있어요</div>}
      {ctx.notificationPermission === "denied" && !prefs.departureNoticeDismissed && (
        <div className="note">알림이 꺼져 있어 앱을 열어야 볼 수 있어요{" "}
          <button className="link" onClick={() => goTab("settings")}>설정</button>{" "}
          <button className="link" onClick={() => setPref("departureNoticeDismissed", true)}>닫기</button>
        </div>
      )}
    </div>
  );
}
