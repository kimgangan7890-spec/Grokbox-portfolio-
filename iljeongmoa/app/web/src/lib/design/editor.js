// WP-2/WP-3 편집기 상태. 화면(React)과 분리한 순수 함수라 조작·되돌리기를 그대로 시험한다.
// 편집 전용 상태(selection, history, notice, drawLayerId)는 design 밖에 두며 파일에 쓰지 않는다(WP-2 데이터).
import { readDesign, TYPES, BINDS, DESIGN_VERSION } from './document.js';
import { checkClock } from './clockCheck.js';

// WP-2 한도 표 [제안: 기기 측정 뒤 조정]. 읽기 한도(document.js LIMITS)보다 편집 한도가 같거나 좁다.
export const EDIT_LIMITS = Object.freeze({ layers: 60, images: 12, points: 20000, text: 200, history: 50 });
export const REFERENCE_SCREEN = Object.freeze({ width: 1000, height: 2000 });
const CLOCKS = ['clock.digital', 'clock.analog'];
export const LIMIT_TEXT = Object.freeze({
  layers: '요소는 60개까지예요', images: '이미지는 12장까지예요', points: '손그림 점이 너무 많아요(20,000점까지)',
  text: '글자는 200자까지예요', bg: '배경은 하나만 둘 수 있어요', locked: '잠긴 요소예요. 레이어에서 잠금을 풀어 주세요',
  invalid: '그 값은 쓸 수 없어요',
});

const clone = v => structuredClone(v);
export function newLayerId(design) {
  const used = new Set(design.layers.map(l => l.id));
  let n = design.layers.length + 1; while (used.has(`L${n}`)) n++;
  return `L${n}`;
}
export function newAssetId(design) {
  const used = new Set(design.assets.map(a => a.id));
  let n = design.assets.length + 1; while (used.has(`a${n}`)) n++;
  return `a${n}`;
}
const totalPoints = d => d.layers.filter(l => l.type === 'path').reduce((n, l) => n + l.strokes.reduce((m, s) => m + s.points.length / 2, 0), 0);
const textLength = s => [...String(s ?? '')].length;

/** WP-3 규칙 3: 기본 위치는 캔버스 가운데, 폭 60% [제안]. */
export function defaultLayer(kind, design, options = {}) {
  const id = newLayerId(design), base = { id, type: kind, x: 500, y: 1000, w: 600, h: 600, rot: 0, opacity: 1, visible: true, locked: false, name: '' };
  const white = { color: '#FFFFFF', font: 'builtin:sans', align: 'center', maxLines: 1 };
  switch (kind) {
    case 'clock.digital': return { ...base, y: 500, h: 200, name: '시계', style: { ...white, size: 160, font: 'builtin:sans-bold', format: 'HH:mm' }, showDate: false, showWeekday: false };
    case 'clock.analog': return { ...base, y: 600, name: '바늘 시계', style: { ...white, face: true, ticks: true, numbers: true } };
    case 'ring24': return { ...base, name: '24시간 고리', style: { ...white, thickness: 48, size: 36 },
      // TODO(DQ-79): 바늘형·가운데 문구는 미리보기 기본값 후보일 뿐 확정값이 아니다.
      currentTimeStyle: 'hand', nextCountdownPlacement: 'center' };
    case 'text': return { ...base, h: 120, name: '글자', text: options.text ?? '글자를 입력하세요', style: { ...white, size: 64, maxLines: 2 } };
    case 'bind.text': {
      const bind = BINDS.includes(options.bind) ? options.bind : 'next.title';
      return { ...base, h: 100, name: '일정 연결', bind, empty: bind === 'next.title' ? '오늘 일정 없음' : '', style: { ...white, size: 56 } };
    }
    case 'shape': return { ...base, h: 400, name: '도형', shape: options.shape ?? 'rect', fill: '#7AA2FF', stroke: '#FFFFFF', strokeWidth: 0, radius: 24 };
    case 'bg': return { id, type: 'bg', x: 500, y: 1000, w: 1000, h: 2000, rot: 0, opacity: 1, visible: true, locked: false, name: '배경',
      fill: options.fill ?? { kind: 'solid', color: '#101418' } };
    case 'image': {
      const aw = options.w ?? 1, ah = options.h ?? 1, w = 600, h = Math.max(1, Math.min(1800, Math.round(600 * ah / aw)));
      return { ...base, w, h, name: '이미지', asset: options.asset, radius: 0, flipX: false };
    }
    case 'path': return { ...base, name: options.highlighter ? '형광펜' : '손그림', opacity: options.highlighter ? 0.4 : 1, strokes: [] };
    default: throw new TypeError('UNKNOWN_KIND');
  }
}

