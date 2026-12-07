/* SNAP-1/3 (PRD_v3 12.3·12.5): 렌더러는 이 파일의 계약만 읽는다. 네트워크/원본 저장소 접근은 없다.
 * 쓰기는 v3(출발 필드·meeting 없음). 읽기는 전환 기간 동안 v2·v3 둘 다 받는다(12.5 규칙 1).
 */
import { normalizeState } from "./store.js";
import { SRC } from "./time.js";
import { compareId, readFreeTime, selectNextAppointment, deviceTimeZone, zonedParts, shiftDate,
  minuteTimestamp, dayOccurrences, buildDaySegments } from "./dayTime.js";

export const SNAPSHOT_SCHEMA = "ilmoa.snapshot";
export const SNAPSHOT_VERSION = 3;
/** 12.5: 렌더러가 읽는 가장 낮은 판(v2). TODO(PRD확인): "최소 2개 앱 버전" 뒤 v2 읽기를 언제 끊을지는 미정. */
export const SNAPSHOT_MIN_READ_VERSION = 2;
export const SNAPSHOT_PATH = "snapshot/snapshot.json";
const HOUR = 3600000;

/** upcoming 행·구간의 비교 키. 내 일정에 추가하지 않은 방 약속은 eventId가 null이라 meetupId로 구별한다. */
export const rowKey = (r) => (typeof r?.eventId === "string" ? r.eventId : `meetup:${r?.meetupId}`);
const compareRows = (a, b) => compareId({ eventId: rowKey(a) }, { eventId: rowKey(b) });

function visibleFields(item, privacy, hidden, hiddenKey) {
  if (!item || privacy === "color" || hidden.has(hiddenKey)) return {};
  const title = typeof item.title === "string" ? item.title : "";
  const out = { title: privacy === "short" ? title.match(/[\p{L}\p{N}]/u)?.[0] ?? "" : title };
  if (item.source === "room" || Object.hasOwn(SRC, item.source)) out.source = item.source;
  // 기존 location은 '장소·주소' 혼합 입력이다. 원문 주소를 내보내지 않고 명시된 장소 이름만 사용한다.
  // TODO(결정필요: placeName 신설 vs location 사용 금지 유지)
  if (privacy === "title" && typeof item.placeName === "string") out.place = item.placeName;
  return out;
}

const linkOf = (event) => (event?.meetupLink && typeof event.meetupLink.meetupId === "string" ? event.meetupLink : null);
const iso = (v) => typeof v === "string" && /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(v) && Number.isFinite(Date.parse(v));

/** 4.15·12.3: 내가 속한 방의 확정 약속 중 내 일정에 추가하지 않은 것을 하루 회차로 바꾼다.
 * meetups = [{meetupId, title, placeName, startAt, endAt, status, cancelledAt}] (방 이름·멤버·메모는 받지도 쓰지도 않는다).
 * 값의 출처는 ilmoa.v3.roomCache(meetups/roomCache.js, 11.3 앱 열 때 확인·방 상세 리스너)이고 snapshotWriter의 readMeetups가 넘긴다.
 * TODO(PRD확인): 자정을 넘기는 약속은 시작 날짜의 자정까지만 그린다(여러 날 분할 규칙 없음). */
function roomMeetupRows(meetups, linked, tz, now) {
  const rows = [], seen = new Set();
  for (const m of Array.isArray(meetups) ? meetups : []) {
    if (!m || typeof m.meetupId !== "string" || m.status !== "confirmed" || m.cancelledAt) continue;
    if (linked.has(m.meetupId) || seen.has(m.meetupId) || !iso(m.startAt) || !iso(m.endAt)) continue;
    const startAt = Date.parse(m.startAt), endAt = Date.parse(m.endAt);
    // 4.15 대상: 아직 끝나지 않은 약속만(오늘 이미 끝난 약속은 구간에도 그리지 않는다).
    if (!(endAt > startAt) || endAt <= +now) continue;
    const s = zonedParts(startAt, tz), e = zonedParts(endAt, tz);
    const end = e.date === s.date ? e.minute : 1440;
    if (end <= s.minute) continue;
    seen.add(m.meetupId);
    rows.push({ eventId: null, meetupId: m.meetupId, meetup: true, date: s.date, start: s.minute, end, allDay: false,
      startAt: minuteTimestamp(s.date, s.minute, tz), item: { title: m.title, placeName: m.placeName, source: "room" } });
  }
  return rows;
}

