/*
 * IN-8 기준일 기반 날짜 표현 계산(순수). PRD.md 7장 "서버 날짜 재계산" 규칙의 클라이언트 쪽 사본이다.
 * - 미리보기에서 기준일을 바꿀 때 바로 다시 계산해 보여 주고,
 * - 확인함 후보의 받은 날(기준일)을 고칠 때 날짜를 다시 계산하며,
 * - 개발용 모의 추출기(mockExtractor.js)가 같은 규칙을 쓴다.
 * TODO(PRD.md 7장 해석 3): 실제 서버 재계산 규칙이 생기면 그 결과를 우선하고 이 사본은 표시용으로만 쓴다.
 * 주의 시작은 월요일로 본다 [가정]. 해석하지 못한 표현은 null(= 애매)이다.
 */
import { addDays, parseYmd, ymd, normDate } from "../time.js";

const DOWS = "일월화수목금토";
const DOW_RE = "([월화수목금토일])(?:요일)?";
// 긴 표현을 먼저 둔다. 반환값 하나만 매칭(가장 앞의 표현)한다.
const RULES = [
  { re: new RegExp(`(다다음\\s?주|다담주)\\s*${DOW_RE}`), at: (ref, m) => weekDay(ref, 2, m[2]) },
  { re: new RegExp(`(다음\\s?주|담주|차주)\\s*${DOW_RE}`), at: (ref, m) => weekDay(ref, 1, m[2]) },
  { re: new RegExp(`(이번\\s?주|금주)\\s*${DOW_RE}`), at: (ref, m) => weekDay(ref, 0, m[2]) },
  { re: /(\d{4})[-./년]\s*(\d{1,2})[-./월]\s*(\d{1,2})일?/, at: (_ref, m) => fullDate(+m[1], +m[2], +m[3]) },
  { re: /(\d{1,2})월\s*(\d{1,2})일/, at: (ref, m) => nearestMonthDay(ref, +m[1], +m[2]), unsure: rolledYear },
  { re: /(?<![\d:])(\d{1,2})\/(\d{1,2})(?![\d/])/, at: (ref, m) => nearestMonthDay(ref, +m[1], +m[2]), unsure: rolledYear },
  { re: /(\d{1,2})\s*일\s*(?:후|뒤)/, at: (ref, m) => ymd(addDays(parseYmd(ref), +m[1])) },
  { re: /글피/, at: (ref) => ymd(addDays(parseYmd(ref), 3)) },
  { re: /모레|낼모레/, at: (ref) => ymd(addDays(parseYmd(ref), 2)) },
  { re: /내일|낼(?![가-힣])/, at: (ref) => ymd(addDays(parseYmd(ref), 1)) },
  { re: /오늘/, at: (ref) => ref },
  { re: /어제/, at: (ref) => ymd(addDays(parseYmd(ref), -1)) },
  // 요일만 있는 표현: 기준일 이후(당일 포함) 가장 가까운 그 요일. 주 해석이 갈릴 수 있어 unsure로 표시한다.
  // "일" 한 글자는 "할 일" 같은 말과 겹쳐 "일요일"만 인정한다.
  { re: /(?<![가-힣\d])(?:([월화수목금토일])요일|([월화수목금토]))(?=\s|$|[,.!?)에])/, at: (ref, m) => nextDow(ref, m[1] || m[2]), unsure: true },
];

function weekDay(ref, weeks, ch) {
  const d = parseYmd(ref);
  const mondayOffset = (d.getDay() + 6) % 7; // 월=0
  const monday = addDays(d, -mondayOffset + weeks * 7);
  return ymd(addDays(monday, (DOWS.indexOf(ch) + 6) % 7));
}
function nextDow(ref, ch) {
  const d = parseYmd(ref);
  return ymd(addDays(d, (DOWS.indexOf(ch) - d.getDay() + 7) % 7));
}
function fullDate(y, m, d) {
  const t = new Date(y, m - 1, d);
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d ? ymd(t) : null;
}
/** 연도가 없으면 기준일 이후(당일 포함) 가장 가까운 날짜(PRD 아티팩트 규칙). */
function nearestMonthDay(ref, m, d) {
  const y = parseYmd(ref).getFullYear();
  const same = fullDate(y, m, d);
  if (same && same >= ref) return same;
  return fullDate(y + 1, m, d) ?? same;
}
function rolledYear(ref, _match, date) { return Boolean(date && date.slice(0, 4) !== ref.slice(0, 4)); }

/**
 * 글 한 줄에서 날짜 표현을 찾는다. 반환: { expr, date, unsure } 또는 null(날짜 표현 없음).
 * date가 null이면 표현은 있으나 해석 불가(애매).
 */
export function findDateExpr(text, referenceDate) {
  const ref = normDate(referenceDate);
  if (!ref || typeof text !== "string") return null;
  let best = null;
  for (const rule of RULES) {
    const m = text.match(rule.re);
    if (m && (best === null || m.index < best.m.index)) best = { m, rule };
  }
  if (!best) return null;
  const date = best.rule.at(ref, best.m);
  return { expr: best.m[0].trim(), date, unsure: typeof best.rule.unsure === "function" ? best.rule.unsure(ref, best.m, date) : Boolean(best.rule.unsure) };
}

/** 저장된 표현(expr)을 새 기준일로 다시 계산한다. 해석 불가면 null. */
export function resolveDateExpr(expr, referenceDate) {
  const r = findDateExpr(expr, referenceDate);
  return r ? r.date : null;
}

/** "오후 3시", "15시 30분", "3:30", "15:00" → 시각 후보. 표시 없는 1~12시는 확인 필요. */
export function findTime(text) {
  if (typeof text !== "string") return null;
  const m = text.match(/(오전|오후|저녁|밤|낮|아침)?\s*(\d{1,2})(?::(\d{2})|\s*시(?!간)(?:\s*(반|\d{1,2}\s*분)|\s*(\d{1,2})(?:(?![가-힣\d])|(?=(?:에서|에|부터|까지|쯤|경|께)(?:는|도|만)?(?![가-힣]))))?)/);
  if (!m) return null;
  let h = +m[2];
  // "7시 30 저녁"·"7시30"처럼 "분" 없이 쓴 분(0~59)도 읽는다. 숫자 뒤에 한글이 붙으면("3인") 분이 아니다.
  const bare = m[5] !== undefined ? parseInt(m[5], 10) : null;
  const min = m[3] ? +m[3] : m[4] === "반" ? 30 : m[4] ? parseInt(m[4], 10) : bare !== null && bare <= 59 ? bare : 0;
  if (h > 23 || min > 59) return null;
  // 분으로 못 읽은 숫자가 시 뒤에 남아 있으면(예: "7시 3인", "7시 75") 분을 버린 것이므로 애매 표시.
  const droppedMinute = !m[3] && !m[4] && (bare !== null ? bare > 59 : /^\s*\d/.test(text.slice(m.index + m[0].length)));
  // TODO(사용자 결정: 오전·오후 없는 시각): 오후를 기본으로 볼지는 결정 전이다.
  const unsure = (!m[1] && h >= 1 && h <= 12) || droppedMinute;
  if (["오후", "저녁", "밤"].includes(m[1]) && h < 12) h += 12;
  if (m[1] === "낮" && h < 6) h += 12;
  if ((m[1] === "밤" || m[1] === "오전") && h === 12) h = 0;
  return { expr: m[0].trim(), time: `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`, unsure,
    dayOffset: m[1] === "밤" && +m[2] === 12 ? 1 : 0 };
}
