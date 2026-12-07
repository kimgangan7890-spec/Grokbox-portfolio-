import { readDesign } from './document.js';
import { checkClock } from './clockCheck.js';
import { viewport, digitalSize, layerCenter } from './geometry.js';
import { readSnapshot, rowKey } from '../snapshot.js';
import { deviceTimeZone, zonedParts } from '../dayTime.js';
import { polar } from '../ring.js';

const PALETTE = { event: '#7AA2FF', travel: '#FFB86B', prep: '#BE9AFF', free: '#3DDC97', past: '#55606B' };
// TODO(결정필요): 이미지 바늘 회전 중심점 기본값(가운데 아래쪽 10%)은 PRD에 수치가 없는 임시값이다.
export const HAND_PIVOT = Object.freeze({ x: 0.5, y: 0.9 });
/** DEP-1 규칙 8 "오늘 남은 빈 시간" = 지금부터 자정까지 free 구간의 합. 오늘 일정 구간이 없으면 null(비었을 때 문구). */
export function freeToday(segments, minute) {
  if (!segments?.some(s => s.kind !== 'free')) return null;
  // TODO(DQ-76): 10분 미만 빈 시간을 표시·합계에서 뺄지는 미정. 지금은 그대로 더한다.
  return segments.filter(s => s.kind === 'free').reduce((n, s) => n + Math.max(0, s.to - Math.max(s.from, minute)), 0);
}
const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const duration = m => m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`;
export function countdownText(next, local, tz) {
  if (!next?.nextEventId) return '표시할 다음 약속 없음';
  const date = zonedParts(next.nextStartAt, tz).date;
  return `다음 약속까지 ${duration(next.nextRemainingMin)}`
    + (date !== local.date ? ` · ${date}` : '') + (next.wholeDays ? ` · ${next.wholeDays}일` : '')
    + (next.simultaneousCount > 1 ? ` · 동시 ${next.simultaneousCount}개` : '');
}
const advance = (c, size) => (c.codePointAt(0) < 128 ? .65 : 1) * size;
/** Font-independent line breaks; glyph positions are part of the parity fixture. */
export function textItem(text, { w, h, style }, x = 0, y = 0, override = {}) {
  const s = { ...style, ...override }, size = s.size, lineHeight = size * 1.25;
  const limit = Math.max(1, Math.min(s.maxLines, Math.floor(h / lineHeight) || 1));
  const lines = ['']; let truncated = false;
  for (const c of [...String(text)]) {
    let last = lines.at(-1);
    if (c === '\n' || [...last + c].reduce((n, ch) => n + advance(ch, size), 0) > w) {
      if (lines.length === limit) { truncated = true; break; }
      lines.push(''); last = '';
    }
    if (c !== '\n') lines[lines.length - 1] = last + c;
  }
  if (truncated) {
    let last = [...lines.at(-1)];
    while (last.length && [...last, '…'].reduce((n, ch) => n + advance(ch, size), 0) > w) last.pop();
    lines[lines.length - 1] = last.join('') + '…';
  }
  const glyphs = [];
  lines.forEach((line, i) => {
    const width = [...line].reduce((n, c) => n + advance(c, size), 0);
    let left = s.align === 'left' ? -w / 2 : s.align === 'right' ? w / 2 - width : -width / 2;
    for (const c of [...line]) {
      const a = advance(c, size);
      glyphs.push({ text: c, x: x + left + a / 2, y: y + (i - (lines.length - 1) / 2) * lineHeight + size * .35 });
      left += a;
    }
  });
  return { op: 'text', text: String(text), x, y, w, h, size, font: s.font, color: s.color, glyphs,
    ...(s.outline ? { outline: s.outline } : {}), ...(s.shadow ? { shadow: s.shadow } : {}) };
}
const line = (x1, y1, x2, y2, color, width) => ({ op: 'line', x1, y1, x2, y2, color, width });
const ellipse = (x, y, w, h, fill, stroke = null, width = 0) => ({ op: 'ellipse', x, y, w, h, fill, stroke, width });
const arc = (r, from, duration, color, width, dash = []) => ({ op: 'arc', r, from, duration, color, width, dash });
const rect = (x, y, w, h, fill, radius = 0, stroke = null, width = 0) => ({ op: 'rect', x, y, w, h, fill, radius, stroke, width });
const rounded = value => typeof value === 'number' ? (Math.round(value * 1e6) / 1e6 || 0)
  : Array.isArray(value) ? value.map(rounded) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)])) : value;

export function createRenderPlan({ design: input, snapshot = null, now = new Date(), tz = deviceTimeZone(), width, height,
  assetStates = {}, preview = false, clockOptions = {}, failureMessage = null, safeInset }) {
  const v = viewport(width, height), minuteNow = Math.floor(+now / 60000) * 60000;
  const local = zonedParts(minuteNow, tz), parsed = readDesign(input), d = parsed.design;
  const snap = readSnapshot(snapshot, { now: minuteNow, tz });
  const check = checkClock(input, { width, height, safeInset }, { assetStates, ...clockOptions });
  const commands = [];
  const layer = (id, items, props = {}) => commands.push({ op: 'layer', id, x: 0, y: 0, scale: 1, rot: 0, opacity: 1, dynamic: false, clip: null, ...props, items });
  layer('$bleed', [rect(0, 0, width, height, d?.canvas.bleed ?? '#101418')]);
  const image = (asset, x, y, w, h, extras = {}) => assetStates[asset]?.status === 'pass'
    ? { op: 'image', asset, x, y, w, h, mode: 'stretch', radius: 0, flipX: false, crop: { x: 0, y: 0, w: 1, h: 1 }, ...extras } : null;
  for (const l of d?.layers ?? []) {
    if (!l.visible || l.opacity === 0) continue;
    const items = [], s = l.style, center = layerCenter(l, v);
    const props = { x: center.x, y: center.y,
      scale: v.scale, rot: l.rot, opacity: l.opacity, dynamic: ['clock.digital', 'clock.analog', 'ring24', 'bind.text', 'timeline'].includes(l.type),
      // TODO(결정필요): clip to declared bounds, including the explicit below-caption region.
      clip: { x: -l.w / 2, y: -l.h / 2, w: l.w, h: l.h + (l.type === 'ring24' && l.nextCountdownPlacement === 'below' ? 120 : 0) } };
    if (l.type === 'bg') {
      const f = l.fill;
      const item = f.kind === 'image' ? image(f.asset, 0, 0, width, height, { mode: 'cover' })
        : rect(0, 0, width, height, f.kind === 'gradient' ? { color: f.color, color2: f.color2 } : f.color);
      if (item) items.push(item);
      Object.assign(props, { x: 0, y: 0, scale: 1, rot: 0, clip: null });
    } else if (l.type === 'clock.digital') {
      const hour = Math.floor(local.minute / 60);
      const time = s.format === 'HH:mm' ? hhmm(local.minute) : `${hour < 12 ? '오전' : '오후'} ${hour % 12 || 12}:${hhmm(local.minute).slice(3)}`;
      items.push(textItem(time, l, 0, l.showDate || l.showWeekday ? -l.h / 4 : 0, { size: digitalSize(l), maxLines: 1 }));
      if (l.showDate || l.showWeekday) items.push(textItem(`${l.showDate ? local.date : ''}${l.showWeekday ? ` ${'일월화수목금토'[new Date(`${local.date}T00:00:00Z`).getUTCDay()]}요일` : ''}`.trim(), l, 0, l.h / 4, { size: Math.min(32, l.h / 4), maxLines: 1 }));
    } else if (l.type === 'clock.analog') {
      // P1 이미지 바늘: 확인된 자산일 때만 그린다. 하나라도 확인 안 되면 그 레이어를 건너뛴다(시계 검사 실패 → 안전 시계).
      const hands = ['hourAsset', 'minuteAsset'].filter(k => l[k]);
      if (hands.some(k => assetStates[l[k]]?.status !== 'pass' || !d.assets.some(a => a.id === l[k]))) continue;
      const r = Math.min(l.w, l.h) / 2;
      if (s.face) items.push(ellipse(-r, -r, 2 * r, 2 * r, '#101418', s.color, 2));
      for (let i = 0; i < 12; i++) {
        const [x1, y1] = polar(0, r * .9, i * 120), [x2, y2] = polar(0, r * .82, i * 120);
        if (s.ticks) items.push(line(x1, y1, x2, y2, s.color, 3));
        if (s.numbers) { const [x, y] = polar(0, r * .7, i * 120); items.push(textItem(String(i || 12), { ...l, w: r * .4, h: r * .3 }, x, y, { size: r * .12, maxLines: 1 })); }
      }
      const [hx, hy] = polar(0, r * .52, (local.minute % 720) * 2), [mx, my] = polar(0, r * .78, (local.minute % 60) * 24);
      if (!hands.length) items.push(line(0, 0, hx, hy, s.color, 8), line(0, 0, mx, my, s.color, 5), ellipse(-6, -6, 12, 12, s.color));
      else {
        const hand = (key, length, deg, fallback) => {
          if (!l[key]) return fallback;
          const a = d.assets.find(x => x.id === l[key]), p = l[key === 'hourAsset' ? 'hourPivot' : 'minutePivot'] ?? HAND_PIVOT;
          // 중심점→이미지 위쪽 끝 거리 = 기본 바늘 길이. 폭은 자산 비율. 중심점을 시계 중심에 놓고 돌린다.
          const h = r * length / Math.max(p.y, 0.05), w = h * a.w / a.h;
          return image(a.id, -p.x * w, -p.y * h, w, h, { rot: deg });
        };
        items.push(hand('hourAsset', .52, (local.minute % 720) / 2, line(0, 0, hx, hy, s.color, 8)),
          hand('minuteAsset', .78, (local.minute % 60) * 6, line(0, 0, mx, my, s.color, 5)));
      }
    } else if (l.type === 'ring24') {
      const r = Math.max(1, Math.min(l.w, l.h) / 2 - s.thickness / 2), p = { ...PALETTE, ...s.palette };
      items.push(arc(r, 0, 1440, '#28323C', s.thickness));
      // SNAP-3: readSnapshot이 v2의 travel/prep 구간을 free로 바꿔 준다. v3 구간은 event/free뿐이라 점선은 없다(WP-3).
      for (const seg of snap.snapshot?.days.find(day => day.date === local.date)?.segments ?? []) {
        const dash = [];
        const endPast = Math.min(local.minute, seg.to), startFuture = Math.max(local.minute, seg.from);
        if (seg.from < endPast) items.push(arc(r, seg.from, endPast - seg.from, p.past, s.thickness, dash));
        if (startFuture < seg.to) items.push(arc(r, startFuture, seg.to - startFuture, p[seg.kind], s.thickness, dash));
      }
      if (snap.next?.arcMinutes) items.push(arc(Math.max(1, r - s.thickness), local.minute, snap.next.arcMinutes, '#FFD166', 10));
      const [x, y] = polar(0, r, local.minute);
      items.push(l.currentTimeStyle === 'dot' ? ellipse(x - 10, y - 10, 20, 20, s.color) : line(0, 0, x, y, s.color, 5));
      if (l.nextCountdownPlacement !== 'hidden') {
        const message = snap.showSchedule ? countdownText(snap.next, local, tz) : snap.message;
        const below = l.nextCountdownPlacement === 'below';
        items.push(textItem(message, { ...l, w: below ? l.w : l.w * .6, h: below ? 120 : l.h * .5 }, 0, below ? l.h / 2 + 60 : 0, { size: Math.min(s.size, 36), maxLines: 4 }));
      }
    } else if (l.type === 'timeline') {
      // P1 곧은 막대형 하루: 가로는 왼쪽→오른쪽, 세로는 위→아래가 0→24시. 구간은 스냅샷 값 그대로(재계산 없음).
      const p = { ...PALETTE, ...s.palette }, vertical = l.orientation === 'vertical';
      const bar = (from, dur, fill) => vertical ? rect(-l.w / 2, -l.h / 2 + from / 1440 * l.h, l.w, dur / 1440 * l.h, fill)
        : rect(-l.w / 2 + from / 1440 * l.w, -l.h / 2, dur / 1440 * l.w, l.h, fill);
      items.push(bar(0, 1440, '#28323C'));
      for (const seg of snap.snapshot?.days.find(day => day.date === local.date)?.segments ?? []) {
        const endPast = Math.min(local.minute, seg.to), startFuture = Math.max(local.minute, seg.from);
        if (seg.from < endPast) items.push(bar(seg.from, endPast - seg.from, p.past));
        if (startFuture < seg.to) items.push(bar(startFuture, seg.to - startFuture, p[seg.kind]));
      }
      const at = local.minute / 1440;
      items.push(vertical ? line(-l.w / 2, -l.h / 2 + at * l.h, l.w / 2, -l.h / 2 + at * l.h, s.color, 5)
        : line(-l.w / 2 + at * l.w, -l.h / 2, -l.w / 2 + at * l.w, l.h / 2, s.color, 5));
    } else if (l.type === 'text') items.push(textItem(l.text, l));
    else if (l.type === 'bind.text') {
      const row = snap.snapshot?.upcoming.find(r => rowKey(r) === snap.next?.nextEventId && r.date === zonedParts(snap.next.nextStartAt, tz).date);
      let text = '';
      if (l.bind === 'date.today') text = local.date;
      else if (!snap.showSchedule) text = snap.message;
      else if (l.bind === 'next.countdown') text = countdownText(snap.next, local, tz);
      else if (l.bind === 'next.title') text = row ? (row.title ?? '') : (l.empty || '오늘 일정 없음');
      else if (l.bind === 'next.start') text = row ? hhmm(row.start) : '';
      else if (l.bind === 'next.place') text = row?.place ?? '';
      // 12.4·12.5 규칙 4: 지원 중단. 오류로 빠지지 않고 그 요소만 비워 그린다(4.15 수용 기준).
      else if (l.bind === 'leave.countdown') text = '';
      else if (l.bind === 'free.today') {
        const m = freeToday(snap.snapshot?.days.find(day => day.date === local.date)?.segments, local.minute);
        text = m === null ? (l.empty || '오늘은 비었어요') : `자정까지 빈 시간 ${duration(m)}`;
      }
      if (text) items.push(textItem(text, l));
    } else if (l.type === 'shape') {
      if (l.shape === 'line') items.push(line(-l.w / 2, -l.h / 2, l.w / 2, l.h / 2, l.stroke, l.strokeWidth));
      else if (l.shape === 'circle') items.push(ellipse(-l.w / 2, -l.h / 2, l.w, l.h, l.fill, l.stroke, l.strokeWidth));
      else items.push(rect(-l.w / 2, -l.h / 2, l.w, l.h, l.fill, l.shape === 'roundRect' ? l.radius : 0, l.stroke, l.strokeWidth));
    } else if (l.type === 'image') {
      const item = image(l.asset, -l.w / 2, -l.h / 2, l.w, l.h, { radius: l.radius, flipX: l.flipX, ...(l.crop ? { crop: l.crop } : {}),
        // P1 오려 내기: 요소 중심 기준 좌표의 닫힌 다각형으로 자른다(뒤집기와 무관하게 화면 기준).
        ...(l.mask ? { mask: l.mask.map((value, i) => i % 2 ? -l.h / 2 + value * l.h : -l.w / 2 + value * l.w) } : {}) });
      if (item) items.push(item);
      else if (preview) items.push(rect(-l.w / 2, -l.h / 2, l.w, l.h, '#666666'), textItem('이미지를 찾을 수 없음', { ...l, style: { size: 32, color: '#FFFFFF', font: 'builtin:sans', align: 'center', maxLines: 2 } }));
    } else if (l.type === 'path') for (const stroke of l.strokes) items.push({ op: 'polyline', color: stroke.color, width: stroke.width,
      points: stroke.points.map((value, i) => value - (i % 2 ? l.h : l.w) / 2) });
    layer(l.id, items, props);
  }
  if (!d || failureMessage) {
    const message = failureMessage ?? '디자인을 불러오지 못했어요. 앱에서 다시 적용해 주세요';
    layer('$message', [textItem(message, { w: width * .9, h: height * .3, style: { size: Math.min(width / 20, 32), color: '#FFFFFF', font: 'builtin:sans', align: 'center', maxLines: 4 } })], { x: width / 2, y: height / 2 });
  }
  if (!check.ok) {
    const margin = Math.max(40 * v.scale, safeInset ?? 0);
    const w = Math.max(1, Math.min(width * .8, width - 2 * margin)), h = Math.max(1, Math.min(height * .2, width * .25, height - 2 * margin)), size = Math.min(w / 3.25, h * .7);
    layer('$safeClock', [rect(-w / 2, -h / 2, w, h, '#000000'), textItem(hhmm(local.minute), { w, h,
      style: { size, color: '#FFFFFF', font: 'builtin:sans-bold', align: 'center', maxLines: 1 } })],
    { x: width / 2, y: Math.min(height / 2, margin + h / 2), dynamic: true });
  }
  return rounded({ version: 1, viewport: v, snapshotStatus: snap.status, clockCheck: check, next: snap.next, commands });
}