/** @param options.meetups 방 확정 약속 목록(위 roomMeetupRows 참고). 기본 없음. */
export function createSnapshot(rawState, { now = new Date(), tz = deviceTimeZone(), meetups = [] } = {}) {
  const state = normalizeState(rawState);
  const today = zonedParts(now, tz).date;
  const wallpaper = state.settings.wallpaper;
  const privacy = ["title", "short", "color"].includes(wallpaper.privacy) ? wallpaper.privacy : "color";
  // WP-10: hiddenEventIds는 일정 ID. 방 약속은 meetupId를 같은 목록에 넣어 가린다. TODO(PRD확인): 약속 카드 숨김 저장 방식.
  const hidden = new Set(Array.isArray(wallpaper.hiddenEventIds) ? wallpaper.hiddenEventIds : []);
  const events = new Map(state.events.map((e) => [e.id, e]));
  const linked = new Set(state.events.map((e) => linkOf(e)?.meetupId).filter(Boolean));
  const room = roomMeetupRows(meetups, linked, tz, now);
  // 같은 meetupId는 한 번만: 연결 일정이 있으면 그 일정을 쓴다(4.15, 12.3 중복 규칙). 연결 일정이 둘 이상이면 ID가 앞선 하나만.
  const firstLinked = new Map();
  for (const e of [...state.events].sort((a, b) => compareId({ eventId: a.id }, { eventId: b.id }))) {
    const link = linkOf(e);
    if (link && !firstLinked.has(link.meetupId)) firstLinked.set(link.meetupId, e.id);
  }
  const occurrencesOn = (date) => [...dayOccurrences(state.events, date, tz)
    .filter((r) => { const link = linkOf(events.get(r.eventId)); return !link || firstLinked.get(link.meetupId) === r.eventId; })
    .map((r) => (linkOf(events.get(r.eventId)) ? { ...r, meetup: true, meetupId: linkOf(events.get(r.eventId)).meetupId } : r)),
  ...room.filter((r) => r.date === date)];
  // 48시간 끝은 모레에 걸칠 수 있다.
  const byDate = new Map([0, 1, 2].map((n) => { const d = shiftDate(today, n); return [d, occurrencesOn(d)]; }));
  const fieldsOf = (r) => (r.eventId === null ? visibleFields(r.item, privacy, hidden, r.meetupId)
    : visibleFields(events.get(r.eventId), privacy, hidden, r.eventId));
  const days = [0, 1].map((n) => {
    const date = shiftDate(today, n);
    const segments = buildDaySegments(date, [...byDate.get(date), ...byDate.get(shiftDate(date, 1))]);
    return { date, segments: segments.map(({ meetupId, ...s }) => {
      if (s.kind !== "event") return s;
      const owner = s.eventId ? { eventId: s.eventId } : room.find((r) => r.meetupId === meetupId);
      // 구간에는 장소를 넣지 않는다(v2와 같음). meetupId는 upcoming에만 둔다(12.3 예시).
      const { place, ...fields } = owner ? fieldsOf(owner) : {};
      return { ...s, ...fields };
    }) };
  });
  const rows = [...byDate.get(today), ...byDate.get(shiftDate(today, 1)), ...byDate.get(shiftDate(today, 2))];
  // TODO(DQ-16): v2와 같은 48시간·최대 10개를 유지한다.
  const upcoming = rows.filter((r) => minuteTimestamp(r.date, r.end, tz) > +now && r.startAt < +now + 48 * HOUR)
    .sort((a, b) => a.startAt - b.startAt || compareRows(a, b)).slice(0, 10)
    .map((r) => ({ eventId: r.eventId, date: r.date, start: r.start, end: r.end, allDay: false,
      kind: r.meetupId ? "meetup" : "event", ...(r.meetupId ? { meetupId: r.meetupId } : {}), ...fieldsOf(r) }));
  return { schema: SNAPSHOT_SCHEMA, version: SNAPSHOT_VERSION,
    generatedAt: new Date(now).toISOString(), tz, validUntil: new Date(+now + 24 * HOUR).toISOString(),
    privacy, days, upcoming, counts: { todoOpen: state.todos.filter((todo) => !todo.done).length } };
}

