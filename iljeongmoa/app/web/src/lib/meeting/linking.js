import { meetingEvent } from './planning.js';
import { deviceTimeZone } from '../depart.js';
import { newRequestId } from '../functionsClient.js';
import { MeetingError } from './contract.js';

const matches = (l, m, uid) => l.meetingId === m && l.uid === uid;
const linksOf = (s) => (s.meetingLinks ?? []).map((l) => ({ ...l, acceptedVersion: l.acceptedVersion ?? l.acceptedMeetingVersion ?? 0 }));
/** Explicit preview confirmation only. No network, coordinates, other members, or automatic recreation. */
export function acceptMeeting(state, meeting, uid, { confirmed = false, tz = deviceTimeZone(), now = Date.now(), travel = {} } = {}) {
  if (!confirmed || meeting.status !== 'active') throw new MeetingError('INVALID_ARGUMENT');
  const links = linksOf(state), prior = links.find((l) => matches(l, meeting.meetingId, uid));
  if (prior?.unlinkedAt != null || prior?.deletedAt != null) return state;
  if (prior && meeting.version < Math.max(prior.acceptedVersion, prior.latestVersion ?? 0)) throw new MeetingError('VERSION_CONFLICT');
  const existing = state.events.find((e) => e.id === prior?.localEventId);
  // A missing linked event means the user deleted it elsewhere. Never recreate it during sync.
  if (prior && !existing) return unlinkMeeting(state, meeting.meetingId, uid, { now, deleteEvent: true });
  const id = prior?.localEventId ?? `meet-${newRequestId()}`;
  const original = meetingEvent(meeting, { id, tz, now });
  // TODO(DQ-32·DQ-47): confirm each version; originals only. All T9, notes, color and personal travel overrides survive.
  const event = { ...existing, ...original, ...(!existing ? travel : {}), meetingUid: uid, meetingInactive: false };
  const link = { ...prior, meetingId: meeting.meetingId, uid, localEventId: id, acceptedVersion: meeting.version,
    latestVersion: meeting.version, syncMode: 'confirm', syncState: 'ok', unlinkedAt: null, updatedAt: now };
  return { ...state, events: [...state.events.filter((e) => e.id !== id), event],
    meetingLinks: [...links.filter((l) => !matches(l, meeting.meetingId, uid)), link] };
}
export function observeMeeting(state, meeting, uid, now = Date.now()) {
  const prior = linksOf(state).find((l) => matches(l, meeting.meetingId, uid));
  if (!prior || prior.unlinkedAt != null || prior.deletedAt != null) return state;
  if (!state.events.some((e) => e.id === prior.localEventId)) return unlinkMeeting(state, meeting.meetingId, uid, { now, deleteEvent: true });
  if (meeting.version < Math.max(prior.acceptedVersion, prior.latestVersion ?? 0)) return state;
  const inactive = meeting.status !== 'active';
  const syncState = inactive ? 'closed' : meeting.version > prior.acceptedVersion ? 'needs-confirmation' : 'ok';
  if (prior.syncState === syncState && prior.latestVersion === meeting.version) return state;
  return { ...state, meetingLinks: linksOf(state).map((l) => matches(l, meeting.meetingId, uid)
    ? { ...l, latestVersion: meeting.version, syncState, updatedAt: now } : l),
    events: state.events.map((e) => e.id === prior.localEventId ? { ...e, version: meeting.version, meetingInactive: inactive } : e) };
}
export function stopMeetingAlarms(state, meetingId, uid, { arrived = false, now = Date.now() } = {}) {
  return { ...state, events: state.events.map((e) => e.meetingId === meetingId && e.meetingUid === uid
    ? { ...e, meetingInactive: true, ...(arrived ? { arrivedAt: now } : {}) } : e) };
}
export function unlinkMeeting(state, meetingId, uid, { deleteEvent = false, now = Date.now() } = {}) {
  const prior = linksOf(state).find((l) => matches(l, meetingId, uid));
  if (!prior) return state;
  // TODO(DQ-33·DQ-37): tombstone retention/reconciliation with old backups; no automatic pruning.
  const link = { ...prior, unlinkedAt: prior.unlinkedAt ?? now, ...(deleteEvent ? { deletedAt: now } : {}), syncState: 'unlinked', updatedAt: now };
  return { ...state, meetingLinks: linksOf(state).map((l) => matches(l, meetingId, uid) ? link : l),
    events: deleteEvent ? state.events.filter((e) => e.id !== prior.localEventId)
      : state.events.map((e) => e.id === prior.localEventId ? { ...e, meetingInactive: true } : e),
    deleted: deleteEvent ? [...(state.deleted ?? []).filter((d) => d.id !== prior.localEventId), { id: prior.localEventId, type: 'event', deletedAt: now }] : state.deleted };
}
