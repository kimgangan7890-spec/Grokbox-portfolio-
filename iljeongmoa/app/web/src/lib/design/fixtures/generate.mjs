// Explicit developer operation, never run by tests/builds. Review JSON changes before accepting a new contract.
import { writeFile } from 'node:fs/promises';
import { createRenderPlan } from '../renderPlan.js';
import { sampleDesign, dotDesign, sampleSnapshot } from '../samples.js';
const cases = [];
const add = (name, overrides = {}) => {
  const input = { design: sampleDesign, snapshot: sampleSnapshot(), now: '2027-03-04T11:40:00+09:00', tz: 'Asia/Seoul', width: 1080, height: 2400, ...overrides };
  cases.push({ name, input, expected: createRenderPlan({ ...input, now: new Date(input.now) }) });
};
add('hand-1140');
add('dot-1141', { design: dotDesign, now: '2027-03-04T11:41:00+09:00', height: 1920 });
add('seconds-ignored', { now: '2027-03-04T11:40:59+09:00' });
add('missing', { snapshot: null });
add('broken', { snapshot: '{broken' });
add('bad-nested-snapshot', { snapshot: { ...sampleSnapshot(), upcoming: [{ eventId: 'bad' }] } });
add('expired', { now: '2027-03-05T00:00:00+09:00' });
add('timezone-mismatch', { tz: 'UTC' });
add('start-boundary', { now: '2027-03-04T13:00:00+09:00' });
const simultaneous = sampleSnapshot(); simultaneous.upcoming.push({ ...simultaneous.upcoming[0], eventId: 'a' });
add('simultaneous', { snapshot: simultaneous });
const tomorrow = sampleSnapshot(); tomorrow.upcoming[0].date = '2027-03-05';
add('over-24-hours', { snapshot: tomorrow });
add('no-clock', { design: { ...sampleDesign, layers: sampleDesign.layers.filter(l => l.id !== 'clock') } });
add('hidden-clock', { design: { ...sampleDesign, layers: sampleDesign.layers.map(l => l.id === 'clock' ? { ...l, visible: false } : l) } });
add('covered-clock', { design: { ...sampleDesign, layers: [...sampleDesign.layers, { id: 'cover', type: 'shape', x: 500, y: 280, w: 600, h: 200, fill: '#FFFFFF' }] } });
add('missing-hands', { design: { ...sampleDesign, layers: [{ id: 'hands', type: 'clock.analog', hourAsset: 'missing', x: 500, y: 500, w: 300, h: 300 }] } });
add('broken-design', { design: '{}' });
add('active-missing', { design: null, failureMessage: '일정모아에서 디자인을 골라 주세요' });
add('landscape', { width: 1920, height: 1080 });
const primitives = structuredClone(dotDesign);
primitives.layers[1] = { ...primitives.layers[1], rot: 10, showDate: true, showWeekday: true, style: { size: 80, format: 'a h:mm', outline: { color: '#000000', width: 3 }, shadow: { color: '#333333', x: 2, y: 3 } } };
primitives.layers.push(
  { id: 'analog', type: 'clock.analog', x: 500, y: 1810, w: 240, h: 240 },
  { id: 'rect', type: 'shape', x: 140, y: 1700, w: 90, h: 90, shape: 'roundRect', fill: '#FFD166', radius: 20, strokeWidth: 2 },
  { id: 'circle', type: 'shape', x: 800, y: 1700, w: 90, h: 60, shape: 'circle', fill: null, stroke: '#FF0000', strokeWidth: 3 },
  { id: 'line', type: 'shape', x: 800, y: 1800, w: 90, h: 60, shape: 'line', strokeWidth: 3 },
  { id: 'path', type: 'path', x: 150, y: 1850, w: 200, h: 100, rot: -20, opacity: .6, strokes: [{ color: '#FFB86B', width: 6, points: [0, 30, 60, 10, 100, 50, 180, 70] }] },
  { id: 'img', type: 'image', asset: 'a1', x: 800, y: 1900, w: 100, h: 90, flipX: true, radius: 10, crop: { x: .1, y: .2, w: .8, h: .7 } },
  { id: 'depart', type: 'bind.text', bind: 'leave.countdown', x: 500, y: 1550, w: 900, h: 90, style: { size: 32, maxLines: 2 } });
primitives.assets = [{ id: 'a1', kind: 'image', file: 'assets/a1.webp', mime: 'image/webp', w: 10, h: 10, bytes: 16, sha256: '00'.repeat(32) }];
add('all-primitives', { design: primitives, assetStates: { a1: { status: 'pass' } }, now: '2027-03-04T12:20:00+09:00' });
add('preview-missing-image', { design: primitives, preview: true });
add('departure-go', { design: primitives, now: '2027-03-04T12:30:00+09:00' });
add('departure-over', { design: primitives, now: '2027-03-04T12:35:00+09:00' });
add('departure-soon', { design: primitives, now: '2027-03-04T12:50:00+09:00' });
const colorOnly = sampleSnapshot(); colorOnly.privacy = 'color'; delete colorOnly.upcoming[0].title; delete colorOnly.upcoming[0].place;
colorOnly.days.forEach(d => d.segments.forEach(s => { delete s.title; }));
add('color-only', { snapshot: colorOnly });
add('cutout-fallback', { design: { ...sampleDesign, layers: [] }, safeInset: 180 });
add('future-and-unknown', { design: { ...sampleDesign, version: 9, minRenderer: 3, layers: [...sampleDesign.layers, { type: 'future.thing' }, { type: 'bind.text', bind: 'unknown.private' }] } });
await writeFile(new URL('./parity.json', import.meta.url), JSON.stringify({ version: 1, cases }, null, 2) + '\n');
console.log(`Wrote ${cases.length} reviewed-plan candidates.`);
