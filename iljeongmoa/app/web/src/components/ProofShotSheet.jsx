import { useEffect, useMemo, useRef, useState } from 'react';
import { proofShotPlan, makeProofShot, proofNeedsRulesNotice, PROOF_TEXT, WATERMARK_DEFAULT } from '../lib/design/proofShot.js';
import { renderCanvas } from '../lib/design/canvasRenderer.js';
import { designPlatform, proofPlatform } from '../lib/design/platform.js';
import { SHARE_TEXT, shareRulesSeen, markShareRulesSeen } from '../lib/design/bundle.js';
import { CHECK_TEXT } from '../lib/design/editor.js';

const PREVIEW_W = 180;

/**
 * WP-11 인증샷 화면: 그림 미리보기, "샘플 일정 / 내 일정"(기본 샘플), 워터마크 켬·끔, 저장 / 공유.
 * 보관함 카드 메뉴와 편집기 미리보기에서 연다. 저장하는 것 없음(색인·서버에 남기지 않는다).
 */
export default function ProofShotSheet({ design, bitmaps = {}, assetStates = {}, appState = null, isDraft = false, onClose }) {
  const screen = useMemo(() => designPlatform.screen(), []);
  const [now] = useState(() => new Date()); // 시계는 찍는 순간의 시각으로 멈춘다(규칙 1)
  const [source, setSource] = useState('sample');
  const [mineConfirmed, setMineConfirmed] = useState(false);
  const [watermark, setWatermark] = useState(WATERMARK_DEFAULT); // TODO(DQ-9)
  const [rulesAck, setRulesAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const canvas = useRef(null);
  const states = useMemo(() => ({ ...Object.fromEntries(Object.keys(bitmaps).map(id => [id, { status: 'pass' }])), ...assetStates }), [bitmaps, assetStates]);
  const options = { design, source, appState, mineConfirmed, watermark, now, width: screen.width, height: screen.height, assetStates: states, isDraft };
  const previewH = Math.round(PREVIEW_W * screen.height / screen.width);
  const preview = useMemo(() => proofShotPlan({ ...options, width: PREVIEW_W, height: previewH }),
    [design, source, appState, mineConfirmed, watermark, now, states, isDraft, previewH]); // eslint-disable-line react-hooks/exhaustive-deps
  const needsRules = proofNeedsRulesNotice(design, shareRulesSeen());

  useEffect(() => {
    if (preview.status !== 'ok' || !canvas.current) return;
    try { renderCanvas(canvas.current.getContext('2d'), preview.plan, bitmaps); } catch { setMessage(PROOF_TEXT.failed); }
  }, [preview, bitmaps]);

  const chooseMine = () => {
    // 규칙 2: "내 일정"으로 바꾸면 확인을 한 번 받고 가리기 단계(WP-10)를 그대로 적용한다.
    if (!mineConfirmed && !window.confirm(`${PROOF_TEXT.mineConfirm}. 남에게 보이는 정도(가리기) 설정이 그대로 적용돼요`)) return;
    setMineConfirmed(true); setSource('mine');
  };
  const make = () => makeProofShot(options, { bitmaps });
  const save = async () => {
    setBusy(true); setMessage(''); setSaveFailed(false);
    try {
      const r = await make();
      if (r.status !== 'ok') { setMessage(r.message); return; }
      const s = await proofPlatform.saveImage(r.bytes, r.fileName).catch(() => ({ status: 'failed' }));
      if (s.status === 'saved') setMessage(PROOF_TEXT.saved); else { setMessage(PROOF_TEXT.saveFailed); setSaveFailed(true); }
    } finally { setBusy(false); }
  };
  const share = async () => {
    if (needsRules && !rulesAck) { setMessage('공유 규칙 안내를 확인해 주세요'); return; }
    setBusy(true); setMessage('');
    try {
      const r = await make();
      if (r.status !== 'ok') { setMessage(r.message); return; }
      if (needsRules) markShareRulesSeen();
      // TODO(확인 필요): 규칙 5 "공유가 끝나면 지운다" — 공유 시트 종료를 알 수 없어 캐시 share/의 같은 이름 파일을 다음 공유 때 덮어쓴다.
      await proofPlatform.shareImage(r.bytes, r.fileName); // 공유 시트 취소도 아무 일 없음
    } catch { setMessage('보내지 못했어요'); } finally { setBusy(false); }
  };

  if (preview.status === 'blocked' && preview.reason !== 'mineConfirm') return <div className="sheet" role="dialog" aria-label="인증샷">
    <h3>인증샷</h3>
    <p role="alert">{preview.message}{preview.check ? ` · ${[...new Set(preview.check.failed)].map(c => CHECK_TEXT[c]).filter(Boolean).join(', ')}` : ''}</p>
    <button onClick={onClose}>닫기</button>
  </div>;

  return <div className="sheet" role="dialog" aria-label="인증샷">
    <h3>인증샷</h3>
    <canvas ref={canvas} width={PREVIEW_W} height={previewH} role="img" aria-label={`${design.name} 인증샷 미리보기(${source === 'mine' ? '내 일정' : '샘플 일정'})`}
      style={{ width: PREVIEW_W, height: 'auto', borderRadius: 8, display: 'block', margin: '0 auto' }} />
    <div className="editor-tools" role="radiogroup" aria-label="보여 줄 일정">
      <label><input type="radio" name="proof-source" checked={source === 'sample'} onChange={() => setSource('sample')} /> 샘플 일정</label>
      <label><input type="radio" name="proof-source" checked={source === 'mine'} disabled={!appState} onChange={chooseMine} /> 내 일정</label>
    </div>
    <label><input type="checkbox" checked={watermark} onChange={e => setWatermark(e.target.checked)} /> 워터마크(iljeongmoa)</label>
    <p className="note">{PROOF_TEXT.notApplicable}</p>
    {needsRules && <div className="panel">
      {/* TODO(법적 검토 필요): WP-8 공유 규칙 문구 */}
      <p>{SHARE_TEXT.rules}</p>
      <label><input type="checkbox" checked={rulesAck} onChange={e => setRulesAck(e.target.checked)} /> 공유 규칙을 확인했어요</label>
    </div>}
    {message && <p role="status">{message}</p>}
    <button onClick={() => void save()} disabled={busy}>저장</button>
    {saveFailed && <button onClick={() => void share()} disabled={busy}>{PROOF_TEXT.shareAlternative}</button>}
    <button onClick={() => void share()} disabled={busy || (needsRules && !rulesAck)}>공유</button>
    <button onClick={onClose}>닫기</button>
  </div>;
}
