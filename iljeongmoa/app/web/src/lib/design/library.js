// WP-1 보관함 · WP-6 저장/초안 · WP-7 ③ 적용. 파일은 STO-2(largeDataStore) 경계로만 쓰고,
// 색인(designIndex/activeDesignId/prevDesignId)은 앱 상태(STO-1)에 commit으로 넣는다.
// 화면·플러그인은 주입한다(순수 로직만 시험).
import { readDesign, serializeDesign } from './document.js';
import { checkClock } from './clockCheck.js';
import { verifyAsset } from './assets.js';
import { blankDesign, REFERENCE_SCREEN } from './editor.js';

// TODO(DQ-12): 시계 없는 초안 허용은 PRD 추천값(허용). 정식 저장·적용·공유는 이 값과 무관하게 검사를 통과해야 한다.
export const ALLOW_CLOCKLESS_DRAFT = true;
// TODO(DQ-17): 기기 보관함 저장 한도 N은 미정. null = 개수 제한 없음(기기 저장 공간이 실질 한도, PRD 3.7 규칙 5).
export const DESIGN_LIMIT = null;
// TODO(DQ-18): T10 백업에 디자인 본문·이미지·초안을 넣을지 미정. 이 모듈은 백업 형식을 바꾸지 않는다.
export const ACTIVE_PATH = 'wallpaper/active.json';
export const AUTOSAVE_MS = 5000; // WP-2 규칙 4 [제안]

export const LIBRARY_TEXT = Object.freeze({
  WRITE_FAILED: '저장하지 못했어요. 기기 저장 공간을 확인해 주세요',
  BLOCKED: '시계가 보여야 저장할 수 있어요',
  LIMIT: `디자인은 최대 ${DESIGN_LIMIT ?? 'N'}개까지 저장돼요. 안 쓰는 것을 지워 주세요`,
  MISSING: '파일을 찾을 수 없어요',
  BROKEN: '열 수 없는 디자인',
  IMPORTED: '가져온 디자인은 받은 그대로 보존돼요. 복제해서 고쳐 주세요',
  APPLY_BLOCKED: '시계가 보여야 적용할 수 있어요',
  NOT_SAVED: '저장된 판이 없어요. 시계 검사를 통과해 저장한 뒤 적용할 수 있어요',
  UPDATE_RENDERER: '앱을 업데이트해야 고칠 수 있어요',
});

