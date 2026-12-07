import { calculateDepartures, minuteTimestamp, shiftDate, zonedParts } from './depart.js';
import { occurrenceId } from './departureStages.js';
import { normalizeState } from './store.js';

export const ALARM_PATH = 'departure/alarmplan.json';
export const HISTORY_PATH = 'departure/history.json';
export const RECORDS_PATH = 'departure/records.json';
export const WIDGET_PATH = 'departure/widget.json';
export const emptyHistory = () => ({ schema: 'ilmoa.delivery', version: 1, occurrences: {} });
export const emptyRecords = () => ({ schema: 'ilmoa.departures', version: 1, records: [] });
const iso = (n) => new Date(n).toISOString();
const sound = (kind) => kind === 'go' || kind === 'over';
export const alarmKey = (eventId, id, kind, version) => JSON.stringify([eventId, id, kind, version]);
export const stopped = (records, id) => records.some((r) => r.occurrenceId === id && (r.departedAt || r.arrivedAt || r.cancelledAt));

/** No pruning: restoring/recalculating a plan must never restore a spent budget. */
export function recordOccurrence(records, row, now, action = 'departed') {
  if (!['departed', 'arrived', 'cancelled'].includes(action)) throw new Error('INVALID_ACTION');
  const id = occurrenceId(row), field = `${action}At`;
  const existing = records.find((r) => r.occurrenceId === id);
  if (existing?.[field]) return records;
  const next = { ...existing, eventId: row.eventId, date: row.date, occurrenceId: id, [field]: iso(+now) };
  // TODO(DQ-54, DQ-56): departure is local state only, never consent or location sharing.
  return [...records.filter((r) => r.occurrenceId !== id), next];
}

/** App-side seven-day calculation. Renderers never receive the source events. */
export function createAlarmPlan(rawState, snapshot, { now, tz, previous = null, history = emptyHistory(), records = [] }) {
  const state = normalizeState(rawState), today = zonedParts(now, tz).date;
  const horizon = +now + 7 * 86400000;
  const identities = { ...previous?.identities }, revisions = { ...previous?.revisions };
  const items = [], occurrences = [];
  const shell = { schema: 'ilmoa.alarmplan', version: 1, tz, generatedAt: iso(+now), validUntil: iso(horizon) };
  const events = new Map(state.events.map((e) => [e.id, e]));
  const hidden = new Set(state.settings.wallpaper.hiddenEventIds ?? []);
  for (let day = 0; day <= 7; day++) {
    for (const row of calculateDepartures(state.events, shiftDate(today, day), state.settings, tz)) {
      const event = events.get(row.eventId);
      if (event.meetingInactive || event.deleted || event.cancelled || event.status === 'cancelled' || event.arrivedAt) continue;
      const identityKey = JSON.stringify([row.eventId, event.recur ? row.date : 'once']);
      const id = event.occurrenceId ?? identities[identityKey] ?? occurrenceId(row);
      identities[identityKey] = id;
      const startAt = minuteTimestamp(row.date, row.start, tz);
      if (startAt < +now || startAt > horizon || row.allDay || row.leaveAt === null) continue;
      // TODO(DQ-45): common privacy proposal; no address/place or source event is serialized.
      const title = snapshot.privacy === 'color' || hidden.has(row.eventId) ? undefined
        : snapshot.privacy === 'short' ? event.title?.match(/[\p{L}\p{N}]/u)?.[0] ?? '' : event.title ?? '';
      const accepted = !event.meetingId || (event.acceptedVersion != null && event.acceptedVersion === event.version);
      // Calculation version = sound-relevant times only. Title/privacy/setting toggles must not look like a
      // recalculation, because a changed calcVersion holds the remaining budget (DQ-75 below).
      const fingerprint = JSON.stringify([tz, row.date, row.start, row.leaveAt, row.travelQuality, event.acceptedVersion ?? null]);
      const old = revisions[id];
      const calcVersion = old?.fingerprint === fingerprint ? old.calcVersion : (old?.calcVersion ?? 0) + 1;
      revisions[id] = { fingerprint, calcVersion };
      const base = { eventId: row.eventId, date: row.date, occurrenceId: id, calcVersion,
        startAt: iso(startAt), accepted, ...(title === undefined ? {} : { title }) };
      occurrences.push(base);
      if (stopped(records, id)) continue;
      const leave = minuteTimestamp(row.date, row.leaveAt, tz);
      const add = (kind, fireAt) => {
        if (!Number.isFinite(fireAt) || fireAt < +now || fireAt > horizon || (sound(kind) && fireAt >= startAt)) return;
        const item = { ...base, key: alarmKey(row.eventId, id, kind, calcVersion), kind, fireAt: iso(fireAt) };
        if (!sound(kind) || deliveryDecision(item, { ...shell, occurrences: [base], items: [item] }, history, records, +now, true, tz, true) === 'allow') items.push(item);
      };
      if (row.travelQuality !== 'approx') { // TODO(DQ-50): approximate travel is display-only.
        if (state.settings.departure.notifyGo !== false) add('go', leave);
        // TODO(DQ-51): PRD proposal defaults on; no subscription policy is invented.
        if (state.settings.departure.notifyOver !== false) add('over', leave + 300000);
      }
      // DEP-4 hooks only (silent; persistent notification UI is not built). ongoingStart=L−60, ongoingEnd=T.
      // TODO(DQ-52): PRD proposal is default off; STO default currently true, so this follows the stored value.
      if (state.settings.departure.persistent !== false) add('ongoingStart', leave - 3600000);
      add('ongoingEnd', startAt);
    }
  }
  return { schema: 'ilmoa.alarmplan', version: 1, generatedAt: iso(+now), validUntil: iso(horizon), tz,
    snapshotVersion: snapshot.generatedAt, identities, revisions, occurrences, items: items.sort((a, b) => Date.parse(a.fireAt) - Date.parse(b.fireAt) || a.key.localeCompare(b.key)) };
}

