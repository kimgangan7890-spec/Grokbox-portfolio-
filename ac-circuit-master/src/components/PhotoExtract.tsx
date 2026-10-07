import { useEffect, useRef, useState } from 'react';
import { extractProblemsFromImage, GeminiError, type ExtractedProblem } from '../lib/gemini';
import { prepareImage, type PreparedImage } from '../lib/imagePrep';
import { gotoText2Circuit } from '../lib/nav';
import { ExportButtons } from './ExportButtons';

/**
 * 📷 사진으로 문제 넣기 (PRD 3.4.5, docs/MVP-사진-문제-뽑기.md).
 * 시험지·교재 사진을 찍거나 붙여 넣으면 Gemini 가 문제 문장(회로도 값 포함)을 뽑는다.
 * 뽑은 문장은 고쳐 쓸 수 있고, 바로 AI 풀이나 '문제 → 회로도' 로 보낼 수 있다.
 */

const TOPO: Record<string, string> = {
  series: '직렬',
  parallel: '병렬',
  mixed: '직·병렬 혼합',
  none: '회로 없음',
  unknown: '연결 불명',
};

export function PhotoExtract({
  hasKey,
  onSolve,
}: {
  hasKey: boolean;
  /** 이 문제를 AI 로 풀기 (사진도 함께 넘겨 풀이 카드·내보내기에 붙인다) */
  onSolve: (text: string, imageDataUrl: string) => void;
}) {
  const [img, setImg] = useState<PreparedImage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [problems, setProblems] = useState<ExtractedProblem[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  async function take(file: Blob | null | undefined) {
    if (!file) return;
    setError('');
    setNote('');
    setProblems([]);
    try {
      setImg(await prepareImage(file));
    } catch (e) {
      setImg(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  // PC: 캡처한 화면을 Ctrl+V 로 바로 붙여 넣기
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
      if (!item) return;
      e.preventDefault();
      void take(item.getAsFile());
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  async function extract() {
    if (!img || loading) return;
    setLoading(true);
    setError('');
    setNote('');
    try {
      const r = await extractProblemsFromImage(img.base64, img.mimeType);
      setProblems(r.problems);
      if (!r.ok) setNote(r.note || '사진에서 AC 회로 문제를 찾지 못했어요. 문제 부분만 크게 다시 찍어 보세요.');
    } catch (e) {
      setError(e instanceof GeminiError || e instanceof Error ? e.message : '알 수 없는 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  }

  function edit(i: number, text: string) {
    setProblems((ps) => ps.map((p, j) => (j === i ? { ...p, text } : p)));
  }

  return (
    <section
      className="photo-extract"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void take(e.dataTransfer.files?.[0]);
      }}
    >
      <div className="strategy-title">📷 사진으로 문제 넣기</div>
      <p className="hint">
        시험지·교재 사진에서 문제 문장과 <b>회로도의 값</b>까지 읽어 와요. 사진은 문제를 읽을 때만 내 키로 Google(Gemini)에 보내고
        저장하지 않아요. PC 는 화면 캡처 후 <b>Ctrl+V</b> 나 끌어다 놓기도 돼요.
      </p>

      <div className="photo-btns">
        <button type="button" onClick={() => camRef.current?.click()}>
          📸 카메라로 찍기
        </button>
        <button type="button" onClick={() => fileRef.current?.click()}>
          🖼 사진 고르기
        </button>
        <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void take(e.target.files?.[0])} />
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void take(e.target.files?.[0])} />
      </div>

      {img && (
        <div className="photo-preview">
          <img src={img.dataUrl} alt="넣은 문제 사진" />
          <div className="photo-preview-actions">
            <button type="button" className="primary" onClick={extract} disabled={loading || !hasKey}>
              {loading ? '읽는 중…' : '🔍 문제 뽑기'}
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setImg(null);
                setProblems([]);
                setNote('');
              }}
            >
              사진 빼기
            </button>
            {!hasKey && <span className="hint">먼저 위에서 API 키를 등록하세요.</span>}
          </div>
        </div>
      )}

      {loading && (
        <div className="ai-loading">
          <span className="spinner" /> Gemini가 사진 속 문제와 회로도를 읽고 있어요…
        </div>
      )}
      {error && (
        <div className="ai-error">
          <b>오류</b>
          <p>{error}</p>
        </div>
      )}
      {note && <div className="step-concept">💬 {note}</div>}

      {problems.length > 0 && (
        <div className="photo-problems">
          <ExportButtons target={sheetRef} title={`사진 문제 ${problems.map((p) => p.number).filter(Boolean).join(',')}`} />
          <p className="hint no-export">
            <b>사진과 한 번 비교해 보세요.</b> AI 가 값을 잘못 읽을 수 있어요. 틀린 곳은 아래 칸에서 바로 고치면 돼요.
          </p>
          <div ref={sheetRef} className="photo-sheet">
          {img && <img className="export-only photo-sheet-img" src={img.dataUrl} alt="원본 문제 사진" />}
          {problems.map((p, i) => (
            <article key={i} className="photo-problem">
              <header>
                <b>{p.number ? `${p.number}번` : `문제 ${i + 1}`}</b>
                <span className="badge dim">{TOPO[p.topology] ?? p.topology}</span>
              </header>
              <textarea rows={4} value={p.text} onChange={(e) => edit(i, e.target.value)} aria-label="뽑은 문제 문장" />
              <p className="export-only photo-problem-text">{p.text}</p>
              {p.unsure.length > 0 && (
                <ul className="photo-unsure">
                  {p.unsure.map((u) => (
                    <li key={u}>⚠️ {u}</li>
                  ))}
                </ul>
              )}
              <div className="photo-problem-actions no-export">
                <button type="button" className="primary" onClick={() => onSolve(p.text, img?.dataUrl ?? '')} disabled={!hasKey}>
                  🤖 이 문제 AI로 풀기
                </button>
                <button
                  type="button"
                  onClick={() => gotoText2Circuit(p.text)}
                  title="API 없이 앱이 직접 회로도·풀이를 그려요 (직렬 또는 병렬만)"
                >
                  ⚡ 문제 → 회로도로
                </button>
              </div>
              {p.topology === 'mixed' && (
                <p className="hint no-export">직·병렬이 섞인 회로는 '문제 → 회로도'가 아직 못 그려요. AI 풀이로 보세요.</p>
              )}
            </article>
          ))}
          </div>
        </div>
      )}
    </section>
  );
}
