import { MeetingError } from './contract.js';

// Local/mock policy candidates only; not approved production retention or permission policy.
export const LIVE_POLICY = {
  // TODO(DQ-29): PRD candidate window −60/+30 minutes, maximum two hours, foreground/manual restart.
  beforeMs: 3600000, afterMs: 1800000, maxSessionMs: 7200000,
  // TODO(DQ-31): PRD candidates 90-second access, 15-second updates; stale positions disappear.
  accessMs: 90000, updateMs: 15000,
  // TODO(DQ-31·DQ-40): accuracy/clock tolerance need device experiments. Mock limits only.
  maxAccuracyM: 1000, futureToleranceMs: 5000,
};
export const SIGNALS = { departed: '출발했어요', late10: '10분 늦어요', arrived: '도착' }; // TODO(DQ-64)
export const LOCATION_LABELS = { off: '미공유', sharing: '공유 중', paused: '공유 중지', stale: '현재 위치를 확인할 수 없어요', arrived: '도착', expired: '공유 종료' };
export function shareWindow(m, now, policy = LIVE_POLICY) {
  return { from: m.startAt == null ? null : m.startAt - policy.beforeMs,
    until: m.startAt == null ? null : Math.min(m.startAt + policy.afterMs, m.endAt ?? Infinity, now + policy.maxSessionMs) };
}
export function validFix(f, now, policy = LIVE_POLICY) {
  return f && Number.isFinite(f.lat) && Math.abs(f.lat) <= 90 && Number.isFinite(f.lng) && Math.abs(f.lng) <= 180
    && Number.isFinite(f.accuracyM) && f.accuracyM >= 0 && f.accuracyM <= policy.maxAccuracyM
    && Number.isSafeInteger(f.observedAt) && f.observedAt <= now + policy.futureToleranceMs && now - f.observedAt < policy.accessMs;
}
export const liveError = (code) => { throw new MeetingError(code); };

/** Same projection for list/map and offline timer. Never extend TTL from a read. */
export function visibleParticipants(rows, now) {
  return (rows ?? []).map((r) => {
    const fresh = r.location && now < r.location.accessUntil && now < r.shareUntil;
    return { ...r, state: r.state === 'sharing' && !fresh ? (now >= r.shareUntil ? 'expired' : 'stale') : r.state,
      location: fresh ? r.location : null,
      summary: fresh && r.summary && now < r.summary.validUntil ? r.summary : null,
      signal: r.signal && now < r.signal.accessUntil ? r.signal : null };
  });
}
