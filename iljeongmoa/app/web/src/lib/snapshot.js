/* SNAP-1/3: 렌더러는 이 파일의 계약만 읽는다. 네트워크/원본 저장소 접근은 없다. */
import { normalizeState } from "./store.js";
import { SRC } from "./time.js";
import { departureStage } from "./departureStages.js";
import { calculateDay, compareId, readFreeTime, selectNextAppointment,
  deviceTimeZone, zonedParts, shiftDate, minuteTimestamp, readyTimestamp } from "./depart.js";

export const SNAPSHOT_SCHEMA = "ilmoa.snapshot";
export const SNAPSHOT_VERSION = 2;
export const SNAPSHOT_PATH = "snapshot/snapshot.json";
const HOUR = 3600000;

function visibleFields(event, privacy, hidden) {
  if (!event || privacy === "color" || hidden.has(event.id)) return {};
  const title = typeof event.title === "string" ? event.title : "";
  const out = { title: privacy === "short" ? title.match(/[\p{L}\p{N}]/u)?.[0] ?? "" : title };
  if (Object.hasOwn(SRC, event.source)) out.source = event.source;
  // 기존 location은 '장소·주소' 혼합 입력이다. 원문 주소를 내보내지 않고 명시된 장소 이름만 사용한다.
  // TODO(결정필요: placeName 신설 vs location 사용 금지 유지)
  if (privacy === "title" && typeof event.placeName === "string") out.place = event.placeName;
  return out;
}

export function createSnapshot(rawState, { now = new Date(), tz = deviceTimeZone() } = {}) {
  const state = normalizeState(rawState);
  const today = zonedParts(now, tz).date;
  const wallpaper = state.settings.wallpaper;
  const privacy = ["title", "short", "color"].includes(wallpaper.privacy) ? wallpaper.privacy : "color";
  const hidden = new Set(Array.isArray(wallpaper.hiddenEventIds) ? wallpaper.hiddenEventIds : []);
  const events = new Map(state.events.map((e) => [e.id, e]));
  // 48시간 끝은 모레에 걸칠 수 있다. 모레 이른 출발도 내일 구간을 채운다.
  const calculatedDays = [0, 1].map((n) => calculateDay({ events: state.events, settings: state.settings,
    date: shiftDate(today, n), now, tz }));
  const rows = [...calculatedDays[0].occurrences.filter((r) => r.date === today), ...calculatedDays[1].occurrences];
  // TODO(DQ-16): SNAP 예시의 v2·24시간·최대 10개를 사용하며 보조 실행/알림 파일은 포함하지 않는다.
  const upcoming = rows.filter((r) => minuteTimestamp(r.date, r.end, tz) > +now && r.startAt < +now + 48 * HOUR)
    .sort((a, b) => a.startAt - b.startAt || compareId(a, b))
    .slice(0, 10).map(({ startAt, ...r }) => ({ ...r, ...visibleFields(events.get(r.eventId), privacy, hidden) }));
  const days = calculatedDays.map(({ date, segments }) => {
    return { date, segments: segments.map((s) => {
      const fields = s.kind === "event" ? visibleFields(events.get(s.eventId), privacy, hidden) : {};
      const { place, ...segmentFields } = fields;
      return { ...s, ...segmentFields };
    }) };
  });
  return { schema: SNAPSHOT_SCHEMA, version: SNAPSHOT_VERSION,
    generatedAt: new Date(now).toISOString(), tz, validUntil: new Date(+now + 24 * HOUR).toISOString(),
    privacy, days, upcoming,
    // TODO(DQ-16): 7.1의 모임 연기 경계에 따라 요약은 null. 내 ETA·인원 집계의 수명은 정하지 않는다.
    meeting: null, counts: { todoOpen: state.todos.filter((todo) => !todo.done).length } };
}