/** Shared preflight, also ported to Kotlin. Reservation must be persisted before notify(). */
export function deliveryDecision(item, plan, history, records, now, permission, tz, generating = false) {
  if (!sound(item?.kind)) return 'silent';
  if (!plan || plan.schema !== 'ilmoa.alarmplan' || plan.version !== 1 || plan.tz !== tz
    || now < Date.parse(plan.generatedAt) || now >= Date.parse(plan.validUntil)) return 'invalid-plan';
  const current = plan.items.find((i) => i.key === item.key);
  const row = plan.occurrences.find((o) => o.occurrenceId === item.occurrenceId && o.eventId === item.eventId);
  if (!current || !row || row.calcVersion !== item.calcVersion || current.fireAt !== item.fireAt) return 'obsolete';
  if (!row.accepted) return 'unconfirmed';
  if (!Number.isFinite(Date.parse(item.startAt)) || now >= Date.parse(item.startAt) || Date.parse(item.fireAt) >= Date.parse(item.startAt)) return 'started';
  if (!generating && now < Date.parse(item.fireAt)) return 'early';
  if (stopped(records, item.occurrenceId)) return 'stopped';
  if (!permission) return 'permission';
  if (!history || history.schema !== 'ilmoa.delivery' || history.version !== 1 || !history.occurrences) return 'history-invalid';
  const h = history.occurrences[item.occurrenceId];
  if (h) {
    if (!Number.isInteger(h.sentCount) || h.sentCount < 0 || !Array.isArray(h.sentKinds)) return 'history-invalid';
    if (h.sentCount >= 2) return 'budget';
    if (h.sentKinds.includes(item.kind)) return 'duplicate';
    // TODO(DQ-75): no approved post-delivery recalculation policy; hold remaining budget, never reset.
    if (h.sentCount > 0 && h.calcVersion !== item.calcVersion) return 'recalculated';
  }
  return 'allow';
}

export function reserveDelivery(item, plan, history, records, now, permission, tz) {
  const decision = deliveryDecision(item, plan, history, records, now, permission, tz);
  if (decision !== 'allow') return { decision, history };
  const old = history.occurrences[item.occurrenceId];
  return { decision, history: { ...history, occurrences: { ...history.occurrences,
    [item.occurrenceId]: { occurrenceId: item.occurrenceId, calcVersion: item.calcVersion,
      sentCount: (old?.sentCount ?? 0) + 1, sentKinds: [...(old?.sentKinds ?? []), item.kind],
      sentAt: [...(old?.sentAt ?? []), iso(now)], deliveryState: 'unknown' } } } };
}

export function reschedulePlan(plan, { now, tz, history = emptyHistory(), records = [] }) {
  // TODO(결정필요): native cannot recalculate local wall times from source events; timezone change holds sounds until app foreground.
  if (!plan || plan.tz !== tz || +now < Date.parse(plan.generatedAt) || +now >= Date.parse(plan.validUntil)) return [];
  return plan.items.filter((i) => Date.parse(i.fireAt) >= +now && (!sound(i.kind)
    || deliveryDecision(i, plan, history, records, +now, true, tz, true) === 'allow'));
}
