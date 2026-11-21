// WP-5. Only this allowlist may cross the design serialization boundary (S1/S2/S5/S6).
// 축1 P1: 형식 2(timeline·free.today·mask·pin·group)를 더했다. WP-5 버전 규칙 4: 옛 형식(1)도 그대로 읽고,
// 저장은 항상 현재 형식(DESIGN_VERSION)으로 쓴다. minRenderer는 그리기에 필요한 가장 낮은 렌더러(P1 그리기 필드가 있으면 2).
export const DESIGN_VERSION = 2;
export const RENDERER_VERSION = 2;
export const LIMITS = Object.freeze({ packed: 8 * 1024 * 1024, unpacked: 32 * 1024 * 1024,
  layers: 60, images: 12, imageSide: 2048, text: 1000, points: 20000, maskPoints: 500 });
export const P0_TYPES = ['bg', 'clock.digital', 'clock.analog', 'ring24', 'text', 'bind.text', 'image', 'shape', 'path'];
export const P0_BINDS = ['next.title', 'next.start', 'next.place', 'next.countdown', 'leave.countdown', 'date.today'];
export const TYPES = [...P0_TYPES, 'timeline'];
export const BINDS = [...P0_BINDS, 'free.today'];
// 12.4·WP-2: leave.countdown은 지원 중단. 기존 디자인 파일 호환을 위해 BINDS(읽기)에는 남기고, 새 배치·변경 대상에서는 뺀다.
// 렌더러는 빈 문자열로 그린다(renderPlan.js·RenderPlan.kt). TODO(PRD확인·12.4): next.kind(약속 표식) 추가는 [제안]이라 아직 넣지 않았다.
// TODO(PRD확인·12.4): 팔레트 travel/prep 키는 "읽기만" 한다. 지금은 기존처럼 정규화 결과에 남긴다(그리는 곳은 없음).
export const RETIRED_BINDS = Object.freeze(['leave.countdown']);
export const PLACEABLE_BINDS = Object.freeze(BINDS.filter(b => !RETIRED_BINDS.includes(b)));
export const RETIRED_BIND_TEXT = '출발 카운트다운은 더 이상 지원하지 않아요';
/** 디자인 안의 지원 중단 연결 요소 id 목록(편집기 경고·18.1 안내용). */
export function retiredBindLayers(design) {
  return (design?.layers ?? []).filter(l => l?.type === 'bind.text' && RETIRED_BINDS.includes(l.bind)).map(l => l.id);
}
export const PINS = ['top', 'bottom', 'left', 'right'];
const obj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = code => { throw new TypeError(code); };
const num = (v, fallback, min = -10000, max = 10000) => {
  if (v === undefined) return fallback;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) fail('INVALID_NUMBER');
  return v;
};
const str = (v, fallback = '', max = LIMITS.text) => {
  if (v === undefined) return fallback;
  if (typeof v !== 'string' || [...v].length > max) fail('INVALID_TEXT');
  return v;
};
const bool = (v, fallback) => v === undefined ? fallback : typeof v === 'boolean' ? v : fail('INVALID_BOOLEAN');
const choice = (v, list, fallback) => list.includes(v) ? v : fallback;
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(v) ? v : fail('INVALID_ID');
export const color = (v, fallback = '#FFFFFF') => v === undefined ? fallback
  : typeof v === 'string' && /^#[\da-fA-F]{6}$/.test(v) ? v.toUpperCase() : fail('INVALID_COLOR');