export function blankDesign(id, name = '새 디자인', now = new Date()) {
  return { schema: 'ilmoa.design', version: DESIGN_VERSION, minRenderer: 1, id, name,
    createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(),
    canvas: { frameW: 1000, frameH: 2000, fit: 'contain', bleed: '#101418' }, assets: [], layers: [] };
}

export function createEditorState(design) {
  const parsed = readDesign(design);
  if (!parsed.design) throw new TypeError('INVALID_DESIGN');
  // 읽은 값 그대로가 아니라 정규화된 문서를 편집한다(모르는 필드는 처음부터 없다).
  // 미래 버전 디자인은 저장 시 낮은 버전으로 덮어쓸 수 있어 편집을 막는다(교차확인 권장 3).
  return { design: parsed.design, selection: [], past: [], future: [], pending: null, notice: null, drawLayerId: null,
    readOnly: parsed.warnings.includes('UPDATE_RENDERER') ? 'UPDATE_RENDERER' : null, dirty: false };
}

const layerOf = (d, id) => d.layers.find(l => l.id === id);
const replaceLayer = (d, id, fn) => ({ ...d, layers: d.layers.map(l => l.id === id ? fn(l) : l) });
const noted = (state, notice) => ({ ...state, notice });

function record(state, design, extra = {}) {
  if (state.pending) return { ...state, design, ...extra, notice: null, dirty: true }; // 끌기 중: 손을 뗄 때 1단계
  const past = [...state.past, state.design].slice(-EDIT_LIMITS.history);
  return { ...state, design, past, future: [], ...extra, notice: null, dirty: true };
}

/** 회전 상자 안에 점이 있는가(역회전). */
export function containsPoint(l, x, y) {
  if (l.type === 'bg') return true;
  const a = -l.rot * Math.PI / 180, dx = x - l.x, dy = y - l.y;
  const rx = dx * Math.cos(a) - dy * Math.sin(a), ry = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(rx) <= l.w / 2 && Math.abs(ry) <= l.h / 2;
}
/** 맨 앞부터. 숨김·잠금은 탭으로 선택되지 않는다(WP-2 잠금 규칙·수용 기준). */
export function hitTest(design, x, y) {
  for (let i = design.layers.length - 1; i >= 0; i--) {
    const l = design.layers[i];
    if (l.visible && !l.locked && containsPoint(l, x, y)) return l.id;
  }
  return null;
}

// 자석: 가운데선·가장자리·안전 영역선(40, TODO(결정필요): document 안전 여백과 같은 임시값)·다른 요소. 회전 15도 [제안].
export const SNAP = Object.freeze({ distance: 12, rotation: 15, safe: 40 });
export function snapMove(design, id, x, y, enabled = true) {
  const l = layerOf(design, id); if (!l || !enabled) return { x, y, guides: [] };
  const xs = [0, SNAP.safe, 500, 1000 - SNAP.safe, 1000], ys = [0, SNAP.safe, 1000, 2000 - SNAP.safe, 2000];
  for (const o of design.layers) if (o.id !== id && o.type !== 'bg' && o.visible) { xs.push(o.x - o.w / 2, o.x, o.x + o.w / 2); ys.push(o.y - o.h / 2, o.y, o.y + o.h / 2); }
  const guides = [];
  const pick = (value, half, lines, axis) => {
    let best = null;
    for (const line of lines) for (const off of [-half, 0, half]) {
      const d = Math.abs(value + off - line);
      if (d <= SNAP.distance && (!best || d < best.d)) best = { d, value: line - off, line };
    }
    if (best) { guides.push({ axis, at: best.line }); return best.value; }
    return value;
  };
  return { x: pick(x, l.w / 2, xs, 'x'), y: pick(y, l.h / 2, ys, 'y'), guides };
}
export const snapRotation = (rot, enabled = true) => {
  const r = ((rot % 360) + 540) % 360 - 180;
  if (!enabled) return r;
  const s = Math.round(r / SNAP.rotation) * SNAP.rotation;
  return Math.abs(s - r) <= 4 ? (s === -180 ? 180 : s) : r;
};

