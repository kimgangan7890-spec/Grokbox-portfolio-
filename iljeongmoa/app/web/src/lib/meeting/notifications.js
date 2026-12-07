import { observeMeeting, stopMeetingAlarms } from './linking.js';

/** TODO(DQ-38·DQ-49): FCM connection hook only. Never accepts coordinates or emits departure sounds. */
export function createMeetingRefreshHandler({ client, getState, commit, uid, display = () => {} }) {
  const shown = new Set();
  return async (payload) => {
    if (!payload || Object.keys(payload).some((k) => !['meetingId', 'eventType', 'version'].includes(k))
      || typeof payload.meetingId !== 'string' || !['changed', 'closed'].includes(payload.eventType)
      || !Number.isSafeInteger(payload.version)) return false;
    let meeting;
    try { ({ meeting } = await client.getMeeting(payload.meetingId)); }
    catch (e) {
      if (['NOT_MEMBER', 'MEETING_CLOSED'].includes(e.code)) commit((s) => stopMeetingAlarms(s, payload.meetingId, uid));
      return false;
    }
    if (payload.version > meeting.version) return false;
    commit((s) => observeMeeting(s, meeting, uid)); // never accepts new originals on push
    if (!getState().meetingLinks?.some((l) => l.meetingId === meeting.meetingId && l.uid === uid && l.unlinkedAt == null)) return false;
    const eventType = meeting.status === 'active' ? 'changed' : 'closed';
    const key = JSON.stringify([uid, meeting.meetingId, eventType, meeting.version]);
    if (shown.has(key)) return false;
    shown.add(key); display('모임 정보가 변경됐어요'); return true;
  };
}