const assetRef = v => v === undefined ? undefined : id(v);
const assetPath = v => typeof v === 'string' && /^assets\/[A-Za-z0-9]+\.webp$/.test(v);
export function allowedBundlePath(path) {
  return path === 'design.json' || path === 'thumb.webp' || assetPath(path);
}
// Used before any archive extraction. Actual ZIP/file sharing belongs to P0-B.
export function validateBundleEntries(entries, packedBytes) {
  if (!Number.isSafeInteger(packedBytes) || packedBytes < 0 || packedBytes > LIMITS.packed || !Array.isArray(entries)) fail('BUNDLE_SIZE');
  const paths = new Set(); let total = 0;
  for (const e of entries) {
    if (!obj(e) || !allowedBundlePath(e.path) || paths.has(e.path) || e.symlink || e.directory) fail('BUNDLE_PATH');
    if (!Number.isSafeInteger(e.bytes) || e.bytes < 0) fail('BUNDLE_SIZE');
    total += e.bytes; paths.add(e.path);
    if (total > LIMITS.unpacked) fail('BUNDLE_SIZE');
  }
  if (!paths.has('design.json') || entries.filter(e => assetPath(e.path)).length > LIMITS.images) fail('BUNDLE_CONTENTS');
  return true;
}
function style(s = {}) {
  if (!obj(s)) fail('INVALID_STYLE');
  // TODO(결정필요): text/point limits and style defaults are bounded provisional v1 values.
  const out = { color: color(s.color), font: choice(s.font, ['builtin:sans', 'builtin:sans-bold'], 'builtin:sans'),
    size: num(s.size, 64, 1, 1000), align: choice(s.align, ['left', 'center', 'right'], 'center'),
    maxLines: num(s.maxLines, 1, 1, 10), format: choice(s.format, ['HH:mm', 'a h:mm'], 'HH:mm'),
    thickness: num(s.thickness, 48, 1, 500), face: bool(s.face, true), ticks: bool(s.ticks, true), numbers: bool(s.numbers, true) };
  if (!Number.isInteger(out.maxLines)) fail('INVALID_LINES');
  if (s.outline !== undefined) out.outline = { color: color(s.outline?.color, '#000000'), width: num(s.outline?.width, 2, 0, 30) };
  if (s.shadow !== undefined) out.shadow = { color: color(s.shadow?.color, '#000000'), x: num(s.shadow?.x, 2, -50, 50), y: num(s.shadow?.y, 2, -50, 50) };
  if (s.palette !== undefined) out.palette = Object.fromEntries(['event', 'travel', 'prep', 'free', 'past'].map(k => [k, color(s.palette?.[k], { event: '#7AA2FF', travel: '#FFB86B', prep: '#BE9AFF', free: '#3DDC97', past: '#55606B' }[k])]));
  return out;
}
function fill(f = {}) {
  if (!obj(f)) fail('INVALID_FILL');
  const kind = choice(f.kind, ['solid', 'gradient', 'image'], 'solid');
  return kind === 'image' ? { kind, asset: id(f.asset), mode: 'cover' }
    : kind === 'gradient' ? { kind, color: color(f.color, '#101418'), color2: color(f.color2, '#243044') }
      : { kind, color: color(f.color, '#101418') };
}
function layer(l) {
  if (!obj(l)) fail('INVALID_LAYER');
  if (!TYPES.includes(l.type) || (l.type === 'bind.text' && !BINDS.includes(l.bind))) return null;
  const out = { id: id(l.id), type: l.type, x: num(l.x, 500), y: num(l.y, 1000),
    w: num(l.w, 600, 1), h: num(l.h, 600, 1), rot: num(l.rot, 0, -360, 360),
    opacity: num(l.opacity, 1, 0, 1), visible: bool(l.visible, true), locked: bool(l.locked, false), name: str(l.name, '', 80) };
  // P1 고정 배치 보조(WP-5 좌표 규칙 4): 실제 화면 가장자리 기준. 모르는 값은 버린다(버전 규칙 1). 배경은 항상 화면 전체.
  if (l.type !== 'bg' && PINS.includes(l.pin)) out.pin = l.pin;
  // P1 묶음(WP-3 group): 편집 전용 묶음 id. 그리기에는 영향이 없어 옛 렌더러도 모든 요소를 그린다.
  // 올바른 id가 아니면 그 요소의 group만 버린다(묶음에서 뺌, 버전 규칙 1). 디자인은 열린다.
  // TODO(결정필요): 묶음 저장 방식(속성 방식 제안)은 미확정.
  if (typeof l.group === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(l.group)) out.group = l.group;
  if (['clock.digital', 'clock.analog', 'ring24', 'text', 'bind.text', 'timeline'].includes(l.type)) out.style = style(l.style);
  if (l.type === 'bg') out.fill = fill(l.fill);
  if (l.type === 'text') out.text = str(l.text);
  if (l.type === 'bind.text') Object.assign(out, { bind: l.bind, empty: str(l.empty) });
  if (l.type === 'clock.digital') Object.assign(out, { showDate: bool(l.showDate, false), showWeekday: bool(l.showWeekday, false) });
  if (l.type === 'clock.analog') {
    // P1 image hands are recognized for fail-closed asset checking; never silently replaced with P0 hands.
    for (const key of ['hourAsset', 'minuteAsset']) if (l[key] !== undefined) out[key] = assetRef(l[key]);
    // P1 회전 중심점: 바늘 이미지 안의 0..1 위치. 없으면 렌더러 기본값(HAND_PIVOT).
    for (const key of ['hourPivot', 'minutePivot']) if (l[key] !== undefined) {
      if (!obj(l[key])) fail('INVALID_PIVOT');
      out[key] = { x: num(l[key].x, 0.5, 0, 1), y: num(l[key].y, 0.9, 0, 1) };
    }
  }
  if (l.type === 'timeline') Object.assign(out, { bind: 'segments', orientation: choice(l.orientation, ['horizontal', 'vertical'], 'horizontal') });
  if (l.type === 'ring24') Object.assign(out, { bind: 'segments',
    // TODO(DQ-19): wallpaper is minute-only. TODO(DQ-79): hand/center are provisional preview defaults.
    currentTimeStyle: choice(l.currentTimeStyle, ['hand', 'dot'], 'hand'),
    nextCountdownPlacement: choice(l.nextCountdownPlacement, ['center', 'below', 'hidden'], 'center') });
  if (l.type === 'image') {
    Object.assign(out, { asset: id(l.asset), radius: num(l.radius, 0, 0, 1000), flipX: bool(l.flipX, false) });
    if (l.crop !== undefined) {
      const c = l.crop;
      out.crop = { x: num(c?.x, 0, 0, 1), y: num(c?.y, 0, 0, 1), w: num(c?.w, 1, 0.001, 1), h: num(c?.h, 1, 0.001, 1) };
      if (out.crop.x + out.crop.w > 1 || out.crop.y + out.crop.h > 1) fail('INVALID_CROP');
    }
    // P1 오려 내기: 요소 상자 안 0..1 다각형 [x0,y0,x1,y1,…]. 뒤집기 전 화면 기준.
    if (l.mask !== undefined) {
      if (!Array.isArray(l.mask) || l.mask.length < 6 || l.mask.length % 2 || l.mask.length > LIMITS.maskPoints * 2) fail('INVALID_MASK');
      out.mask = l.mask.map(v => num(v, 0, 0, 1));
    }
  }
  if (l.type === 'shape') Object.assign(out, { shape: choice(l.shape, ['rect', 'circle', 'line', 'roundRect'], 'rect'),
    fill: l.fill === null ? null : color(l.fill, '#FFFFFF'), stroke: color(l.stroke, '#FFFFFF'),
    strokeWidth: num(l.strokeWidth, 0, 0, 200), radius: num(l.radius, 24, 0, 1000) });
  if (l.type === 'path') {
    if (!Array.isArray(l.strokes) || l.strokes.length > 200) fail('INVALID_STROKES');
    let count = 0;
    out.strokes = l.strokes.map(s => {
      if (!Array.isArray(s.points) || s.points.length < 4 || s.points.length % 2) fail('INVALID_POINTS');
      count += s.points.length / 2;
      if (count > LIMITS.points) fail('TOO_MANY_POINTS');
      return { color: color(s.color), width: num(s.width, 6, 1, 200), points: s.points.map(v => num(v, 0)) };
    });
  }
  return out;
}
/** 저장할 형식 버전(항상 현재 형식, 버전 규칙 4)과 그리기에 필요한 가장 낮은 렌더러 버전(P0 그리기만 쓰면 1). */
export function designFeatures(layers) {
  const render = layers.some(l => l.type === 'timeline' || (l.type === 'bind.text' && l.bind === 'free.today')
    || l.mask || l.pin || l.hourPivot || l.minutePivot);
  return { version: DESIGN_VERSION, minRenderer: render ? 2 : 1 };
}
export function readDesign(input) {
  try {
    if (typeof input === 'string' && new TextEncoder().encode(input).length > LIMITS.packed) fail('DESIGN_SIZE');
    let d;
    try { d = typeof input === 'string' ? JSON.parse(input) : input; } catch { fail('INVALID_JSON'); }
    if (!obj(d) || d.schema !== 'ilmoa.design') fail('NOT_DESIGN');
    if (!Number.isInteger(d.version) || d.version < 1
      || !obj(d.canvas) || d.canvas.frameW !== 1000 || d.canvas.frameH !== 2000 || d.canvas.fit !== 'contain'
      || !Array.isArray(d.layers)) fail('INVALID_DESIGN');
    if (d.layers.length > LIMITS.layers || (d.assets !== undefined && !Array.isArray(d.assets)) || (d.assets?.length ?? 0) > LIMITS.images) fail('DESIGN_SIZE');
    const assets = (d.assets ?? []).map(a => {
      if (!obj(a) || a.kind !== 'image' || !assetPath(a.file) || a.mime !== 'image/webp' || !/^[a-fA-F0-9]{64}$/.test(a.sha256)) fail('INVALID_ASSET');
      const w = num(a.w, 0, 1, LIMITS.imageSide), h = num(a.h, 0, 1, LIMITS.imageSide), bytes = num(a.bytes, 0, 1, LIMITS.packed);
      if (![w, h, bytes].every(v => Number.isInteger(v) && v > 0)) fail('INVALID_ASSET');
      return { id: id(a.id), kind: 'image', file: a.file, mime: 'image/webp', w, h, bytes, sha256: a.sha256.toLowerCase(),
        rights: { claim: choice(a.rights?.claim, ['self', 'licensed', 'unknown'], 'unknown'), note: str(a.rights?.note, '', 300) } };
    });
    const layers = d.layers.map(layer).filter(Boolean);
    for (const list of [assets, layers]) if (new Set(list.map(x => x.id)).size !== list.length) fail('DUPLICATE_ID');
    if (new Set(assets.map(a => a.file)).size !== assets.length || assets.reduce((sum, a) => sum + a.bytes, 0) > LIMITS.packed) fail('DESIGN_SIZE');
    const minRenderer = num(d.minRenderer, 1, 1, 100000);
    if (!Number.isInteger(minRenderer)) fail('INVALID_VERSION');
    const features = designFeatures(layers);
    const design = { schema: 'ilmoa.design', version: features.version,
      minRenderer: minRenderer > RENDERER_VERSION ? minRenderer : features.minRenderer, id: id(d.id), name: str(d.name, '이름 없는 디자인', 30),
      canvas: { frameW: 1000, frameH: 2000, fit: 'contain', bleed: color(d.canvas.bleed, '#101418') }, assets, layers };
    if (!design.name.length) fail('INVALID_NAME');
    if (obj(d.author) && d.author.nick !== undefined) design.author = { nick: str(d.author.nick, '', 30) };
    for (const k of ['createdAt', 'updatedAt']) if (d[k] !== undefined) {
      if (typeof d[k] !== 'string' || !/^\d{4}-\d{2}-\d{2}T.*Z$/.test(d[k]) || !Number.isFinite(Date.parse(d[k]))) fail('INVALID_DATE');
      design[k] = new Date(d[k]).toISOString();
    }
    const warnings = [];
    if (d.version > DESIGN_VERSION || minRenderer > RENDERER_VERSION) warnings.push('UPDATE_RENDERER');
    if (layers.length !== d.layers.length) warnings.push('SKIPPED_LAYERS');
    return { status: 'ok', design, warnings };
  } catch (e) {
    // error 'INVALID_DESIGN' is kept for older callers; reason lets the UI pick the WP-5 failure text.
    return { status: 'broken', design: null, warnings: [], error: 'INVALID_DESIGN', reason: readFailure(e?.message) };
  }
}
/** WP-5 failure screens: NOT_DESIGN "일정모아 디자인 파일이 아니에요", TOO_LARGE "너무 커서…", BROKEN "열 수 없는 디자인". */
export function readFailure(code) {
  if (code === 'NOT_DESIGN') return 'NOT_DESIGN';
  if (['DESIGN_SIZE', 'TOO_MANY_POINTS', 'BUNDLE_SIZE', 'BUNDLE_CONTENTS'].includes(code)) return 'TOO_LARGE';
  return 'BROKEN';
}
export const FAILURE_TEXT = Object.freeze({
  NOT_DESIGN: '일정모아 디자인 파일이 아니에요',
  TOO_LARGE: '이 디자인은 너무 커서 가져올 수 없어요',
  BROKEN: '열 수 없는 디자인이에요',
  UPDATE_RENDERER: '일부 요소가 안 보일 수 있어요. 앱을 업데이트해 주세요',
});
export function serializeDesign(value) {
  const result = readDesign(value);
  if (!result.design) fail('INVALID_DESIGN');
  const text = JSON.stringify(result.design);
  if (new TextEncoder().encode(text).length > LIMITS.packed) fail('DESIGN_SIZE');
  return text;
}
export function importDesign(value, newId) {
  const result = readDesign(value);
  if (result.design) result.design.id = id(newId); // caller generates a fresh local identity (P0-B).
  return result;
}
