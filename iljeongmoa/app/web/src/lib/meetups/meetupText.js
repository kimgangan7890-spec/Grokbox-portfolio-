/*
 * 약속 화면용 글자·입력값 변환(순수). 시각은 기기 시간대 벽시계로 보인다(DQ-30 해외 시간대는 범위 밖).
 * 약속 시각(ms)·입력 시각(epoch 분)을 화면 문자열로 바꾸기만 하고 서버·store를 모른다.
 */
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const pad = (n) => String(n).padStart(2, "0");
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** "11월 27일 (금) 10:00~11:00". 끝이 다른 날이면 끝에 날짜를 붙인다. */
export function whenText(startMs, endMs) {
  const s = new Date(startMs), e = new Date(endMs);
  const day = `${s.getMonth() + 1}월 ${s.getDate()}일 (${DOW[s.getDay()]})`;
  const sameDay = s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth() && s.getDate() === e.getDate();
  return `${day} ${hm(s)}~${sameDay ? "" : `${e.getMonth() + 1}월 ${e.getDate()}일 `}${hm(e)}`;
}

/** 작성 경과 시간("n분 전"). 메모 줄에는 작성자·메모·경과 시간만 쓴다(5.14). */
export function agoText(ms, nowMs) {
  if (!Number.isFinite(ms)) return "";
  const m = Math.max(0, Math.floor((nowMs - ms) / 60000));
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  if (m < 1440) return `${Math.floor(m / 60)}시간 전`;
  return `${Math.floor(m / 1440)}일 전`;
}

/** epoch 분 → <input type="datetime-local"> 값(기기 시간대). */
export function minToInput(min) {
  const d = new Date(min * 60000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${hm(d)}`;
}
/** datetime-local 값 → epoch 분. 비었거나 잘못되면 null. */
export function inputToMin(value) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(value ?? ""))) return null;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? null : Math.floor(t / 60000);
}
