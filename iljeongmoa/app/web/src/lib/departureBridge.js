import { Capacitor, registerPlugin } from '@capacitor/core';
import { createAlarmPlan, ALARM_PATH, WIDGET_PATH, emptyHistory } from './departurePlan.js';
import { compileWidget, widgetReservations } from './departureWidget.js';
import { occurrenceId } from './departureStages.js';
const native = registerPlugin('Departure');
const isAndroid = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

/** Snapshot rows carry the stable occurrenceId (DEP-2 rule 7). Returns a new snapshot; input is not mutated. */
export function withOccurrenceIds(snapshot, state, plan) {
  const events = new Map((state?.events ?? []).map((e) => [e.id, e]));
  return { ...snapshot, upcoming: snapshot.upcoming.map((row) => {
    const key = JSON.stringify([row.eventId, events.get(row.eventId)?.recur ? row.date : 'once']);
    return { ...row, occurrenceId: plan.identities[key] ?? occurrenceId(row) };
  }) };
}

/** Native exclusively owns history/records: JS never overwrites native delivery reservations. */
export function createDeparturePublisher(files, bridge = native) {
  return {
    async prepare({ state, snapshot }) {
      await bridge.suspend(); // old alarms cannot race a source/snapshot update
      const raw = await files.read(ALARM_PATH);
      let previous = null;
      if (raw) { try { previous = JSON.parse(raw); } catch { /* invalid old plan cannot emit */ } }
      // History is native-only; native preflight re-checks budget at schedule and delivery time.
      const plan = createAlarmPlan(state, snapshot, { now: Date.parse(snapshot.generatedAt), tz: snapshot.tz, previous, history: emptyHistory() });
      return { snapshot: withOccurrenceIds(snapshot, state, plan), plan };
    },
    async publish({ snapshot, prepared }) {
      const widget = compileWidget(snapshot, { now: Date.parse(snapshot.generatedAt), tz: snapshot.tz });
      const plan = { ...prepared.plan, items: [...prepared.plan.items, ...widgetReservations(widget)] };
      await files.writeAtomic(WIDGET_PATH, JSON.stringify(widget));
      await files.writeAtomic(ALARM_PATH, JSON.stringify(plan)); // commit point; native re-reads current history
      await bridge.refresh();
      return { plan, widget };
    },
  };
}

/** Web (browser) has no widget/alarms: every call resolves to null/no-op instead of throwing. */
export function createDepartureBridge(plugin = native, android = isAndroid) {
  return {
    async records() { return android() ? (await plugin.records()).records ?? [] : null; },
    async record(records) { if (android()) await plugin.record({ records }); },
    /** Display-only device state. Android: {notifications, exactAlarm}; web/failure: null (callers fall back to the Notification API). */
    async status() {
      if (!android()) return null;
      try {
        const s = await plugin.status();
        return { notifications: s?.notifications !== false, exactAlarm: s?.exactAlarm !== false };
      } catch { return null; }
    },
    async openDate() { return android() ? (await plugin.openDate()).date ?? null : null; },
  };
}
export const departureBridge = createDepartureBridge();