/** 펜 레이어 경계를 실제 선 범위로 맞춘다(교차확인 권장 7: 화면 전체 손그림이 늘 C6를 깨지 않게). */
export function fitPath(l) {
  if (l.rot !== 0 || !l.strokes.length) return l;
  const left = l.x - l.w / 2, top = l.y - l.h / 2;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of l.strokes) for (let i = 0; i < s.points.length; i += 2) {
    const pad = s.width / 2, px = left + s.points[i], py = top + s.points[i + 1];
    minX = Math.min(minX, px - pad); maxX = Math.max(maxX, px + pad); minY = Math.min(minY, py - pad); maxY = Math.max(maxY, py + pad);
  }
  const w = Math.max(1, maxX - minX), h = Math.max(1, maxY - minY);
  const round = v => Math.round(v * 100) / 100;
  return { ...l, x: round(minX + w / 2), y: round(minY + h / 2), w: round(w), h: round(h),
    strokes: l.strokes.map(s => ({ ...s, points: s.points.map((v, i) => round(v + (i % 2 ? top - minY : left - minX))) })) };
}

function checkedDesign(state, design) {
  const parsed = readDesign(design);
  return parsed.design && parsed.design.layers.length === design.layers.length ? parsed.design : null;
}

export function editorReducer(state, action) {
  const d = state.design;
  if (state.readOnly && !['select', 'undo', 'redo', 'clearNotice'].includes(action.type)) return noted(state, 'readOnly');
  switch (action.type) {
    case 'select': {
      const ids = (action.ids ?? (action.id ? [action.id] : [])).filter(id => { const l = layerOf(d, id); return l && (!l.locked || action.fromLayers); });
      return { ...state, selection: action.add ? [...new Set([...state.selection, ...ids])] : ids, notice: null };
    }
    case 'clearNotice': return { ...state, notice: null };
    case 'add': {
      if (d.layers.length >= EDIT_LIMITS.layers) return noted(state, 'layers');
      if (action.kind === 'bg' && d.layers.some(l => l.type === 'bg')) return noted(state, 'bg');
      if (action.kind === 'image' && (!d.assets.some(a => a.id === action.options?.asset))) return noted(state, 'invalid');
      const l = defaultLayer(action.kind, d, action.options);
      if (l.type === 'text' && textLength(l.text) > EDIT_LIMITS.text) return noted(state, 'text');
      const layers = l.type === 'bg' ? [l, ...d.layers] : [...d.layers, l];
      return record(state, { ...d, layers }, { selection: [l.id] });
    }
    case 'addAsset': {
      // S4: 호출 전에 reencodeImage → putAsset으로 디자인 폴더에 복사해 둔 자산만 받는다.
      if (d.assets.length >= EDIT_LIMITS.images) return noted(state, 'images');
      const a = action.asset;
      if (!a || !/^[A-Za-z0-9]+$/.test(a.id) || d.assets.some(x => x.id === a.id)) return noted(state, 'invalid');
      const asBg = action.as === 'bg';
      if (!asBg && d.layers.length >= EDIT_LIMITS.layers) return noted(state, 'layers');
      const withAsset = { ...d, assets: [...d.assets, { id: a.id, kind: 'image', file: `assets/${a.id}.webp`, mime: 'image/webp', w: a.w, h: a.h, bytes: a.bytes, sha256: a.sha256,
        rights: { claim: ['self', 'licensed'].includes(a.claim) ? a.claim : 'unknown', note: '' } }] };
      if (asBg) {
        const existing = withAsset.layers.find(l => l.type === 'bg');
        const fill = { kind: 'image', asset: a.id, mode: 'cover' };
        const next = existing ? replaceLayer(withAsset, existing.id, l => ({ ...l, fill }))
          : { ...withAsset, layers: [defaultLayer('bg', withAsset, { fill }), ...withAsset.layers] };
        return record(state, next, { selection: [] });
      }
      const l = defaultLayer('image', withAsset, { asset: a.id, w: a.w, h: a.h });
      return record(state, { ...withAsset, layers: [...withAsset.layers, l] }, { selection: [l.id] });
    }
    case 'setAssetRights': {
      if (!d.assets.some(a => a.id === action.asset)) return state;
      const claim = ['self', 'licensed', 'unknown'].includes(action.claim) ? action.claim : 'unknown';
      return record(state, { ...d, assets: d.assets.map(a => a.id === action.asset ? { ...a, rights: { ...a.rights, claim } } : a) });
    }
    case 'begin': return state.pending ? state : { ...state, pending: d }; // 끌기·슬라이더 시작
    case 'end': {
      if (!state.pending) return state;
      if (state.pending === d) return { ...state, pending: null };
      return { ...state, pending: null, past: [...state.past, state.pending].slice(-EDIT_LIMITS.history), future: [] };
    }
    case 'moveBy': {
      const ids = action.ids ?? state.selection;
      if (ids.some(id => layerOf(d, id)?.locked)) return noted(state, 'locked');
      const movable = ids.filter(id => { const l = layerOf(d, id); return l && l.type !== 'bg'; });
      if (!movable.length || (!action.dx && !action.dy)) return state;
      const clamp = v => Math.max(-10000, Math.min(10000, v));
      return record(state, { ...d, layers: d.layers.map(l => movable.includes(l.id) ? { ...l, x: clamp(l.x + action.dx), y: clamp(l.y + action.dy) } : l) });
    }
    case 'move': {
      const l = layerOf(d, action.id);
      if (!l || l.type === 'bg') return state;
      if (l.locked) return noted(state, 'locked');
      const { x, y } = snapMove(d, l.id, action.x, action.y, action.snap !== false);
      return record(state, replaceLayer(d, l.id, o => ({ ...o, x: Math.max(-10000, Math.min(10000, x)), y: Math.max(-10000, Math.min(10000, y)) })));
    }
    case 'scale': { // 모서리 손잡이·두 손가락: 비율 유지(C8)
      const l = layerOf(d, action.id);
      if (!l || l.type === 'bg') return state;
      if (l.locked) return noted(state, 'locked');
      const f = Math.max(1 / l.w, 1 / l.h, Math.min(action.factor, 4000 / Math.max(l.w, l.h)));
      if (!Number.isFinite(f) || f <= 0) return noted(state, 'invalid');
      return record(state, replaceLayer(d, l.id, o => scaleLayer(o, f)));
    }
    case 'resize': { // 숫자 입력. 시계는 C8 비율 유지만 허용한다.
      const l = layerOf(d, action.id);
      if (!l || l.type === 'bg') return state;
      if (l.locked) return noted(state, 'locked');
      let w = action.w ?? l.w, h = action.h ?? l.h;
      if (![w, h].every(v => Number.isFinite(v) && v >= 1 && v <= 4000)) return noted(state, 'invalid');
      if (CLOCKS.includes(l.type) || l.type === 'path') {
        const f = action.w !== undefined ? w / l.w : h / l.h;
        return record(state, replaceLayer(d, l.id, o => scaleLayer(o, f)));
      }
      return record(state, replaceLayer(d, l.id, o => ({ ...o, w, h })));
    }
    case 'rotate': {
      const l = layerOf(d, action.id);
      if (!l || l.type === 'bg') return state;
      if (l.locked) return noted(state, 'locked');
      if (!Number.isFinite(action.rot)) return noted(state, 'invalid');
      return record(state, replaceLayer(d, l.id, o => ({ ...o, rot: snapRotation(action.rot, action.snap !== false) })));
    }
    case 'order': {
      const i = d.layers.findIndex(l => l.id === action.id);
      if (i < 0) return state;
      const layers = [...d.layers], [l] = layers.splice(i, 1);
      const to = { front: layers.length, back: 0, forward: Math.min(layers.length, i + 1), backward: Math.max(0, i - 1) }[action.to];
      if (to === undefined || to === i) return state;
      layers.splice(to, 0, l);
      return record(state, { ...d, layers });
    }
    case 'remove': {
      const ids = action.ids ?? state.selection;
      if (!ids.length) return state;
      const layers = d.layers.filter(l => !ids.includes(l.id));
      // 어느 레이어도 쓰지 않게 된 자산은 목록에서 뺀다(공유 꾸러미에 안 보이는 사진이 따라가지 않게).
      const used = new Set(layers.flatMap(l => [l.asset, l.fill?.asset, l.hourAsset, l.minuteAsset]).filter(Boolean));
      return record(state, { ...d, layers, assets: d.assets.filter(a => used.has(a.id)) }, { selection: [], drawLayerId: ids.includes(state.drawLayerId) ? null : state.drawLayerId });
    }
    case 'duplicate': {
      const l = layerOf(d, action.id);
      if (!l || l.type === 'bg') return state;
      if (d.layers.length >= EDIT_LIMITS.layers) return noted(state, 'layers');
      if (l.type === 'path' && totalPoints(d) + l.strokes.reduce((n, s) => n + s.points.length / 2, 0) > EDIT_LIMITS.points) return noted(state, 'points');
      const copy = { ...clone(l), id: newLayerId(d), x: l.x + 40, y: l.y + 40, locked: false };
      const i = d.layers.indexOf(l), layers = [...d.layers]; layers.splice(i + 1, 0, copy);
      return record(state, { ...d, layers }, { selection: [copy.id] });
    }
    case 'set': {
      const l = layerOf(d, action.id);
      if (!l) return state;
      const props = { ...action.props };
      for (const k of ['id', 'type', 'x', 'y', 'w', 'h', 'rot']) delete props[k]; // 기하는 전용 동작으로만
      if ('text' in props && textLength(props.text) > EDIT_LIMITS.text) return noted(state, 'text');
      if ('empty' in props && textLength(props.empty) > EDIT_LIMITS.text) return noted(state, 'text');
      if ('bind' in props && (l.type !== 'bind.text' || !BINDS.includes(props.bind))) return noted(state, 'invalid');
      const next = replaceLayer(d, l.id, o => ({ ...o, ...props, ...(props.style ? { style: { ...o.style, ...props.style } } : {}) }));
      const checked = checkedDesign(state, next);
      return checked ? record(state, checked) : noted(state, 'invalid');
    }
    case 'toggle': { // visible / locked. 레이어 시트에서만 잠금을 푼다.
      const l = layerOf(d, action.id);
      if (!l || !['visible', 'locked'].includes(action.key)) return state;
      return record(state, replaceLayer(d, l.id, o => ({ ...o, [action.key]: !o[action.key] })),
        { selection: action.key === 'locked' && !l.locked ? state.selection.filter(id => id !== l.id) : state.selection });
    }
    case 'rename': {
      const name = String(action.name ?? '').trim();
      if (textLength(name) > 30) return noted(state, 'invalid');
      return record(state, { ...d, name: name || '이름 없는 디자인' });
    }
    case 'setBleed': {
      const next = checkedDesign(state, { ...d, canvas: { ...d.canvas, bleed: action.color } });
      return next ? record(state, next) : noted(state, 'invalid');
    }
    case 'stroke': { // 펜 선 1개 = 1단계. points는 기준 틀 절대 좌표.
      const pts = action.points;
      if (!Array.isArray(pts) || pts.length < 2 || pts.length % 2 || !pts.every(Number.isFinite)) return state;
      const points = pts.length === 2 ? [...pts, pts[0] + 0.5, pts[1]] : pts; // 탭 = 점 찍기
      if (totalPoints(d) + points.length / 2 > EDIT_LIMITS.points) return noted(state, 'points');
      const stroke = { color: action.color ?? '#FFFFFF', width: action.width ?? 6, points };
      let target = layerOf(d, state.drawLayerId);
      if (target && (target.type !== 'path' || target.rot !== 0 || target.strokes.length >= 200 || Boolean(action.highlighter) !== (target.opacity < 1))) target = null;
      let next;
      if (!target) {
        if (d.layers.length >= EDIT_LIMITS.layers) return noted(state, 'layers');
        const base = defaultLayer('path', d, { highlighter: action.highlighter });
        const l = fitPath({ ...base, x: 500, y: 1000, w: 1000, h: 2000, strokes: [stroke] });
        next = { ...d, layers: [...d.layers, l] };
        const checked = checkedDesign(state, next);
        return checked ? record(state, checked, { drawLayerId: l.id }) : noted(state, 'invalid');
      }
      const left = target.x - target.w / 2, top = target.y - target.h / 2;
      const rel = { ...stroke, points: points.map((v, i) => v - (i % 2 ? top : left)) };
      next = replaceLayer(d, target.id, o => fitPath({ ...o, strokes: [...o.strokes, rel] }));
      const checked = checkedDesign(state, next);
      return checked ? record(state, checked) : noted(state, 'invalid');
    }
    case 'erase': { // 지우개: 닿은 선을 통째로 지운다(1단계).
      const r = action.radius ?? 20; let changed = false;
      const layers = d.layers.map(l => {
        if (l.type !== 'path' || l.locked || !l.visible || l.rot !== 0) return l;
        const left = l.x - l.w / 2, top = l.y - l.h / 2;
        const strokes = l.strokes.filter(s => { for (let i = 0; i < s.points.length; i += 2) if (Math.hypot(left + s.points[i] - action.x, top + s.points[i + 1] - action.y) <= r + s.width / 2) return false; return true; });
        if (strokes.length === l.strokes.length) return l;
        changed = true; return strokes.length ? fitPath({ ...l, strokes }) : null;
      }).filter(Boolean);
      if (!changed) return state;
      return record(state, { ...d, layers }, { selection: state.selection.filter(id => layers.some(l => l.id === id)) });
    }
    case 'endDrawing': return { ...state, drawLayerId: null };
    case 'undo': {
      if (state.pending || !state.past.length) return state;
      return { ...state, design: state.past.at(-1), past: state.past.slice(0, -1), future: [state.design, ...state.future], selection: [], notice: null, dirty: true, drawLayerId: null };
    }
    case 'redo': {
      if (state.pending || !state.future.length) return state;
      return { ...state, design: state.future[0], past: [...state.past, state.design].slice(-EDIT_LIMITS.history), future: state.future.slice(1), selection: [], notice: null, dirty: true };
    }
    case 'markSaved': return { ...state, dirty: false };
    case 'replace': return record(state, action.design);
    default: return state;
  }
}

