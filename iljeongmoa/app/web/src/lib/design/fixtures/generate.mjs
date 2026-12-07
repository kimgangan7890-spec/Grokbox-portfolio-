// Explicit developer operation, never run by normal tests/builds. Review JSON changes before accepting a new contract.
// `node src/lib/design/fixtures/generate.mjs` 또는 `npx vitest run src/lib/design/parity.test.js --mode fixtures-write`.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createRenderPlan } from '../renderPlan.js';
import { sampleDesign, dotDesign, sampleSnapshot, sampleSnapshotV2 } from '../samples.js';
export function buildParityFixture() {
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
const colorOnly = sampleSnapshot(); colorOnly.privacy = 'color';
colorOnly.upcoming.forEach(r => { delete r.title; delete r.place; delete r.source; });
colorOnly.days.forEach(d => d.segments.forEach(s => { delete s.title; delete s.source; }));
add('color-only', { snapshot: colorOnly });
add('cutout-fallback', { design: { ...sampleDesign, layers: [] }, safeInset: 180 });
add('future-and-unknown', { design: { ...sampleDesign, version: 9, minRenderer: 3, layers: [...sampleDesign.layers, { type: 'future.thing' }, { type: 'bind.text', bind: 'unknown.private' }] } });
// 축1 P1: 기존 사례는 그대로 두고 뒤에만 더한다(P0 기대값 불변).
const p1 = structuredClone(sampleDesign);
p1.id = 'fixture_p1';
p1.layers = [p1.layers[0], { ...p1.layers[1], pin: 'top', y: 160, group: 'G1' },
  { id: 'tl', type: 'timeline', x: 500, y: 700, w: 900, h: 60, style: { palette: { event: '#FF0000' } }, group: 'G1' },
  { id: 'tlv', type: 'timeline', orientation: 'vertical', pin: 'left', x: 40, y: 1200, w: 40, h: 600, opacity: .8 },
  { id: 'free', type: 'bind.text', bind: 'free.today', pin: 'bottom', x: 500, y: 1900, w: 900, h: 80, style: { size: 40 } },
  { id: 'freeR', type: 'bind.text', bind: 'free.today', empty: '하루가 비었어요', pin: 'right', x: 900, y: 1000, w: 180, h: 200, rot: 90, style: { size: 28, maxLines: 3 } }];
add('p1-timeline-free-pin', { design: p1 });
add('p1-timeline-free-pin-landscape', { design: p1, width: 1920, height: 1080, now: '2027-03-04T13:20:00+09:00' });
add('p1-snapshot-missing', { design: p1, snapshot: null });
const allFree = sampleSnapshot(); allFree.days[0].segments = [{ kind: 'free', from: 0, to: 1440 }]; allFree.upcoming = [];
add('p1-free-empty', { design: p1, snapshot: allFree });
const hands = structuredClone(sampleDesign);
hands.id = 'fixture_hands';
hands.assets = [{ id: 'h1', kind: 'image', file: 'assets/h1.webp', mime: 'image/webp', w: 40, h: 200, bytes: 16, sha256: '11'.repeat(32) },
  { id: 'm1', kind: 'image', file: 'assets/m1.webp', mime: 'image/webp', w: 30, h: 300, bytes: 16, sha256: '22'.repeat(32) },
  { id: 'cut', kind: 'image', file: 'assets/cut.webp', mime: 'image/webp', w: 100, h: 100, bytes: 16, sha256: '33'.repeat(32) }];
hands.layers = [...hands.layers.slice(0, 2),
  { id: 'imgHands', type: 'clock.analog', x: 500, y: 1100, w: 500, h: 500, hourAsset: 'h1', minuteAsset: 'm1', hourPivot: { x: .5, y: .8 }, style: { face: false, numbers: false } },
  { id: 'hourOnly', type: 'clock.analog', x: 250, y: 1700, w: 300, h: 300, hourAsset: 'h1' },
  { id: 'cutImg', type: 'image', asset: 'cut', x: 750, y: 1700, w: 300, h: 300, flipX: true, radius: 20, mask: [.1, .1, .9, .2, .5, .95] }];
const handStates = { h1: { status: 'pass' }, m1: { status: 'pass' }, cut: { status: 'pass' } };
add('p1-image-hands-mask', { design: hands, assetStates: handStates });
add('p1-image-hands-missing-minute', { design: hands, assetStates: { h1: { status: 'pass' }, cut: { status: 'pass' } }, now: '2027-03-04T07:05:00+09:00' });
// P0-0(SNAP-3·12.5): 샘플 스냅샷은 v3다. 위 사례의 leave.countdown 요소('depart')는 빈 문자열(그리지 않음)이 기대값이다.
// 전환 기간 v2 파일 읽기: travel 구간은 점선 없이 빈 시간으로, 출발 문구 없이 일정만 그린다(Kotlin RenderPlan과 같아야 함).
add('v2-snapshot-legacy', { design: primitives, snapshot: sampleSnapshotV2(), now: '2027-03-04T12:30:00+09:00' });
add('v2-snapshot-legacy-ring', { snapshot: sampleSnapshotV2(), now: '2027-03-04T12:40:00+09:00' });
// 내 일정에 추가하지 않은 방 약속(eventId null)이 다음 일정이면 제목 연결에 약속 제목이 나온다(12.7).
add('v3-room-meetup-next', { snapshot: sampleSnapshot(), now: '2027-03-04T15:00:00+09:00' });
return { version: 1, cases };
}
export const FIXTURE_URL = new URL('./parity.json', import.meta.url);
export async function writeParityFixture() {
  const out = buildParityFixture();
  await writeFile(FIXTURE_URL, JSON.stringify(out, null, 2) + '\n');
  return out;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = await writeParityFixture();
  console.log(`Wrote ${out.cases.length} reviewed-plan candidates.`);
}
