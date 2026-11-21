// S3: 미리보기 그림·공유 thumb.webp는 고정 샘플 일정으로만 그린다. 내 스냅샷·일정 저장소를 읽지 않는다.
import { createRenderPlan } from './renderPlan.js';
import { renderCanvas } from './canvasRenderer.js';
import { sampleSnapshot } from './samples.js';
import { deviceTimeZone, zonedParts } from '../dayTime.js';

export function samplePlan(design, { width, height, now = new Date(), assetStates = {}, preview = true, snapshot } = {}) {
  const tz = deviceTimeZone(), date = zonedParts(now, tz).date;
  return createRenderPlan({ design, snapshot: snapshot === undefined ? sampleSnapshot(date, tz, new Date(Math.floor(+now / 60000) * 60000).toISOString()) : snapshot,
    now, tz, width, height, assetStates, preview });
}
export function drawSample(canvas, design, bitmaps = {}, options = {}) {
  const states = Object.fromEntries(Object.keys(bitmaps).map(id => [id, { status: 'pass' }]));
  const plan = samplePlan(design, { width: canvas.width, height: canvas.height, assetStates: states, ...options });
  renderCanvas(canvas.getContext('2d'), plan, bitmaps);
  return plan;
}
/** 250×500 WebP. 실패하면 null(꾸러미는 thumb 없이도 열린다). */
export async function renderThumb(design, bitmaps = {}) {
  try {
    const canvas = Object.assign(document.createElement('canvas'), { width: 250, height: 500 });
    drawSample(canvas, design, bitmaps, { preview: false });
    const blob = await new Promise(r => canvas.toBlob(r, 'image/webp', 0.8));
    return blob?.type === 'image/webp' ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch { return null; }
}
export async function decodeBitmaps(bytesMap) {
  const out = {};
  for (const [id, bytes] of bytesMap) { try { out[id] = await createImageBitmap(new Blob([bytes], { type: 'image/webp' })); } catch { /* 건너뜀 */ } }
  return out;
}
