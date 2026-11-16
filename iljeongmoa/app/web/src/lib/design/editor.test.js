import { describe, expect, it } from 'vitest';
import { createEditorState, editorReducer, blankDesign, hitTest, lightCheck, fixesFor, EDIT_LIMITS, fitPath, snapRotation } from './editor.js';
import { readDesign, serializeDesign } from './document.js';
import { createRenderPlan } from './renderPlan.js';
import { sampleDesign } from './samples.js';

const run = (state, ...actions) => actions.reduce(editorReducer, state);
const fresh = () => createEditorState(blankDesign('d_test', '테스트', new Date('2027-01-01T00:00:00Z')));
const ids = s => s.design.layers.map(l => l.id);
const layer = (s, id) => s.design.layers.find(l => l.id === id);

describe('WP-2 편집 조작', () => {
  it('추가 3개 + 이동 1회 → 실행 취소 4번이면 빈 캔버스, 다시 실행 4번이면 옮긴 뒤 상태(수용 기준)', () => {
    let s = run(fresh(), { type: 'add', kind: 'clock.digital' }, { type: 'add', kind: 'text' }, { type: 'add', kind: 'shape' });
    const target = s.design.layers[1].id;
    s = run(s, { type: 'move', id: target, x: 321, y: 1234, snap: false });
    const moved = s.design;
    expect(layer(s, target)).toMatchObject({ x: 321, y: 1234 });
    s = run(s, { type: 'undo' }, { type: 'undo' }, { type: 'undo' }, { type: 'undo' });
    expect(s.design.layers).toEqual([]);
    s = run(s, { type: 'redo' }, { type: 'redo' }, { type: 'redo' }, { type: 'redo' });
    expect(s.design).toEqual(moved);
  });
  it('기본 위치는 가운데·폭 60%이고 배경은 맨 뒤 하나만', () => {
    const s = run(fresh(), { type: 'add', kind: 'text' }, { type: 'add', kind: 'bg' }, { type: 'add', kind: 'bg' });
    expect(s.design.layers[1]).toMatchObject({ type: 'text', x: 500, y: 1000, w: 600 });
    expect(s.design.layers[0].type).toBe('bg');
    expect(s.notice).toBe('bg');
  });
  it('크기: 모서리 손잡이는 비율 유지, 시계는 숫자 입력도 비율 유지(C8)', () => {
    let s = run(fresh(), { type: 'add', kind: 'clock.digital' }, { type: 'add', kind: 'shape' });
    const [clock, shape] = ids(s);
    s = run(s, { type: 'scale', id: shape, factor: 0.5 });
    expect(layer(s, shape)).toMatchObject({ w: 300, h: 200 });
    s = run(s, { type: 'resize', id: shape, w: 100 });
    expect(layer(s, shape)).toMatchObject({ w: 100, h: 200 });
    s = run(s, { type: 'resize', id: clock, w: 300 });
    expect(layer(s, clock)).toMatchObject({ w: 300, h: 100 });
    expect(layer(s, clock).style.size).toBe(80);
  });
  it('회전: 15도 자석, 끄면 그대로', () => {
    let s = run(fresh(), { type: 'add', kind: 'shape' });
    const id = ids(s)[0];
    s = run(s, { type: 'rotate', id, rot: 47 });
    expect(layer(s, id).rot).toBe(45);
    s = run(s, { type: 'rotate', id, rot: 47, snap: false });
    expect(layer(s, id).rot).toBe(47);
    expect(snapRotation(370)).toBe(10);
    expect(snapRotation(-46)).toBe(-45);
  });
  it('순서: 앞으로·뒤로·맨 앞·맨 뒤, 각 1단계', () => {
    let s = run(fresh(), { type: 'add', kind: 'shape' }, { type: 'add', kind: 'text' }, { type: 'add', kind: 'clock.digital' });
    const [a, b, c] = ids(s);
    s = run(s, { type: 'order', id: a, to: 'front' });
    expect(ids(s)).toEqual([b, c, a]);
    s = run(s, { type: 'order', id: a, to: 'backward' });
    expect(ids(s)).toEqual([b, a, c]);
    s = run(s, { type: 'order', id: c, to: 'back' });
    expect(ids(s)).toEqual([c, b, a]);
    s = run(s, { type: 'undo' }, { type: 'undo' }, { type: 'undo' });
    expect(ids(s)).toEqual([a, b, c]);
  });
  it('끌기 중간 값은 기록하지 않고 손을 뗀 값만 1단계(규칙 4)', () => {
    let s = run(fresh(), { type: 'add', kind: 'shape' });
    const id = ids(s)[0];
    s = run(s, { type: 'begin' }, ...Array.from({ length: 10 }, (_, i) => ({ type: 'move', id, x: 500 + i * 7, y: 1000, snap: false })), { type: 'end' });
    expect(s.past).toHaveLength(2);
    s = run(s, { type: 'undo' });
    expect(layer(s, id).x).toBe(500);
  });
  it('기록은 50단계까지, 넘치면 오래된 것부터 버린다', () => {
    let s = run(fresh(), { type: 'add', kind: 'shape' });
    const id = ids(s)[0];
    for (let i = 0; i < 70; i++) s = run(s, { type: 'move', id, x: 100 + i * 13, y: 1000, snap: false });
    expect(s.past).toHaveLength(EDIT_LIMITS.history);
  });
  it('잠긴 배경은 탭으로 선택되지 않고 글자만 선택된다(수용 기준)', () => {
    let s = run(fresh(), { type: 'add', kind: 'bg' }, { type: 'add', kind: 'text' });
    const [bg, text] = ids(s);
    s = run(s, { type: 'toggle', id: bg, key: 'locked' });
    expect(hitTest(s.design, 50, 50)).toBeNull();
    expect(hitTest(s.design, 500, 1000)).toBe(text);
    s = run(s, { type: 'select', id: bg });
    expect(s.selection).toEqual([]);
    s = run(s, { type: 'select', id: bg, fromLayers: true });
    expect(s.selection).toEqual([bg]);
  });
  it('회전한 요소는 회전 상자로 맞힌다', () => {
    let s = run(fresh(), { type: 'add', kind: 'shape' });
    const id = ids(s)[0];
    s = run(s, { type: 'resize', id, w: 600, h: 40 }, { type: 'rotate', id, rot: 90 });
    expect(hitTest(s.design, 500, 1250)).toBe(id);
    expect(hitTest(s.design, 750, 1000)).toBeNull();
  });
  it('여러 개 이동·복제·삭제와 쓰지 않는 자산 정리', () => {
    let s = run(fresh(), { type: 'add', kind: 'shape' }, { type: 'add', kind: 'text' });
    const [a, b] = ids(s);
    s = run(s, { type: 'select', ids: [a, b] }, { type: 'moveBy', dx: 10, dy: -20 });
    expect(s.design.layers.map(l => [l.x, l.y])).toEqual([[510, 980], [510, 980]]);
    s = run(s, { type: 'duplicate', id: a });
    expect(s.design.layers).toHaveLength(3);
    s = run(s, { type: 'addAsset', asset: { id: 'a1', w: 100, h: 50, bytes: 64, sha256: 'a'.repeat(64) } });
    expect(s.design.assets).toHaveLength(1);
    s = run(s, { type: 'remove' });
    expect(s.design.assets).toHaveLength(0);
  });
  it('한도: 레이어 60, 이미지 12, 글자 200자', () => {
    let s = fresh();
    for (let i = 0; i < 61; i++) s = run(s, { type: 'add', kind: 'shape' });
    expect(s.design.layers).toHaveLength(60); expect(s.notice).toBe('layers');
    s = fresh();
    for (let i = 1; i <= 13; i++) s = run(s, { type: 'addAsset', as: 'bg', asset: { id: `a${i}`, w: 10, h: 10, bytes: 64, sha256: 'b'.repeat(64) } });
    expect(s.design.assets).toHaveLength(12); expect(s.notice).toBe('images');
    s = run(fresh(), { type: 'add', kind: 'text' });
    s = run(s, { type: 'set', id: ids(s)[0], props: { text: '가'.repeat(201) } });
    expect(s.notice).toBe('text');
    s = run(s, { type: 'set', id: ids(s)[0], props: { style: { color: 'red' } } });
    expect(s.notice).toBe('invalid');
  });
  it('직접 그리기: 선 1개가 1단계, 레이어 경계는 실제 선 범위, 지우개, 점 한도', () => {
    let s = run(fresh(), { type: 'stroke', points: [100, 100, 200, 150, 300, 120], color: '#FFD166', width: 10 });
    const p = s.design.layers[0];
    expect(p).toMatchObject({ type: 'path', x: 200, y: 125, w: 210, h: 60 });
    s = run(s, { type: 'stroke', points: [400, 400], width: 10 }); // 점 찍기
    expect(s.design.layers).toHaveLength(1);
    expect(s.design.layers[0].strokes).toHaveLength(2);
    // 렌더 계획에서 절대 좌표가 보존된다.
    const plan = createRenderPlan({ design: s.design, width: 1000, height: 2000, now: new Date('2027-03-04T02:00:00Z'), tz: 'Asia/Seoul' });
    const poly = plan.commands.find(c => c.id === s.design.layers[0].id);
    expect(poly.x + poly.items[0].points[0]).toBeCloseTo(100); expect(poly.y + poly.items[0].points[1]).toBeCloseTo(100);
    s = run(s, { type: 'erase', x: 400, y: 400 });
    expect(s.design.layers[0].strokes).toHaveLength(1);
    s = run(s, { type: 'undo' }, { type: 'undo' });
    expect(s.design.layers[0].strokes).toHaveLength(1);
    const big = Array.from({ length: 2 * EDIT_LIMITS.points }, (_, i) => i % 2 ? 500 : i / 2 % 1000);
    expect(run(fresh(), { type: 'stroke', points: big.concat([1, 1]) }).notice).toBe('points');
  });
  it('형광펜은 따로 반투명 레이어, 그리기 모드를 끝내면 새 레이어', () => {
    let s = run(fresh(), { type: 'stroke', points: [10, 10, 50, 50] }, { type: 'stroke', points: [10, 10, 50, 50], highlighter: true });
    expect(s.design.layers.map(l => l.opacity)).toEqual([1, 0.4]);
    s = run(s, { type: 'endDrawing' }, { type: 'stroke', points: [10, 10, 50, 50] });
    expect(s.design.layers).toHaveLength(3);
  });
  it('fitPath는 회전한 레이어를 건드리지 않는다', () => {
    const l = { type: 'path', x: 500, y: 1000, w: 1000, h: 2000, rot: 30, strokes: [{ width: 2, points: [0, 0, 1, 1] }] };
    expect(fitPath(l)).toBe(l);
  });
  it('콜라주: 이미지 여러 장 + 배경 이미지, 권리 표시 변경', () => {
    let s = fresh();
    for (const id of ['a1', 'a2', 'a3']) s = run(s, { type: 'addAsset', asset: { id, w: 400, h: 200, bytes: 64, sha256: 'c'.repeat(64) } });
    s = run(s, { type: 'addAsset', as: 'bg', asset: { id: 'a4', w: 100, h: 200, bytes: 64, sha256: 'd'.repeat(64), claim: 'self' } });
    expect(s.design.layers.filter(l => l.type === 'image').map(l => [l.w, l.h])).toEqual([[600, 300], [600, 300], [600, 300]]);
    expect(s.design.layers[0]).toMatchObject({ type: 'bg', fill: { kind: 'image', asset: 'a4' } });
    expect(s.design.assets.map(a => a.rights.claim)).toEqual(['unknown', 'unknown', 'unknown', 'self']);
    s = run(s, { type: 'setAssetRights', asset: 'a1', claim: 'licensed' });
    expect(s.design.assets[0].rights.claim).toBe('licensed');
    expect(readDesign(s.design).status).toBe('ok');
  });
  it('편집 전용 상태는 직렬화되지 않는다', () => {
    let s = run(fresh(), { type: 'add', kind: 'clock.digital' }, { type: 'select', id: 'L1' });
    const text = serializeDesign({ ...s.design, selection: s.selection, history: s.past, zoom: 2 });
    for (const k of ['selection', 'history', 'zoom', 'past', 'pending']) expect(text).not.toContain(`"${k}"`);
  });
  it('미래 버전 디자인은 읽기 전용(낮은 버전으로 덮어쓰지 않음)', () => {
    const s = createEditorState({ ...structuredClone(sampleDesign), version: 9 });
    expect(s.readOnly).toBe('UPDATE_RENDERER');
    expect(run(s, { type: 'add', kind: 'text' }).design.layers).toHaveLength(sampleDesign.layers.length);
  });
});

