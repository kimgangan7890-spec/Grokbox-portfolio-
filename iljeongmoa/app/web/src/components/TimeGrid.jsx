import {
  dayList, clashSet, assignLanes, hhmm, pad, ymd, day0, minutesOf, parseYmd, DOW,
} from "../lib/time.js";
import { calendarDay, calendarDisplaySegments } from "../lib/calendarDay.js";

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
    return { key, list, rows, day, segments: calendarDisplaySegments(day),
      timed: list.filter((e) => rows.has(e.id)), clash: clashSet(list) };
  });
  let h0 = 24, h1 = 0;
  for (const c of cols) {
    const rows = [...c.rows.values()];
    const a = Math.floor(Math.min(480, ...rows.map((r) => r.start), ...c.segments.map((s) => s.from)) / 60);
    const b = Math.min(24, Math.ceil(Math.max(1320, ...rows.map((r) => r.end), ...c.segments.map((s) => s.to)) / 60));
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
            {c.segments.map((s) => {
              const ev = c.timed.find((e) => e.id === s.eventId), L = laneOf.get(ev) ?? 0;
              const prep = s.kind === "prep";
              const row = c.day.occurrences.find((r) => {
                const offset = r.date === c.key ? 0 : 1440;
                return r.eventId === s.eventId && r.leaveAt !== null
                  && offset + r.leaveAt < s.to && offset + r.start > s.from;
              });
              const label = s.compactLabel || (prep ? `${hhmm(s.from)} 준비` : `${hhmm(row?.leaveAt ?? s.from)} 출발`);
              const detail = `${label} · ${hhmm(s.from)}–${hhmm(s.to)}${s.tight ? " · 시간이 빠듯해요" : ""}`;
              return <div key={`${s.kind}-${s.from}`} className={prep ? "prep" : "go"}
                data-kind={s.kind} data-from={s.from} data-to={s.to} title={detail} aria-label={detail}
                style={{ top: y(s.from), height: y(s.to) - y(s.from),
                  left: `calc(${L * w}% + ${compact ? 1 : 4}px)`, width: `calc(${w}% - ${compact ? 2 : 8}px)` }}>
                {compact ? "" : label}
              </div>;
            })}
            {c.timed.map((ev) => {
              const { start: s, end: e } = c.rows.get(ev.id), L = laneOf.get(ev);
              const left = `calc(${L * w}% + ${compact ? 1 : 4}px)`, width = `calc(${w}% - ${compact ? 2 : 8}px)`;
              return (
                <div key={ev.id} style={{ display: "contents" }}>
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
