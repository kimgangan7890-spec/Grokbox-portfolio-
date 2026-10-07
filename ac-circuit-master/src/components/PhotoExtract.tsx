import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { extractProblemsFromImage, GeminiError, type ExtractedProblem } from '../lib/gemini';
import { prepareImage, type PreparedImage } from '../lib/imagePrep';
import { gotoText2Circuit } from '../lib/nav';
import { circuitFor, parseProblem, phasorFor, solve } from '../lib/parseProblem';
import { formatQty } from '../lib/units';
import { ExportButtons } from './ExportButtons';
import { MathFormula } from './MathFormula';
import { ProblemFigure } from './ProblemFigure';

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
  const [hideWork, setHideWork] = useState(false);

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
            사진을 <b>깔끔한 문제지</b>로 다시 만들었어요. 회로도·벡터도는 앱이 값으로 다시 그린 것이고, 수식은 사진에서 옮긴 거예요.
            <b>사진과 한 번 비교해 보세요</b> — AI 가 값을 잘못 읽을 수 있어요. 문장을 고치면 그림도 바로 바뀌어요.
          </p>
          <label className="photo-hide no-export">
            <input type="checkbox" checked={hideWork} onChange={(e) => setHideWork(e.target.checked)} /> 풀이 수식·답 가리기
            (문제지로 쓰기)
          </label>
          <div ref={sheetRef} className="photo-sheet">
            {problems.map((p, i) => (
              <CleanProblem
                key={i}
                index={i}
                p={p}
                hideWork={hideWork}
                hasKey={hasKey}
                onChange={(np) => setProblems((ps) => ps.map((x, j) => (j === i ? np : x)))}
                onSolve={() => onSolve(p.text, img?.dataUrl ?? '')}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** "X_L", "V_A", "I_{T}" 같은 표기를 진짜 아래첨자로 */
function Sub({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(/([A-Za-zθφ])_\{?([A-Za-z0-9]+)\}?/g)) {
    const i = m.index ?? 0;
    out.push(text.slice(last, i), m[1], <sub key={i}>{m[2]}</sub>);
    last = i + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out.map((x, i) => (typeof x === 'string' ? <Fragment key={`t${i}`}>{x}</Fragment> : x))}</>;
}

/** 사진 문제 하나를 깔끔한 문제지로: 제목 · 문제 문장 · 앱이 다시 그린 회로도/벡터도 · 사진 속 수식 · 앱 검산 */
function CleanProblem({
  index,
  p,
  hideWork,
  hasKey,
  onChange,
  onSolve,
}: {
  index: number;
  p: ExtractedProblem;
  hideWork: boolean;
  hasKey: boolean;
  onChange: (p: ExtractedProblem) => void;
  onSolve: () => void;
}) {
  const parsed = useMemo(() => parseProblem(p.text), [p.text]);
  const result = useMemo(() => solve(parsed), [parsed]);
  const figs = useMemo(
    () => (result.ok ? { circuit: circuitFor(parsed, result.sol), phasor: phasorFor(result.sol) } : null),
    [parsed, result],
  );
  const showPhasor = p.figures.includes('phasor') || p.formulas.length > 0;

  // 앱이 계산한 답: 물어본 것만 (없으면 전류)
  const checks: string[] = [];
  if (result.ok) {
    const s = result.sol;
    const asks = parsed.asks.length ? parsed.asks : ['I'];
    for (const a of asks) {
      if (a === 'I') checks.push(`${s.topology === 'parallel' ? 'I_T' : 'I'} = ${formatQty(s.I, 'A', 4)}`);
      if (a === 'Z') checks.push(`|Z| = ${formatQty(s.Zmag, 'Ω', 4)}`);
      if (a === 'pf') checks.push(`cosθ = ${parseFloat(s.pf.toPrecision(4))}`);
      if (a === 'theta') checks.push(`θ = ${parseFloat(s.theta.toPrecision(4))}°`);
      const part = (s.parts as Record<string, number | undefined>)[a];
      if (part !== undefined) checks.push(`${a[0]}_${a[1]} = ${formatQty(part, a[0] === 'I' ? 'A' : 'V', 4)}`);
    }
  }

  return (
    <article className="photo-problem clean-problem">
      <header>
        <b>{p.number ? `${p.number}번` : `문제 ${index + 1}`}</b>
        {p.title && (
          <span className="clean-title">
            <Sub text={p.title} />
          </span>
        )}
        <span className="badge dim no-export">{TOPO[p.topology] ?? p.topology}</span>
      </header>

      <textarea rows={3} value={p.text} onChange={(e) => onChange({ ...p, text: e.target.value })} aria-label="뽑은 문제 문장" />
      <p className="export-only photo-problem-text">
        <Sub text={p.text} />
      </p>
      {p.unsure.length > 0 && (
        <ul className="photo-unsure no-export">
          {p.unsure.map((u) => (
            <li key={u}>⚠️ {u}</li>
          ))}
        </ul>
      )}

      {figs ? (
        <div className={`clean-figs ${showPhasor ? '' : 'one'}`}>
          <section>
            <div className="clean-h">회로도</div>
            <ProblemFigure figure={figs.circuit} />
          </section>
          {showPhasor && !hideWork && (
            <section>
              <div className="clean-h">벡터도 — {result.ok && result.sol.topology === 'parallel' ? '전류' : '전압'}</div>
              <ProblemFigure figure={figs.phasor} />
            </section>
          )}
        </div>
      ) : (
        <p className="hint no-export">
          {p.topology === 'mixed'
            ? '직·병렬이 섞인 회로는 아직 다시 그리지 못해요. 문장과 수식만 정리했어요.'
            : `회로도를 그리려면 문장에 값이 더 필요해요: ${result.ok ? '' : result.missing.join(', ')}`}
        </p>
      )}

      {!hideWork && p.formulas.length > 0 && (
        <section className="clean-formulas">
          <div className="clean-h">풀이 (사진 속 수식)</div>
          {p.formulas
            .filter((f) => f.trim())
            .map((f, j) => (
              <MathFormula key={j} tex={f} />
            ))}
          <details className="no-export">
            <summary>수식 고치기 (LaTeX, 한 줄에 하나)</summary>
            <textarea
              rows={Math.max(3, p.formulas.length + 1)}
              value={p.formulas.join('\n')}
              onChange={(e) => onChange({ ...p, formulas: e.target.value.split('\n') })}
              aria-label="수식 고치기"
            />
          </details>
        </section>
      )}

      {!hideWork && checks.length > 0 && (
        <p className="clean-check">
          <span className="clean-h">앱 검산</span> <Sub text={checks.join(' · ')} />
        </p>
      )}

      <div className="photo-problem-actions no-export">
        <button type="button" className="primary" onClick={onSolve} disabled={!hasKey}>
          🤖 이 문제 AI로 풀기
        </button>
        <button type="button" onClick={() => gotoText2Circuit(p.text)} title="API 없이 앱이 직접 회로도·풀이를 그려요 (직렬 또는 병렬만)">
          ⚡ 문제 → 회로도로
        </button>
      </div>
    </article>
  );
}
