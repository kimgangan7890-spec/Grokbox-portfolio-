import { useEffect, useReducer, useRef, useState } from 'react';
import { createEditorState, editorReducer, lightCheck, fixesFor, CHECK_TEXT, LIMIT_TEXT, EDIT_LIMITS, newAssetId, hitTest, snapMove, pickDragGesture } from '../lib/design/editor.js';
import { PLACEABLE_BINDS, RETIRED_BINDS, RETIRED_BIND_TEXT, retiredBindLayers, PINS } from '../lib/design/document.js';
import ProofShotSheet from './ProofShotSheet.jsx';
import { reencodeImage } from '../lib/design/assets.js';
import { ingestImage, AUTOSAVE_MS } from '../lib/design/library.js';
import { drawSample } from '../lib/design/thumb.js';
import { connectVisibleMinuteClock } from '../lib/visibleMinuteClock.js';

const BIND_LABEL = { 'next.title': '다음 일정 제목', 'next.start': '다음 일정 시작', 'next.place': '다음 일정 장소', 'next.countdown': '다음 약속까지', 'leave.countdown': '출발 카운트다운', 'date.today': '오늘 날짜', 'free.today': '오늘 남은 빈 시간' };
const PIN_LABEL = { top: '위', bottom: '아래', left: '왼쪽', right: '오른쪽' };
const TYPE_LABEL = { bg: '배경', 'clock.digital': '숫자 시계', 'clock.analog': '바늘 시계', ring24: '24시간 고리', text: '글자', 'bind.text': '일정 연결', image: '이미지', shape: '도형', path: '손그림', timeline: '하루 막대' };
const W = 360, H = 720;
const local = (l, px, py) => { const a = -l.rot * Math.PI / 180, dx = px - l.x, dy = py - l.y; return [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)]; };

