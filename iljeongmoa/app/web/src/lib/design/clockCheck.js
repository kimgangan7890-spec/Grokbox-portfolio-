import { readDesign } from './document.js';
import { viewport, bounds, intersection, coveredArea, digitalSize } from './geometry.js';

const result = (status, failed = [], clockId = null) => ({ status, ok: status === 'pass', failed, clockId });
/** Pure, fail-closed check. assetStates are decode/hash/visibility results, never persisted claims. */
export function checkClock(input, screen, { assetStates = {}, coverage = coveredArea } = {}) {
  try {
    const parsed = readDesign(input);
    if (!parsed.design) return result('fail', ['DOCUMENT']);
    const v = viewport(screen.width, screen.height);
    // TODO(결정필요): 40 reference units is a provisional safe margin; device insets may enlarge it.
    const inset = screen.safeInset ?? 40 * v.scale;
    if (!Number.isFinite(inset) || inset < 0) throw new TypeError('INVALID_INSETS');
    const candidates = [];
    for (const [i, l] of parsed.design.layers.entries()) {
      // TODO(DQ-10): ring24 alone is not counted until the recognition policy is approved.
      if (!['clock.digital', 'clock.analog'].includes(l.type)) continue;
      const failed = []; let unavailable = false;
      if (!l.visible) failed.push('C2');
      if (l.opacity < 0.5) failed.push('C3');
      const box = bounds(l, v), inside = intersection(box, { x: 0, y: 0, w: v.width, h: v.height });
      const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
      if (inside.w * inside.h + 1e-7 < box.w * box.h * .95 || cx < inset || cx > v.width - inset || cy < inset || cy > v.height - inset) failed.push('C4');
      const imageHands = l.hourAsset !== undefined || l.minuteAsset !== undefined;
      const size = l.type === 'clock.digital' ? digitalSize(l) : Math.min(l.w, l.h);
      if (size * v.scale * 1000 / v.width + 1e-7 < (l.type === 'clock.digital' ? 56 : imageHands ? 280 : 220)) failed.push('C5');
      const covers = parsed.design.layers.slice(i + 1).filter(e => e.visible && e.opacity >= .3).map(e => bounds(e, v));
      try {
        const area = coverage(box, covers);
        if (!Number.isFinite(area)) throw new Error('COVERAGE_UNAVAILABLE');
        if (area > box.w * box.h * .25 + 1e-7) failed.push('C6');
      } catch { unavailable = true; failed.push('C6'); }
      if (imageHands) {
        for (const key of ['hourAsset', 'minuteAsset']) {
          const a = parsed.design.assets.find(a => a.id === l[key]);
          const state = a && assetStates[a.id];
          if (!a || state?.status === 'fail' || state?.visible === false) failed.push('ASSET');
          else if (state?.status !== 'pass' || state.visible !== true) { unavailable = true; failed.push('ASSET'); }
        }
        // P1 custom-hand rendering/readability V29 is not implemented: never certify it yet.
        if (!failed.includes('ASSET')) { unavailable = true; failed.push('HAND_READABILITY'); }
      }
      // TODO(DQ-11): C7 warning/block policy is undecided; C1-C6 status does not certify contrast.
      const candidate = result(unavailable ? 'unavailable' : failed.length ? 'fail' : 'pass', [...new Set(failed)], l.id);
      if (candidate.ok) return candidate;
      candidates.push(candidate);
    }
    return candidates.find(c => c.status === 'unavailable') ?? candidates[0] ?? result('fail', ['C1']);
  } catch { return result('unavailable', ['CHECK_ERROR']); }
}
