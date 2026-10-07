import { useMemo, useRef, useState } from 'react';
import {
  aiSolutionToMarkdown,
  API_KEY_URL,
  GEMINI_MODELS,
  GeminiError,
  getApiKey,
  getModel,
  setApiKey,
  setModel,
  solveFreeform,
  type AiSolution,
  type AiStep,
} from '../lib/gemini';
import { downloadText } from '../lib/download';
import { addRecord, loadHistory, removeRecord, type AiRecord } from '../lib/aiHistory';
import { circuitFor, parseProblem, phasorFor, solve } from '../lib/parseProblem';
import { ExportButtons } from './ExportButtons';
import { PhotoExtract } from './PhotoExtract';
import { ProblemFigure } from './ProblemFigure';
import { GlossaryTerm } from './GlossaryTerm';

const EXAMPLES: string[] = [
  '10Ω 저항과 20mH 인덕터가 직렬로 연결돼 있고 60Hz, 120V(peak) 전원이 걸린다. 회로에 흐르는 전류의 크기와 전압 대비 위상을 구해줘.',
  '1kΩ 저항과 100nF 커패시터로 만든 RC 저역통과 필터의 차단주파수는 얼마인가? 그리고 차단주파수의 10배 되는 주파수에서 출력은 입력보다 몇 dB 줄어드나?',
  '직렬 RLC 회로에서 R=50Ω, L=10mH, C=1µF이다. 공진주파수 f₀, 품질계수 Q, 대역폭 BW를 구하고 각각이 무슨 뜻인지 설명해줘.',
];

/** 풀이 단계 하나 */
function StepRow({
  step,
  index,
  hidden,
}: {
  step: AiStep;
  index: number;
  hidden: boolean;
}) {
  return (
    <li className="step">
      <div className="step-head">
        <span className="step-no">{index + 1}</span>
        <span className="step-title">{step.title}</span>
        <span className="math-tags">
          {step.mathTags.map((t) => (
            <span className="math-tag" key={t}>
              <GlossaryTerm t={t}>[{t}]</GlossaryTerm>
            </span>
          ))}
        </span>
      </div>

      <div className="step-formula mono">{step.formula}</div>
      {!hidden && (
        <div className="step-sub mono">
          {step.substitution} = <b>{step.result}</b>
        </div>
      )}

      {step.warn && <div className="step-warn">⚠️ {step.warn}</div>}
      {step.concept && !hidden && (
        <div className="step-concept">💡 {step.concept}</div>
      )}
    </li>
  );
}

