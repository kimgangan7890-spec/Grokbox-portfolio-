import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import hand from './departure-hand.json';
import { buildDepartureFixture, writeDepartureFixture, FIXTURE_URL } from './generate.mjs';
import { deliveryDecision, reschedulePlan } from '../departurePlan.js';
import { readWidget, compileWidget } from '../departureWidget.js';
import { createSnapshot } from '../snapshot.js';

const tz = 'Asia/Seoul';
const itemOf = (plan, ref) => typeof ref === 'number' ? plan.items[ref] : ref;
const handCompiled = (version = hand.snapshot.generatedAt) => ({ schema: 'ilmoa.widget', version: 1, snapshotVersion: version, tz,
  generatedAt: hand.snapshot.generatedAt, validUntil: hand.snapshot.validUntil,
  frames: hand.compiledFrames.map((f) => ({ at: f.at, model: hand.models[f.model] })) });

// `npx vitest run src/lib/departureFixtures --mode fixtures-write` (or DEPARTURE_FIXTURES=write) rewrites the generated file.
describe.runIf(process.env.DEPARTURE_FIXTURES === 'write' || import.meta.env.MODE === 'fixtures-write')('fixture writer', () => {
  it('writes departure-parity.json', async () => { await writeDepartureFixture(); });
});

describe('손으로 확인한 공통 고정본 (웹·Kotlin 같은 파일)', () => {
  for (const c of hand.decisions) it(`발송 판단: ${c.name}`, () => {
    const plan = hand.plans[c.plan];
    expect(deliveryDecision(itemOf(plan, c.item), plan, hand.histories[c.history], c.records, Date.parse(c.now), c.permission, c.tz)).toBe(c.expected);
  });
  for (const c of hand.reschedules) it(`재예약: ${c.name}`, () => {
    const got = reschedulePlan(hand.plans[c.plan], { now: Date.parse(c.now), tz: c.tz, history: hand.histories[c.history], records: c.records });
    expect(got.map((i) => i.kind)).toEqual(c.expected);
  });
  for (const c of hand.widgetReads) it(`위젯 읽기: ${c.name}`, () => {
    const compiled = c.compiled === null ? null : handCompiled(c.compiledVersion);
    const snapshot = c.snapshot === null ? null : hand.snapshot;
    expect(readWidget(compiled, snapshot, { now: c.now, tz: c.tz ?? tz, records: c.records })).toEqual(hand.models[c.expected]);
  });
  it('앱 상태 → 스냅샷 → 위젯 판이 손 계산 단계 경계와 같다', () => {
    const state = { events: [{ id: 'e1', date: '2027-03-04', title: '자료구조', start: '15:00', end: '16:00', travelMin: 35 }],
      settings: { buffer: 20, departure: { prepFrom: 'never' }, wallpaper: { privacy: 'title', hiddenEventIds: [] } } };
    const snapshot = createSnapshot(state, { now: new Date(hand.snapshot.generatedAt), tz });
    const { occurrenceId, ...handRow } = hand.snapshot.upcoming[0];
    expect(snapshot.upcoming).toEqual([handRow]);
    const compiled = compileWidget(snapshot, { now: Date.parse(snapshot.generatedAt), tz });
    for (const f of hand.compiledFrames) {
      const frame = compiled.frames.find((x) => x.at === f.at);
      expect(frame, `frame at ${new Date(f.at).toISOString()}`).toBeDefined();
      expect(frame.model).toEqual(hand.models[f.model]);
    }
    // 단계가 바뀌는 시각에만 새 판(over/soon 안의 분 문구는 예외). 13:05 이전 1분 판이 없다.
    expect(compiled.frames.filter((f) => f.at > Date.parse('2027-03-04T00:00:00Z') && f.at < 1804133100000)).toEqual([]);
  });
});

describe('생성 고정본 (현재 웹 동작 회귀 + Kotlin 대조)', () => {
  const fixture = existsSync(FIXTURE_URL) ? JSON.parse(readFileSync(FIXTURE_URL, 'utf8')) : null;
  it('파일이 현재 생성 결과와 같다', () => {
    expect(fixture).not.toBeNull();
    expect(JSON.parse(JSON.stringify(buildDepartureFixture()))).toEqual(fixture);
  });
  it('판단·재예약·위젯 읽기가 파일의 기대값과 같다', () => {
    for (const c of fixture.decisions) {
      const plan = fixture.plans[c.plan];
      expect(deliveryDecision(plan.items[c.item], plan, fixture.histories[c.history], c.records, Date.parse(c.now), c.permission, c.tz)).toBe(c.expected);
    }
    for (const c of fixture.reschedules)
      expect(reschedulePlan(fixture.plans[c.plan], { now: Date.parse(c.now), tz: c.tz, history: fixture.histories[c.history], records: c.records }).map((i) => i.key)).toEqual(c.expectedKeys);
    for (const c of fixture.widgetReads) {
      const w = fixture.widgets[c.widget];
      expect(readWidget(w.compiled, w.snapshot, { now: c.now, tz: c.tz, records: c.records })).toEqual(c.expected);
    }
  });
  it('고정본은 여러 결과를 실제로 담는다(빈 자기검증 방지)', () => {
    expect(new Set(fixture.decisions.map((c) => c.expected))).toEqual(new Set(['allow', 'early', 'stopped', 'permission', 'duplicate', 'started'])); // budget/recalculated: hand file
    expect(new Set(fixture.widgetReads.map((c) => c.expected.stage))).toEqual(new Set(['ahead', 'ready', 'go', 'over', 'soon', 'moving', 'idle', 'none']));
  });
});
