// 축1 P1: WP-3 P1 요소(timeline·free.today·이미지 바늘·오려 내기·묶음)와 WP-5 pin. 형식 호환과 그리기 계획을 검사한다.
import { describe, expect, it } from 'vitest';
import fixture from './fixtures/parity.json';
import { readDesign, serializeDesign, designFeatures, DESIGN_VERSION } from './document.js';
import { createRenderPlan, freeToday, HAND_PIVOT } from './renderPlan.js';
import { checkClock } from './clockCheck.js';
import { bounds, viewport } from './geometry.js';
import { sampleDesign, sampleSnapshot } from './samples.js';
import { blankDesign, createEditorState, editorReducer, pickDragGesture } from './editor.js';

const caseOf = name => fixture.cases.find(c => c.name === name);
const r6 = v => Math.round(v * 1e6) / 1e6; // 계획 수치는 소수 6자리(DESIGN_RENDER_SPEC)
const layerOf = (plan, id) => plan.commands.find(c => c.id === id);
const texts = layer => layer.items.filter(i => i.op === 'text').map(i => i.text);
const base = (layers, extra = {}) => ({ ...structuredClone(sampleDesign), layers: [structuredClone(sampleDesign.layers[1]), ...layers], ...extra });
const plan = (design, extra = {}) => createRenderPlan({ design, snapshot: sampleSnapshot(), now: new Date('2027-03-04T11:40:00+09:00'), tz: 'Asia/Seoul', width: 1080, height: 2400, ...extra });

