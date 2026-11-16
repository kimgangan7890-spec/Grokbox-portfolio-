import {
  DOW, ymd, parseYmd, addDays, day0, fmtDay, hhmm, dayList, clashSet, weekKeys,
} from "../lib/time.js";
import { calendarDay } from "../lib/calendarDay.js";
import { MISSING_TRAVEL } from "../lib/travel.js";
import DepartureBanner from "./DepartureBanner.jsx";
import TimeGrid from "./TimeGrid.jsx";
import { Dial, MiniRing } from "./Dial.jsx";

const VIEWS = [["month", "월"], ["week", "주"], ["day", "일"]];

export default function CalendarTab({ data, ctx, prefs, setPref, selKey, viewMonth, goKey, shiftMonth, openSheet, goTab, storageOk }) {
  const { now } = ctx;
  const tKey = ymd(day0(now));
  const view = prefs.view;

  let label, onPrev, onNext;
  if (view === "month") {
    label = `${viewMonth.getFullYear()}년 ${viewMonth.getMonth() + 1}월`;
    onPrev = () => shiftMonth(-1);
    onNext = () => shiftMonth(1);
  } else if (view === "week") {
    const wk = weekKeys(selKey);
    const a = parseYmd(wk[0]), b = parseYmd(wk[6]);
    label = `${a.getMonth() + 1}월 ${a.getDate()}일 – ${a.getMonth() === b.getMonth() ? "" : `${b.getMonth() + 1}월 `}${b.getDate()}일`;
    onPrev = () => goKey(ymd(addDays(parseYmd(selKey), -7)));
    onNext = () => goKey(ymd(addDays(parseYmd(selKey), 7)));
  } else {
    const d = parseYmd(selKey);
    label = `${d.getMonth() + 1}월 ${d.getDate()}일 ${DOW[d.getDay()]}`;
    onPrev = () => goKey(ymd(addDays(d, -1)));
    onNext = () => goKey(ymd(addDays(d, 1)));
  }

  return (
    <section>
      {!storageOk && <p className="banner warn">이 브라우저에 저장할 수 없는 상태예요(비공개 창 등). 새로고침하면 일정이 사라질 수 있어요.</p>}
      {!data.events.length && <p className="banner">아직 일정이 없어요. ‘추가’ 탭에서 직접 입력해 보세요.</p>}
      <DepartureBanner ctx={ctx} prefs={prefs} setPref={setPref} goTab={goTab} />
      {data.pending.length > 0 && (
        <p className="banner warn">확인 대기 {data.pending.length}건이 있어요. <button className="link" onClick={() => goTab("add")}>확인하러 가기</button></p>
      )}

      <div className="view-bar">
        <div className="seg" role="group" aria-label="달력 보기">
          {VIEWS.map(([k, t]) => (
            <button key={k} aria-pressed={view === k} onClick={() => setPref("view", k)}>{t}</button>
          ))}
        </div>
        <button className="today-btn" style={{ margin: 0 }} onClick={() => goKey(tKey)}>오늘</button>
      </div>

      <div className="nav-head">
        <button className="arrow" onClick={onPrev} aria-label="이전">‹</button>
        <b>{label}</b>
        <button className="arrow" onClick={onNext} aria-label="다음">›</button>
      </div>

      {view === "month" && <MonthView data={data} ctx={ctx} viewMonth={viewMonth} selKey={selKey} goKey={goKey} openSheet={openSheet} setPref={setPref} />}
      {view === "week" && (
        <div className="day-card" style={{ marginTop: 8, padding: "14px 8px" }}>
          <TimeGrid keys={weekKeys(selKey)} ctx={ctx} selKey={selKey} compact onOpen={openSheet}
            onPickDay={(k) => { goKey(k); setPref("view", "day"); }} />
          {weekKeys(selKey).map((key) => <MissingTravelEvents key={key} dateKey={key} ctx={ctx} openSheet={openSheet} />)}
        </div>
      )}
      {view === "day" && <DayView data={data} ctx={ctx} prefs={prefs} setPref={setPref} selKey={selKey} openSheet={openSheet} />}
    </section>
  );
}

function MonthView({ ctx, viewMonth, selKey, goKey, openSheet, setPref }) {
  const { events, now } = ctx;
  const y = viewMonth.getFullYear(), m = viewMonth.getMonth();
  const first = new Date(y, m, 1), days = new Date(y, m + 1, 0).getDate(), tKey = ymd(day0(now));
  const cells = [];
  for (let i = 0; i < first.getDay(); i++) cells.push(<div key={`b${i}`} />);
  for (let d = 1; d <= days; d++) {
    const key = ymd(new Date(y, m, d));
    const dl = dayList(events, key);
    cells.push(
      <button key={key} className={`cell${key === tKey ? " today" : ""}${key === selKey ? " sel" : ""}`} onClick={() => goKey(key)} aria-label={`${m + 1}월 ${d}일, 일정 ${dl.length}개`}>
        <span className="n">{d}</span>
        <MiniRing list={dl} />
      </button>
    );
  }
  const sel = dayList(events, selKey);
  const sd = parseYmd(selKey);
  return (
    <>
      <div className="grid">
        {[..."일월화수목금토"].map((d, i) => <div key={d} className={`dow${i === 0 ? " sun" : ""}`}>{d}</div>)}
        {cells}
      </div>
      <div className="day-card">
        <div className="day-top">
          <h3>{fmtDay(selKey)} {DOW[sd.getDay()]}요일{selKey === tKey ? " · 오늘" : ""}</h3>
          <button className="small primary" onClick={() => setPref("view", "day")}>일 보기</button>
        </div>
        <MissingTravelEvents dateKey={selKey} ctx={ctx} openSheet={openSheet} />
        {sel.length ? (
          <ul className="agenda">
            {sel.map((ev) => (
              <li key={ev.id} className={`src-${ev.source || "other"}`} onClick={() => openSheet(ev.id, selKey)}>
                <span className="dot" />
                <span className="t">{ev.start ? `${ev.start}${ev.end ? `–${ev.end}` : ""}` : "종일"}</span>
                <span style={{ color: "var(--ink)" }}>{ev.title}</span>
              </li>
            ))}
          </ul>
        ) : <p className="empty">일정이 없어요.</p>}
      </div>
    </>
  );
}

