import { normDate, normTime } from "./time.js";
import { manualTravelFields, travelQuality } from "./travel.js";

export function eventDraft(event, date) {
  return { title: event?.title || "", date: event ? event.date || "" : date,
    start: event?.start || "", end: event?.end || "", location: event?.location || "",
    travel: travelQuality(event) === "none" ? "" : event.travelMin,
    travelMode: event?.travelMode || "", detail: event?.detail || "", note: event?.note || "" };
}

/** 수정한 칸만 패치한다. 이동 입력 때문에 원본 제목/시각/준비물을 정규화하지 않는다. */
export function eventEditFields(event, draft, dirty, now) {
  const changed = (key) => !event || dirty.has(key);
  const fields = {};
  for (const key of ["title", "location", "detail", "note"])
    if (changed(key)) fields[key] = draft[key].trim() || null;
  for (const key of ["start", "end"]) if (changed(key)) fields[key] = normTime(draft[key]);
  if (!event?.recur && changed("date")) fields.date = normDate(draft.date);
  if (changed("travel")) Object.assign(fields, manualTravelFields(draft.travel, draft.travelMode, now));
  else if (changed("travelMode")) fields.travelMode = draft.travelMode || undefined;
  return fields;
}