describe('WP-5 형식 호환 (버전 규칙 4: 옛 형식도 읽고, 저장은 현재 형식)', () => {
  it('옛 형식(version 1) 디자인을 읽으면 경고 없이 열리고, 저장하면 현재 형식으로 쓴다 · P0 그리기만 쓰면 minRenderer 1', () => {
    expect(sampleDesign.version).toBe(1);
    const r = readDesign(sampleDesign);
    expect(r.status).toBe('ok'); expect(r.warnings).toEqual([]);
    expect(r.design.version).toBe(DESIGN_VERSION);
    const json = JSON.parse(serializeDesign(sampleDesign));
    expect(json.version).toBe(DESIGN_VERSION); expect(DESIGN_VERSION).toBe(2); expect(json.minRenderer).toBe(1);
    expect(r.design.layers).toEqual(readDesign(json).design.layers); // 다시 읽어도 내용이 같다
  });
  it('P0 고정본(축1 P0 사례)의 기대 계획이 그대로다', () => {
    // 고정본 앞 26건은 P0에서 검토된 것. 뒤에만 더했는지와 내용이 같은지를 parity.test.js가 본다.
    expect(fixture.cases.slice(0, 26).every(c => !c.name.startsWith('p1-'))).toBe(true);
    expect(fixture.cases.filter(c => c.name.startsWith('p1-')).length).toBeGreaterThanOrEqual(6);
  });
  it.each([
    ['timeline', { id: 't', type: 'timeline' }, 2, 2],
    ['free.today', { id: 't', type: 'bind.text', bind: 'free.today' }, 2, 2],
    ['pin', { id: 't', type: 'text', text: 'a', pin: 'top' }, 2, 2],
    ['mask', { id: 't', type: 'image', asset: 'a1', mask: [0, 0, 1, 0, 0, 1] }, 2, 2],
    ['group(그리기 무관)', { id: 't', type: 'text', text: 'a', group: 'G1' }, 2, 1],
  ])('P1 기능 %s → version %i · minRenderer %i', (_, layer, version, minRenderer) => {
    const d = base([layer]);
    if (layer.asset) d.assets = [{ id: 'a1', kind: 'image', file: 'assets/a1.webp', mime: 'image/webp', w: 10, h: 10, bytes: 16, sha256: '00'.repeat(32) }];
    const r = readDesign(d);
    expect(r.status).toBe('ok');
    expect([r.design.version, r.design.minRenderer]).toEqual([version, minRenderer]);
    expect(r.warnings).toEqual([]); // 이 앱(렌더러 2)은 경고 없이 연다
    expect(JSON.parse(serializeDesign(d)).version).toBe(version);
  });
  it('P1 그리기 기능을 지우면 minRenderer는 1로 돌아가고 형식은 현재 형식 그대로다', () => {
    expect(designFeatures([{ type: 'text' }])).toEqual({ version: DESIGN_VERSION, minRenderer: 1 });
  });
  it('잘못된 group 값이 있어도 디자인은 열리고, 그 요소만 묶음이 없다', () => {
    const r = readDesign(base([{ id: 'a', type: 'text', text: 'a', group: 'G1' }, { id: 'b', type: 'text', text: 'b', group: 'G1' },
      { id: 'c', type: 'text', text: 'c', group: { id: 'G1' } }, { id: 'e', type: 'text', text: 'e', group: '../x' }, { id: 'f', type: 'text', text: 'f', group: 7 }]));
    expect(r.status).toBe('ok');
    expect(Object.fromEntries(r.design.layers.slice(1).map(l => [l.id, l.group]))).toEqual({ a: 'G1', b: 'G1', c: undefined, e: undefined, f: undefined });
    expect(r.design.layers.slice(1).filter(l => 'group' in l).map(l => l.id)).toEqual(['a', 'b']);
  });
  it('모르는 pin 값은 버리고, 잘못된 mask·중심점은 문서 실패(알려진 구조의 잘못된 값)', () => {
    expect(readDesign(base([{ id: 't', type: 'text', pin: 'middle' }])).design.layers[1].pin).toBeUndefined();
    expect(readDesign(base([{ id: 'bg', type: 'bg', pin: 'top' }])).design.layers[1].pin).toBeUndefined();
    for (const bad of [{ mask: [0, 0, 1] }, { mask: [0, 0, 1, 1, 2, 0] }, { mask: 'x' }, { mask: Array(1002).fill(0) }])
      expect(readDesign(base([{ id: 'i', type: 'image', asset: 'a', ...bad }])).status).toBe('broken');
    expect(readDesign(base([{ id: 'c', type: 'clock.analog', hourPivot: { x: 2 } }])).status).toBe('broken');
  });
  it('timeline·free.today는 일정 값 없이 연결 이름만 저장한다(S1)', () => {
    const d = base([{ id: 't', type: 'timeline', segments: [{ title: '병원' }] }, { id: 'f', type: 'bind.text', bind: 'free.today', value: '3시간' }]);
    const json = serializeDesign(d);
    expect(json).not.toContain('병원'); expect(json).not.toContain('3시간');
    expect(JSON.parse(json).layers[1]).toMatchObject({ type: 'timeline', bind: 'segments', orientation: 'horizontal' });
  });
  it('옛 렌더러(형식 1)에서 온 디자인을 읽어도 P0 그리기 결과가 같다', () => {
    const p = plan(sampleDesign), q = plan(JSON.parse(serializeDesign(sampleDesign)));
    expect(q).toEqual(p);
  });
});

describe('WP-3 free.today (DEP-1 규칙 8: 지금~자정 free 합)', () => {
  // v3 샘플(travel 구간 없음): free 0–780, 840–1440
  it('11:40 → free 0–780 중 80분 + 840–1440 600분 = 11시간 20분', () => {
    expect(freeToday(sampleSnapshot().days[0].segments, 700)).toBe(680);
    expect(texts(layerOf(caseOf('p1-timeline-free-pin').expected, 'free'))).toEqual(['자정까지 빈 시간 11시간 20분']);
  });
  it('오늘 일정이 없으면 "오늘은 비었어요"(사용자가 고친 문구 우선)', () => {
    const p = caseOf('p1-free-empty').expected;
    expect(texts(layerOf(p, 'free'))).toEqual(['오늘은 비었어요']);
    expect(texts(layerOf(p, 'freeR'))).toEqual(['하루가 비었어요']);
  });
  it('스냅샷이 없으면 SNAP-3 안내로 대체', () => {
    expect(texts(layerOf(caseOf('p1-snapshot-missing').expected, 'free'))).toEqual(['일정모아를 열어 일정을 불러와 주세요']);
  });
  it('"색만" 단계 스냅샷에서도 시각·구간만 쓰므로 제목이 없다', () => {
    const s = sampleSnapshot(); s.privacy = 'color'; delete s.upcoming[0].title; delete s.upcoming[0].place; s.days[0].segments.forEach(x => delete x.title);
    expect(JSON.stringify(plan(base([{ id: 'f', type: 'bind.text', bind: 'free.today' }, { id: 't', type: 'timeline' }]), { snapshot: s }))).not.toContain('샘플 약속');
  });
});

