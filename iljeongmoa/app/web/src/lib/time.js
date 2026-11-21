/*
 * 순수 시간·일정 계산. 아티팩트(reference/일정모아_아티팩트.html 400~504줄)에서 포팅.
 * 전역 상태를 쓰지 않는다: 일정 목록·여유 시간·현재 시각은 인자로 받는다.
 */

export const DOW = "일월화수목금토";
// 출처 표시 라벨. 기존 데이터의 eta(에타)·meeting(모임) 라벨은 표시용으로 유지한다(REMOVE-4). meetup은 v3 확정 약속(17.3).
export const SRC = { kakao: "카톡", mail: "메일", eta: "에타", assistant: "비서", other: "기타", manual: "직접", plan: "계획", meeting: "모임", meetup: "약속" };
// REMOVE-4: 새로 들어오는 일정이 가질 수 있는 출처 목록. eta는 없다.
// TODO(PRD확인): kakao/mail도 새 입력에서 뺄지 PRD는 eta만 명시했다. 자동 읽기 경로가 없어(REMOVE-1) 지금은 목록에 넣지 않았다.
export const INPUT_SOURCES = Object.freeze(["manual", "assistant", "meetup", "other"]);
export const inputSource = (source) => (INPUT_SOURCES.includes(source) ? source : "other");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const pad = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
export const day0 = (d = new Date()) => {
  const t = new Date(d);
  t.setHours(0, 0, 0, 0);
  return t;
};
export const minutesOf = (d) => d.getHours() * 60 + d.getMinutes();

export const normTime = (v) => {
  if (v == null) return null;
  const m = String(v).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  return h < 24 && mi < 60 ? `${pad(h)}:${pad(mi)}` : null;
};
export const normDate = (v) => (typeof v === "string" && DATE_RE.test(v) && !isNaN(parseYmd(v)) ? v : null);
export const normMin = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 && n <= 600 ? n : null;
};
export const mins = (t) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
export const hhmm = (m) => {
  m = ((Math.round(m) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
};
export const fmtDay = (key) => {
  const d = parseYmd(key);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
};
export const fmtDur = (m) => {
  m = Math.max(0, Math.round(m));
  const h = Math.floor(m / 60), r = m % 60;
  return h ? (r ? `${h}시간 ${r}분` : `${h}시간`) : `${r}분`;
};
export const splitList = (s) => String(s || "").split(/[,，\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 10);

/* ---------- 날짜 펼치기 ---------- */
export function occursOn(ev, key) {
  if (ev.recur) {
    const r = ev.recur;
    return r.dow === parseYmd(key).getDay() && key >= r.from && key <= r.until && !(r.skip || []).includes(key);
  }
  return ev.date === key;
}
export function dayList(events, key) {
  return events.filter((ev) => occursOn(ev, key)).sort((a, b) => (a.start || "").localeCompare(b.start || ""));
}

/** [시작분, 끝분]. 끝이 없거나 시작 이하면 60분. 종일(start 없음)은 null */
export function span(ev) {
  if (!ev.start) return null;
  const s = mins(ev.start);
  let e = ev.end ? mins(ev.end) : s + 60;
  if (e <= s) e = Math.min(1440, s + 60);
  return [s, Math.min(e, 1440)];
}

/** 시간이 겹치는 일정들의 집합 */
export function clashSet(list) {
  const hit = new Set(), timed = list.filter((ev) => ev.start);
  for (let i = 0; i < timed.length; i++)
    for (let j = i + 1; j < timed.length; j++) {
      const [as, ae] = span(timed[i]), [bs, be] = span(timed[j]);
      if (as < be && bs < ae) {
        hit.add(timed[i]);
        hit.add(timed[j]);
      }
    }
  return hit;
}

/**
 * 빈 시간. 오늘이면 지금~자정, 아니면 8시~자정.
 * ctx = {now}. v3는 일정 시간만 바쁜 시간으로 친다(출발 구간 없음, REMOVE-3).
 */
export function freeTime(key, list, ctx) {
  const { now } = ctx;
  const isToday = key === ymd(now);
  const from = isToday ? minutesOf(now) : 8 * 60, to = 24 * 60;
  if (from >= to) return { free: 0, gaps: [], from, to };
  const iv = [];
  for (const ev of list) {
    const sp = span(ev);
    if (!sp) continue;
    iv.push([sp[0], sp[1]]);
  }
  iv.sort((a, b) => a[0] - b[0]);
  const gaps = [];
  let cur = from;
  for (const [s0, e0] of iv) {
    const s = Math.max(s0, from), e = Math.min(e0, to);
    if (e <= s) continue;
    if (s > cur) gaps.push([cur, s]);
    cur = Math.max(cur, e);
  }
  if (cur < to) gaps.push([cur, to]);
  return { free: gaps.reduce((n, [s, e]) => n + e - s, 0), gaps, from, to };
}

/** 겹치는 일정을 칸(lane)으로 나눈다. timed는 시작순. 반환: {laneOf: Map, count} */
export function assignLanes(timed) {
  const lanes = [], laneOf = new Map();
  for (const ev of timed) {
    const [s, e] = span(ev);
    let i = lanes.findIndex((end) => end <= s);
    if (i < 0) {
      i = lanes.length;
      lanes.push(0);
    }
    lanes[i] = e;
    laneOf.set(ev, i);
  }
  return { laneOf, count: Math.max(1, lanes.length) };
}

/** 세로 시간표의 시간 범위(시). 기본 8~22시, 일정에 맞춰 넓힌다(출발 구간 없음) */
export function hourRange(timed) {
  let lo = 8 * 60, hi = 22 * 60;
  for (const ev of timed) {
    const [s, e] = span(ev);
    lo = Math.min(lo, s);
    hi = Math.max(hi, e);
  }
  return [Math.floor(lo / 60), Math.min(24, Math.ceil(hi / 60))];
}

/** 일요일 시작 주의 7일 키 */
export function weekKeys(key) {
  const d = parseYmd(key);
  const start = addDays(d, -d.getDay());
  return Array.from({ length: 7 }, (_, i) => ymd(addDays(start, i)));
}
