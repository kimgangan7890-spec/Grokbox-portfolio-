// WP-7 A(파일 공유)·가져오기, WP-8 파일 공유 범위(권리 확인·공유 규칙 안내). 서버·링크·코드(B)는 만들지 않는다.
// TODO(DQ-13): 공유 경로는 PRD 제안(A 파일 먼저)만 구현. B 링크·코드와 이미지 포함 범위는 미정.
import { readDesign, serializeDesign, readFailure, FAILURE_TEXT, LIMITS } from './document.js';
import { checkClock } from './clockCheck.js';
import { verifyAsset } from './assets.js';
import { writeZip, readZip } from './zip.js';
import { REFERENCE_SCREEN } from './editor.js';

export const PACKAGE_EXT = '.ilmoa-design';
// TODO(확인 필요): 메신저가 사용자 정의 MIME을 받는지 기기 확인 전. 보낼 때는 범용 형식을 쓴다.
export const PACKAGE_MIME = 'application/octet-stream';

// TODO(법적 검토 필요): 권리 확인·공유 규칙 문구는 PRD 3.8/3.9 문구 그대로이며 저작권법·정보통신망법 검토 전 임시 문구다.
export const SHARE_TEXT = Object.freeze({
  excluded: '내 일정·할 일·위치는 들어가지 않아요. 받는 사람 화면에는 받는 사람의 일정이 보여요',
  caution: '직접 쓴 글자, 그린 그림, 넣은 사진은 그대로 전달돼요. 이름·연락처·얼굴이 들어 있지 않은지 확인해 주세요',
  machineLimit: '여기에 쓴 개인정보는 앱이 자동으로 걸러내지 못해요',
  rights: '넣은 이미지는 내가 만들었거나 쓸 권리가 있어요. 다른 사람의 얼굴·이름·연락처가 들어 있지 않아요.',
  rules: '올리면 안 되는 것: 남의 저작물을 허락 없이 쓴 것, 다른 사람의 사진·개인정보, 음란·폭력·혐오 표현, 광고·사기. 어기면 내려가고 공유가 제한될 수 있어요.',
  fileReport: '파일로 받은 디자인은 일정모아 서버를 거치지 않아 내릴 수 없어요. 보관함에서 지울 수 있어요',
});
// WP-8 화면 2: 공유 규칙 안내는 처음 공유할 때 1회(파일 공유·인증샷 공유가 같은 기록을 쓴다).
export const SHARE_RULES_KEY = 'ilmoa.shareRulesSeen';
export const shareRulesSeen = (storage = globalThis.localStorage) => { try { return storage?.getItem(SHARE_RULES_KEY) === '1'; } catch { return false; } };
export const markShareRulesSeen = (storage = globalThis.localStorage) => { try { storage?.setItem(SHARE_RULES_KEY, '1'); } catch { /* 다음에 다시 안내 */ } };
export const SHARE_BLOCK_TEXT = Object.freeze({
  clock: '시계가 보여야 공유할 수 있어요', rights: '이미지 권리 확인에 체크해 주세요', rightsUnknown: '권리를 모르는 이미지가 있어요. 이미지마다 권리를 표시해 주세요',
  rulesNotice: '공유 규칙 안내를 확인해 주세요', asset: '이미지 파일을 확인하지 못했어요', draft: '초안은 공유할 수 없어요. 먼저 저장해 주세요',
  tooLarge: '디자인이 너무 커서 보낼 수 없어요', invalid: '공유할 수 없는 디자인이에요', update: '앱을 업데이트해야 공유할 수 있어요',
});

/** S8: 공유 전 확인 화면에 보여 줄 "들어가는 것" 목록. 사람이 쓴 글자는 전부 보여 준다. */
export function shareReview(input) {
  const { design } = readDesign(input);
  if (!design) return null;
  const texts = [];
  if (design.name) texts.push({ where: '디자인 이름', value: design.name });
  for (const l of design.layers) {
    if (l.type === 'text' && l.text) texts.push({ where: '고정 글자', layerId: l.id, value: l.text });
    if (l.type === 'bind.text' && l.empty) texts.push({ where: '비었을 때 글자', layerId: l.id, value: l.empty });
    if (l.name) texts.push({ where: '레이어 이름', layerId: l.id, value: l.name });
  }
  return { name: design.name, authorNick: design.author?.nick ?? '', texts,
    images: design.assets.map(a => ({ id: a.id, w: a.w, h: a.h, claim: a.rights.claim })),
    hasDrawing: design.layers.some(l => l.type === 'path' && l.strokes.length),
    needsRightsConfirm: design.assets.length > 0,
    unknownRights: design.assets.filter(a => a.rights.claim === 'unknown').map(a => a.id) };
}

