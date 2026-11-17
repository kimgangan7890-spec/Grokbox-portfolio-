import { useEffect, useMemo, useRef, useState } from 'react';
import { largeDataFiles, createDesignStore } from '../lib/largeDataStore.js';
import { createDesignLibrary, loadAssets, LIBRARY_TEXT } from '../lib/design/library.js';
import { buildSharePackage, readSharePackage, shareReview, privateTextWarnings, SHARE_TEXT, shareRulesSeen, markShareRulesSeen } from '../lib/design/bundle.js';
import ProofShotSheet from './ProofShotSheet.jsx';
import { FAILURE_TEXT } from '../lib/design/document.js';
import { CHECK_TEXT } from '../lib/design/editor.js';
import { designPlatform, APPLY_TEXT } from '../lib/design/platform.js';
import { drawSample, renderThumb, decodeBitmaps } from '../lib/design/thumb.js';
import { PRIVACY_LEVELS, setPrivacy } from '../lib/wallpaperPrivacy.js';
import { createSnapshot } from '../lib/snapshot.js';
import DesignEditor from './DesignEditor.jsx';

const store = createDesignStore(largeDataFiles);
const rulesSeen = () => shareRulesSeen();
const markRulesSeen = () => markShareRulesSeen();
const reject = reason => FAILURE_TEXT[{ BUNDLE_SIZE: 'TOO_LARGE', TOO_LARGE: 'TOO_LARGE', NOT_DESIGN: 'NOT_DESIGN' }[reason] ?? 'BROKEN'];

function Thumb({ design, bitmaps }) {
  const ref = useRef(null);
  useEffect(() => { try { drawSample(ref.current, design, bitmaps ?? {}); } catch { /* 카드에 빈 그림 */ } }, [design, bitmaps]);
  return <canvas ref={ref} width="120" height="240" role="img" aria-label={`${design.name} 미리보기(샘플 일정)`} style={{ width: 120, height: 240, borderRadius: 8 }} />;
}