function DayView({ ctx, prefs, setPref, selKey, openSheet }) {
  const { events, now } = ctx;
  const d = parseYmd(selKey), tKey = ymd(day0(now));
  const rel = selKey === tKey ? " · 오늘" : selKey === ymd(addDays(day0(now), 1)) ? " · 내일" : "";
  const list = dayList(events, selKey);
  const day = calendarDay(selKey, ctx);
  const prepTotal = day.segments.filter((s) => s.kind === "prep")
    .reduce((sum, s) => sum + Math.max(0, s.to - Math.max(day.from, s.from)), 0);
  const rows = new Map(day.occurrences.filter((r) => r.date === selKey).map((r) => [r.eventId, r]));
  const clash = clashSet(list);
  const allday = list.filter((e) => !e.start);
  const timed = list.filter((e) => e.start);
  const mode = prefs.mode;
  return (
    <div className="day-card" style={{ marginTop: 8 }}>
      <div className="day-top">
        <h3>{fmtDay(selKey)} {DOW[d.getDay()]}요일{rel}</h3>
        <div className="seg" role="group" aria-label="보기 방식">
          <button aria-pressed={mode === "vert"} onClick={() => setPref("mode", "vert")}>세로</button>
          <button aria-pressed={mode === "ring"} onClick={() => setPref("mode", "ring")}>원형</button>
        </div>
      </div>
      {/* DEP-1 규칙 10: 준비 시간만큼 빈 시간이 줄어든 이유. PRD는 "처음 켤 때 한 줄"이라 하나
          한 번만 보일지(닫기·저장 표시) 정한 규칙이 없어 준비 구간이 있는 날에는 계속 보인다. */}
      {prepTotal > 0 && <p className="note">준비 시간 {prepTotal}분을 빼고 계산했어요</p>}
      {day.segments.some((s) => s.kind === "prep") && <p className="note">점무늬는 준비 · 빗금/점선은 이동</p>}
      {allday.length > 0 && (
        <div className="allday">
          {allday.map((ev) => <button key={ev.id} className="small" onClick={() => openSheet(ev.id, selKey)}>{ev.title} · 종일</button>)}
        </div>
      )}
      <MissingTravelEvents dateKey={selKey} ctx={ctx} openSheet={openSheet} />
      {mode === "vert" ? (
        <>
          {!list.length && <p className="empty">일정이 없어요. 아래 버튼이나 ‘추가’ 탭에서 넣을 수 있어요.</p>}
          {(timed.length > 0 || selKey === tKey) && <TimeGrid keys={[selKey]} ctx={ctx} selKey={selKey} onOpen={openSheet} />}
        </>
      ) : (
        <div className="clock-wrap">
          <div>
            <div className="seg seg-sm" role="group" aria-label="시계 단위">
              <button aria-pressed={prefs.ring === "24"} onClick={() => setPref("ring", "24")}>24시간</button>
              <button aria-pressed={prefs.ring === "12"} onClick={() => setPref("ring", "12")}>오전 · 오후</button>
            </div>
            {prefs.ring === "12" ? (
              <div className="dial-pair">
                <Dial dateKey={selKey} list={list} r0={0} r1={720} name="오전" ctx={ctx} />
                <Dial dateKey={selKey} list={list} r0={720} r1={1440} name="오후" ctx={ctx} />
              </div>
            ) : (
              <Dial dateKey={selKey} list={list} r0={0} r1={1440} ctx={ctx} />
            )}
            <ul className="legend">
              {timed.map((ev) => {
                const dm = rows.get(ev.id)?.leaveAt;
                return (
                  <li key={ev.id} className={`src-${ev.source || "other"}`} onClick={() => openSheet(ev.id, selKey)}>
                    <span className="dot" />
                    <span className="t">{ev.start}{ev.end ? `–${ev.end}` : ""}</span>
                    <span style={{ color: "var(--ink)" }}>
                      {ev.title}
                      {dm != null && <span className="muted"> ({hhmm(dm)} 출발)</span>}
                      {rows.get(ev.id)?.tight && <span className="chip clash">시간이 빠듯해요</span>}
                      {clash.has(ev) && <> <span className="chip clash">겹침</span></>}
                      {ev.detail && <span className="dt">{ev.detail}</span>}
                    </span>
                  </li>
                );
              })}
              {!timed.length && <li className="muted">시간이 정해진 일정이 없어요.</li>}
            </ul>
          </div>
        </div>
      )}
      <div className="actions"><button className="small" onClick={() => openSheet(null, selKey)}>+ 이 날 일정 추가</button></div>
    </div>
  );
}

function MissingTravelEvents({ dateKey, ctx, openSheet }) {
  const missing = calendarDay(dateKey, ctx).occurrences.filter((r) => r.date === dateKey && r.travelQuality === "none");
  return missing.map((row) => {
    const event = ctx.events.find((e) => e.id === row.eventId);
    return <p className="note" key={row.eventId}>{fmtDay(dateKey)} {event.start} {event.title} · {MISSING_TRAVEL}{" "}
      <button className="link" onClick={() => openSheet(row.eventId, dateKey)}>이동 시간 입력</button>
    </p>;
  });
}
