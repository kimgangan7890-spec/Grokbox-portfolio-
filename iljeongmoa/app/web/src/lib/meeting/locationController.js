import { newRequestId } from '../functionsClient.js';
import { MeetingError } from './contract.js';

/** A foreground-only adapter. TODO(DQ-29·DQ-36): device permission/background/service and legal review. */
export function createDeviceLocationSource(adapter) {
  return { watch: (onFix, onError) => {
    if (!adapter?.watch) throw new MeetingError('LOCATION_DENIED');
    return adapter.watch(onFix, onError);
  }, openSettings: () => adapter?.openSettings?.() };
}
export function createMockLocationSource() {
  let listener = null, errorListener = null, collected = 0;
  return { watch(onFix, onError) { listener = onFix; errorListener = onError; return () => { listener = null; errorListener = null; }; },
    emit(fix) { if (listener) { collected++; return listener(fix); } },
    fail(code = 'LOCATION_UNAVAILABLE') { return errorListener?.(new MeetingError(code)); },
    get active() { return !!listener; }, get collected() { return collected; } };
}

/** R0 only. No coordinate queue. Stop invalidates callbacks synchronously, before any await. */
export function createLocationController({ client, source, now = Date.now, onChange = () => {},
  setTimer = setTimeout, clearTimer = clearTimeout }) {
  let generation = 0, session = null, stopWatch = null, timer = null, sequence = 0, sending = false;
  let state = { state: 'off', error: null, pendingStops: 0 }, pending = new Map();
  const emit = (patch) => { state = { ...state, ...patch, pendingStops: pending.size }; onChange({ ...state }); };
  const halt = () => { generation++; stopWatch?.(); stopWatch = null; clearTimer(timer); timer = null; };
  async function flushStops() {
    for (const [id, body] of pending) {
      try { await client.stopSharing(body); pending.delete(id); }
      catch (e) { if (['NOT_MEMBER', 'MEETING_CLOSED'].includes(e.code)) pending.delete(id); else emit({ error: e.code }); }
    }
    emit({});
  }
  function queueStop(s) { if (s) pending.set(s.sessionId, { meetingId: s.meetingId, sessionId: s.sessionId }); }
  async function stop(reason = 'paused') {
    halt(); queueStop(session); session = null;
    emit({ state: reason, session: null });
    await flushStops();
  }
  async function start(input) {
    if (input.consent !== true) throw new MeetingError('CONSENT_REQUIRED');
    await stop('off');
    if (pending.size) throw new MeetingError('NETWORK');
    const g = ++generation;
    emit({ state: 'starting', error: null });
    let result;
    try { result = await client.startSharing({ ...input, requestId: input.requestId ?? newRequestId() }); }
    catch (e) { if (g === generation) emit({ state: 'off', error: e.code }); throw e; }
    if (g !== generation) { queueStop(result.session); await flushStops(); return; }
    session = result.session; sequence = 0;
    emit({ state: 'sharing', session });
    const onError = async (e) => { if (g !== generation) return; await stop(e.code === 'LOCATION_DENIED' ? 'off' : 'stale'); emit({ error: e.code ?? 'LOCATION_UNAVAILABLE' }); };
    try {
      stopWatch = source.watch(async (fix) => {
        if (g !== generation || !session || sending) return;
        if (now() >= session.shareUntil) { await stop('expired'); return; }
        sending = true;
        try { await client.uploadLocation({ ...fix, meetingId: session.meetingId, sessionId: session.sessionId, sequence: ++sequence }); }
        catch (e) { if (g === generation) {
          if (e.code === 'RATE_LIMITED') emit({ error: e.code });
          else await onError(e); // no offline sensor collection, retries, or old-fix replay
        } } finally { sending = false; }
      }, onError);
      timer = setTimer(() => { void stop('expired'); }, Math.max(0, session.shareUntil - now()));
    } catch (e) { await onError(e); }
  }
  return { start, stop, retryStop: flushStops, permissionRevoked: () => stop('off'),
    dispose: () => stop('off'), get state() { return { ...state, pendingStops: pending.size }; } };
}