describe('WP-4 편집 중 검사와 해결 버튼', () => {
  it('시계 없음 → 시계 추가 버튼, 누르면 통과', () => {
    let s = run(fresh(), { type: 'add', kind: 'text', options: { text: '09:00' } });
    const check = lightCheck(s.design);
    expect(check.failed).toEqual(['C1']);
    const [fix] = fixesFor(check);
    expect(fix.label).toBe('시계 추가');
    s = run(s, fix.action);
    expect(lightCheck(s.design).ok).toBe(true);
  });
  it.each([
    ['C2', { visible: false }], ['C3', { opacity: 0.4 }],
  ])('%s 해결 버튼', (code, props) => {
    let s = run(fresh(), { type: 'add', kind: 'clock.digital' });
    s = run(s, { type: 'set', id: 'L1', props });
    const check = lightCheck(s.design);
    expect(check.failed).toContain(code);
    s = fixesFor(check).reduce((st, f) => editorReducer(st, f.action), s);
    expect(lightCheck(s.design).ok).toBe(true);
  });
  it('C4 화면 밖 → 시계로 이동, C6 가림 → 맨 앞으로', () => {
    let s = run(fresh(), { type: 'add', kind: 'clock.digital' });
    s = run(s, { type: 'move', id: 'L1', x: 1300, y: 500, snap: false });
    expect(fixesFor(lightCheck(s.design)).map(f => f.code)).toEqual(['C4']);
    s = run(s, fixesFor(lightCheck(s.design))[0].action);
    expect(lightCheck(s.design).ok).toBe(true);
    s = run(s, { type: 'add', kind: 'shape' });
    s = run(s, { type: 'move', id: 'L2', x: 500, y: 500, snap: false });
    expect(lightCheck(s.design).failed).toContain('C6');
    s = run(s, fixesFor(lightCheck(s.design)).find(f => f.code === 'C6').action);
    expect(lightCheck(s.design).ok).toBe(true);
  });
  it('작은 시계 C5 → 크게', () => {
    let s = run(fresh(), { type: 'add', kind: 'clock.digital' });
    s = run(s, { type: 'scale', id: 'L1', factor: 0.25 });
    expect(lightCheck(s.design).failed).toContain('C5');
    s = run(s, ...Array(3).fill(fixesFor(lightCheck(s.design))[0].action));
    expect(lightCheck(s.design).ok).toBe(true);
  });
  it('손그림을 시계 근처에 그려도 실제 선 범위만 가림으로 본다', () => {
    let s = run(fresh(), { type: 'add', kind: 'clock.digital' }, { type: 'stroke', points: [50, 1800, 950, 1900] });
    expect(lightCheck(s.design).ok).toBe(true);
  });
});
