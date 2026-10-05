import { useEffect, useState } from 'react';
import { clearPending, peekPending } from '../lib/nav';
import {
  checkStep,
  DIFFICULTY_LABEL,
  generateProblem,
  generateProblems,
  problemToMarkdown,
  relatedSpecs,
  TOPIC_LABEL,
  type Difficulty,
  type FeedbackResult,
  type Problem,
  type SolutionStep,
  type Topic,
} from '../lib/problems';
import { downloadText } from '../lib/download';
import { GlossaryTerm } from './GlossaryTerm';

const TOPICS: Topic[] = ['rlc-series', 'resonance', 'rc', 'rl'];
const DIFFS: Difficulty[] = ['basic', 'intermediate', 'advanced'];

/** 풀이 텍스트에 등장하는 핵심 태그를 용어 팝업으로 감싼다 */
function TagChips({ tags }: { tags: string[] }) {
  return (
    <span className="math-tags">
      {tags.map((t) => (
        <span className="math-tag" key={t}>
          <GlossaryTerm t={t}>[사용: {t}]</GlossaryTerm>
        </span>
      ))}
    </span>
  );
}

function StepRow({ step, index }: { step: SolutionStep; index: number }) {
  const [input, setInput] = useState('');
  const [fb, setFb] = useState<FeedbackResult | null>(null);
  const [revealed, setRevealed] = useState(false);
  const gradable = step.askUnit !== '(조건)';

  return (
    <li className="step">
      <div className="step-head">
        <span className="step-no">{index + 1}</span>
        <span className="step-title">{step.title}</span>
        <TagChips tags={step.mathTags} />
      </div>

      <div className="step-formula mono">{step.formula}</div>
      {(revealed || fb?.correct) && (
        <div className="step-sub mono">
          {step.substitution} = <b>{step.resultText}</b>
        </div>
      )}

      {step.warn && (
        <div className="step-warn">⚠️ {step.warn}</div>
      )}

      {gradable && (
        <div className="step-check">
          <input
            placeholder={`값 입력 (${step.askUnit})`}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') setFb(checkStep(step, input));
            }}
          />
          <button onClick={() => setFb(checkStep(step, input))}>확인</button>
          <button
            className="ghost"
            onClick={() => setRevealed(true)}
            title="이 단계 답 보기"
          >
            풀이 보기
          </button>
          {fb && (
            <span className={fb.correct ? 'fb ok' : 'fb no'}>{fb.message}</span>
          )}
        </div>
      )}

      {step.concept && (revealed || fb?.correct) && (
        <div className="step-concept">💡 {step.concept}</div>
      )}
    </li>
  );
}

