import {
  dayList, clashSet, assignLanes, hhmm, pad, ymd, day0, minutesOf, parseYmd, DOW,
} from "../lib/time.js";
import { calendarDay } from "../lib/calendarDay.js";

/**
 * 세로 시간표. 일 보기(keys 1개)와 주 보기(keys 7개)가 같이 쓴다.
 * 겹침 칸 분할 · 출발 구간 · 현재 시각선 · 종일은 호출한 쪽에서 위에 따로 그린다.
 */
export default function TimeGrid({ keys, ctx, selKey, onOpen, onPickDay, compact = false }) {
  const { events, now } = ctx;
  const PX = compact ? 40 : 46;
  const tKey = ymd(day0(now));
  const cols = keys.map((key) => {
    const list = dayList(events, key);
    const day = calendarDay(key, ctx);
    const rows = new Map(day.occurrences.filter((r) => r.date === key).map((r) => [r.eventId, r]));
    return { key, list, rows, timed: list.filter((e) => rows.has(e.id)), clash: clashSet(list) };
  });
  let h0 = 24, h1 = 0;
  for (const c of cols) {
    const rows = [...c.rows.values()];
    const a = Math.floor(Math.min(480, ...rows.map((r) => Math.max(0, r.leaveAt ?? r.start))) / 60);
    const b = Math.min(24, Math.ceil(Math.max(1320, ...rows.map((r) => r.end)) / 60));
    h0 = Math.min(h0, a);
    h1 = Math.max(h1, b);
  }
  const nm = minutesOf(now);
  const nowInRange = nm >= h0 * 60 && nm <= h1 * 60;
  const y = (m) => ((m - h0 * 60) / 60) * PX;
  const height = (h1 - h0) * PX;
  const hours = Array.from({ length: h1 - h0 + 1 }, (_, i) => h0 + i);

  return (
    <div className={`tg ${compact ? "tg-wk" : "tg-single"}`} style={{ "--cols": keys.length }}>
      {compact && (
        <div className="tg-head">
          <div />
          {keys.map((k) => {
            const d = parseYmd(k);
            return (
              <button key={k} className={`hd${k === tKey ? " today" : ""}${k === selKey ? " sel" : ""}${d.getDay() === 0 ? " sun" : ""}`} onClick={() => onPickDay(k)} aria-label={`${d.getMonth() + 1}월 ${d.getDate()}일 ${DOW[d.getDay()]}요일`}>
                {DOW[d.getDay()]}
                <b>{d.getDate()}</b>
              </button>
            );
          })}
        </div>
      )}
      <div className="tg-hours" style={{ height }}>
        {hours.map((hr) => (
          <span key={hr} style={{ top: (hr - h0) * PX }}>{pad(hr)}:00</span>
        ))}
      </div>
      {cols.map((c) => {
        const { laneOf, count } = assignLanes(c.timed);
        const w = 100 / count;
        return (
          <div key={c.key} className={`tg-col${compact && c.key === selKey ? " sel" : ""}`} style={{ height }}>
            {hours.map((hr) => (
              <div key={hr} className="tg-line" style={{ top: (hr - h0) * PX }} />
            ))}
            {c.timed.map((ev) => {
              const { start: s, end: e, leaveAt: dm } = c.rows.get(ev.id), L = laneOf.get(ev);
              const left = `calc(${L * w}% + ${compact ? 1 : 4}px)`, width = `calc(${w}% - ${compact ? 2 : 8}px)`;
              const goTop = dm != null ? y(Math.max(dm, h0 * 60)) : 0;
              return (
                <div key={ev.id} style={{ display: "contents" }}>
                  {dm != null && (
                    <div className="go" style={{ top: goTop, height: Math.max(compact ? 8 : 16, y(s) - goTop), left, width }}>
                      {compact ? "" : `${hhmm(dm)} 출발`}
                    </div>
                  )}
                  <div
                    className={`blk src-${ev.source || "other"}${compact && c.clash.has(ev) ? " clash-o" : ""}`}
                    data-ev={ev.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpen(ev.id, c.key)}
                    onKeyDown={(k) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); onOpen(ev.id, c.key); } }}
                    style={{ top: y(s), height: Math.max(compact ? 18 : 26, y(e) - y(s) - 2), left, width }}
                  >
                    <b>{ev.title}</b>
                    {!compact && (
                      <>
                        <small>{ev.start}{ev.end ? `–${ev.end}` : ""}</small>
                        {ev.location && <small> {ev.location}</small>}
                        {c.clash.has(ev) && <> <span className="chip clash">겹침</span></>}
                        {ev.detail && <span className="dt">{ev.detail}</span>}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
            {c.key === tKey && nowInRange && <div className="now" style={{ top: y(nm) }} />}
          </div>
        );
      })}
    </div>
  );
}