/** 고정 글자에 내 일정 제목·장소와 같은 글자가 있으면 알린다(막지 않는다 — S8은 사람이 확인). */
export function privateTextWarnings(review, events = []) {
  const secrets = [...new Set(events.flatMap(e => [e.title, e.placeName, e.location]).filter(v => typeof v === 'string' && [...v.trim()].length >= 2).map(v => v.trim()))];
  return review.texts.filter(t => secrets.some(s => t.value.includes(s))).map(t => ({ ...t, message: '내 일정과 같은 글자가 들어 있어요' }));
}

export function shareFileName(name) {
  const safe = [...String(name ?? '')].filter(c => /[\p{L}\p{N} _-]/u.test(c)).join('').trim().replace(/\s+/g, '_').slice(0, 30);
  return (safe || 'design') + PACKAGE_EXT;
}
const isWebp = b => b instanceof Uint8Array && b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP';
const freshExportId = () => 'x' + Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(36).padStart(2, '0')).join('').slice(0, 12);

/**
 * WP-7 규칙 1·2: 공유 직전 전체 검사를 다시 하고, S1~S9를 지켜 그 자리에서 새로 만든다.
 * assetBytes: Map(assetId → Uint8Array, 디자인 폴더에서 읽은 것). thumb: 샘플 일정으로 그린 WebP(S3) 또는 없음.
 */
export async function buildSharePackage({ design: input, assetBytes = new Map(), thumb = null, authorNick = '', rightsConfirmed = false,
  rulesAcknowledged = false, isDraft = false, verify = verifyAsset, exportId = freshExportId } = {}) {
  if (isDraft) return { status: 'blocked', reason: 'draft', message: SHARE_BLOCK_TEXT.draft };
  const parsed = readDesign(input);
  if (!parsed.design) return { status: 'blocked', reason: 'invalid', message: SHARE_BLOCK_TEXT.invalid };
  if (parsed.warnings.includes('UPDATE_RENDERER')) return { status: 'blocked', reason: 'update', message: SHARE_BLOCK_TEXT.update };
  const d = parsed.design;
  const states = {};
  for (const a of d.assets) {
    const bytes = assetBytes.get(a.id);
    try { states[a.id] = { status: bytes ? (await verify(a, bytes)).status : 'fail' }; } catch { states[a.id] = { status: 'unavailable' }; }
  }
  const check = checkClock(d, REFERENCE_SCREEN, { assetStates: states });
  if (!check.ok) return { status: 'blocked', reason: 'clock', check, message: SHARE_BLOCK_TEXT.clock };
  if (Object.values(states).some(s => s.status !== 'pass')) return { status: 'blocked', reason: 'asset', message: SHARE_BLOCK_TEXT.asset };
  if (d.assets.length) {
    // WP-8: 이미지가 있으면 체크 1개 + 처음 공유 때 규칙 안내 확인, 권리 'unknown'이 없어야 한다(WP-5 rights).
    if (d.assets.some(a => a.rights.claim === 'unknown')) return { status: 'blocked', reason: 'rightsUnknown', message: SHARE_BLOCK_TEXT.rightsUnknown };
    if (!rightsConfirmed) return { status: 'blocked', reason: 'rights', message: SHARE_BLOCK_TEXT.rights };
    if (!rulesAcknowledged) return { status: 'blocked', reason: 'rulesNotice', message: SHARE_BLOCK_TEXT.rulesNotice };
  }
  const nick = String(authorNick ?? '').trim();
  // S2: 허용 필드만 새로 만든다. 보낸 사람 보관함 id 대신 새 id, 권리 메모(자유 글)는 비운다, 별명만(S5).
  const out = { ...d, id: exportId(), assets: d.assets.map(a => ({ ...a, file: `assets/${a.id}.webp`, rights: { claim: a.rights.claim, note: '' } })) };
  delete out.author;
  if (nick) out.author = { nick: [...nick].slice(0, 30).join('') };
  let json;
  try { json = serializeDesign(out); } catch { return { status: 'blocked', reason: 'invalid', message: SHARE_BLOCK_TEXT.invalid }; }
  const files = [{ path: 'design.json', bytes: new TextEncoder().encode(json) }];
  if (thumb && isWebp(thumb)) files.push({ path: 'thumb.webp', bytes: thumb });
  for (const a of d.assets) files.push({ path: `assets/${a.id}.webp`, bytes: assetBytes.get(a.id) });
  const bytes = writeZip(files);
  if (bytes.length > LIMITS.packed) return { status: 'blocked', reason: 'tooLarge', message: SHARE_BLOCK_TEXT.tooLarge };
  return { status: 'ok', bytes, fileName: shareFileName(d.name), mime: PACKAGE_MIME, review: shareReview(out) };
}

