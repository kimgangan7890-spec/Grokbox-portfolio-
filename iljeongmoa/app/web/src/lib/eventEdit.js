import { normDate, normTime } from "./time.js";

/** v3(REMOVE-3): 이동 시간·이동 수단 칸은 없다. 기존 일정의 travel* 필드는 건드리지 않고 그대로 보존한다(7.13 규칙 3).
 * TODO(P0-3·P0-5): 방별 제목 공개 토글(share)·약속 연결 일정의 localEdited 처리는 해당 단계에서 더한다. */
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
  return fields;
}