const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const integer = (n) => Number.isInteger(n);
const dateKey = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && Number.isFinite(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const iso = (v) => typeof v === "string" && /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(v) && Number.isFinite(Date.parse(v));
const nullableMinute = (v) => v === null || (integer(v) && v >= -1440 && v <= 1440);
const textFields = (v) => ["title", "source", "place"].every((k) => v[k] === undefined || typeof v[k] === "string");

/** 미래 버전은 알려진 필수 필드가 유효하면 읽는다. 잘못된 중첩 필드도 깨짐으로 취급한다. */
export function isSnapshot(value) {
  try {
    if (!object(value) || value.schema !== SNAPSHOT_SCHEMA || !integer(value.version) || value.version < 2
      || !iso(value.generatedAt) || !iso(value.validUntil) || Date.parse(value.validUntil) <= Date.parse(value.generatedAt)
      || typeof value.tz !== "string" || !["title", "short", "color"].includes(value.privacy)
      || !Array.isArray(value.days) || value.days.length < 2 || !Array.isArray(value.upcoming)
      || !object(value.counts) || !integer(value.counts.todoOpen) || value.counts.todoOpen < 0
      || !(value.meeting === null || object(value.meeting))) return false;
    zonedParts(Date.parse(value.generatedAt), value.tz);
    const dates = new Set();
    for (const day of value.days) {
      if (!object(day) || !dateKey(day.date) || dates.has(day.date) || !Array.isArray(day.segments)) return false;
      dates.add(day.date);
      let end = 0;
      for (const s of day.segments) {
        if (!object(s) || !["event", "travel", "prep", "free"].includes(s.kind)
          || !integer(s.from) || !integer(s.to) || s.from < end || s.from < 0 || s.to > 1440 || s.to <= s.from
          || (s.kind !== "free" && typeof s.eventId !== "string") || !textFields(s)
          || (s.tight !== undefined && typeof s.tight !== "boolean")) return false;
        end = s.to;
      }
    }
    return value.upcoming.every((r) => object(r) && typeof r.eventId === "string" && dateKey(r.date)
      && typeof r.allDay === "boolean" && integer(r.start) && integer(r.end) && r.start >= 0 && r.start < 1440
      && r.end > r.start && r.end <= 1440 && nullableMinute(r.leaveAt) && nullableMinute(r.prepAt)
      && (r.travelMin === null || (integer(r.travelMin) && r.travelMin >= 0 && r.travelMin <= 600))
      && integer(r.bufferMin) && r.bufferMin >= 0 && r.bufferMin <= 600
      && integer(r.prepMin) && r.prepMin >= 0 && r.prepMin <= 120
      && ["manual", "route", "approx", "none"].includes(r.travelQuality) && textFields(r)
      && (r.tight === undefined || typeof r.tight === "boolean")
      && (r.confirmPending === undefined || (r.confirmPending === true && r.leaveAt === null))
      && (r.travelQuality === "none" ? r.travelMin === null && r.leaveAt === null : r.travelMin !== null)
      && (!r.allDay || r.leaveAt === null)
      && (r.leaveAt === null ? r.prepAt === null && r.prepMin === 0
        : r.travelMin !== null && r.leaveAt === r.start - r.travelMin - r.bufferMin
          && (r.prepMin === 0 ? r.prepAt === null : r.prepAt === r.leaveAt - r.prepMin))
      && Number.isFinite(minuteTimestamp(r.date, r.start, value.tz)));
  } catch { return false; }
}

function failure(status, reason) {
  return { status, reason, showClock: true, showSchedule: false, snapshot: null, next: null,
    departure: null, free: null, refreshAt: null,
    message: status === "missing" ? "일정모아를 열어 일정을 불러와 주세요" : "앱을 열어 주세요" };
}

export function readSnapshot(input, { now = new Date(), tz = deviceTimeZone(), records = [] } = {}) {
  if (input === null || input === undefined) return failure("missing", "file-missing");
  let snapshot;
  try { snapshot = typeof input === "string" ? JSON.parse(input) : input; }
  catch { return failure("broken", "parse-failed"); }
  if (!isSnapshot(snapshot)) return failure("broken", "invalid-contract");
  if (snapshot.tz !== tz) return failure("expired", "timezone-changed");
  const currentTime = +now, validUntil = Date.parse(snapshot.validUntil);
  if (!Number.isFinite(currentTime) || currentTime < Date.parse(snapshot.generatedAt) || currentTime >= validUntil)
    return failure("expired", "outside-validity");
  const local = zonedParts(now, tz);
  const day = snapshot.days.find((d) => d.date === local.date);
  if (!day) return failure("expired", "day-not-covered");
  const next = selectNextAppointment(snapshot.upcoming, now, tz, true);
  const departureRows = snapshot.upcoming.filter((r) => !r.allDay && r.leaveAt !== null && minuteTimestamp(r.date, r.start, tz) > currentTime)
    .map((r) => ({ eventId: r.eventId, leaveAt: minuteTimestamp(r.date, r.leaveAt, tz), readyAt: readyTimestamp(r, tz),
      ...departureStage(r, { now, tz, records }) }))
    .sort((a, b) => a.leaveAt - b.leaveAt || compareId(a, b));
  const dep = departureRows[0];
  const departure = dep ? { ...dep, ready: dep.readyAt <= currentTime && currentTime < dep.leaveAt,
    remainingMin: Math.ceil((dep.leaveAt - currentTime) / 60000) } : null;
  // TODO(DQ-77): 다음 무음 갱신 시각만 제공. OS 예약/무조작 갱신 지연의 합격선은 실기기 검수 대상이다.
  const refreshAt = Math.min(validUntil, Math.floor(currentTime / 60000) * 60000 + 60000,
    ...departureRows.flatMap((r) => [r.readyAt, r.leaveAt]).filter((t) => t > currentTime));
  return { status: "normal", reason: null, showClock: true, showSchedule: true,
    snapshot, next, departure, free: readFreeTime(day.segments, local.minute), refreshAt,
    message: day.segments.every((s) => s.kind === "free") ? "오늘 일정 없음" : null };
}