function SolutionCard({
  problemText,
  solution,
  imageUrl,
}: {
  problemText: string;
  solution: AiSolution;
  /** 사진에서 뽑은 문제면 원본 사진 (내보내기에도 들어간다) */
  imageUrl?: string;
}) {
  const [hideAnswers, setHideAnswers] = useState(false);
  const [saved, setSaved] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  // 문제 문장을 '문제 → 회로도' 탭과 같은 규칙으로 읽어, 읽히면 회로도·벡터도를 같이 보여 준다(API 없음)
  const figs = useMemo(() => {
    const p = parseProblem(problemText);
    const r = solve(p);
    if (!r.ok) return null;
    return { circuit: circuitFor(p, r.sol), phasor: phasorFor(r.sol), parallel: r.sol.topology === 'parallel' };
  }, [problemText]);

  if (!solution.ok) {
    return (
      <div className="ai-error">
        <b>이 문제는 풀지 못했어요.</b>
        <p>{solution.note || '입력을 조금 더 구체적으로 적어 주세요.'}</p>
      </div>
    );
  }

  function saveObsidian() {
    const md = aiSolutionToMarkdown(problemText, solution);
    downloadText(`AI_AC_${Date.now().toString(36)}.md`, md, 'text/markdown');
    setSaved(true);
  }

  return (
    <article className="problem-card" ref={cardRef}>
      <header className="problem-head">
        <span className="badge">AI 풀이</span>
        <span className="badge dim">Gemini</span>
        <h3>{solution.title || '자유서술형 문제'}</h3>
      </header>

      <div className="ai-original">
        <div className="strategy-title">📝 문제</div>
        <p>{problemText}</p>
        {imageUrl && <img className="ai-photo" src={imageUrl} alt="원본 문제 사진" />}
      </div>

      {figs && (
        <div className="ai-figs">
          <section>
            <div className="strategy-title">회로도</div>
            <ProblemFigure figure={figs.circuit} />
          </section>
          <section>
            <div className="strategy-title">벡터도 — {figs.parallel ? '전류' : '전압'}</div>
            <ProblemFigure figure={figs.phasor} />
          </section>
          <p className="hint">문제 문장에서 값을 읽어 앱이 직접 그린 그림이에요(AI가 그린 것 아님).</p>
        </div>
      )}

      {solution.restated && (
        <p className="problem-statement">{solution.restated}</p>
      )}

      {solution.given.length > 0 && (
        <div className="given">
          {solution.given.map((g, i) => (
            <span className="given-item mono" key={i}>
              <b>{g.label}</b> = {g.value}
            </span>
          ))}
        </div>
      )}

      {solution.note && <div className="step-concept">💬 {solution.note}</div>}

      {solution.assumptions.length > 0 && (
        <div className="ai-assume">
          <div className="strategy-title">🔧 AI가 세운 가정</div>
          <ul>
            {solution.assumptions.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
          <p className="hint">
            가정이 문제 의도와 다르면, 조건을 더 적어서 다시 풀려보세요.
          </p>
        </div>
      )}

      {solution.strategy.length > 0 && (
        <div className="strategy">
          <div className="strategy-title">📋 풀이 전략</div>
          <ol>
            {solution.strategy.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </div>
      )}

      <div className="problem-actions no-export">
        <button
          className={hideAnswers ? 'active' : ''}
          onClick={() => setHideAnswers((v) => !v)}
        >
          {hideAnswers ? '👁 답 보이기' : '🙈 답 가리고 직접 풀기'}
        </button>
        <button onClick={saveObsidian} title="풀이를 Obsidian용 .md 파일로 저장">
          {saved ? '📝 저장됨 ✓' : '📝 Obsidian .md'}
        </button>
      </div>
      <ExportButtons target={cardRef} title={solution.title || 'AI 풀이'} />
      {hideAnswers && <p className="hint no-export">답을 가린 상태로 보내면 문제지처럼 쓸 수 있어요.</p>}

      <ol className="steps">
        {solution.steps.map((s, i) => (
          <StepRow key={i} step={s} index={i} hidden={hideAnswers} />
        ))}
        {!hideAnswers && (
          <li className="final-answer">
            ✅ 최종 답: <b>{solution.finalAnswer}</b>
          </li>
        )}
      </ol>

      {solution.pitfalls.length > 0 && (
        <div className="pitfalls">
          {solution.pitfalls.map((p, i) => (
            <div className="pitfall" key={i}>
              <div className="pf wrong">❌ {p.wrong}</div>
              <div className="pf right">✅ {p.right}</div>
              <div className="pf why">왜 다른가? {p.why}</div>
            </div>
          ))}
        </div>
      )}

      <div className="ai-disclaimer">
        ⚠️ AI가 만든 풀이라 <b>산술 실수</b>가 있을 수 있어요. 최종 수치는{' '}
        <b>공식 계산기</b> 탭에서 같은 값을 넣어 교차 검증하세요.
      </div>
    </article>
  );
}

/** API 키 / 모델 설정 패널 */
function KeyPanel({
  onSaved,
}: {
  onSaved: () => void;
}) {
  const [keyInput, setKeyInput] = useState(getApiKey());
  const [model, setModelState] = useState(getModel());
  const [savedMsg, setSavedMsg] = useState('');

  function save() {
    setApiKey(keyInput);
    setModel(model);
    setSavedMsg(keyInput.trim() ? '저장됐어요 ✓' : '키를 지웠어요');
    onSaved();
    setTimeout(() => setSavedMsg(''), 2000);
  }
  function clear() {
    setKeyInput('');
    setApiKey('');
    setSavedMsg('키를 지웠어요');
    onSaved();
    setTimeout(() => setSavedMsg(''), 2000);
  }

  return (
    <div className="ai-key-panel">
      <div className="strategy-title">🔑 Gemini API 키 설정</div>
      <p className="ai-note">
        Google AI Studio에서 <b>무료로</b> 키를 발급받을 수 있어요 (개인용이면
        요금 없음). 키는 <b>이 브라우저에만</b> 저장되고 서버로 전송되지 않습니다.
        <br />
        <a href={API_KEY_URL} target="_blank" rel="noreferrer">
          → {API_KEY_URL} 에서 키 발급
        </a>
      </p>

      <label className="ai-key-row">
        API 키
        <input
          type="password"
          placeholder="AIza... 로 시작하는 키를 붙여넣기"
          value={keyInput}
          onChange={(e) => setKeyInput(e.target.value)}
          autoComplete="off"
        />
      </label>

      <label className="ai-key-row">
        모델
        <select
          value={model}
          onChange={(e) => setModelState(e.target.value)}
        >
          {GEMINI_MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>

      <div className="modal-actions">
        <button className="primary" onClick={save}>
          저장
        </button>
        <button className="ghost" onClick={clear}>
          키 삭제
        </button>
        {savedMsg && <span className="fb ok">{savedMsg}</span>}
      </div>
    </div>
  );
}

export function AiSolver() {
  const [hasKey, setHasKey] = useState(() => !!getApiKey());
  const [showKeyPanel, setShowKeyPanel] = useState(() => !getApiKey());
  const [problem, setProblem] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [solution, setSolution] = useState<AiSolution | null>(null);
  const [solvedText, setSolvedText] = useState('');
  const [history, setHistory] = useState<AiRecord[]>(loadHistory);
  const [solvedImage, setSolvedImage] = useState('');

  async function run(fromText?: string, image = '') {
    const text = (fromText ?? problem).trim();
    if (!text || loading) return;
    if (fromText !== undefined) setProblem(fromText);
    setLoading(true);
    setError('');
    setSolution(null);
    try {
      const sol = await solveFreeform(text);
      setSolution(sol);
      setSolvedText(text);
      setSolvedImage(image);
      if (sol.ok) setHistory(addRecord(text, sol, getModel()));
    } catch (e) {
      setError(
        e instanceof GeminiError
          ? e.message
          : e instanceof Error
            ? e.message
            : '알 수 없는 오류가 발생했습니다.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="ai-solver">
      <div className="ai-intro">
        <h2>AI 문제풀이 (자유서술형)</h2>
        <p className="hint">
          표준 RLC 문제는 <b>문제 연습</b> 탭이 외부 AI 없이 정확히 계산합니다.
          이 탭은 그 틀에 안 맞는 <b>자유서술형 문제</b>를 한국어로 적으면 Gemini가
          초보자 눈높이로 단계별 풀이를 만들어 줍니다.
        </p>
      </div>

      <div className="ai-key-toggle">
        <button
          className={showKeyPanel ? 'active' : ''}
          onClick={() => setShowKeyPanel((v) => !v)}
        >
          🔑 API 키 설정 {hasKey ? '(등록됨)' : '(필요)'}
        </button>
      </div>

      {showKeyPanel && (
        <KeyPanel
          onSaved={() => {
            setHasKey(!!getApiKey());
          }}
        />
      )}

      <PhotoExtract
        hasKey={hasKey}
        onSolve={(text, image) => {
          void run(text, image);
          setTimeout(() => document.querySelector('.ai-solver .ai-loading')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
        }}
      />

      <textarea
        className="ai-textarea"
        rows={5}
        placeholder="예: 12V(peak), 1kHz 전원에 저항 470Ω과 커패시터 220nF이 직렬로 연결돼 있다. 커패시터 양단 전압의 크기와 위상을 구해줘."
        value={problem}
        onChange={(e) => setProblem(e.target.value)}
      />

      <div className="ai-examples">
        <span className="hint">예시 넣기:</span>
        {EXAMPLES.map((ex, i) => (
          <button key={i} className="ghost" onClick={() => setProblem(ex)}>
            예시 {i + 1}
          </button>
        ))}
      </div>

      <div className="modal-actions">
        <button
          className="primary"
          onClick={() => void run()}
          disabled={loading || !hasKey || !problem.trim()}
        >
          {loading ? '푸는 중…' : 'AI로 풀기'}
        </button>
        {!hasKey && (
          <span className="hint">먼저 위에서 API 키를 등록하세요.</span>
        )}
      </div>

      {loading && (
        <div className="ai-loading">
          <span className="spinner" /> Gemini가 단계별 풀이를 작성하고 있어요…
        </div>
      )}

      {error && (
        <div className="ai-error">
          <b>오류</b>
          <p>{error}</p>
        </div>
      )}

      {solution && (
        <SolutionCard
          key={solvedText + solution.title}
          problemText={solvedText}
          solution={solution}
          imageUrl={solvedImage || undefined}
        />
      )}

      <section className="ai-history">
        <div className="strategy-title">📚 내 AI 풀이 ({history.length})</div>
        <p className="hint">
          이 브라우저에만 저장돼요. 다른 사람이나 다른 기기에서는 보이지 않으니, 남길 것은 <b>노트로 보내기</b>로 옮겨 두세요.
        </p>
        {history.length === 0 && <p className="hint">아직 저장된 풀이가 없어요.</p>}
        <ul>
          {history.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className="ghost ai-history-open"
                onClick={() => {
                  setSolution(r.solution);
                  setSolvedText(r.problem);
                  setSolvedImage('');
                  setProblem(r.problem);
                  setError('');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <b>{r.solution.title || '자유서술형 문제'}</b>
                <span className="hint">
                  {new Date(r.createdAt).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })} · {r.problem.slice(0, 40)}
                  {r.problem.length > 40 ? '…' : ''}
                </span>
              </button>
              <button
                type="button"
                className="ghost"
                aria-label="이 풀이 지우기"
                onClick={() => {
                  if (confirm('이 풀이를 지울까요?')) setHistory(removeRecord(r.id));
                }}
              >
                🗑
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