/**
 * WP-7 ② 규칙 1: WP-5 크기·보안 검사 → WP-4 검사. 실패해도 앱이 죽지 않고 이유 코드만 돌려준다.
 * 압축 안 파일은 메모리에서만 다루므로 경로 공격으로 디자인 폴더 밖에 파일이 생길 수 없다.
 */
export async function readSharePackage(bytes, { newId, verify = verifyAsset, inflateRaw, screen = REFERENCE_SCREEN } = {}) {
  const reject = reason => ({ status: 'rejected', reason, message: FAILURE_TEXT[reason] ?? FAILURE_TEXT.BROKEN });
  if (!(bytes instanceof Uint8Array)) return reject('BROKEN');
  if (bytes.length > LIMITS.packed) return reject('TOO_LARGE');
  // 백업(JSON) 등 다른 파일을 고른 경우(WP-5 실패 화면 "일정모아 디자인 파일이 아니에요").
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4B || bytes[2] !== 3 || bytes[3] !== 4) return reject('NOT_DESIGN');
  let entries;
  try { entries = await readZip(bytes, inflateRaw ? { inflateRaw } : {}); }
  catch (e) { return reject(readFailure(e?.message)); }
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(entries.get('design.json')); } catch { return reject('BROKEN'); }
  const parsed = readDesign(text);
  if (!parsed.design) return reject(parsed.reason ?? 'BROKEN');
  const d = parsed.design, assets = new Map(), states = {}, missing = [];
  for (const a of d.assets) {
    const data = a.file === `assets/${a.id}.webp` ? entries.get(a.file) : undefined;
    let status = 'fail';
    if (data) { try { const r = await verify(a, data); status = r.status; r.bitmap?.close?.(); } catch { status = 'unavailable'; } }
    states[a.id] = { status };
    if (status === 'pass') assets.set(a.id, data); else missing.push(a.id);
  }
  // 이미지 일부 손상: 디자인은 열되 그 이미지만 뺀다(WP-5 실패 화면). 시계 바늘 자산은 남겨 검사가 실패하게 둔다.
  const layers = d.layers.filter(l => !(l.type === 'image' && missing.includes(l.asset)))
    .map(l => l.type === 'bg' && l.fill.kind === 'image' && missing.includes(l.fill.asset) ? { ...l, fill: { kind: 'solid', color: d.canvas.bleed } } : l);
  const handAssets = new Set(d.layers.flatMap(l => [l.hourAsset, l.minuteAsset]).filter(Boolean));
  const design = { ...d, id: newId ?? d.id, layers, assets: d.assets.filter(a => assets.has(a.id) || handAssets.has(a.id)) };
  const check = checkClock(design, screen, { assetStates: states });
  const warnings = [...parsed.warnings, ...(missing.length ? ['MISSING_ASSETS'] : [])];
  const thumb = entries.get('thumb.webp');
  return { status: 'ok', design, assets, thumb: isWebp(thumb) ? thumb : null, check, warnings, missingAssets: missing.length,
    info: { name: design.name, authorNick: design.author?.nick ?? '', images: assets.size, bytes: bytes.length } };
}
