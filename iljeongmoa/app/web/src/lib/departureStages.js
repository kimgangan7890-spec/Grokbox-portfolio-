import { deviceTimeZone, minuteTimestamp, readyTimestamp, zonedParts } from "./depart.js";
import { hhmm } from "./time.js";

const MINUTE = 60000;
export const occurrenceId = (row) => row.occurrenceId ?? `${row.eventId}@${row.date}`;
export function recordDeparture(records, row, now) {
  const id = occurrenceId(row);
  if (records.some((r) => r.occurrenceId === id)) return records;
  return [...records, { eventId: row.eventId, date: row.date, occurrenceId: id, departedAt: new Date(now).toISOString() }];
}

// TODO(DQ-61): PRD 후보 L−60, min(P,L−10). 긴 준비는 ready 우선,
// 짧은 이동은 출발 전 ready, 출발 분 go, 그 뒤 T−10부터 soon인 임시 우선순위다.
// go는 앱의 분 갱신에 맞춰 출발 분 동안 표시한다. 승인된 경계표가 정해지면 이 표만 교체한다.
export const DEPARTURE_STAGES = Object.freeze([
  { stage: "end", when: (c) => c.now >= c.startAt, text: () => null },
  { stage: "moving", when: (c) => c.moving, text: (c) => `이동 중 · ${c.startLabel} 시작` },
  { stage: "go", when: (c) => c.now >= c.leaveAt && c.now < c.leaveAt + MINUTE,
    text: (c) => `지금 나가요 · ${c.startLabel}${c.title ? ` ${c.title}` : ""}` },
  { stage: "soon", when: (c) => c.now >= c.leaveAt && c.now >= c.startAt - 10 * MINUTE,
    text: (c) => `${Math.ceil((c.startAt - c.now) / MINUTE)}분 뒤 시작` },
  { stage: "over", when: (c) => c.now >= c.leaveAt,
    text: (c) => `출발 시각에서 ${Math.floor((c.now - c.leaveAt) / MINUTE)}분 지났어요${c.arrivalLabel ? ` · 지금 출발하면 ${c.arrivalLabel} 도착` : ""}` },
  { stage: "ready", when: (c) => c.now >= c.readyAt, text: (c) => `곧 나갈 준비 · ${c.leaveLabel} 출발` },
  { stage: "ahead", when: (c) => c.now >= c.leaveAt - 60 * MINUTE,
    text: (c) => `${c.leaveLabel} 출발 · ${Math.ceil((c.leaveAt - c.now) / MINUTE)}분 남음` },
  { stage: "idle", when: () => true, text: () => null },
].map(Object.freeze));

/** calculateDay의 회차 또는 snapshot.upcoming 행을 그대로 받는다. 알림 예약/발송 없음. */
export function departureStage(row, { now, tz = deviceTimeZone(), records = [] } = {}) {
  if (!row || row.allDay || row.leaveAt == null || row.travelQuality === "none")
    return { stage: "none", message: null };
  const startAt = minuteTimestamp(row.date, row.start, tz);
  const leaveAt = minuteTimestamp(row.date, row.leaveAt, tz);
  const readyAt = readyTimestamp(row, tz);
  if (![+now, startAt, leaveAt, readyAt].every(Number.isFinite)) return { stage: "none", message: null };
  const arrival = Number.isFinite(row.travelMin) ? zonedParts(+now + row.travelMin * MINUTE, tz) : null;
  const currentDate = zonedParts(now, tz).date;
  const context = { now: +now, startAt, leaveAt, readyAt, title: row.title,
    startLabel: hhmm(row.start), leaveLabel: hhmm(row.leaveAt),
    arrivalLabel: arrival ? `${arrival.date === currentDate ? "" : `${arrival.date} `}${hhmm(arrival.minute)}` : null,
    moving: records.some((r) => (r.occurrenceId === occurrenceId(row) || (r.eventId === row.eventId && r.date === row.date)) && Date.parse(r.departedAt) <= +now) };
  const rule = DEPARTURE_STAGES.find((candidate) => candidate.when(context));
  return { stage: rule.stage, message: rule.text(context), startAt, leaveAt, readyAt,
    remainingMin: Math.ceil((leaveAt - +now) / MINUTE) };
}
