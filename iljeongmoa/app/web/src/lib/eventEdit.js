import { normDate, normTime } from "./time.js";

/** v3(REMOVE-3): 이동 시간·이동 수단 칸은 없다. 기존 일정의 travel* 필드는 건드리지 않고 그대로 보존한다(7.13 규칙 3).
 * 약속 연결 일정(meetupLink)의 localEdited 처리는 eventEditFields가 한다(P0-5 4/5). */
export function eventDraft(event, date) {
  return { title: event?.title || "", date: event ? event.date || "" : date,
    start: event?.start || "", end: event?.end || "", location: event?.location || "",
    detail: event?.detail || "", note: event?.note || "" };
}

/** 수정한 칸만 패치한다. 원본 제목/시각/준비물을 정규화하지 않는다. */
export function eventEditFields(event, draft, dirty) {
  const changed = (key) => !event || dirty.has(key);
  const fields = {};
  for (const key of ["title", "location", "detail", "note"])
    if (changed(key)) fields[key] = draft[key].trim() || null;
  for (const key of ["start", "end"]) if (changed(key)) fields[key] = normTime(draft[key]);
  if (!event?.recur && changed("date")) fields.date = normDate(draft.date);
  // MEETUP-3 규칙 6: 약속에서 추가한 일정의 제목·날짜·시작·끝을 내가 실제로 바꾸면 localEdited를 켠다(이후 약속이 바뀌어도 자동으로 덮어쓰지 않는다).
  // 날짜를 바꾸면 시작 시각이 바뀌는 것과 같아서 date도 포함한다. 장소·설명·메모는 포함하지 않는다.
  if (event?.meetupLink && event.meetupLink.localEdited !== true && linkedFieldChanged(event, fields))
    fields.meetupLink = { ...event.meetupLink, localEdited: true };
  return fields;
}

const sameText = (a, b) => (a ?? "") === (b ?? "");
function linkedFieldChanged(event, fields) {
  if ("title" in fields && !sameText(fields.title, String(event.title ?? "").trim() || null)) return true;
  if ("date" in fields && !sameText(fields.date, event.date)) return true;
  for (const key of ["start", "end"]) if (key in fields && !sameText(fields[key], normTime(event[key]))) return true;
  return false;
}