describe('WP-3 timeline (곧은 막대형 하루)', () => {
  const p = caseOf('p1-timeline-free-pin').expected;
  it('가로: 0시 왼쪽 → 24시 오른쪽. 지난 부분은 past 색, 지금 표시 선', () => {
    const l = layerOf(p, 'tl');
    expect(l.dynamic).toBe(true);
    expect(l.items[0]).toMatchObject({ op: 'rect', x: -450, w: 900, fill: '#28323C' });
    const past = l.items.find(i => i.fill === '#55606B');
    expect(past).toMatchObject({ x: -450, w: 700 / 1440 * 900 });
    expect(l.items.find(i => i.fill === '#FF0000')).toBeDefined(); // palette.event 꾸밈
    expect(l.items.at(-1)).toMatchObject({ op: 'line', x1: -450 + 700 / 1440 * 900, y1: -30, y2: 30 });
  });
  it('세로: 위→아래', () => {
    const l = layerOf(p, 'tlv');
    expect(l.items.at(-1)).toMatchObject({ op: 'line', x1: -20, x2: 20, y1: r6(-300 + 700 / 1440 * 600) });
  });
  it('스냅샷이 없으면 빈 막대 + 지금 선만', () => {
    expect(layerOf(caseOf('p1-snapshot-missing').expected, 'tl').items.map(i => i.op)).toEqual(['rect', 'line']);
  });
});

describe('WP-5 pin (실제 화면 가장자리 기준)', () => {
  it('1080×2400: 위·아래·왼쪽·오른쪽', () => {
    const p = caseOf('p1-timeline-free-pin').expected; // scale 1.08, offsetY 120
    expect(layerOf(p, 'clock').y).toBeCloseTo(160 * 1.08);
    expect(layerOf(p, 'free').y).toBeCloseTo(2400 - 100 * 1.08);
    expect(layerOf(p, 'tlv').x).toBeCloseTo(40 * 1.08);
    expect(layerOf(p, 'freeR').x).toBeCloseTo(1080 - 100 * 1.08);
    expect(layerOf(p, 'tl').y).toBeCloseTo(120 + 700 * 1.08); // 붙이지 않은 요소는 기준 틀 그대로
  });
  it('가로 화면: 왼쪽에 붙인 요소는 contain 여백 밖 화면 가장자리에 놓인다', () => {
    const p = caseOf('p1-timeline-free-pin-landscape').expected; // scale .54, offsetX 690
    expect(layerOf(p, 'tlv').x).toBeCloseTo(40 * .54);
    expect(layerOf(p, 'tl').x).toBeCloseTo(690 + 500 * .54);
  });
  it('시계 검사도 붙인 위치로 한다(C4)', () => {
    const v = viewport(1080, 2400), clock = { ...readDesign(base([])).design.layers[0], pin: 'bottom', y: 2100 };
    expect(bounds(clock, v).y + bounds(clock, v).h / 2).toBeCloseTo(2400 + 100 * 1.08);
    expect(checkClock({ ...base([]), layers: [{ ...base([]).layers[0], pin: 'bottom', y: 2100 }] }, { width: 1080, height: 2400 }).failed).toContain('C4');
    expect(checkClock({ ...base([]), layers: [{ ...base([]).layers[0], pin: 'top', y: 200 }] }, { width: 1080, height: 2400 }).ok).toBe(true);
  });
});

