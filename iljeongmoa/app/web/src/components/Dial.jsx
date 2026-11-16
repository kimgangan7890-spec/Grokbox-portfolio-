import { ymd, day0, minutesOf, span, fmtDay, fmtDur } from "../lib/time.js";
import { arc, polar } from "../lib/ring.js";
import { calendarDay } from "../lib/calendarDay.js";

/**
 * 시계 하나. [r0, r1) 분 구간을 한 바퀴로 본다: 24시간이면 0–1440, 오전 0–720, 오후 720–1440.
 * ctx = {events, settings, now}
 */
export function Dial({ dateKey, list, r0, r1, name, ctx }) {
  const { now } = ctx;
  const SPAN = r1 - r0, twelve = SPAN === 720;
  const C = 170, R = 158, RA = twelve ? 108 : 112, W = twelve ? 40 : 34, RF = RA - W / 2 - 10;
  const fs = twelve ? 1.55 : 1;
  const P = (r, m) => polar(C, r, m, r0, SPAN);
  const A = (r, s, e) => arc(C, r, s, e, r0, r1);
  const isToday = dateKey === ymd(day0(now)), nm = minutesOf(now);
  const past = isToday && nm >= r1;
  const live = isToday && nm >= r0 && nm < r1;
  const ft = calendarDay(dateKey, ctx);
  const rows = new Map(ft.occurrences.filter((r) => r.date === dateKey).map((r) => [r.eventId, r]));
  let free = 0;
  const freeArcs = [];
  for (const s of ft.segments.filter((s) => s.kind === "free")) {
    const a = Math.max(s.from, ft.from, r0), b = Math.min(s.to, r1);
    if (b <= a) continue;
    free += b - a;
    if (b - a < 10) continue;
    freeArcs.push(A(RF, a, b));
  }
  const marks = [];
  for (let i = 0; i < SPAN / 60; i++) {
    const m = r0 + i * 60, h = m / 60;
    const major = twelve ? i % 3 === 0 : h % 6 === 0;
    marks.push({ m, major, label: twelve ? h % 12 || 12 : h });
  }
  const f1 = (n) => n.toFixed(1);
  return (
    <svg className={`clock${past ? " past" : ""}`} viewBox="0 0 340 340" role="img" aria-label={`${fmtDay(dateKey)} ${name || "24시간"} 생활계획표`}>
      <circle cx={C} cy={C} r={R} fill="none" stroke={`var(--${live ? "accent" : "line"})`} strokeWidth={live ? 2 : 1} />
      <circle cx={C} cy={C} r={RA} fill="none" stroke="var(--track)" strokeWidth={W} />
      {list.map((ev) => {
        const row = rows.get(ev.id);
        if (!row) return null;
        const sp = [row.start, row.end];
        const dm = row.leaveAt, src = `var(--src-${ev.source || "other"})`;
        const g = dm != null ? A(RA, Math.max(0, dm), sp[0]) : null;
        const a = A(RA, sp[0], sp[1]);
        return (
          <g key={ev.id}>
            {g && <path d={g.d} fill="none" stroke={src} strokeOpacity=".3" strokeWidth={W} strokeDasharray="3 3" />}
            {a && <path className="arc" style={{ "--len": a.len }} strokeDasharray={a.len} d={a.d} fill="none" stroke={src} strokeWidth={W} />}
          </g>
        );
      })}
      {marks.map(({ m, major, label }) => {
        const [x1, y1] = P(R, m), [x2, y2] = P(R - (major ? 10 : 5), m), [tx, ty] = P(R - (twelve ? 28 : 22), m);
        return (
          <g key={m}>
            <line x1={f1(x1)} y1={f1(y1)} x2={f1(x2)} y2={f1(y2)} stroke={`var(--${major ? "muted" : "faint"})`} strokeWidth={major ? 1.5 : 1} />
            <text x={f1(tx)} y={f1(ty)} textAnchor="middle" dominantBaseline="central" fontSize={((major ? 13.5 : 11) * fs).toFixed(1)} fill={`var(--${major ? "ink" : "faint"})`}>{label}</text>
          </g>
        );
      })}
      {freeArcs.map((a, i) => a && <path key={i} d={a.d} fill="none" stroke="var(--accent)" strokeWidth={twelve ? 4 : 3} strokeLinecap="round" />)}
      {live && (() => {
        const [hx, hy] = P(R + 2, nm), [ix, iy] = P(RF + 6, nm);
        return (
          <g>
            <line x1={f1(ix)} y1={f1(iy)} x2={f1(hx)} y2={f1(hy)} stroke="var(--ink)" strokeWidth={twelve ? 3 : 2} strokeLinecap="round" />
            <circle cx={f1(hx)} cy={f1(hy)} r={twelve ? 5 : 3.5} fill="var(--ink)" />
          </g>
        );
      })()}
      {twelve ? (
        <g textAnchor="middle" fontFamily="var(--f-display)">
          <text x={C} y={C - 26} fontSize="24" fontWeight="700" fill={`var(--${live ? "accent" : "muted"})`}>{name}</text>
          <text x={C} y={C + 16} fontSize="34" fontWeight="700" fill="var(--ink)">{past ? "지남" : fmtDur(free)}</text>
          <text x={C} y={C + 46} fontSize="16" fill="var(--muted)" fontFamily="var(--f-body)">{past ? "" : "빈 시간"}</text>
        </g>
      ) : (
        <g textAnchor="middle">
          <text x={C} y={C - 18} fontSize="11.5" fill="var(--muted)">{isToday ? "자정까지 빈 시간" : "8시–자정 빈 시간"}</text>
          <text x={C} y={C + 10} fontSize="26" fontWeight="700" fill="var(--ink)" fontFamily="var(--f-display)">{fmtDur(free)}</text>
          <text x={C} y={C + 32} fontSize="11" fill="var(--accent)">― 주황 고리가 빈 시간</text>
        </g>
      )}
    </svg>
  );
}

/** 월 달력용 작은 고리 */
export function MiniRing({ list }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="11" fill="none" stroke="var(--track)" strokeWidth="4" />
      {list.map((ev) => {
        const sp = span(ev);
        const a = sp && arc(16, 11, sp[0], sp[1]);
        return a ? <path key={ev.id} d={a.d} fill="none" stroke={`var(--src-${ev.source || "other"})`} strokeWidth="4" /> : null;
      })}
    </svg>
  );
}
