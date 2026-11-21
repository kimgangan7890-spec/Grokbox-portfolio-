// WP-11 인증샷(WP-7 길 C): 디자인을 PNG 한 장으로 저장·공유한다. 받은 사람은 적용할 수 없다(디자인 파일이 아니다).
// 저장하는 것 없음(색인·서버에 남기지 않는다). 그림은 검토된 렌더 계획(그릴 항목 목록)만 실행한다.
import { readDesign } from './document.js';
import { checkClock } from './clockCheck.js';
import { createRenderPlan, textItem } from './renderPlan.js';
import { renderCanvas } from './canvasRenderer.js';
import { sampleSnapshot } from './samples.js';
import { createSnapshot } from '../snapshot.js';
import { deviceTimeZone, zonedParts } from '../dayTime.js';

// TODO(DQ-9): 워터마크 기본값은 PRD 원문 추천 없음. 선택지 첫 번째("작게 기본 켬")를 임시 기본값으로 둔다.
export const WATERMARK_DEFAULT = true;
// TODO(DQ-13): 공유 코드 워터마크는 링크 공유(B)가 있을 때만 넣을 수 있다. B가 없어 글자 워터마크만 둔다.
export const WATERMARK_TEXT = 'iljeongmoa';
export const PROOF_MIME = 'image/png';

export const PROOF_TEXT = Object.freeze({
  draft: '초안은 인증샷을 만들 수 없어요. 먼저 저장해 주세요',
  clock: '시계가 보여야 인증샷을 만들 수 있어요',
  invalid: '인증샷을 만들 수 없는 디자인이에요',
  update: '앱을 업데이트해야 인증샷을 만들 수 있어요',
  mineConfirm: '내 일정 제목이 그림에 들어가요',
  failed: '그림을 만들지 못했어요',
  saveFailed: '저장하지 못했어요',
  saved: '그림을 저장했어요',
  shareAlternative: '공유로 보내기',
  notApplicable: '받은 사람은 이 그림을 배경화면으로 적용할 수 없어요. 그대로 쓰게 하려면 디자인 파일로 공유해 주세요',
  // WP-7 실패 화면: 라이브 배경화면 미지원 기기 대안. TODO(V32): 앱에서 지원 여부를 판별하는 방법은 기기 확인 전.
  unsupported: '이 기기에서는 움직이는 배경화면을 쓸 수 없어요. 대신 인증샷(그림)으로 저장할 수 있어요',
});

/** WP-11 실패 화면 3행 + WP-6: 초안·시계 검사 실패 디자인은 인증샷도 만들 수 없다. */
export function proofShotGate({ design, isDraft = false, screen, assetStates = {} }) {
  if (isDraft) return { ok: false, reason: 'draft', message: PROOF_TEXT.draft };
  const parsed = readDesign(design);
  if (!parsed.design) return { ok: false, reason: 'invalid', message: PROOF_TEXT.invalid };
  if (parsed.warnings.includes('UPDATE_RENDERER')) return { ok: false, reason: 'update', message: PROOF_TEXT.update };
  const check = checkClock(parsed.design, screen, { assetStates });
  if (!check.ok) return { ok: false, reason: 'clock', check, message: PROOF_TEXT.clock };
  return { ok: true, check };
}

/** WP-8 공유 규칙 안내(처음 1회): 남의 이미지(내가 만들었다고 표시하지 않은 이미지)가 든 디자인을 공유할 때. 저장에는 묻지 않는다. */
export function proofNeedsRulesNotice(design, rulesSeen) {
  const d = readDesign(design).design;
  return !rulesSeen && Boolean(d?.assets.some(a => a.rights.claim !== 'self'));
}

/**
 * 인증샷 렌더 계획. 기본은 샘플 일정(S3·WP-10 규칙 8: 내 스냅샷을 읽지 않는다).
 * "내 일정"은 확인을 받은 뒤에만, 앱 상태에서 WP-10 가리기 단계를 적용한 스냅샷(createSnapshot)으로 그린다.
 * 시계는 찍는 순간(now)의 분 시각으로 멈춘다.
 */
export function proofShotPlan({ design, source = 'sample', appState = null, mineConfirmed = false, watermark = WATERMARK_DEFAULT,
  now = new Date(), tz = deviceTimeZone(), width, height, assetStates = {}, isDraft = false }) {
  const gate = proofShotGate({ design, isDraft, screen: { width, height }, assetStates });
  if (!gate.ok) return { status: 'blocked', ...gate };
  let snapshot;
  if (source === 'mine') {
    if (!mineConfirmed) return { status: 'blocked', reason: 'mineConfirm', message: PROOF_TEXT.mineConfirm };
    try { snapshot = appState ? createSnapshot(appState, { now, tz }) : null; } catch { snapshot = null; }
  } else snapshot = sampleSnapshot(zonedParts(now, tz).date, tz, new Date(Math.floor(+now / 60000) * 60000).toISOString());
  const plan = createRenderPlan({ design, snapshot, now, tz, width, height, assetStates, preview: false });
  if (watermark) {
    // 작은 글자, 화면 오른쪽 아래 안전 여백 안. 시계 검사는 이미 통과했으므로 안전 시계 위를 덮지 않는다.
    const size = Math.max(12, Math.round(Math.min(width, height) * 0.03)), margin = Math.max(16, size);
    const w = Math.min(width - 2 * margin, size * 8), h = size * 1.6;
    plan.commands.push({ op: 'layer', id: '$watermark', x: width - margin - w / 2, y: height - margin - h / 2, scale: 1, rot: 0, opacity: 0.6, dynamic: false, clip: null,
      items: [textItem(WATERMARK_TEXT, { w, h, style: { size, color: '#FFFFFF', font: 'builtin:sans', align: 'right', maxLines: 1 } })] });
  }
  return { status: 'ok', plan, source: source === 'mine' ? 'mine' : 'sample' };
}

const defaultCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
/** 계획 → PNG 바이트. 캔버스는 계획 실행자일 뿐이다(canvasRenderer). */
export async function renderProofShot(plan, bitmaps = {}, { makeCanvas = defaultCanvas, render = renderCanvas } = {}) {
  const canvas = makeCanvas(plan.viewport.width, plan.viewport.height);
  render(canvas.getContext('2d'), plan, bitmaps);
  const blob = await new Promise(r => canvas.toBlob(r, PROOF_MIME));
  if (!blob || blob.type !== PROOF_MIME) throw new Error('PNG_ENCODE');
  return new Uint8Array(await blob.arrayBuffer());
}

/** WP-11 실패 화면 1행: 그림 만들기 실패(메모리)면 해상도를 낮춰 한 번 더. 그래도 안 되면 "그림을 만들지 못했어요". */
export async function makeProofShot(options, { bitmaps = {}, ...deps } = {}) {
  for (const factor of [1, 0.5]) {
    const width = Math.max(1, Math.round(options.width * factor)), height = Math.max(1, Math.round(options.height * factor));
    const r = proofShotPlan({ ...options, width, height });
    if (r.status !== 'ok') return r;
    try { return { status: 'ok', bytes: await renderProofShot(r.plan, bitmaps, deps), plan: r.plan, width, height, fileName: proofFileName(options.now) }; }
    catch { /* 다음 해상도 */ }
  }
  return { status: 'failed', reason: 'render', message: PROOF_TEXT.failed };
}

export function proofFileName(now = new Date()) {
  const t = new Date(now), p = n => String(n).padStart(2, '0');
  return `iljeongmoa_${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}_${p(t.getHours())}${p(t.getMinutes())}.png`;
}
