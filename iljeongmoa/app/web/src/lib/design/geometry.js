export function viewport(width, height) {
  if (![width, height].every(v => Number.isFinite(v) && v > 0)) throw new TypeError('INVALID_SCREEN');
  const scale = Math.min(width / 1000, height / 2000);
  return { width, height, scale, offsetX: (width - 1000 * scale) / 2, offsetY: (height - 2000 * scale) / 2 };
}
export function bounds(l, v) {
  if (l.type === 'bg') return { x: 0, y: 0, w: v.width, h: v.height };
  const a = l.rot * Math.PI / 180;
  const extra = l.type === 'ring24' && l.nextCountdownPlacement === 'below' ? 120 : 0;
  const w = (Math.abs(Math.cos(a)) * l.w + Math.abs(Math.sin(a)) * (l.h + extra)) * v.scale;
  const h = (Math.abs(Math.sin(a)) * l.w + Math.abs(Math.cos(a)) * (l.h + extra)) * v.scale;
  return { x: v.offsetX + (l.x - Math.sin(a) * extra / 2) * v.scale - w / 2,
    y: v.offsetY + (l.y + Math.cos(a) * extra / 2) * v.scale - h / 2, w, h };
}
export function intersection(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) };
}
// Exact union of conservative AABBs, so overlapping covers are not counted twice.
export function coveredArea(box, covers) {
  const clipped = covers.map(c => intersection(box, c)).filter(c => c.w > 0 && c.h > 0);
  const xs = [...new Set(clipped.flatMap(c => [c.x, c.x + c.w]))].sort((a, b) => a - b);
  let total = 0;
  for (let i = 0; i < xs.length - 1; i++) {
    const intervals = clipped.filter(c => c.x <= xs[i] && c.x + c.w >= xs[i + 1]).map(c => [c.y, c.y + c.h]).sort((a, b) => a[0] - b[0]);
    let end = -Infinity, height = 0;
    for (const [a, b] of intervals) { height += Math.max(0, b - Math.max(a, end)); end = Math.max(end, b); }
    total += (xs[i + 1] - xs[i]) * height;
  }
  return total;
}
export function digitalSize(l) {
  // Two Korean glyphs + space + maximum five ASCII time glyphs; must never ellipsize minutes.
  const advanceEm = l.style.format === 'a h:mm' ? 5.9 : 3.25;
  return Math.min(l.style.size, l.h / (l.showDate || l.showWeekday ? 2 : 1), l.w / advanceEm);
}