function ProblemCard({
  problem,
  index,
  onAddProblem,
}: {
  problem: Problem;
  index: number;
  onAddProblem: (p: Problem) => void;
}) {
  const [showStrategy, setShowStrategy] = useState(true);
  const [solving, setSolving] = useState(false);
  const [showPitfalls, setShowPitfalls] = useState(false);
  const [showRelated, setShowRelated] = useState(false);
  const [saved, setSaved] = useState(false);

  function saveObsidian() {
    const md = problemToMarkdown(problem);
    const name = `AC_${problem.topic}_${problem.id}.md`;
    downloadText(name, md, 'text/markdown');
    setSaved(true);
  }

  return (
    <article className="problem-card">
      <header className="problem-head">
        <span className="badge">{TOPIC_LABEL[problem.topic]}</span>
        <span className="badge dim">{DIFFICULTY_LABEL[problem.difficulty]}</span>
        <h3>
          문제 {index + 1}. {problem.title}
        </h3>
      </header>

      <p className="problem-statement">{problem.statement}</p>

      <div className="given">
        {problem.given.map((g) => (
          <span className="given-item mono" key={g.label}>
            <b>{g.label}</b> = {g.value}
          </span>
        ))}
      </div>

      <p className="ask">📌 {problem.ask}</p>

      <div className="problem-actions">
        <button
          className={showStrategy ? 'active' : ''}
          onClick={() => setShowStrategy((v) => !v)}
        >
          📋 풀이 전략
        </button>
        <button
          className={solving ? 'active' : ''}
          onClick={() => setSolving((v) => !v)}
        >
          {solving ? '풀이 접기' : '단계별 풀기'}
        </button>
        <button
          className={showPitfalls ? 'active' : ''}
          onClick={() => setShowPitfalls((v) => !v)}
        >
          💡 오류 분석
        </button>
        <button
          className={showRelated ? 'active' : ''}
          onClick={() => setShowRelated((v) => !v)}
        >
          📚 관련 문제
        </button>
        <button onClick={saveObsidian} title="풀이·해설을 Obsidian용 .md 파일로 저장">
          {saved ? '📝 저장됨 ✓' : '📝 Obsidian .md'}
        </button>
      </div>

      {showStrategy && (
        <div className="strategy">
          <div className="strategy-title">📋 이 유형의 풀이 전략</div>
          <ol>
            {problem.strategy.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </div>
      )}

      {solving && (
        <ol className="steps">
          {problem.steps.map((s, i) => (
            <StepRow key={s.key} step={s} index={i} />
          ))}
          <li className="final-answer">
            ✅ 최종 답: <b>{problem.answer.display}</b>
          </li>
        </ol>
      )}

      {showPitfalls && (
        <div className="pitfalls">
          {problem.pitfalls.map((p, i) => (
            <div className="pitfall" key={i}>
              <div className="pf wrong">❌ {p.wrong}</div>
              <div className="pf right">✅ {p.right}</div>
              <div className="pf why">왜 다른가? {p.why}</div>
            </div>
          ))}
        </div>
      )}

      {showRelated && (
        <div className="related">
          <div className="strategy-title">📚 이어서 풀어보면 좋은 문제</div>
          {relatedSpecs(problem).map((spec, i) => (
            <button
              key={i}
              className="related-item"
              onClick={() => onAddProblem(generateProblem(spec.topic, spec.difficulty))}
            >
              + {spec.label}
            </button>
          ))}
          <p className="hint">누르면 아래에 새 문제가 추가돼요.</p>
        </div>
      )}
    </article>
  );
}

function asTopic(v: string | null): Topic | null {
  return TOPICS.includes(v as Topic) ? (v as Topic) : null;
}

export function ProblemSolver() {
  // 목차별 문제 탭에서 gotoProblems(topic)로 들어오면 그 주제 문제 하나를 바로 띄운다
  const [topic, setTopic] = useState<Topic>(() => asTopic(peekPending('problems')) ?? 'rlc-series');
  const [difficulty, setDifficulty] = useState<Difficulty>('intermediate');
  const [count, setCount] = useState(1);
  const [problems, setProblems] = useState<Problem[]>(() => {
    const t = asTopic(peekPending('problems'));
    return t ? generateProblems(t, 'intermediate', 1) : [];
  });

  useEffect(() => clearPending('problems'), []);

  function generate() {
    setProblems(generateProblems(topic, difficulty, count));
  }

  // 관련 문제 추천에서 새 문제를 목록에 추가
  const addProblem = (p: Problem) => setProblems((prev) => [...prev, p]);

  return (
    <div className="solver">
      <div className="solver-controls">
        <label>
          주제
          <select value={topic} onChange={(e) => setTopic(e.target.value as Topic)}>
            {TOPICS.map((t) => (
              <option key={t} value={t}>
                {TOPIC_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
        <label>
          난이도
          <select
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value as Difficulty)}
          >
            {DIFFS.map((d) => (
              <option key={d} value={d}>
                {DIFFICULTY_LABEL[d]}
              </option>
            ))}
          </select>
        </label>
        <label>
          개수
          <input
            type="number"
            min={1}
            max={10}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          />
        </label>
        <button className="primary" onClick={generate}>
          문제 생성
        </button>
      </div>

      {problems.length === 0 ? (
        <div className="solver-empty">
          <p>
            주제·난이도·개수를 고르고 <b>문제 생성</b>을 누르세요.
          </p>
          <p className="hint">
            문제와 풀이는 브라우저에서 정확히 계산됩니다 (외부 AI·네트워크 불필요).
            각 단계에서 직접 값을 입력하면 즉시 채점됩니다. 값은 <span className="mono">62.8</span>{' '}
            또는 <span className="mono">6.28k</span> 처럼 공학 단위로 입력할 수 있어요.
          </p>
        </div>
      ) : (
        <div className="problem-list">
          {problems.map((p, i) => (
            <ProblemCard key={p.id} problem={p} index={i} onAddProblem={addProblem} />
          ))}
        </div>
      )}
    </div>
  );
}