describe('WP-3 이미지 바늘 (clock.analog + 내 이미지)', () => {
  const p = caseOf('p1-image-hands-mask').expected;
  it('확인된 바늘 이미지를 중심점 기준으로 돌려 그린다(11:40 → 시침 350°, 분침 240°)', () => {
    const [hour, minute] = layerOf(p, 'imgHands').items.filter(i => i.op === 'image');
    const r = 250, hh = r * .52 / .8, mh = r * .78 / HAND_PIVOT.y;
    expect(hour).toMatchObject({ asset: 'h1', rot: 350, h: r6(hh), w: r6(hh * 40 / 200), x: r6(-.5 * hh * 40 / 200), y: r6(-.8 * hh) });
    expect(minute).toMatchObject({ asset: 'm1', rot: 240, h: r6(mh), y: r6(-HAND_PIVOT.y * mh) });
  });
  it('한 바늘만 이미지면 나머지는 기본 선 바늘', () => {
    const items = layerOf(p, 'hourOnly').items;
    expect(items.filter(i => i.op === 'image')).toHaveLength(1);
    expect(items.at(-1).op).toBe('line');
  });
  it('바늘 이미지를 확인하지 못하면 그 시계를 그리지 않고 안전 시계가 남는다', () => {
    const q = caseOf('p1-image-hands-missing-minute').expected;
    expect(layerOf(q, 'imgHands')).toBeUndefined();
    expect(layerOf(q, 'hourOnly')).toBeDefined();
  });
  it('V29 전에는 이미지 바늘만으로 시계 검사를 통과하지 않는다(다른 시계가 있으면 통과)', () => {
    expect(p.clockCheck).toMatchObject({ ok: true, clockId: 'clock' });
    const d = structuredClone(caseOf('p1-image-hands-mask').input.design); d.layers = d.layers.filter(l => l.id !== 'clock');
    const states = caseOf('p1-image-hands-mask').input.assetStates;
    expect(checkClock(d, { width: 1080, height: 2400 }, { assetStates: Object.fromEntries(Object.entries(states).map(([k, v]) => [k, { ...v, visible: true }])) }))
      .toMatchObject({ ok: false, status: 'unavailable', failed: ['HAND_READABILITY'] });
    const r = createRenderPlan({ design: d, now: new Date('2027-03-04T11:40:00+09:00'), tz: 'Asia/Seoul', width: 1080, height: 2400, assetStates: states });
    expect(r.commands.at(-1).id).toBe('$safeClock');
  });
});

