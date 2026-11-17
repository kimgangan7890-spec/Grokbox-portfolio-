import { MeetingError, checkRequestId } from './contract.js';
import { LIVE_POLICY, SIGNALS, shareWindow, validFix, visibleParticipants } from './liveContract.js';

export const LIVE_METHODS = ['startSharing', 'stopSharing', 'uploadLocation', 'getLocation', 'getParticipants',
  'publishSummary', 'setArrival', 'closeMeeting', 'requestDeletion', 'deletionStatus', 'sendSignal'];
const fail = (c = 'INVALID_ARGUMENT') => { throw new MeetingError(c); };

/** All handlers run inside mockServer's transaction. Coordinates never enter request receipts. */
export function installLiveServer({ db, requireMember, activeMembers, memberKey, newId, closeInvites, now, policy = {} }) {
  const P = { ...LIVE_POLICY, ...policy };
  for (const name of ['shareSessions', 'liveLocations', 'arrivalSummaries', 'statusSignals', 'statusReceipts', 'deletionJobs']) db[name] = new Map();
  const key = memberKey;
  function revoke(mid, uid, state = 'paused') {
    const k = key(mid, uid), s = db.shareSessions.get(k);
    if (s) { s.state = state; s.revokedAt = now(); }
    db.liveLocations.delete(k); db.arrivalSummaries.delete(k);
  }
  function close(m, status, t) {
    m.status = status; m.updatedAt = t; m.version++; m.endedAt = t;
    closeInvites(m.meetingId, t);
    for (const p of activeMembers(m.meetingId)) revoke(m.meetingId, p.uid, 'expired');
    for (const [k, s] of db.statusSignals) if (s.meetingId === m.meetingId) db.statusSignals.delete(k);
  }
  function sweep(t) {
    for (const m of db.meetings.values()) if (m.status === 'active' && m.endAt !== null && t >= m.endAt) close(m, 'ended', t);
    // TTL cleanup is deliberately separate: reads must deny even with expired documents present.
  }
  function active(uid, mid) {
    const r = requireMember(uid, mid, { write: true });
    if (r.m.status !== 'active') fail('MEETING_CLOSED');
    return r;
  }
  function session(mid, uid, t) {
    const s = db.shareSessions.get(key(mid, uid));
    const m = db.meetings.get(mid);
    if (!s || s.state !== 'sharing' || s.revokedAt !== null || t >= s.shareUntil
      || t >= shareWindow(m, t, P).until) fail('SHARING_EXPIRED');
    return s;
  }
  function readLocation(uid, mid, target, t) {
    active(uid, mid);
    if (db.members.get(key(mid, target))?.status !== 'active') fail('NOT_MEMBER');
    const s = session(mid, target, t);
    // Membership incarnation prevents leave/rejoin from restoring an old recipient grant.
    if (uid !== target && (!s.recipientUids.includes(uid) || s.recipientJoinedAt[uid] !== db.members.get(key(mid, uid))?.joinedAt)) fail('PERMISSION_DENIED');
    const loc = db.liveLocations.get(key(mid, target));
    if (!loc || loc.sessionId !== s.sessionId || t >= loc.accessUntil || t >= s.shareUntil) fail('LOCATION_UNAVAILABLE');
    return { location: { ...loc }, shareUntil: s.shareUntil };
  }
  const handlers = {
    startSharing(uid, d, t) {
      const { m } = active(uid, d.meetingId);
      checkRequestId(d.requestId);
      if (d.consent !== true || d.consentVersion !== 1 || !['precise', 'approximate'].includes(d.precision)) fail('CONSENT_REQUIRED');
      if (d.audienceVersion !== m.audienceVersion) fail('VERSION_CONFLICT');
      const allowed = activeMembers(d.meetingId).filter((p) => p.uid !== uid);
      if (!Array.isArray(d.recipientUids) || d.recipientUids.some((u) => !allowed.some((p) => p.uid === u))) fail();
      const w = shareWindow(m, t, P);
      if (t < w.from || t >= w.until || !Number.isSafeInteger(d.shareUntil) || d.shareUntil > w.until || d.shareUntil <= t) fail('SHARING_EXPIRED');
      const k = key(d.meetingId, uid), prior = db.shareSessions.get(k);
      if (prior?.requestId === d.requestId) {
        session(d.meetingId, uid, t);
        if (prior.audienceVersion !== d.audienceVersion || prior.precision !== d.precision || prior.shareUntil !== d.shareUntil
          || JSON.stringify(prior.recipientUids) !== JSON.stringify([...new Set(d.recipientUids)])) fail();
        return { session: prior };
      }
      revoke(d.meetingId, uid);
      const s = { meetingId: d.meetingId, uid, sessionId: newId('s'), requestId: d.requestId, state: 'sharing', startedAt: t,
        shareUntil: d.shareUntil, revokedAt: null, consentVersion: 1, audienceVersion: m.audienceVersion,
        precision: d.precision, recipientUids: [...new Set(d.recipientUids)],
        recipientJoinedAt: Object.fromEntries(allowed.filter((p) => d.recipientUids.includes(p.uid)).map((p) => [p.uid, p.joinedAt])), sequence: 0 };
      db.shareSessions.set(k, s);
      return { session: s };
    },
    stopSharing(uid, d) {
      requireMember(uid, d.meetingId);
      const s = db.shareSessions.get(key(d.meetingId, uid));
      // A delayed stop from another device must not revoke a newer explicit start.
      if (s?.sessionId === d.sessionId) revoke(d.meetingId, uid);
      return { stopped: true };
    },
    uploadLocation(uid, d, t) {
      active(uid, d.meetingId);
      const s = session(d.meetingId, uid, t), k = key(d.meetingId, uid), old = db.liveLocations.get(k);
      if (d.sessionId !== s.sessionId) fail('SHARING_EXPIRED');
      if (!validFix(d, t, P)) fail('LOCATION_UNAVAILABLE');
      if (!Number.isSafeInteger(d.sequence) || d.sequence <= s.sequence || (old && d.observedAt < old.observedAt)) fail('VERSION_CONFLICT');
      if (old && t - old.receivedAt < P.updateMs) fail('RATE_LIMITED');
      // TODO(DQ-28): mock approximate precision quantizes BEFORE storage; never retains the precise input.
      const approximate = s.precision === 'approximate';
      const loc = { meetingId: d.meetingId, uid, sessionId: s.sessionId, sequence: d.sequence,
        lat: approximate ? Math.round(d.lat * 100) / 100 : d.lat, lng: approximate ? Math.round(d.lng * 100) / 100 : d.lng,
        accuracyM: approximate ? Math.max(1000, d.accuracyM) : d.accuracyM, observedAt: d.observedAt,
        receivedAt: t, accessUntil: Math.min(t + P.accessMs, d.observedAt + P.accessMs, s.shareUntil) };
      s.sequence = d.sequence; db.liveLocations.set(k, loc);
      return { accepted: true, accessUntil: loc.accessUntil };
    },
    getLocation(uid, d, t) { return readLocation(uid, d.meetingId, d.targetUid, t); },
    getParticipants(uid, d, t) {
      const { m } = requireMember(uid, d.meetingId);
      const rows = activeMembers(d.meetingId).map((p) => {
        const s = db.shareSessions.get(key(d.meetingId, p.uid));
        // R3: 수신자로 지정되지 않은 사람에게는 타인의 공유 사실(state·shareUntil)도 보이지 않는다. 도착 표시는 별개다.
        const granted = p.uid === uid || (Boolean(s) && s.recipientUids.includes(uid)
          && s.recipientJoinedAt[uid] === db.members.get(key(d.meetingId, uid))?.joinedAt);
        let location = null, shareUntil = granted ? s?.shareUntil ?? 0 : 0;
        try { ({ location, shareUntil } = readLocation(uid, d.meetingId, p.uid, t)); } catch { /* disclose no unauthorized coordinates */ }
        const raw = db.arrivalSummaries.get(key(d.meetingId, p.uid));
        const sig = db.statusSignals.get(key(d.meetingId, p.uid));
        const signal = m.status === 'active' && sig?.recipientUids.includes(uid) && sig.audienceVersion === m.audienceVersion ? sig : null;
        return { uid: p.uid, nickname: p.nickname, arrivalState: p.arrivalState ?? 'none', arrivedAt: p.arrivedAt ?? null,
          state: m.status !== 'active' ? 'expired' : p.arrivalState === 'arrived' ? 'arrived' : granted ? s?.state ?? 'off' : 'off',
          shareUntil, location, summary: location && raw?.meetingVersion === m.version && raw.sessionId === s.sessionId ? raw : null, signal };
      });
      return { participants: visibleParticipants(rows, t), serverAt: t, meetingVersion: m.version };
    },
    publishSummary(uid, d, t) {
      const { m } = active(uid, d.meetingId), s = session(d.meetingId, uid, t);
      readLocation(uid, d.meetingId, uid, t);
      if (d.sessionId !== s.sessionId || d.meetingVersion !== m.version) fail('VERSION_CONFLICT');
      if (!['manual', 'route'].includes(d.quality) || !Number.isSafeInteger(d.etaAt) || d.etaAt < t
        || !Number.isSafeInteger(d.calculatedAt) || d.calculatedAt > t || t - d.calculatedAt >= P.accessMs
        || !Number.isSafeInteger(d.validUntil) || d.validUntil <= t) fail();
      const k = key(d.meetingId, uid), prior = db.arrivalSummaries.get(k);
      if (prior && d.calculatedAt <= prior.calculatedAt) fail('VERSION_CONFLICT');
      db.arrivalSummaries.set(k, { meetingId: d.meetingId, uid, sessionId: s.sessionId, meetingVersion: m.version,
        etaAt: d.etaAt, quality: d.quality, calculatedAt: d.calculatedAt, validUntil: Math.min(d.validUntil, t + P.accessMs, s.shareUntil) });
      return { accepted: true };
    },
    setArrival(uid, d, t) {
      const { me } = active(uid, d.meetingId);
      if (typeof d.arrived !== 'boolean') fail();
      revoke(d.meetingId, uid, d.arrived ? 'arrived' : 'off');
      me.arrivedAt = d.arrived ? me.arrivedAt ?? t : null;
      me.arrivalState = d.arrived ? 'arrived' : 'none'; me.arrivalSource = 'self';
      return { arrivalState: me.arrivalState, arrivedAt: me.arrivedAt };
    },
    closeMeeting(uid, d, t) {
      const { m, me } = requireMember(uid, d.meetingId);
      if (me.role !== 'owner') fail('PERMISSION_DENIED');
      if (!['ended', 'cancelled'].includes(d.status)) fail();
      if (['draft', 'active'].includes(m.status)) close(m, d.status, t);
      return { status: m.status };
    },
    requestDeletion(uid, d, t) {
      const m = db.meetings.get(d.meetingId);
      if (!m || m.ownerUid !== uid) fail('NOT_MEMBER');
      if (['draft', 'active'].includes(m.status)) fail('INVALID_ARGUMENT');
      if (!db.deletionJobs.has(d.meetingId)) {
        m.status = 'deletionPending';
        db.deletionJobs.set(d.meetingId, { meetingId: d.meetingId, ownerUid: uid, jobId: newId('del'), state: 'pending', attempts: 0, requestedAt: t });
      }
      return { job: db.deletionJobs.get(d.meetingId) };
    },
    deletionStatus(uid, d) {
      const j = db.deletionJobs.get(d.meetingId);
      if (!j || j.ownerUid !== uid) fail('NOT_MEMBER');
      return { job: j };
    },
    sendSignal(uid, d, t) {
      const { m } = active(uid, d.meetingId);
      checkRequestId(d.clientRequestId);
      if (Object.keys(d).some((k) => !['meetingId', 'signal', 'clientRequestId', 'expectedStatusVersion', 'audienceVersion'].includes(k)) || !Object.hasOwn(SIGNALS, d.signal)) fail();
      // TODO(DQ-70): no approved default. Only injected MOCK policy may select recipients; no ETA/arrival/location side effects.
      if (typeof policy.signalRecipients !== 'function') fail('POLICY_PENDING');
      if (d.audienceVersion !== m.audienceVersion) fail('VERSION_CONFLICT');
      const rk = `${d.meetingId}/${uid}/${d.clientRequestId}`, receipt = db.statusReceipts.get(rk);
      if (receipt) {
        if (receipt.signal !== d.signal || receipt.expectedStatusVersion !== d.expectedStatusVersion) fail();
        return { signal: receipt.result };
      }
      const k = key(d.meetingId, uid), old = db.statusSignals.get(k);
      if (d.expectedStatusVersion !== (old?.statusVersion ?? 0)) fail('VERSION_CONFLICT');
      const recipientUids = [...new Set(policy.signalRecipients(activeMembers(d.meetingId), uid))];
      if (recipientUids.some((u) => !activeMembers(d.meetingId).some((p) => p.uid === u))) fail();
      // TODO(DQ-65·DQ-37): mock requires explicit TTL. No production retention default is invented.
      if (!(policy.signalTtlMs > 0)) fail('POLICY_PENDING');
      const signal = { meetingId: d.meetingId, senderUid: uid, signal: d.signal, clientRequestId: d.clientRequestId,
        statusVersion: (old?.statusVersion ?? 0) + 1, recipientUids, audienceVersion: m.audienceVersion,
        acceptedAt: t, accessUntil: Math.min(t + policy.signalTtlMs, m.endAt ?? Infinity) };
      db.statusSignals.set(k, signal); db.statusReceipts.set(rk, { meetingId: d.meetingId, signal: d.signal, expectedStatusVersion: d.expectedStatusVersion, result: signal });
      return { signal };
    },
  };
  function removeRecipient(mid, uid) {
    revoke(mid, uid);
    for (const s of db.shareSessions.values()) if (s.meetingId === mid) s.recipientUids = s.recipientUids.filter((u) => u !== uid);
    db.statusSignals.delete(key(mid, uid));
  }
  function runDeletion(mid, { failAfter = Infinity } = {}) {
    const j = db.deletionJobs.get(mid);
    if (!j) fail();
    if (j.state === 'complete') return { ...j };
    j.attempts++; let count = 0;
    try {
      // TODO(DQ-36·DQ-37·DQ-42): real backups/logs and legally reviewed R5 records need separate deletion/report adapters.
      for (const name of ['shareSessions', 'liveLocations', 'arrivalSummaries', 'statusSignals', 'statusReceipts', 'members', 'invites', 'receipts']) {
        for (const [k, row] of db[name]) if (row.meetingId === mid) {
          if (count++ >= failAfter) throw new Error('MOCK_DELETE_INTERRUPTED');
          db[name].delete(k);
        }
      }
      const m = db.meetings.get(mid);
      // Keep only a non-sensitive tombstone to reject resurrection and report completion.
      db.meetings.set(mid, { meetingId: mid, ownerUid: m.ownerUid, status: 'deleted', deletedAt: now() });
      j.state = 'complete';
    } catch { j.state = 'pending'; j.alert = '삭제 재시도 필요'; }
    return { ...j };
  }
  return { handlers, sweep, revoke, close, removeRecipient, runDeletion };
}