function scaleLayer(l, f) {
  const round = v => Math.round(v * 100) / 100;
  const out = { ...l, w: round(Math.max(1, l.w * f)), h: round(Math.max(1, l.h * f)) };
  if (l.style && ['clock.digital', 'text', 'bind.text'].includes(l.type)) out.style = { ...l.style, size: round(Math.max(1, Math.min(1000, l.style.size * f))) };
  if (l.type === 'path') out.strokes = l.strokes.map(s => ({ ...s, width: round(Math.max(1, Math.min(200, s.width * f))), points: s.points.map(v => round(v * f)) }));
  return out;
}

/** 편집 중 가벼운 검사(WP-4 검사 시점 표). 기준 틀 크기, 자산 상태는 없으면 이미지 바늘이 unavailable. */
export const lightCheck = (design, assetStates = {}) => checkClock(design, REFERENCE_SCREEN, { assetStates });

/** 안내 시트의 해결 버튼(WP-4). C7 외곽선 넣기는 DQ-11 전이라 만들지 않는다. */
export function fixesFor(check) {
  if (check.ok) return [];
  const f = new Set(check.failed), out = [];
  if (!check.clockId || f.has('C1') || f.has('DOCUMENT')) return [{ code: 'C1', label: '시계 추가', action: { type: 'add', kind: 'clock.digital' } }];
  const id = check.clockId;
  if (f.has('C2')) out.push({ code: 'C2', label: '시계 보이기', action: { type: 'set', id, props: { visible: true } } });
  if (f.has('C3')) out.push({ code: 'C3', label: '불투명하게', action: { type: 'set', id, props: { opacity: 1 } } });
  if (f.has('C4')) out.push({ code: 'C4', label: '시계로 이동', action: { type: 'move', id, x: 500, y: 500, snap: false } });
  if (f.has('C5')) out.push({ code: 'C5', label: '크게', action: { type: 'scale', id, factor: 1.5 } });
  if (f.has('C6')) out.push({ code: 'C6', label: '맨 앞으로', action: { type: 'order', id, to: 'front' } });
  if (check.status === 'unavailable' || f.has('ASSET') || f.has('HAND_READABILITY'))
    out.push({ code: 'SAFE', label: '기본 시계 추가', action: { type: 'add', kind: 'clock.digital' } });
  return out;
}
export const CHECK_TEXT = Object.freeze({
  C1: '시계가 없어요. 시계 요소를 하나 올려 주세요', C2: '시계가 숨겨져 있어요', C3: '시계가 너무 투명해요',
  C4: '시계가 화면 밖으로 나갔어요', C5: '시계가 너무 작아요', C6: '시계가 다른 요소에 가려졌어요',
  ASSET: '시계 바늘 이미지를 확인할 수 없어요', HAND_READABILITY: '이미지 바늘은 아직 확인할 수 없어요',
  CHECK_ERROR: '시계 검사를 하지 못했어요. 다시 검사해 주세요', DOCUMENT: '디자인을 읽을 수 없어요',
});
export { TYPES };