const randomId = (prefix = 'd_') => prefix + Array.from(crypto.getRandomValues(new Uint8Array(8)), b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
const nameOk = n => typeof n === 'string' && [...n].length >= 1 && [...n].length <= 30;

/** 디자인 자산을 실제 바이트로 확인(해시·디코드·크기). 저장된 clockOk 같은 주장은 쓰지 않는다. */
export async function loadAssets(store, designId, design, { verify = verifyAsset, keepBitmaps = false } = {}) {
  const states = {}, bitmaps = {}, bytes = new Map();
  for (const a of design.assets) {
    try {
      const data = await store.getAsset(designId, a.id);
      if (!data) { states[a.id] = { status: 'fail' }; continue; }
      const r = await verify(a, data);
      states[a.id] = { status: r.status };
      if (r.status === 'pass') { bytes.set(a.id, data); if (keepBitmaps && r.bitmap) bitmaps[a.id] = r.bitmap; else r.bitmap?.close?.(); }
    } catch { states[a.id] = { status: 'unavailable' }; }
  }
  return { states, bitmaps, bytes };
}

export function createDesignLibrary({ files, store, getState, commit, now = () => new Date(), newId = randomId, verify = verifyAsset }) {
  const index = () => getState().designIndex ?? [];
  const entry = id => index().find(e => e.id === id) ?? null;
  const upsert = (e) => commit(s => {
    const list = (s.designIndex ?? []).filter(x => x.id !== e.id);
    return { ...s, designIndex: [...list, e] };
  });
  const draftPath = id => `designs/${id}/draft.json`;
  const fresh = () => { let id; do id = newId(); while (entry(id)); return id; };

  async function readBody(id, which = 'design') {
    if (which === 'draft') {
      const raw = await files.read(draftPath(id));
      if (raw === null) return { status: 'missing', design: null };
      const r = readDesign(raw); return r.design ? { status: 'ok', design: r.design, warnings: r.warnings } : { status: 'broken', design: null };
    }
    const got = await store.getDesign(id);
    if (got.status !== 'ok') return { status: got.status, design: null };
    const r = readDesign(got.body);
    return r.design ? { status: 'ok', design: r.design, warnings: r.warnings } : { status: 'broken', design: null };
  }

  const lib = {
    list: () => [...index()].sort((a, b) => (b.id === getState().activeDesignId) - (a.id === getState().activeDesignId) || b.updatedAt - a.updatedAt),
    entry,
    canCreate: () => DESIGN_LIMIT === null || index().length < DESIGN_LIMIT,
    create(name = '새 디자인') {
      if (!lib.canCreate()) return { status: 'limit', message: LIBRARY_TEXT.LIMIT };
      return { status: 'ok', design: blankDesign(fresh(), name, now()) };
    },
    /** 카드 상태: 파일 없음/깨짐 확인 포함(WP-1 실패 화면). */
    async status(id) {
      const e = entry(id); if (!e) return { status: 'missing' };
      const body = await readBody(id, 'design');
      if (body.status === 'ok') return { status: 'ok', saved: true };
      if (e.draft) { const d = await readBody(id, 'draft'); if (d.status === 'ok') return { status: 'ok', saved: false }; }
      return { status: body.status === 'missing' ? 'missing' : 'broken' };
    },
    /** 편집 열기: 초안이 있으면 이어 하기 여부를 화면이 묻는다. 가져온 디자인은 복제본을 열어야 한다. */
    async open(id) {
      const e = entry(id); if (!e) return { status: 'missing' };
      if (e.origin === 'imported') return { status: 'imported', message: LIBRARY_TEXT.IMPORTED };
      const saved = await readBody(id, 'design');
      const draft = e.draft ? await readBody(id, 'draft') : { status: 'missing' };
      if (saved.status !== 'ok' && draft.status !== 'ok') return { status: saved.status === 'missing' ? 'missing' : 'broken' };
      if ((saved.warnings ?? []).includes('UPDATE_RENDERER')) return { status: 'readOnly', message: LIBRARY_TEXT.UPDATE_RENDERER };
      return { status: 'ok', saved: saved.design, draft: draft.design };
    },
    /** WP-6 규칙 2: 자동 임시 저장. design.json(통과한 판)을 덮지 않는다. */
    async saveDraft(design) {
      const parsed = readDesign(design);
      if (!parsed.design) return { status: 'failed', reason: 'invalid' };
      const e = entry(parsed.design.id);
      if (e?.origin === 'imported') return { status: 'blocked', reason: 'imported', message: LIBRARY_TEXT.IMPORTED };
      if (!e && !lib.canCreate()) return { status: 'limit', message: LIBRARY_TEXT.LIMIT };
      if (!ALLOW_CLOCKLESS_DRAFT && !checkClock(parsed.design, REFERENCE_SCREEN).ok) return { status: 'blocked', reason: 'clock' };
      try { await files.writeAtomic(draftPath(parsed.design.id), serializeDesign(parsed.design)); }
      catch { return { status: 'failed', reason: 'write', message: LIBRARY_TEXT.WRITE_FAILED }; }
      upsert({ id: parsed.design.id, name: parsed.design.name, updatedAt: +now(), clockOk: e?.clockOk === true /* 마지막 정식 저장 판 기준 */, origin: e?.origin ?? 'mine', draft: true,
        ...(e?.importedFrom ? { importedFrom: e.importedFrom } : {}) });
      return { status: 'draft' };
    },
    /** WP-6 규칙 1: 정식 저장 = 전체 검사 pass(자산 실제 확인 포함). 실패·검사 불가면 아무것도 쓰지 않는다. */
    async save(design) {
      const parsed = readDesign(design);
      if (!parsed.design) return { status: 'failed', reason: 'invalid' };
      // 형식 버전은 readDesign이 쓰인 기능으로 정한다(P0만 쓰면 1).
      const d = { ...parsed.design, updatedAt: new Date(now()).toISOString() };
      d.createdAt ??= d.updatedAt;
      const e = entry(d.id);
      if (e?.origin === 'imported') return { status: 'blocked', reason: 'imported', message: LIBRARY_TEXT.IMPORTED };
      if (!e && !lib.canCreate()) return { status: 'limit', message: LIBRARY_TEXT.LIMIT };
      const { states } = await loadAssets(store, d.id, d, { verify });
      const check = checkClock(d, REFERENCE_SCREEN, { assetStates: states });
      if (!check.ok) return { status: 'blocked', reason: 'clock', check, message: LIBRARY_TEXT.BLOCKED };
      // 누락·손상 자산을 가리키는 디자인은 저장하지 않는다(받는 쪽에서 깨지지 않게).
      if (Object.values(states).some(s => s.status !== 'pass')) return { status: 'failed', reason: 'asset', states };
      try { await store.putDesign(d.id, JSON.parse(serializeDesign(d))); }
      catch { return { status: 'failed', reason: 'write', message: LIBRARY_TEXT.WRITE_FAILED }; }
      // 초안 파일은 지우지 않고 색인 draft:false로 무효화한다(통과한 판이 최신).
      upsert({ id: d.id, name: d.name, updatedAt: +now(), clockOk: true, origin: e?.origin ?? 'mine', draft: false });
      return { status: 'saved', design: d, check };
    },
    async duplicate(id) {
      const e = entry(id); if (!e) return { status: 'missing' };
      if (!lib.canCreate()) return { status: 'limit', message: LIBRARY_TEXT.LIMIT };
      let body = await readBody(id, 'design');
      if (body.status !== 'ok' && e.draft) body = await readBody(id, 'draft');
      if (body.status !== 'ok') return { status: body.status };
      const copyId = fresh(), name = [...`${e.name} 복사`].slice(0, 30).join('');
      const d = { ...body.design, id: copyId, name, createdAt: new Date(now()).toISOString(), updatedAt: new Date(now()).toISOString() };
      try {
        for (const a of d.assets) { const bytes = await store.getAsset(id, a.id); if (bytes) await store.putAsset(copyId, a.id, bytes); }
        if (e.clockOk && !e.draft) await store.putDesign(copyId, JSON.parse(serializeDesign(d)));
        else await files.writeAtomic(draftPath(copyId), serializeDesign(d));
      } catch { return { status: 'failed', message: LIBRARY_TEXT.WRITE_FAILED }; }
      upsert({ id: copyId, name, updatedAt: +now(), clockOk: Boolean(e.clockOk && !e.draft), origin: 'mine', draft: !(e.clockOk && !e.draft) });
      return { status: 'ok', id: copyId };
    },
    /** WP-1 규칙 4: 1~30자, 비우면 "이름 없는 디자인 n". 색인 이름만 바꾸며 파일은 다음 저장 때 반영. */
    rename(id, name) {
      const e = entry(id); if (!e) return { status: 'missing' };
      let n = String(name ?? '').trim();
      if (!n) { let i = 1; while (index().some(x => x.name === `이름 없는 디자인 ${i}`)) i++; n = `이름 없는 디자인 ${i}`; }
      if (!nameOk(n)) return { status: 'invalid' };
      upsert({ ...e, name: n, updatedAt: +now() });
      return { status: 'ok', name: n };
    },
    /** WP-1 규칙 2: 색인에서 빼고 되돌리기용 항목을 돌려준다. 적용 중이면 기본 디자인(안전 시계)으로.
     * 파일 정리는 하지 않는다. TODO(결정필요): 보관함에서 지운 디자인 폴더의 실제 삭제 시점·방법. */
    async remove(id) {
      const e = entry(id); if (!e) return { status: 'missing' };
      const wasActive = getState().activeDesignId === id;
      if (wasActive) {
        try { await writeActive(null); } catch { return { status: 'failed', message: LIBRARY_TEXT.WRITE_FAILED }; }
      }
      commit(s => ({ ...s, designIndex: (s.designIndex ?? []).filter(x => x.id !== id),
        ...(wasActive ? { activeDesignId: null } : {}), ...(s.prevDesignId === id ? { prevDesignId: null } : {}) }));
      return { status: 'removed', undo: { entry: e, wasActive } };
    },
    async restore(undo) {
      if (!undo?.entry || entry(undo.entry.id)) return { status: 'skipped' };
      upsert(undo.entry);
      return { status: 'restored' };
    },
    /** WP-7 ②: 검증된 가져오기 결과를 새 id로 보관함에 넣는다(원본 보존, origin imported). */
    async addImported(result, { importedFrom } = {}) {
      if (result?.status !== 'ok' || !result.design) return { status: 'failed' };
      if (!lib.canCreate()) return { status: 'limit', message: LIBRARY_TEXT.LIMIT };
      const id = entry(result.design.id) ? fresh() : result.design.id;
      const d = { ...result.design, id };
      try {
        for (const a of d.assets) if (result.assets.has(a.id)) await store.putAsset(id, a.id, result.assets.get(a.id));
        await store.putDesign(id, JSON.parse(serializeDesign(d)));
      } catch { return { status: 'failed', message: LIBRARY_TEXT.WRITE_FAILED }; }
      upsert({ id, name: d.name, updatedAt: +now(), clockOk: result.check?.ok === true, origin: 'imported', draft: false,
        ...(typeof importedFrom === 'string' ? { importedFrom } : {}) });
      return { status: 'ok', id };
    },
    /** WP-7 ③ 규칙 1: 이 기기 화면 크기로 전체 검사(자산 실제 확인). 통과한 판(design.json)만 적용한다. */
    async apply(id, screen) {
      const e = entry(id); if (!e) return { status: 'missing' };
      const body = await readBody(id, 'design');
      if (body.status === 'missing') return { status: 'blocked', reason: 'not-saved', message: LIBRARY_TEXT.NOT_SAVED };
      if (body.status !== 'ok') return { status: 'broken', message: LIBRARY_TEXT.BROKEN };
      const { states } = await loadAssets(store, id, body.design, { verify });
      const check = checkClock(body.design, screen, { assetStates: states });
      if (!check.ok) return { status: 'blocked', reason: 'clock', check, message: LIBRARY_TEXT.APPLY_BLOCKED };
      const prev = getState().activeDesignId;
      try { await writeActive(id); } catch { return { status: 'failed', message: LIBRARY_TEXT.WRITE_FAILED }; }
      // activeDesignId 변경은 appPersistence의 'design-applied'로 스냅샷을 한 번 다시 쓴다(SNAP-2).
      commit(s => ({ ...s, activeDesignId: id, prevDesignId: prev && prev !== id ? prev : s.prevDesignId }));
      if (e.clockOk !== true && e.origin === 'imported') upsert({ ...e, clockOk: true });
      return { status: 'applied', prev, check };
    },
    /** 가이드 2.9 되돌리기 1탭: prevDesignId를 다시 적용. */
    async revert(screen) {
      const prev = getState().prevDesignId;
      if (!prev || !entry(prev)) return { status: 'missing' };
      return lib.apply(prev, screen);
    },
  };
  async function writeActive(designId) {
    // WallpaperFiles.kt가 읽는 형식. designId null = 기본 화면(안전 시계).
    await files.writeAtomic(ACTIVE_PATH, JSON.stringify({ schema: 'ilmoa.wallpaper.active', version: 1, designId }));
  }
  return lib;
}

/** 이미지 넣기(S4): 다시 인코딩한 바이트를 디자인 폴더에 먼저 복사하고 자산 정보를 돌려준다. */
export async function ingestImage(store, designId, assetId, encoded, { digest = b => crypto.subtle.digest('SHA-256', b) } = {}) {
  const sha256 = [...new Uint8Array(await digest(encoded.bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
  await store.putAsset(designId, assetId, encoded.bytes);
  return { id: assetId, w: encoded.w, h: encoded.h, bytes: encoded.bytes.length, sha256 };
}
