// Explicit developer operation, never run by normal tests/builds:
//   `node src/lib/departureFixtures/generate.mjs`  or  `npx vitest run src/lib/departureFixtures --mode fixtures-write`
// Output = current JS behaviour (regression + Kotlin parity). Hand-checked values live in departure-hand.json.
// Review JSON diffs before accepting a contract change.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createSnapshot } from '../snapshot.js';
import { createAlarmPlan, deliveryDecision, reserveDelivery, reschedulePlan, emptyHistory } from '../departurePlan.js';
import { compileWidget, widgetReservations, readWidget } from '../departureWidget.js';
import { withOccurrenceIds } from '../departureBridge.js';

const tz = 'Asia/Seoul', MIN = 60000;
export function buildDepartureFixture() {
const out ={ plans: {}, histories: { empty: emptyHistory() }, decisions: [], reschedules: [], widgets: {}, widgetReads: [] };
const settings = (privacy = 'title') => ({ buffer: 20, departure: { prepMin: 20, prepFrom: 'home', prepGapMin: null }, wallpaper: { privacy, hiddenEventIds: [] } });

function scenario(id, state, generatedAt) {
  const now = new Date(generatedAt);
  const raw = createSnapshot(state, { now, tz });
  const base = createAlarmPlan(state, raw, { now, tz });
  const snapshot = withOccurrenceIds(raw, state, base);
  const compiled = compileWidget(snapshot, { now, tz });
  const plan = { ...base, items: [...base.items, ...widgetReservations(compiled)] };
  out.plans[id] = plan;
  out.widgets[id] = { snapshot, compiled };
  return { plan, snapshot, compiled, now: +now };
}

function decisions(id, plan) {
  plan.items.forEach((item, index) => {
    if (!['go', 'over'].includes(item.kind)) return;
    const fire = Date.parse(item.fireAt), start = Date.parse(item.startAt);
    const departed = [{ eventId: item.eventId, date: item.date, occurrenceId: item.occurrenceId, departedAt: new Date(fire - 1000).toISOString() }];
    const sent = reserveDelivery(item, plan, emptyHistory(), [], fire, true, tz).history;
    out.histories[`${id}:${index}`] = sent;
    for (const t of [fire - 1000, fire, fire + 30000, start - 1000, start])
      for (const [history, hid] of [[emptyHistory(), 'empty'], [sent, `${id}:${index}`]])
        for (const records of [[], departed])
          for (const permission of [true, false]) {
            const now = new Date(t).toISOString();
            out.decisions.push({ plan: id, item: index, history: hid, records, now, permission, tz,
              expected: deliveryDecision(item, plan, history, records, t, permission, tz) });
          }
  });
}

function reschedules(id, plan, from, to) {
  const hids = ['empty', ...Object.keys(out.histories).filter((h) => h.startsWith(`${id}:`)).slice(0, 2)];
  for (let t = from; t <= to; t += 15 * MIN) for (const hid of hids) {
    out.reschedules.push({ plan: id, history: hid, records: [], now: new Date(t).toISOString(), tz,
      expectedKeys: reschedulePlan(plan, { now: t, tz, history: out.histories[hid] }).map((i) => i.key) });
  }
}

function reads(id, from, to, step = MIN) {
  const { snapshot, compiled } = out.widgets[id];
  const r = snapshot.upcoming.find((u) => u.leaveAt !== null) ?? snapshot.upcoming[0];
  const variants = [[], ...(r ? [
    [{ eventId: r.eventId, date: r.date, occurrenceId: r.occurrenceId, departedAt: new Date(from + 60 * MIN).toISOString() }],
    [{ eventId: r.eventId, date: r.date, occurrenceId: r.occurrenceId, cancelledAt: new Date(from).toISOString() }]] : [])];
  for (let t = from; t <= to; t += step) for (const records of variants)
    out.widgetReads.push({ widget: id, now: t, tz, records, expected: readWidget(compiled, snapshot, { now: t, tz, records }) });
}

// A: PRD 5.3 example (15:00, travel 35, buffer 20, home prep 20) + same-minute second event + a no-travel event.
{
  const state = { events: [
    { id: 'e1', date: '2027-03-04', title: '자료구조', start: '15:00', end: '16:00', travelMin: 35, travelQuality: 'manual' },
    { id: 'e2', date: '2027-03-04', title: '운영체제', start: '15:00', end: '15:50', travelMin: 35, travelQuality: 'manual' },
    { id: 'e3', date: '2027-03-04', title: '동아리', start: '19:00', end: '20:00' },
    { id: 'r1', title: '수업', start: '09:00', end: '10:00', travelMin: 30, travelQuality: 'manual', recur: { dow: 5, from: '2027-03-01', until: '2027-06-30' } },
  ], settings: settings('title') };
  const { plan, now } = scenario('A', state, '2027-03-04T00:00:00.000Z');
  decisions('A', plan);
  reschedules('A', plan, now + 3 * 60 * MIN, now + 7 * 60 * MIN);
  reads('A', now + 3 * 60 * MIN, now + 6 * 60 * MIN + 10 * MIN, 3 * MIN);
  reads('A', now + 5 * 60 * MIN, now + 5 * 60 * MIN + 10 * MIN); // L±5, every minute
  reads('A', now + 23 * 60 * MIN, now + 24 * 60 * MIN + MIN, 10 * MIN);
}
// B: midnight crossing (00:30 next day, leave 23:30 previous day), privacy "short".
{
  const state = { events: [{ id: 'n1', date: '2027-03-05', title: '야간 버스', start: '00:30', end: '01:30', travelMin: 40, travelQuality: 'manual' }], settings: settings('short') };
  const { plan, now } = scenario('B', state, '2027-03-04T12:00:00.000Z');
  decisions('B', plan);
  reschedules('B', plan, now + 60 * MIN, now + 4 * 60 * MIN);
  reads('B', now + 90 * MIN, now + 3 * 60 * MIN + 45 * MIN, 3 * MIN);
}
// C: privacy "color", all-day + route quality.
{
  const state = { events: [
    { id: 'c1', date: '2027-03-04', title: '비밀 일정', start: '13:00', end: '14:00', travelMin: 15, travelQuality: 'route' },
    { id: 'c2', date: '2027-03-04', title: '종일 행사', allDay: true },
  ], settings: settings('color') };
  const { plan, now } = scenario('C', state, '2027-03-04T01:00:00.000Z');
  decisions('C', plan);
  reads('C', now + 2 * 60 * MIN, now + 4 * 60 * MIN + 5 * MIN, 5 * MIN);
}

return out;
}

export const FIXTURE_URL = new URL('./departure-parity.json', import.meta.url);
export async function writeDepartureFixture() {
  const out = buildDepartureFixture();
  await writeFile(FIXTURE_URL, JSON.stringify(out) + '\n');
  return out;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = await writeDepartureFixture();
  console.log(`decisions ${out.decisions.length}, reschedules ${out.reschedules.length}, widgetReads ${out.widgetReads.length}`);
}
