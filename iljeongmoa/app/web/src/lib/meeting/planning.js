import { calculateDepartures, minuteTimestamp, zonedParts } from '../depart.js';
import { manualTravelFields } from '../travel.js';
import { MeetingError } from './contract.js';
import { newRequestId } from '../functionsClient.js';

const clock = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
/** Convert UTC meeting into the SAME local event consumed by DEP/SNAP. No other member data. */
export function meetingEvent(meeting, { id, tz, travel = {}, now = Date.now() }) {
  if (meeting.startAt == null) throw new MeetingError('INVALID_ARGUMENT');
  const start = zonedParts(meeting.startAt, tz), end = meeting.endAt == null ? null : zonedParts(meeting.endAt, tz);
  return { id, title: meeting.title, date: start.date, start: clock(start.minute), end: end ? clock(end.minute) : '',
    location: meeting.destination?.name ?? '', source: 'meeting', meetingId: meeting.meetingId,
    meetingTimezone: meeting.timezone, meetingStartAt: meeting.startAt, meetingEndAt: meeting.endAt,
    version: meeting.version, acceptedVersion: meeting.version, updatedAt: now, ...travel };
}
export function calculateMeetingPlan({ meeting, events = [], settings = {}, tz = meeting.timezone,
  eventId = `meeting-${meeting.meetingId}`, travelMin, mode, quality = 'manual', now = Date.now(), remainingTravelSec = null }) {
  const travel = { ...manualTravelFields(travelMin, mode, now), travelQuality: quality };
  const event = { ...events.find((e) => e.id === eventId), ...meetingEvent(meeting, { id: eventId, tz, travel, now }) };
  // TODO(DQ-47): reuse existing chained-event/preparation semantics exactly; do not invent a meeting exception.
  const row = calculateDepartures([...events.filter((e) => e.id !== eventId), event], event.date, settings, tz).find((r) => r.eventId === eventId);
  const departAt = row?.leaveAt == null ? null : minuteTimestamp(row.date, row.leaveAt, tz);
  const plannedTravelSec = row?.travelMin == null ? null : row.travelMin * 60;
  const live = Number.isInteger(remainingTravelSec) && remainingTravelSec >= 0;
  return { event, row, meetingVersion: meeting.version, destinationVersion: meeting.destinationVersion,
    plannedTravelSec, remainingTravelSec: live ? remainingTravelSec : null, bufferSec: (row?.bufferMin ?? 20) * 60,
    departAt, prepAt: row?.prepAt == null ? null : minuteTimestamp(row.date, row.prepAt, tz),
    etaAt: live ? now + remainingTravelSec * 1000 : departAt == null ? null : departAt + plannedTravelSec * 1000,
    quality: row?.travelQuality ?? 'none', basis: live ? 'live' : 'plan', calculatedAt: now,
    validUntil: live ? now + 90000 : meeting.startAt };
}

/** Mock/server-side injectable route boundary, shared by clients to share budget. No straight-line fallback. */
export function createRouteAdapter({ provider, now = Date.now, intervalMs = 30000, maxCalls = 20 } = {}) {
  // TODO(DQ-3·DQ-40·DQ-41): production server quota/provider/cache rights; mock budget only.
  const requests = new Map(), budgets = new Map();
  return { async route(input) {
    const { requestId, ...body } = input;
    if (!requestId) throw new MeetingError('INVALID_ARGUMENT');
    const key = JSON.stringify([body.meetingId, body.uid, requestId]);
    const fingerprint = JSON.stringify(body);
    if (requests.has(key)) {
      const prior = requests.get(key);
      if (prior.fingerprint !== fingerprint) throw new MeetingError('INVALID_ARGUMENT');
      return prior.promise;
    }
    const budgetKey = JSON.stringify([body.meetingId, body.uid]);
    const b = budgets.get(budgetKey) ?? { calls: 0, next: 0, failures: 0 };
    if (b.calls >= maxCalls || now() < b.next) throw new MeetingError('RATE_LIMITED');
    if (!provider || !['car', 'transit', 'walk'].includes(body.mode)) throw new MeetingError('ROUTE_UNAVAILABLE');
    b.calls++; b.next = now() + intervalMs; budgets.set(budgetKey, b);
    const promise = Promise.resolve().then(() => provider.route(body)).then((r) => {
      if (r.mode !== body.mode || !Number.isInteger(r.travelSec) || r.travelSec < 0 || r.travelSec > 36000) throw new MeetingError('ROUTE_UNAVAILABLE');
      b.failures = 0; return { travelSec: r.travelSec, mode: r.mode, provider: r.provider ?? 'mock', quality: 'route' };
    }).catch(() => { b.failures++; b.next = now() + intervalMs * 2 ** Math.min(b.failures, 5); throw new MeetingError('ROUTE_UNAVAILABLE'); });
    requests.set(key, { fingerprint, promise });
    return promise;
  } };
}
export function createMockRouteProvider({ travelSec = 2100, modes = ['walk', 'car', 'transit'], fail = false } = {}) {
  return { async route({ mode }) { if (fail || !modes.includes(mode)) throw new Error('MOCK_ROUTE_UNAVAILABLE'); return { mode, travelSec, provider: 'mock' }; } };
}
export async function requestMeetingRoute({ adapter, client, meeting, uid, origin, originVersion, mode, currentOriginVersion = () => originVersion, requestId = newRequestId() }) {
  const current = await client.getMeeting(meeting.meetingId);
  if (current.meeting.status !== 'active' || current.meeting.version !== meeting.version) throw new MeetingError('VERSION_CONFLICT');
  if (!origin || !Number.isFinite(origin.lat) || !Number.isFinite(origin.lng) || !Number.isFinite(meeting.destination?.lat) || !Number.isFinite(meeting.destination?.lng)) throw new MeetingError('ROUTE_UNAVAILABLE');
  const result = await adapter.route({ requestId, uid, meetingId: meeting.meetingId, origin: { lat: origin.lat, lng: origin.lng },
    originVersion, destination: { lat: meeting.destination.lat, lng: meeting.destination.lng }, destinationVersion: meeting.destinationVersion,
    meetingVersion: meeting.version, mode });
  const latest = await client.getMeeting(meeting.meetingId);
  if (latest.meeting.status !== 'active' || latest.meeting.version !== meeting.version || currentOriginVersion() !== originVersion) throw new MeetingError('VERSION_CONFLICT');
  return { ...result, requestId, originVersion, destinationVersion: meeting.destinationVersion, meetingVersion: meeting.version };
}
// TODO(DQ-50·DQ-60): failed/unsupported routes show E4 + manual input; approx never becomes a confirmed ETA or sound alarm.