describe('편집기(WP-2) P1 조작', () => {
  const asset = { id: 'a1', w: 100, h: 100, bytes: 16, sha256: '00'.repeat(32), claim: 'self' };
  const start = () => {
    let s = createEditorState(blankDesign('d_p1'));
    for (const kind of ['clock.digital', 'text', 'shape']) s = editorReducer(s, { type: 'add', kind });
    return s;
  };
  it('하루 막대 추가(가로 기본·세로 전환), free.today 연결', () => {
    let s = editorReducer(start(), { type: 'add', kind: 'timeline' });
    const t = s.design.layers.at(-1);
    expect(t).toMatchObject({ type: 'timeline', orientation: 'horizontal', w: 600, h: 60 });
    s = editorReducer(s, { type: 'set', id: t.id, props: { orientation: 'vertical' } });
    expect(s.design.layers.at(-1).orientation).toBe('vertical');
    s = editorReducer(s, { type: 'add', kind: 'bind.text', options: { bind: 'free.today' } });
    expect(s.design.layers.at(-1)).toMatchObject({ bind: 'free.today', empty: '오늘은 비었어요' });
  });
  it('묶기: 한 요소를 누르면 묶음 전체가 선택, 두 번 탭은 그 요소만, 풀기·되돌리기', () => {
    let s = start(); const [, t, sh] = s.design.layers;
    s = editorReducer(s, { type: 'select', ids: [t.id, sh.id] });
    s = editorReducer(s, { type: 'group' });
    expect(s.design.layers.filter(l => l.group === 'G1').map(l => l.id)).toEqual([t.id, sh.id]);
    s = editorReducer(s, { type: 'select', id: t.id });
    expect(s.selection.sort()).toEqual([t.id, sh.id].sort());
    expect(editorReducer(s, { type: 'select', id: t.id, inGroup: true }).selection).toEqual([t.id]);
    const moved = editorReducer(s, { type: 'moveBy', dx: 10, dy: 0 });
    expect(moved.design.layers.find(l => l.id === sh.id).x).toBe(sh.x + 10);
    const dup = editorReducer(s, { type: 'duplicate', id: t.id });
    expect(dup.design.layers.find(l => l.id === dup.selection[0]).group).toBeUndefined();
    s = editorReducer(s, { type: 'ungroup' });
    expect(s.design.layers.some(l => l.group)).toBe(false);
    s = editorReducer(s, { type: 'undo' });
    expect(s.design.layers.filter(l => l.group).length).toBe(2);
    expect(editorReducer(start(), { type: 'group', ids: ['L1'] }).notice).toBe('group');
  });
  describe('묶음 끌기 제스처 (pickDragGesture)', () => {
    // DesignEditor의 pointer down과 같은 순서: 누른 요소를 select한 뒤 그 선택 결과로 제스처를 고른다.
    const press = (s, hit) => {
      const selection = s.selection.includes(hit) ? s.selection : editorReducer(s, { type: 'select', id: hit }).selection;
      const next = selection === s.selection ? s : editorReducer(s, { type: 'select', id: hit });
      return { next, gesture: pickDragGesture(selection, hit, s.design.layers.find(l => l.id === hit), 5, 6) };
    };
    const grouped = () => {
      let s = start(); const [, t, sh] = s.design.layers;
      s = editorReducer(editorReducer(s, { type: 'select', ids: [t.id, sh.id] }), { type: 'group' });
      return { s: editorReducer(s, { type: 'select', ids: [] }), t, sh };
    };
    it('선택 안 된 묶음 요소를 처음 끌면 묶음 전체가 같이 움직인다', () => {
      const { s, t, sh } = grouped();
      const { next, gesture } = press(s, t.id);
      expect(gesture).toEqual({ kind: 'moveMany', x: 5, y: 6 });
      const moved = editorReducer(next, { type: 'moveBy', dx: 10, dy: 0 });
      for (const o of [t, sh]) expect(moved.design.layers.find(l => l.id === o.id).x).toBe(o.x + 10);
    });
    it('두 번 탭으로 고른 묶음 안 요소는 혼자 움직인다', () => {
      const { s, t, sh } = grouped();
      const one = editorReducer(s, { type: 'select', id: t.id, inGroup: true });
      const { next, gesture } = press(one, t.id);
      expect(gesture).toMatchObject({ kind: 'move', id: t.id, lx: t.x, ly: t.y });
      expect(next.selection).toEqual([t.id]);
      expect(editorReducer(next, { type: 'moveBy', dx: 10, dy: 0 }).design.layers.find(l => l.id === sh.id).x).toBe(sh.x);
    });
    it('묶음 없는 요소는 기존대로 move', () => {
      const s = start(), t = s.design.layers[1];
      expect(press(s, t.id).gesture).toEqual({ kind: 'move', id: t.id, sx: 5, sy: 6, lx: t.x, ly: t.y });
    });
  });
  it('묶음은 그리기 결과를 바꾸지 않는다', () => {
    let s = start(); const ids = s.design.layers.slice(1).map(l => l.id);
    const before = plan(s.design);
    s = editorReducer(editorReducer(s, { type: 'select', ids }), { type: 'group' });
    expect(plan(s.design)).toEqual(before);
  });
  it('화면 가장자리에 붙이기: 배경·모르는 값은 거절, 안 붙임으로 되돌리기', () => {
    let s = start(); const t = s.design.layers[1];
    s = editorReducer(s, { type: 'set', id: t.id, props: { pin: 'bottom' } });
    expect(s.design.layers[1].pin).toBe('bottom');
    expect(editorReducer(s, { type: 'set', id: t.id, props: { pin: 'middle' } }).notice).toBe('invalid');
    s = editorReducer(s, { type: 'set', id: t.id, props: { pin: undefined } });
    expect(s.design.layers[1].pin).toBeUndefined();
    let b = editorReducer(s, { type: 'add', kind: 'bg' });
    expect(editorReducer(b, { type: 'set', id: b.design.layers[0].id, props: { pin: 'top' } }).notice).toBe('invalid');
  });
  it('따라 그려 오려 내기: 상자 안 0..1 다각형 1단계, 너무 작으면 안내, 지우기', () => {
    let s = editorReducer(start(), { type: 'addAsset', asset });
    const img = s.design.layers.at(-1);
    const left = img.x - img.w / 2, top = img.y - img.h / 2;
    s = editorReducer(s, { type: 'cut', id: img.id, points: [left, top, left + img.w, top, left + img.w / 2, top + img.h] });
    expect(s.design.layers.at(-1).mask).toEqual([0, 0, 1, 0, 0.5, 1]);
    expect(editorReducer(s, { type: 'cut', id: img.id, points: [left, top, left + 1, top, left, top + 1] }).notice).toBe('mask');
    const many = Array.from({ length: 2000 }, (_, i) => [img.x + Math.cos(i / 318) * 200, img.y + Math.sin(i / 318) * 200]).flat();
    expect(editorReducer(s, { type: 'cut', id: img.id, points: many }).design.layers.at(-1).mask.length).toBeLessThanOrEqual(1000);
    s = editorReducer(s, { type: 'uncut', id: img.id });
    expect(s.design.layers.at(-1).mask).toBeUndefined();
  });
  it('내 이미지 바늘 연결·중심점·기본 바늘로(자산 정리)', () => {
    let s = editorReducer(start(), { type: 'add', kind: 'clock.analog' });
    const c = s.design.layers.at(-1);
    s = editorReducer(s, { type: 'addAsset', asset: { ...asset, id: 'h1' }, as: 'hourAsset', layerId: c.id });
    expect(s.design.layers.at(-1).hourAsset).toBe('h1'); expect(s.design.assets.map(a => a.id)).toEqual(['h1']);
    expect(s.design.layers.length).toBe(4); // 시계·글자·도형·바늘 시계 — 이미지 레이어를 새로 만들지 않는다
    s = editorReducer(s, { type: 'set', id: c.id, props: { hourPivot: { x: .5, y: .7 } } });
    expect(s.design.layers.at(-1).hourPivot).toEqual({ x: .5, y: .7 });
    s = editorReducer(s, { type: 'clearHand', id: c.id, key: 'hourAsset' });
    expect(s.design.layers.at(-1).hourAsset).toBeUndefined(); expect(s.design.layers.at(-1).hourPivot).toBeUndefined();
    expect(s.design.assets).toEqual([]);
    expect(editorReducer(start(), { type: 'addAsset', asset, as: 'hourAsset', layerId: 'L2' }).notice).toBe('invalid');
  });
});

describe('WP-3 이미지 오려 내기', () => {
  it('mask는 요소 중심 기준 닫힌 다각형으로 계획에 들어간다', () => {
    const img = layerOf(caseOf('p1-image-hands-mask').expected, 'cutImg').items[0];
    expect(img).toMatchObject({ op: 'image', asset: 'cut', flipX: true, mask: [-120, -120, 120, -90, 0, 135] });
  });
  it('mask가 없는 P0 이미지 계획에는 mask·rot 필드가 생기지 않는다', () => {
    const img = layerOf(caseOf('all-primitives').expected, 'img').items[0];
    expect(Object.keys(img)).not.toContain('mask'); expect(Object.keys(img)).not.toContain('rot');
  });
});