/** WP-1 디자인 보관함 + WP-7 공유·가져오기·적용 + WP-10 가리기 설정. */
export default function DesignLibrary({ data, commit, getState, onClose }) {
  const library = useMemo(() => createDesignLibrary({ files: largeDataFiles, store, getState, commit }), [getState, commit]);
  const [cards, setCards] = useState({}); // id → { status, design, bitmaps }
  const [editing, setEditing] = useState(null);
  const [resume, setResume] = useState(null);
  const [sharing, setSharing] = useState(null);
  const [importing, setImporting] = useState(null);
  const [proof, setProof] = useState(null); // WP-11 인증샷
  const [toast, setToast] = useState(null); // { text, action }
  const [busy, setBusy] = useState(false);
  const list = library.list();
  const screen = designPlatform.screen();
  const mySnapshot = useMemo(() => { try { return createSnapshot(data); } catch { return null; } }, [data]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const next = {};
      for (const e of list) {
        const status = await library.status(e.id);
        const opened = status.status === 'ok' && e.origin !== 'imported' ? await library.open(e.id) : null;
        const got = e.origin === 'imported' ? await store.getDesign(e.id) : null;
        const design = opened?.draft && e.draft ? opened.draft : opened?.saved ?? (got?.status === 'ok' ? got.body : null);
        let bitmaps = {};
        if (design?.assets?.length) { const r = await loadAssets(store, e.id, design, { keepBitmaps: true }); bitmaps = r.bitmaps; }
        next[e.id] = { ...status, design, bitmaps };
      }
      if (alive) setCards(next);
    })();
    return () => { alive = false; };
  }, [data.designIndex, library]); // eslint-disable-line react-hooks/exhaustive-deps

  const say = (text, action = null) => { setToast({ text, action }); setTimeout(() => setToast(t => t?.text === text ? null : t), 5000); };
  const receive = async r => {
    if (!r || r.status === 'none' || r.status === 'cancelled') return; // 고르기 취소: 아무 일 없음
    if (r.status !== 'ok') { say(reject(r.reason)); return; }
    const result = await readSharePackage(r.bytes, { screen, newId: `d_${Date.now().toString(36)}` });
    if (result.status !== 'ok') { say(result.message); return; }
    setImporting({ ...result, bitmaps: await decodeBitmaps(result.assets) });
  };
  useEffect(() => {
    void designPlatform.incoming().then(receive).catch(() => {});
    return designPlatform.onIncoming(() => { void designPlatform.incoming().then(receive).catch(() => {}); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const apply = async id => {
    setBusy(true);
    try {
      const r = await library.apply(id, screen);
      if (r.status !== 'applied') { say(r.message ?? LIBRARY_TEXT.BROKEN); return r; }
      const native = await designPlatform.openWallpaperPicker().catch(() => ({ status: 'unsupported' }));
      // WP-7 실패 화면: 라이브 배경화면 미지원 기기 → 인증샷(그림으로 저장) 대안. TODO(V32): 지원 판별 방법 기기 확인 전.
      if (native.status === 'unsupported') { say(APPLY_TEXT.unsupported, { label: APPLY_TEXT.unsupportedAlternative, run: () => startProof(id) }); return r; }
      say(APPLY_TEXT[native.status] ?? APPLY_TEXT.active, r.prev ? { label: '이전으로 되돌리기', run: async () => { const b = await library.revert(screen); say(b.status === 'applied' ? '이전 디자인으로 돌아갔어요' : (b.message ?? '되돌리지 못했어요')); } } : null);
      return r;
    } finally { setBusy(false); }
  };
  const edit = async id => {
    const r = await library.open(id);
    if (r.status === 'imported') {
      const dup = await library.duplicate(id);
      if (dup.status === 'ok') { say('복제본을 열었어요. 원본은 그대로예요'); return edit(dup.id); }
      say(dup.message ?? LIBRARY_TEXT.WRITE_FAILED); return undefined;
    }
    if (r.status !== 'ok') { say(r.message ?? (r.status === 'missing' ? LIBRARY_TEXT.MISSING : LIBRARY_TEXT.BROKEN)); return undefined; }
    if (r.draft && r.saved) { setResume({ id, ...r }); return undefined; }
    return openEditor(id, r.draft ?? r.saved);
  };
  const openEditor = async (id, design) => {
    const { states, bitmaps } = await loadAssets(store, id, design, { keepBitmaps: true });
    setEditing({ design, bitmaps, states });
  };
  const create = () => {
    const r = library.create();
    if (r.status !== 'ok') { say(r.message); return; }
    setEditing({ design: r.design, bitmaps: {}, states: {} });
  };
  const startShare = async id => {
    const e = library.entry(id), body = await store.getDesign(id);
    if (e?.draft && body.status !== 'ok') { say('초안은 공유할 수 없어요. 먼저 저장해 주세요'); return; }
    if (body.status !== 'ok') { say(LIBRARY_TEXT.MISSING); return; }
    if (e?.origin === 'imported') { say('받은 디자인은 복제해서 고친 뒤 공유할 수 있어요'); return; } // TODO(DQ-13): 재공유·원작자 표시는 마켓 논의와 함께
    const { bytes, bitmaps } = await loadAssets(store, id, body.body, { keepBitmaps: true });
    const review = shareReview(body.body);
    if (!review) { say(LIBRARY_TEXT.BROKEN); return; }
    setSharing({ id, design: body.body, bytes, bitmaps, review, nick: review.authorNick, rights: false, rulesAck: rulesSeen(), warnings: privateTextWarnings(review, data.events) });
  };
  const sendShare = async () => {
    setBusy(true);
    try {
      const s = sharing;
      const thumb = await renderThumb(s.design, s.bitmaps);
      const r = await buildSharePackage({ design: s.design, assetBytes: s.bytes, thumb, authorNick: s.nick, rightsConfirmed: s.rights, rulesAcknowledged: s.rulesAck });
      if (r.status !== 'ok') { say(r.check ? `${r.message} · ${r.check.failed.map(c => CHECK_TEXT[c]).filter(Boolean).join(', ')}` : r.message); return; }
      if (s.review.needsRightsConfirm) markRulesSeen();
      await designPlatform.share(r.bytes, r.fileName); // 공유 시트 취소도 아무 일 없음
      setSharing(null);
    } catch { say('보내지 못했어요'); } finally { setBusy(false); }
  };
  /** WP-11: 정식 저장된 판(design.json)으로만 만든다. 초안만 있으면 막는다(초안은 적용·공유 불가, WP-6). */
  const startProof = async id => {
    const body = await store.getDesign(id);
    if (body.status !== 'ok') {
      const opened = await library.open(id).catch(() => null);
      if (opened?.draft) { setProof({ design: opened.draft, bitmaps: {}, states: {}, isDraft: true }); return; }
      say(LIBRARY_TEXT.MISSING); return;
    }
    const { states, bitmaps } = await loadAssets(store, id, body.body, { keepBitmaps: true });
    setProof({ design: body.body, bitmaps, states, isDraft: false });
  };
  const remove = async id => {
    if (!window.confirm('이 디자인을 지울까요?')) return;
    const r = await library.remove(id);
    if (r.status === 'removed') say('디자인을 지웠어요', { label: '되돌리기', run: async () => { await library.restore(r.undo); if (r.undo.wasActive) await apply(id); } });
    else say(r.message ?? '지우지 못했어요');
  };
  const rename = id => { const name = window.prompt('이름 (1~30자)', library.entry(id)?.name ?? ''); if (name !== null && library.rename(id, name).status === 'invalid') say('이름은 30자까지예요'); };

  if (editing) return <DesignEditor design={editing.design} bitmaps={editing.bitmaps} assetStates={editing.states} library={library} store={store} mySnapshot={mySnapshot} appState={data}
    onClose={() => setEditing(null)} onApply={id => { setEditing(null); void apply(id); }} />;

  const wp = data.settings.wallpaper;
  return <section className="design-library">
    <button onClick={onClose}>설정으로 돌아가기</button>
    <h2>배경화면</h2>
    {data.activeDesignId && <p>적용 중: {library.entry(data.activeDesignId)?.name ?? '기본 디자인'}</p>}
    {!designPlatform.isAndroid() && <p className="note">
      {/* TODO(DQ-15): 브라우저 편집 제공 여부는 미정. 지금 웹은 개발 확인용이며 저장이 유지되지 않는다. */}
      배경화면 적용은 Android 앱에서만 돼요. 브라우저에서는 만든 디자인이 이 창을 닫으면 사라져요.</p>}
    <div className="editor-tools">
      <button onClick={create} disabled={!library.canCreate()}>새로 만들기</button>
      {/* 스타터에서 시작: 스타터 시안 제작은 이번 범위 밖 */}
      <button onClick={() => void designPlatform.pick().then(receive).catch(() => say('파일을 열지 못했어요'))}>가져오기(파일에서)</button>
    </div>
    {!library.canCreate() && <p className="note">{LIBRARY_TEXT.LIMIT}</p>}
    {!list.length && <p>내가 꾸민 화면이 폰 배경이 돼요. 시계만 있으면 뭐든 됩니다</p>}
    <div className="design-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
      {list.map(e => { const c = cards[e.id];
        const badge = e.id === data.activeDesignId ? '적용 중' : e.draft && !c?.saved ? '초안' : !e.clockOk ? '시계 없음 — 적용 불가' : e.origin === 'imported' ? '가져온 디자인' : e.draft ? '초안 있음' : '';
        return <article key={e.id} className="panel">
          {c?.design ? <Thumb design={c.design} bitmaps={c.bitmaps} /> : <p>{c?.status === 'missing' ? LIBRARY_TEXT.MISSING : c?.status === 'broken' ? LIBRARY_TEXT.BROKEN : '불러오는 중'}</p>}
          <strong>{e.name}</strong> <small>{new Date(e.updatedAt).toLocaleDateString()}</small>
          {badge && <span className="badge">{badge}</span>}
          <div className="editor-tools">
            {c?.status === 'ok' && <>
              <button onClick={() => void edit(e.id)}>편집</button>
              <button onClick={() => void apply(e.id)} disabled={busy || !e.clockOk}>적용</button>
              <button onClick={() => void library.duplicate(e.id).then(r => r.status !== 'ok' && say(r.message ?? '복제하지 못했어요'))}>복제</button>
              <button onClick={() => rename(e.id)}>이름 바꾸기</button>
              <button onClick={() => void startShare(e.id)} disabled={!e.clockOk}>공유</button>
              <button onClick={() => void startProof(e.id)}>인증샷</button>
              {e.origin === 'imported' && <button onClick={() => say(SHARE_TEXT.fileReport)}>신고</button>}
            </>}
            <button onClick={() => void remove(e.id)}>삭제</button>
          </div>
        </article>; })}
    </div>

    <h3>남에게 보이는 정도</h3>
    <div className="panel">
      {/* WP-10. TODO(DQ-6): 기본 단계 미정(PRD 제안 제목 표시). TODO(DQ-45): 위젯·알림에 같은 단계를 쓸지 미정. */}
      {PRIVACY_LEVELS.map(p => <label key={p.value}><input type="radio" name="privacy" checked={wp.privacy === p.value} onChange={() => commit(s => setPrivacy(s, p.value))} /> {p.label} <small>예: {p.example}</small></label>)}
      <p className="note">일정마다 "배경화면에서 가리기"를 켜면 어느 단계에서도 색만 보여요. 가져온 디자인에도 내 단계가 지켜져요.</p>
    </div>

    {resume && <div className="sheet" role="dialog" aria-label="초안 이어 하기">
      <p>저장 안 된 초안이 있어요. 이어서 할까요?</p>
      <button onClick={() => { const r = resume; setResume(null); void openEditor(r.id, r.draft); }}>이어서 하기</button>
      <button onClick={() => { const r = resume; setResume(null); void openEditor(r.id, r.saved); }}>저장된 판 열기</button>
    </div>}

    {sharing && <div className="sheet" role="dialog" aria-label="공유 전 확인">
      <h3>공유 전 확인</h3>
      <Thumb design={sharing.design} bitmaps={sharing.bitmaps} />
      <p>들어가는 것</p>
      <ul>{sharing.review.texts.map((t, i) => <li key={i}>{t.where}: {t.value}</li>)}
        <li>이미지 {sharing.review.images.length}장</li><li>손그림 {sharing.review.hasDrawing ? '있음' : '없음'}</li></ul>
      {sharing.warnings.map((w, i) => <p key={i} role="alert">{w.message}: {w.value}</p>)}
      <label>만든 사람 별명(선택) <input value={sharing.nick} maxLength={30} onChange={e => setSharing(s => ({ ...s, nick: e.target.value }))} /></label>
      <p className="note">{SHARE_TEXT.excluded}</p>
      <p className="note">{SHARE_TEXT.caution} {SHARE_TEXT.machineLimit}</p>
      {sharing.review.unknownRights.length > 0 && <p role="alert">권리를 모르는 이미지가 {sharing.review.unknownRights.length}장 있어요. 편집기에서 이미지마다 권리를 표시해 주세요</p>}
      {sharing.review.needsRightsConfirm && <>
        {/* TODO(법적 검토 필요): 권리 확인·공유 규칙 문구. */}
        <label><input type="checkbox" checked={sharing.rights} onChange={e => setSharing(s => ({ ...s, rights: e.target.checked }))} /> {SHARE_TEXT.rights}</label>
        {!rulesSeen() && <div className="panel"><p>{SHARE_TEXT.rules}</p>
          <label><input type="checkbox" checked={sharing.rulesAck} onChange={e => setSharing(s => ({ ...s, rulesAck: e.target.checked }))} /> 공유 규칙을 확인했어요</label></div>}
      </>}
      <button onClick={() => void sendShare()} disabled={busy}>파일로 보내기</button>
      {/* 링크 만들기(B)는 서버·로그인·신고 체계가 필요해 이번 범위 밖(TODO(DQ-13)) */}
      <button onClick={() => setSharing(null)}>취소</button>
    </div>}

    {importing && <div className="sheet" role="dialog" aria-label="가져온 디자인 미리보기">
      <h3>{importing.info.name}</h3>
      <Thumb design={importing.design} bitmaps={importing.bitmaps} />
      <p>{importing.info.authorNick && `만든 사람: ${importing.info.authorNick} · `}이미지 {importing.info.images}장 · {Math.ceil(importing.info.bytes / 1024)}KB</p>
      <p role="status">{importing.check.ok ? '시계 있음' : '시계 없음 — 고쳐야 적용할 수 있어요'}</p>
      {importing.missingAssets > 0 && <p role="alert">이미지 {importing.missingAssets}장을 불러오지 못했어요</p>}
      {importing.warnings.includes('UPDATE_RENDERER') && <p role="alert">{FAILURE_TEXT.UPDATE_RENDERER}</p>}
      <button onClick={async () => { const r = await library.addImported(importing); setImporting(null); say(r.status === 'ok' ? '보관함에 담았어요' : (r.message ?? '담지 못했어요')); }}>보관함에 담기</button>
      <button disabled={!importing.check.ok || busy} onClick={async () => { const r = await library.addImported(importing); setImporting(null); if (r.status === 'ok') await apply(r.id); else say(r.message ?? '담지 못했어요'); }}>바로 적용</button>
      <button onClick={() => say(SHARE_TEXT.fileReport)}>신고</button>
      <button onClick={() => setImporting(null)}>닫기</button>
    </div>}

    {proof && <ProofShotSheet design={proof.design} bitmaps={proof.bitmaps} assetStates={proof.states} appState={data} isDraft={proof.isDraft} onClose={() => setProof(null)} />}

    {toast && <div className="toast" role="status">{toast.text}{toast.action && <button onClick={() => { const a = toast.action; setToast(null); void a.run(); }}>{toast.action.label}</button>}</div>}
  </section>;
}