const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const integer = (n) => Number.isInteger(n);
const dateKey = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && Number.isFinite(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const textFields = (v) => ["title", "source", "place"].every((k) => v[k] === undefined || typeof v[k] === "string");
const optionalBool = (v) => v === undefined || typeof v === "boolean";

/** v2·v3 공통 검사. 출발 필드(leaveAt·travelMin 등)와 travel/prep 구간은 오류가 아니라 무시한다(12.5 규칙 2·3).
 * 미래 버전은 알려진 필수 필드가 유효하면 읽는다. 잘못된 중첩 필드는 깨짐으로 취급한다. */
export function isSnapshot(value) {
  try {
    if (!object(value) || value.schema !== SNAPSHOT_SCHEMA || !integer(value.version) || value.version < SNAPSHOT_MIN_READ_VERSION
      || !iso(value.generatedAt) || !iso(value.validUntil) || Date.parse(value.validUntil) <= Date.parse(value.generatedAt)
      || typeof value.tz !== "string" || !["title", "short", "color"].includes(value.privacy)
      || !Array.isArray(value.days) || value.days.length < 2 || !Array.isArray(value.upcoming)
      || !object(value.counts) || !integer(value.counts.todoOpen) || value.counts.todoOpen < 0
      || !(value.meeting === undefined || value.meeting === null || object(value.meeting))) return false;
    zonedParts(Date.parse(value.generatedAt), value.tz);
    const dates = new Set();
    for (const day of value.days) {
      if (!object(day) || !dateKey(day.date) || dates.has(day.date) || !Array.isArray(day.segments)) return false;
      dates.add(day.date);
      let end = 0;
      for (const s of day.segments) {
        if (!object(s) || !["event", "travel", "prep", "free"].includes(s.kind)
          || !integer(s.from) || !integer(s.to) || s.from < end || s.from < 0 || s.to > 1440 || s.to <= s.from
          || (s.kind === "event" && typeof s.eventId !== "string" && s.meetup !== true) || !textFields(s)
          || !optionalBool(s.meetup)) return false;
        end = s.to;
      }
    }
    return value.upcoming.every((r) => object(r)
      && (typeof r.eventId === "string" || (r.eventId === null && typeof r.meetupId === "string"))
      && (r.kind === undefined || ["event", "meetup"].includes(r.kind))
      && (r.meetupId === undefined || typeof r.meetupId === "string")
      && dateKey(r.date) && typeof r.allDay === "boolean" && integer(r.start) && integer(r.end) && r.start >= 0 && r.start < 1440
      && r.end > r.start && r.end <= 1440 && textFields(r)
      && Number.isFinite(minuteTimestamp(r.date, r.start, value.tz)));
  } catch { return false; }
}

/** 12.5 규칙 2: v2의 travel/prep 구간은 그리지 않는다. 그 시간은 v3 의미(내 일정 사이 빈 시간)대로 free로 합친다.
 * TODO(PRD확인): "무시"를 빈 시간으로 읽을지(이 구현) 아예 비워 둘지는 PRD에 없다. Kotlin SnapshotReader와 같게 맞춘다. */
export function v3Segments(segments) {
  const out = [];
  for (const s of segments) {
    const kind = s.kind === "event" ? "event" : "free";
    const prev = out.at(-1);
    if (kind === "free") {
      if (prev && prev.kind === "free" && prev.to === s.from) prev.to = s.to;
      else out.push({ kind: "free", from: s.from, to: s.to });
    } else {
      const { tight, ...rest } = s;
      out.push(rest);
    }
  }
  return out;
}

function failure(status, reason) {
  return { status, reason, showClock: true, showSchedule: false, snapshot: null, next: null,
    free: null, refreshAt: null,
    message: status === "missing" ? "일정모아를 열어 일정을 불러와 주세요" : "앱을 열어 주세요" };
}

/** 출발 메시지(departure) 계산 경로는 없다(12.5 규칙 4). v2 파일도 일정만 그린다. */
export function readSnapshot(input, { now = new Date(), tz = deviceTimeZone() } = {}) {
  if (input === null || input === undefined) return failure("missing", "file-missing");
  let raw;
  try { raw = typeof input === "string" ? JSON.parse(input) : input; }
  catch { return failure("broken", "parse-failed"); }
  if (!isSnapshot(raw)) return failure("broken", "invalid-contract");
  if (raw.tz !== tz) return failure("expired", "timezone-changed");
  const currentTime = +now, validUntil = Date.parse(raw.validUntil);
  if (!Number.isFinite(currentTime) || currentTime < Date.parse(raw.generatedAt) || currentTime >= validUntil)
    return failure("expired", "outside-validity");
  const snapshot = { ...raw, days: raw.days.map((d) => ({ ...d, segments: v3Segments(d.segments) })) };
  const local = zonedParts(now, tz);
  const day = snapshot.days.find((d) => d.date === local.date);
  if (!day) return failure("expired", "day-not-covered");
  const next = selectNextAppointment(snapshot.upcoming.map((r) => ({ ...r, eventId: rowKey(r) })), now, tz, true);
  // TODO(DQ-77): 다음 무음 갱신 시각만 제공. OS 예약/무조작 갱신 지연의 합격선은 실기기 검수 대상이다.
  const refreshAt = Math.min(validUntil, Math.floor(currentTime / 60000) * 60000 + 60000);
  return { status: "normal", reason: null, showClock: true, showSchedule: true,
    snapshot, next, free: readFreeTime(day.segments, local.minute), refreshAt,
    message: day.segments.every((s) => s.kind === "free") ? "오늘 일정 없음" : null };
}