/** WP-2 편집기. 편집 중 일정 연결 요소는 샘플 일정만(규칙 2), 시계는 실제 현재 시각(규칙 3). */
export default function DesignEditor({ design, bitmaps: initialBitmaps = {}, assetStates: initialStates = {}, library, store, mySnapshot = null, appState = null, onClose, onApply }) {
  const [state, dispatch] = useReducer(editorReducer, design, createEditorState);
  const [bitmaps, setBitmaps] = useState(initialBitmaps);
  const [assetStates, setAssetStates] = useState(initialStates);
  const [mode, setMode] = useState('select'); // select | pen | highlighter | eraser
  const [pen, setPen] = useState({ color: '#FFD166', width: 8 });
  const [now, setNow] = useState(() => new Date());
  const [preview, setPreview] = useState(null); // { minute, mine }
  const [sheet, setSheet] = useState(null); // check | close | layers | saved
  const [message, setMessage] = useState('');
  const [live, setLive] = useState(null); // 그리는 중 선
  const [guides, setGuides] = useState([]);
  const [snapOn, setSnapOn] = useState(true);
  const [proof, setProof] = useState(false); // WP-11 인증샷(편집기 미리보기에서)
  const canvas = useRef(null), gesture = useRef(null), pointers = useRef(new Map());
  const d = state.design, selected = state.selection.length === 1 ? d.layers.find(l => l.id === state.selection[0]) : null;
  const check = lightCheck(d, assetStates);

  useEffect(() => connectVisibleMinuteClock(document, window, setNow), []);
  useEffect(() => {
    let at = now;
    if (preview) { const t = new Date(now); t.setHours(0, preview.minute, 0, 0); at = t; }
    try { drawSample(canvas.current, d, bitmaps, { now: at, ...(preview?.mine ? { snapshot: mySnapshot } : {}) }); } catch { setMessage('미리보기를 그리지 못했어요'); }
  }, [d, bitmaps, now, preview, mySnapshot]);
  // WP-2 규칙 4·WP-6 규칙 2: 마지막 변경 5초 뒤 초안. 통과한 판(design.json)은 덮지 않는다.
  useEffect(() => {
    if (!state.dirty || state.readOnly) return undefined;
    const t = setTimeout(() => { void library.saveDraft(d).then(r => { if (r.status === 'failed') setMessage(r.message ?? '초안을 저장하지 못했어요'); }); }, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [d, state.dirty, state.readOnly, library]);
  useEffect(() => { if (state.notice) setMessage(LIMIT_TEXT[state.notice] ?? (state.notice === 'readOnly' ? '앱을 업데이트해야 고칠 수 있어요' : '')); }, [state.notice]);

  const toRef = e => { const r = canvas.current.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 1000, (e.clientY - r.top) / r.height * 2000]; };
  const down = e => {
    if (preview) return;
    canvas.current.setPointerCapture?.(e.pointerId);
    const [x, y] = toRef(e); pointers.current.set(e.pointerId, [x, y]);
    if (pointers.current.size === 2 && selected && !selected.locked) { // 두 손가락: 크기·회전
      const [[x1, y1], [x2, y2]] = [...pointers.current.values()];
      gesture.current = { kind: 'pinch', dist: Math.hypot(x2 - x1, y2 - y1), angle: Math.atan2(y2 - y1, x2 - x1), rot: selected.rot, applied: 1, id: selected.id };
      return;
    }
    if (mode === 'pen' || mode === 'highlighter') { gesture.current = { kind: 'draw' }; setLive([x, y]); return; }
    if (mode === 'cut') { if (selected?.type === 'image') { gesture.current = { kind: 'cut', id: selected.id }; setLive([x, y]); } return; }
    if (mode === 'eraser') { dispatch({ type: 'begin' }); gesture.current = { kind: 'erase' }; dispatch({ type: 'erase', x, y }); return; }
    if (selected && !selected.locked && selected.type !== 'bg') {
      const [lx, ly] = local(selected, x, y), tol = 40;
      if (Math.hypot(lx, ly + selected.h / 2 + 70) < tol) { dispatch({ type: 'begin' }); gesture.current = { kind: 'rotate', id: selected.id }; return; }
      if (Math.abs(Math.abs(lx) - selected.w / 2) < tol && Math.abs(Math.abs(ly) - selected.h / 2) < tol) {
        dispatch({ type: 'begin' }); gesture.current = { kind: 'scale', id: selected.id, dist: Math.hypot(x - selected.x, y - selected.y), applied: 1 }; return;
      }
    }
    const hit = hitTest(d, x, y);
    if (!hit) { dispatch({ type: 'select', ids: [] }); gesture.current = { kind: 'marquee', x, y }; return; }
    // 이미 선택된 요소는 선택을 그대로 둔다(두 번 탭으로 고른 묶음 안 요소가 다시 묶음 전체로 돌아가지 않게).
    const selection = state.selection.includes(hit) ? state.selection : editorReducer(state, { type: 'select', id: hit }).selection;
    if (selection !== state.selection) dispatch({ type: 'select', id: hit });
    const l = d.layers.find(o => o.id === hit);
    dispatch({ type: 'begin' });
    gesture.current = pickDragGesture(selection, hit, l, x, y);
  };
  const move = e => {
    const g = gesture.current; if (!g || !pointers.current.has(e.pointerId)) return;
    const [x, y] = toRef(e); pointers.current.set(e.pointerId, [x, y]);
    if (g.kind === 'draw' || g.kind === 'cut') setLive(p => p && p.length / 2 < EDIT_LIMITS.points ? [...p, Math.round(x * 10) / 10, Math.round(y * 10) / 10] : p);
    else if (g.kind === 'erase') dispatch({ type: 'erase', x, y });
    else if (g.kind === 'move') {
      const nx = g.lx + x - g.sx, ny = g.ly + y - g.sy;
      setGuides(snapMove(d, g.id, nx, ny, snapOn).guides);
      dispatch({ type: 'move', id: g.id, x: nx, y: ny, snap: snapOn });
    } else if (g.kind === 'moveMany') { dispatch({ type: 'moveBy', dx: x - g.x, dy: y - g.y }); g.x = x; g.y = y; }
    else if (g.kind === 'scale') {
      const l = d.layers.find(o => o.id === g.id), f = Math.hypot(x - l.x, y - l.y) / g.dist;
      if (f > 0.05) { dispatch({ type: 'scale', id: g.id, factor: f / g.applied }); g.applied = f; }
    } else if (g.kind === 'rotate') {
      const l = d.layers.find(o => o.id === g.id);
      dispatch({ type: 'rotate', id: g.id, rot: Math.atan2(y - l.y, x - l.x) * 180 / Math.PI + 90, snap: snapOn });
    } else if (g.kind === 'pinch' && pointers.current.size === 2) {
      const [[x1, y1], [x2, y2]] = [...pointers.current.values()];
      if (!g.begun) { dispatch({ type: 'begin' }); g.begun = true; }
      const f = Math.hypot(x2 - x1, y2 - y1) / g.dist;
      if (f > 0.05) { dispatch({ type: 'scale', id: g.id, factor: f / g.applied }); g.applied = f; }
      dispatch({ type: 'rotate', id: g.id, rot: g.rot + (Math.atan2(y2 - y1, x2 - x1) - g.angle) * 180 / Math.PI, snap: snapOn });
    } else if (g.kind === 'marquee') g.to = [x, y];
  };
  const up = e => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current; if (!g || pointers.current.size) return;
    gesture.current = null; setGuides([]);
    if (g.kind === 'cut') { if (live) dispatch({ type: 'cut', id: g.id, points: live }); setLive(null); setMode('select'); return; }
    if (g.kind === 'draw') { if (live) dispatch({ type: 'stroke', points: live, color: pen.color, width: pen.width, highlighter: mode === 'highlighter' }); setLive(null); return; }
    if (g.kind === 'marquee' && g.to) {
      const [x1, x2] = [g.x, g.to[0]].sort((a, b) => a - b), [y1, y2] = [g.y, g.to[1]].sort((a, b) => a - b);
      dispatch({ type: 'select', ids: d.layers.filter(l => l.type !== 'bg' && l.visible && !l.locked && l.x >= x1 && l.x <= x2 && l.y >= y1 && l.y <= y2).map(l => l.id) });
      return;
    }
    dispatch({ type: 'end' });
  };

  const addImage = async (as, layerId) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/jpeg,image/png,image/webp' });
    input.onchange = async () => {
      const file = input.files?.[0]; if (!file) return; // 고르기 취소: 아무 일도 없다
      if (d.assets.length >= EDIT_LIMITS.images) { setMessage(LIMIT_TEXT.images); return; }
      try {
        const encoded = await reencodeImage(file); // S4: 다시 인코딩(위치·기기 정보 제거, 원본 이름 버림)
        const id = newAssetId(d);
        const asset = await ingestImage(store, d.id, id, encoded);
        const bitmap = await createImageBitmap(new Blob([encoded.bytes], { type: 'image/webp' }));
        setBitmaps(b => ({ ...b, [id]: bitmap })); setAssetStates(s => ({ ...s, [id]: { status: 'pass' } }));
        dispatch({ type: 'addAsset', asset, as, layerId });
      } catch { setMessage('이 이미지는 넣을 수 없어요(지원: JPG, PNG, WebP)'); }
    };
    input.click();
  };
  const save = async () => {
    const r = await library.save(d);
    if (r.status === 'saved') { dispatch({ type: 'markSaved' }); setSheet('saved'); }
    else if (r.status === 'blocked' && r.reason === 'clock') setSheet('check');
    else setMessage(r.message ?? (r.reason === 'asset' ? '이미지 파일을 확인하지 못했어요' : '저장하지 못했어요'));
  };
  const close = () => state.dirty ? setSheet('close') : onClose();
  const set = props => selected && dispatch({ type: 'set', id: selected.id, props });
  const num = (key, v) => { const n = Number(v); if (!Number.isFinite(n)) return; if (['x', 'y'].includes(key)) dispatch({ type: 'move', id: selected.id, x: key === 'x' ? n : selected.x, y: key === 'y' ? n : selected.y, snap: false });
    else if (key === 'rot') dispatch({ type: 'rotate', id: selected.id, rot: n, snap: false }); else dispatch({ type: 'resize', id: selected.id, [key]: n }); };
  const box = selected && selected.type !== 'bg' ? selected : null;
  const failText = [...new Set(check.failed)].map(c => CHECK_TEXT[c]).filter(Boolean);

  const retired = retiredBindLayers(d);
  return <section className="design-editor" aria-label="디자인 편집기">
    {/* 4.15 단계 4: 편집기를 열면 기존 leave.countdown 요소를 경고하고 요소를 골라 교체할 수 있게 한다. */}
    {retired.length > 0 && <p className="note warn" role="alert">{RETIRED_BIND_TEXT}{' '}
      <button className="small" onClick={() => dispatch({ type: 'select', id: retired[0] })}>요소 교체</button></p>}
    <div className="editor-top" role="toolbar" aria-label="편집기 위 막대">
      <button onClick={close} aria-label="뒤로">뒤로</button>
      <button onClick={() => dispatch({ type: 'undo' })} disabled={!state.past.length} aria-label="실행 취소">↶</button>
      <button onClick={() => dispatch({ type: 'redo' })} disabled={!state.future.length} aria-label="다시 실행">↷</button>
      <button onClick={() => setPreview(p => p ? null : { minute: now.getHours() * 60 + now.getMinutes(), mine: false })} aria-pressed={Boolean(preview)}>미리보기</button>
      <span role="status" className={check.ok ? 'clock-ok' : 'clock-bad'}>{check.ok ? '● 시계 있음' : '● 시계 필요'}</span>
      <button onClick={save} disabled={Boolean(state.readOnly)}>저장</button>
    </div>
    <label>이름 <input value={d.name} maxLength={30} onChange={e => dispatch({ type: 'rename', name: e.target.value })} /></label>
    {state.readOnly && <p role="alert">일부 요소가 안 보일 수 있어요. 앱을 업데이트해야 고칠 수 있어요</p>}
    {message && <p role="alert" onClick={() => setMessage('')}>{message}</p>}
    {preview && <div className="panel">
      <label>시간 돌려 보기 <input type="range" min="0" max="1439" value={preview.minute} onChange={e => setPreview(p => ({ ...p, minute: Number(e.target.value) }))} aria-label="시각" /> {String(Math.floor(preview.minute / 60)).padStart(2, '0')}:{String(preview.minute % 60).padStart(2, '0')}</label>
      {/* WP-2 규칙 2: "내 일정으로 보기"는 미리보기에서만. 가리기 단계(WP-10)가 적용된 스냅샷을 쓴다. */}
      {/* WP-11: 편집기 미리보기 → 인증샷. 저장 안 한 변경·초안이면 인증샷 화면이 막는다. */}
      <button onClick={() => setProof(true)}>인증샷</button>
      <label><input type="checkbox" checked={preview.mine} disabled={!mySnapshot} onChange={e => setPreview(p => ({ ...p, mine: e.target.checked }))} /> 내 일정으로 보기</label>
    </div>}
    <div className="editor-stage" style={{ position: 'relative', width: '100%', maxWidth: W, margin: '8px auto', touchAction: 'none' }}>
      <canvas ref={canvas} width={W} height={H} role="img" aria-label="편집 중인 배경화면" style={{ display: 'block', width: '100%', height: 'auto', borderRadius: 12 }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onDoubleClick={e => { if (preview || mode !== 'select') return; const [x, y] = toRef(e); const hit = hitTest(d, x, y); if (hit) dispatch({ type: 'select', id: hit, inGroup: true }); }} />
      {!preview && <svg viewBox="0 0 1000 2000" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} aria-hidden="true">
        <line x1="500" y1="0" x2="500" y2="2000" stroke="#ffffff33" strokeWidth="2" /><line x1="0" y1="1000" x2="1000" y2="1000" stroke="#ffffff33" strokeWidth="2" />
        <rect x="40" y="40" width="920" height="1920" fill="none" stroke="#ffffff55" strokeDasharray="12 12" strokeWidth="2" />
        {guides.map((g, i) => g.axis === 'x' ? <line key={i} x1={g.at} y1="0" x2={g.at} y2="2000" stroke="#FF5CA8" strokeWidth="3" /> : <line key={i} x1="0" y1={g.at} x2="1000" y2={g.at} stroke="#FF5CA8" strokeWidth="3" />)}
        {state.selection.map(id => d.layers.find(l => l.id === id)).filter(l => l && l.type !== 'bg').map(l =>
          <g key={l.id} transform={`translate(${l.x} ${l.y}) rotate(${l.rot})`}>
            <rect x={-l.w / 2} y={-l.h / 2} width={l.w} height={l.h} fill="none" stroke="#4DA3FF" strokeWidth="4" />
            {box && state.selection.length === 1 && <>{[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => <rect key={`${sx}${sy}`} x={sx * l.w / 2 - 16} y={sy * l.h / 2 - 16} width="32" height="32" fill="#fff" stroke="#4DA3FF" strokeWidth="4" />)}
              <line x1="0" y1={-l.h / 2} x2="0" y2={-l.h / 2 - 70} stroke="#4DA3FF" strokeWidth="4" /><circle cx="0" cy={-l.h / 2 - 70} r="18" fill="#fff" stroke="#4DA3FF" strokeWidth="4" /></>}
          </g>)}
        {live && <polyline points={live.join(' ')} fill="none" stroke={mode === 'cut' ? '#FF5CA8' : pen.color} strokeWidth={pen.width} strokeLinecap="round" opacity={mode === 'highlighter' ? 0.4 : 1} />}
      </svg>}
      {!d.layers.length && !preview && <p style={{ position: 'absolute', top: '40%', width: '100%', textAlign: 'center', pointerEvents: 'none' }}>아래에서 요소를 골라 올려 보세요. 시계는 꼭 하나 있어야 해요</p>}
    </div>
    {!d.layers.some(l => l.type.startsWith('clock.')) && <button onClick={() => dispatch({ type: 'add', kind: 'clock.digital' })}>시계 추가</button>}
    {!preview && <>
      <div className="editor-tools" role="toolbar" aria-label="요소 추가">
        <button onClick={() => dispatch({ type: 'add', kind: 'clock.digital' })} disabled={d.layers.length >= EDIT_LIMITS.layers}>숫자 시계</button>
        <button onClick={() => dispatch({ type: 'add', kind: 'clock.analog' })} disabled={d.layers.length >= EDIT_LIMITS.layers}>바늘 시계</button>
        <button onClick={() => dispatch({ type: 'add', kind: 'ring24' })} disabled={d.layers.length >= EDIT_LIMITS.layers}>24시간 고리</button>
        <button onClick={() => dispatch({ type: 'add', kind: 'bind.text' })} disabled={d.layers.length >= EDIT_LIMITS.layers}>일정</button>
        <button onClick={() => dispatch({ type: 'add', kind: 'timeline' })} disabled={d.layers.length >= EDIT_LIMITS.layers}>하루 막대</button>
        <button onClick={() => dispatch({ type: 'add', kind: 'text' })} disabled={d.layers.length >= EDIT_LIMITS.layers}>글자</button>
        <button onClick={() => dispatch({ type: 'add', kind: 'shape' })} disabled={d.layers.length >= EDIT_LIMITS.layers}>도형</button>
        <button onClick={() => addImage('layer')} disabled={d.assets.length >= EDIT_LIMITS.images || d.layers.length >= EDIT_LIMITS.layers}>이미지</button>
        <button onClick={() => dispatch({ type: 'add', kind: 'bg' })} disabled={d.layers.some(l => l.type === 'bg')}>배경</button>
        <button onClick={() => addImage('bg')} disabled={d.assets.length >= EDIT_LIMITS.images}>배경 사진</button>
        <button onClick={() => setSheet(s => s === 'layers' ? null : 'layers')} aria-pressed={sheet === 'layers'}>레이어</button>
      </div>
      {d.assets.length >= EDIT_LIMITS.images && <p className="note">{LIMIT_TEXT.images}</p>}
      <div className="editor-tools" role="toolbar" aria-label="그리기">
        {[['select', '선택'], ['pen', '펜'], ['highlighter', '형광펜'], ['eraser', '지우개'], ...(selected?.type === 'image' ? [['cut', '오려 내기']] : [])].map(([m, label]) =>
          <button key={m} aria-pressed={mode === m} onClick={() => { setMode(m); dispatch({ type: 'endDrawing' }); }}>{label}</button>)}
        {(mode === 'pen' || mode === 'highlighter') && <>
          <label>색 <input type="color" value={pen.color} onChange={e => setPen(p => ({ ...p, color: e.target.value.toUpperCase() }))} /></label>
          <label>굵기 <input type="range" min="1" max="60" value={pen.width} onChange={e => setPen(p => ({ ...p, width: Number(e.target.value) }))} /></label>
        </>}
        <label><input type="checkbox" checked={snapOn} onChange={e => setSnapOn(e.target.checked)} /> 자석</label>
      </div>
    </>}
    {!preview && state.selection.length > 1 && <div className="editor-tools" role="toolbar" aria-label="여러 개 선택">
      <button onClick={() => dispatch({ type: 'group' })}>묶기</button>
      {state.selection.some(id => d.layers.find(l => l.id === id)?.group) && <button onClick={() => dispatch({ type: 'ungroup' })}>묶음 풀기</button>}
    </div>}
    {selected && !preview && <div className="panel" aria-label="속성">
      <strong>{TYPE_LABEL[selected.type]}</strong>
      <div className="editor-tools">
        <button onClick={() => dispatch({ type: 'duplicate', id: selected.id })}>복제</button>
        <button onClick={() => dispatch({ type: 'remove' })}>삭제</button>
        <button onClick={() => dispatch({ type: 'order', id: selected.id, to: 'forward' })}>앞으로</button>
        <button onClick={() => dispatch({ type: 'order', id: selected.id, to: 'backward' })}>뒤로</button>
        <button onClick={() => dispatch({ type: 'toggle', id: selected.id, key: 'locked' })}>잠금</button>
      </div>
      {selected.type !== 'bg' && <div className="editor-grid">
        {['x', 'y', 'w', 'h', 'rot'].map(k => <label key={k}>{{ x: '가로 위치', y: '세로 위치', w: '폭', h: '높이', rot: '회전' }[k]}
          <input type="number" value={Math.round(selected[k] * 10) / 10} onChange={e => num(k, e.target.value)} /></label>)}
      </div>}
      {/* P1 고정 배치 보조(WP-5 규칙 4): 붙인 요소는 실제 화면 가장자리로부터의 거리로 놓인다. 1:2 편집 판에서는 같아 보인다. */}
      {selected.type !== 'bg' && <label>화면 가장자리에 붙이기 <select value={selected.pin ?? ''} onChange={e => set({ pin: e.target.value || undefined })}>
        <option value="">안 붙임</option>{PINS.map(p => <option key={p} value={p}>{PIN_LABEL[p]}</option>)}</select></label>}
      {selected.group && <p className="note">묶음 {selected.group} · 두 번 탭하면 묶음 안의 요소만 골라요 <button onClick={() => dispatch({ type: 'ungroup', ids: [selected.id] })}>묶음 풀기</button></p>}
      <label>불투명도 <input type="range" min="0" max="1" step="0.05" value={selected.opacity}
        onPointerDown={() => dispatch({ type: 'begin' })} onPointerUp={() => dispatch({ type: 'end' })} onChange={e => set({ opacity: Number(e.target.value) })} /></label>
      {selected.style && <label>색 <input type="color" value={selected.style.color} onChange={e => set({ style: { color: e.target.value.toUpperCase() } })} /></label>}
      {['text', 'bind.text', 'clock.digital'].includes(selected.type) && <>
        {selected.type !== 'clock.digital' && <label>글자 크기 <input type="number" min="1" max="1000" value={selected.style.size} onChange={e => set({ style: { size: Number(e.target.value) } })} /></label>}
        {/* TODO(확인 필요): 넣을 글꼴과 재배포 라이선스. 지금은 기본 sans 두 가지만. */}
        <label>글꼴 <select value={selected.style.font} onChange={e => set({ style: { font: e.target.value } })}><option value="builtin:sans">기본</option><option value="builtin:sans-bold">굵게</option></select></label>
        <label>정렬 <select value={selected.style.align} onChange={e => set({ style: { align: e.target.value } })}><option value="left">왼쪽</option><option value="center">가운데</option><option value="right">오른쪽</option></select></label>
        <label><input type="checkbox" checked={Boolean(selected.style.outline)} onChange={e => set({ style: { outline: e.target.checked ? { color: '#000000', width: 4 } : undefined } })} /> 외곽선</label>
      </>}
      {selected.type === 'text' && <label>글자 ({[...selected.text].length}/{EDIT_LIMITS.text}) <textarea value={selected.text} onChange={e => set({ text: e.target.value })} /></label>}
      {selected.type === 'text' && <p className="note">직접 쓴 글자는 디자인의 일부라 공유하면 그대로 전달돼요</p>}
      {selected.type === 'bind.text' && <>
        {/* WP-2·4.15: leave.countdown은 새로 고를 수 없다. 이미 있는 요소는 목록에 '지원 중단'으로만 보이고 경고·교체 버튼을 준다. */}
        <label>연결 <select value={selected.bind} onChange={e => set({ bind: e.target.value })}>
          {RETIRED_BINDS.includes(selected.bind) && <option value={selected.bind} disabled>{BIND_LABEL[selected.bind]} (지원 중단)</option>}
          {PLACEABLE_BINDS.map(b => <option key={b} value={b}>{BIND_LABEL[b]}</option>)}</select></label>
        {RETIRED_BINDS.includes(selected.bind) && <p className="note warn" role="alert">{RETIRED_BIND_TEXT}{' '}
          {/* TODO(PRD확인): 교체 대상 기본값은 PRD에 없다. 가장 가까운 '다음 약속까지'(next.countdown)로 바꾼다. */}
          <button className="small" onClick={() => set({ bind: 'next.countdown' })}>다음 약속까지로 바꾸기</button></p>}
        <label>비었을 때 글자 <input value={selected.empty} onChange={e => set({ empty: e.target.value })} /></label>
      </>}
      {selected.type === 'clock.digital' && <>
        <label>형식 <select value={selected.style.format} onChange={e => set({ style: { format: e.target.value } })}><option value="HH:mm">24시간</option><option value="a h:mm">오전·오후</option></select></label>
        <label><input type="checkbox" checked={selected.showDate} onChange={e => set({ showDate: e.target.checked })} /> 날짜</label>
        <label><input type="checkbox" checked={selected.showWeekday} onChange={e => set({ showWeekday: e.target.checked })} /> 요일</label>
      </>}
      {selected.type === 'timeline' && <label>방향 <select value={selected.orientation} onChange={e => set({ orientation: e.target.value })}><option value="horizontal">가로</option><option value="vertical">세로</option></select></label>}
      {selected.type === 'clock.analog' && [['hourAsset', 'hourPivot', '시침'], ['minuteAsset', 'minutePivot', '분침']].map(([key, pivot, label]) => <div key={key} className="editor-tools">
        {/* P1 내 이미지 바늘. TODO(V29): 이미지 바늘 가독성 검증 전에는 이 시계만으로 시계 검사를 통과하지 않는다. */}
        <button onClick={() => addImage(key, selected.id)} disabled={d.assets.length >= EDIT_LIMITS.images}>{label} 이미지</button>
        {selected[key] && <>
          <label>중심 가로 <input type="number" min="0" max="1" step="0.05" value={(selected[pivot] ?? { x: 0.5 }).x} onChange={e => set({ [pivot]: { y: 0.9, ...selected[pivot], x: Number(e.target.value) } })} /></label>
          <label>중심 세로 <input type="number" min="0" max="1" step="0.05" value={(selected[pivot] ?? { y: 0.9 }).y} onChange={e => set({ [pivot]: { x: 0.5, ...selected[pivot], y: Number(e.target.value) } })} /></label>
          <button onClick={() => dispatch({ type: 'clearHand', id: selected.id, key })}>기본 바늘로</button>
        </>}
      </div>)}
      {selected.type === 'clock.analog' && (selected.hourAsset || selected.minuteAsset) && <p className="note">이미지 바늘은 아직 시계로 인정되지 않아요. 숫자 시계를 함께 두세요</p>}
      {selected.type === 'clock.analog' && ['face', 'ticks', 'numbers'].map(k => <label key={k}><input type="checkbox" checked={selected.style[k]} onChange={e => set({ style: { [k]: e.target.checked } })} /> {{ face: '판', ticks: '눈금', numbers: '숫자' }[k]}</label>)}
      {selected.type === 'ring24' && <>
        {/* TODO(DQ-79): 바늘형/점형·문구 위치 기본값은 미정. 선택은 디자인에 저장된다. */}
        <label>현재 시각 <select value={selected.currentTimeStyle} onChange={e => set({ currentTimeStyle: e.target.value })}><option value="hand">바늘형</option><option value="dot">점형</option></select></label>
        <label>남은 시간 문구 <select value={selected.nextCountdownPlacement} onChange={e => set({ nextCountdownPlacement: e.target.value })}><option value="center">가운데</option><option value="below">아래</option><option value="hidden">숨김</option></select></label>
      </>}
      {selected.type === 'shape' && <>
        <label>모양 <select value={selected.shape} onChange={e => set({ shape: e.target.value })}><option value="rect">사각형</option><option value="roundRect">둥근 사각형</option><option value="circle">원</option><option value="line">선</option></select></label>
        <label>채움 <input type="color" value={selected.fill ?? '#FFFFFF'} onChange={e => set({ fill: e.target.value.toUpperCase() })} /></label>
        <label><input type="checkbox" checked={selected.fill === null} onChange={e => set({ fill: e.target.checked ? null : '#FFFFFF' })} /> 채움 없음</label>
        <label>테두리 <input type="color" value={selected.stroke} onChange={e => set({ stroke: e.target.value.toUpperCase() })} /></label>
        <label>테두리 굵기 <input type="number" min="0" max="200" value={selected.strokeWidth} onChange={e => set({ strokeWidth: Number(e.target.value) })} /></label>
      </>}
      {selected.type === 'bg' && selected.fill.kind !== 'image' && <>
        <label>배경 <select value={selected.fill.kind} onChange={e => set({ fill: e.target.value === 'gradient' ? { kind: 'gradient', color: selected.fill.color, color2: '#243044' } : { kind: 'solid', color: selected.fill.color } })}><option value="solid">단색</option><option value="gradient">2색</option></select></label>
        <label>색 <input type="color" value={selected.fill.color} onChange={e => set({ fill: { ...selected.fill, color: e.target.value.toUpperCase() } })} /></label>
        {selected.fill.kind === 'gradient' && <label>아래 색 <input type="color" value={selected.fill.color2} onChange={e => set({ fill: { ...selected.fill, color2: e.target.value.toUpperCase() } })} /></label>}
      </>}
      {selected.type === 'image' && <>
        <label>둥근 모서리 <input type="number" min="0" max="1000" value={selected.radius} onChange={e => set({ radius: Number(e.target.value) })} /></label>
        <label><input type="checkbox" checked={selected.flipX} onChange={e => set({ flipX: e.target.checked })} /> 좌우 뒤집기</label>
        {/* P1 손가락으로 따라 그려 오려 내기 */}
        <button onClick={() => setMode('cut')} aria-pressed={mode === 'cut'}>따라 그려 오려 내기</button>
        {selected.mask && <button onClick={() => dispatch({ type: 'uncut', id: selected.id })}>오려 내기 지우기</button>}
      </>}
      {(selected.type === 'image' || (selected.type === 'bg' && selected.fill.kind === 'image')) && (() => {
        const id = selected.asset ?? selected.fill.asset, a = d.assets.find(x => x.id === id);
        // WP-5 rights: 공유하려면 unknown이 없어야 한다(WP-8).
        return a && <label>이미지 권리 <select value={a.rights.claim} onChange={e => dispatch({ type: 'setAssetRights', asset: id, claim: e.target.value })}>
          <option value="unknown">모름</option><option value="self">내가 만들었거나 찍음</option><option value="licensed">쓸 권리 있음</option></select></label>;
      })()}
    </div>}
    {sheet === 'layers' && <div className="panel" aria-label="레이어">
      <strong>레이어 (위가 앞)</strong>
      <ol>{[...d.layers].reverse().map(l => <li key={l.id}>
        <button onClick={() => dispatch({ type: 'select', id: l.id, fromLayers: true })} aria-pressed={state.selection.includes(l.id)}>{l.name || TYPE_LABEL[l.type]}</button>
        <button onClick={() => dispatch({ type: 'toggle', id: l.id, key: 'visible' })} aria-label={`${l.name || TYPE_LABEL[l.type]} ${l.visible ? '숨기기' : '보이기'}`}>{l.visible ? '보임' : '숨김'}</button>
        <button onClick={() => dispatch({ type: 'toggle', id: l.id, key: 'locked' })} aria-label={`${l.name || TYPE_LABEL[l.type]} ${l.locked ? '잠금 풀기' : '잠그기'}`}>{l.locked ? '잠김' : '풀림'}</button>
        <button onClick={() => dispatch({ type: 'order', id: l.id, to: 'forward' })} aria-label="위로">▲</button>
        <button onClick={() => dispatch({ type: 'order', id: l.id, to: 'backward' })} aria-label="아래로">▼</button>
      </li>)}</ol>
    </div>}
    {sheet === 'check' && <div className="sheet" role="dialog" aria-label="시계 안내">
      <h3>시계가 보여야 저장할 수 있어요</h3>
      <ul>{failText.map(t => <li key={t}>{t}</li>)}</ul>
      {fixesFor(check).map(f => <button key={f.code} onClick={() => { dispatch(f.action); setSheet(null); }}>{f.label}</button>)}
      {check.status === 'unavailable' && <button onClick={() => { setSheet(null); void save(); }}>다시 검사</button>}
      <p className="note">초안은 자동으로 남아요. 적용·공유는 시계 검사를 통과한 뒤에 할 수 있어요.</p>
      <button onClick={() => setSheet(null)}>계속 편집</button>
    </div>}
    {sheet === 'saved' && <div className="sheet" role="dialog" aria-label="저장 완료">
      <p>저장했어요</p>
      <button onClick={() => { setSheet(null); onApply?.(d.id); }}>배경화면으로 적용</button>
      <button onClick={() => setSheet(null)}>계속 편집</button>
    </div>}
    {proof && <ProofShotSheet design={d} bitmaps={bitmaps} assetStates={assetStates} appState={appState}
      isDraft={state.dirty || !library.entry(d.id) || Boolean(library.entry(d.id).draft)} onClose={() => setProof(false)} />}
    {sheet === 'close' && <div className="sheet" role="dialog" aria-label="닫기 전 확인">
      <p>저장하지 않은 변경이 있어요</p>
      <button onClick={async () => { const r = await library.save(d); if (r.status === 'saved') onClose(); else setSheet(r.reason === 'clock' ? 'check' : null); }}>저장</button>
      <button onClick={async () => { await library.saveDraft(d); onClose(); }}>초안으로 두기</button>
      <button onClick={onClose}>버리기</button>
    </div>}
  </section>;
}
