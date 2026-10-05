import { useState } from 'react';
import {
  CHAPTERS,
  gradeCalc,
  parseAnswer,
  type CalcQuestion,
  type Chapter,
  type McQuestion,
} from '../lib/chapters';
import { gotoMath, gotoProblems, gotoTab } from '../lib/nav';
import { TOPIC_LABEL } from '../lib/problems';
import { formatQty } from '../lib/units';

/**
 * 목차별 문제. 목차 = "기초 개념" 1~8절. 장을 고르면 그 장의 개념 문제(객관식)와
 * 계산 문제(매번 새 숫자)가 나온다. 장별 맞힌 개수는 이 브라우저에만 저장된다.
 */
type Mode = 'mix' | 'mc' | 'calc';

type Question =
  | { kind: 'mc'; key: string; q: McQuestion; order: number[] }
  | { kind: 'calc'; key: string; q: CalcQuestion };

interface Score {
  right: number;
  total: number;
}

const SCORE_KEY = 'acm_chapter_progress';
const LAST_KEY = 'acm_chapter_last';

function loadScores(): Record<string, Score> {
  try {
    const raw = localStorage.getItem(SCORE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, Score>) : {};
  } catch {
    return {};
  }
}

function saveScores(s: Record<string, Score>): void {
  try {
    localStorage.setItem(SCORE_KEY, JSON.stringify(s));
  } catch {
    // 저장이 막힌 환경이면 이번 방문 동안만 유지
  }
}

function loadLastChapter(): string {
  try {
    const id = localStorage.getItem(LAST_KEY);
    if (id && CHAPTERS.some((c) => c.id === id)) return id;
  } catch {
    // 무시
  }
  return CHAPTERS[0].id;
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function nextQuestion(ch: Chapter, mode: Mode, prevKey?: string): Question {
  const canMc = ch.mc.length > 0 && mode !== 'calc';
  const canCalc = ch.calc.length > 0 && mode !== 'mc';
  const useMc = canMc && canCalc ? Math.random() < 0.5 : canMc || (!canCalc && ch.mc.length > 0);
  if (useMc) {
    const pool = ch.mc.length > 1 ? ch.mc.filter((q) => `mc:${q.id}` !== prevKey) : ch.mc;
    const q = pick(pool);
    return { kind: 'mc', key: `mc:${q.id}`, q, order: shuffle(q.options.map((_, i) => i)) };
  }
  const pool = ch.calc.length > 1 ? ch.calc.filter((g) => `calc:${g.id}` !== prevKey) : ch.calc;
  const g = pick(pool);
  return { kind: 'calc', key: `calc:${g.id}`, q: g.make() };
}

const ENG_UNITS = new Set(['A', 'V', 'Ω', 'Hz', 's', 'H', 'F']);

function formatValue(x: number, unit: string, angle?: boolean): string {
  if (angle) return `${parseFloat(x.toFixed(1))}°`;
  if (ENG_UNITS.has(unit)) return formatQty(x, unit, 4);
  return `${parseFloat(x.toPrecision(4))}${unit ? ` ${unit}` : ''}`;
}

export function ChapterPractice() {
  const [chId, setChId] = useState(loadLastChapter);
  const ch = CHAPTERS.find((c) => c.id === chId) ?? CHAPTERS[0];
  const [mode, setMode] = useState<Mode>('mix');
  const [question, setQuestion] = useState<Question>(() => nextQuestion(ch, 'mix'));
  const [picked, setPicked] = useState<number | null>(null);
  const [input, setInput] = useState('');
  const [verdict, setVerdict] = useState<'ok' | 'no' | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [scored, setScored] = useState(false);
  const [scores, setScores] = useState<Record<string, Score>>(loadScores);

  function show(next: Question) {
    setQuestion(next);
    setPicked(null);
    setInput('');
    setVerdict(null);
    setRevealed(false);
    setScored(false);
  }

  function selectChapter(id: string) {
    const next = CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];
    setChId(next.id);
    try {
      localStorage.setItem(LAST_KEY, next.id);
    } catch {
      // 무시
    }
    show(nextQuestion(next, mode));
  }

  function selectMode(m: Mode) {
    setMode(m);
    show(nextQuestion(ch, m));
  }

  /** 문제당 첫 시도만 점수에 반영 */
  function record(correct: boolean) {
    if (scored) return;
    setScored(true);
    setScores((prev) => {
      const s = prev[ch.id] ?? { right: 0, total: 0 };
      const next = { ...prev, [ch.id]: { right: s.right + (correct ? 1 : 0), total: s.total + 1 } };
      saveScores(next);
      return next;
    });
  }

  function clearScores() {
    setScores({});
    saveScores({});
  }

  function checkCalc() {
    if (question.kind !== 'calc' || input.trim() === '') return;
    const ok = gradeCalc(question.q, input);
    setVerdict(ok ? 'ok' : 'no');
    record(ok);
  }

  function reveal() {
    setRevealed(true);
    record(false);
  }

  const next = () => show(nextQuestion(ch, mode, question.key));
  const chScore = scores[ch.id];

  return (
    <div className="chap">
      <aside className="chap-toc">
        <div className="chap-toc-title">목차</div>
        {CHAPTERS.map((c) => {
          const s = scores[c.id];
          return (
            <button
              key={c.id}
              type="button"
              className={`chap-item${c.id === ch.id ? ' active' : ''}`}
              onClick={() => selectChapter(c.id)}
            >
              <span className="chap-no">{c.no}</span>
              <span className="chap-name">{c.title.split(' — ')[0]}</span>
              {s && s.total > 0 && (
                <span className="chap-score">
                  {s.right}/{s.total}
                </span>
              )}
            </button>
          );
        })}
        {Object.keys(scores).length > 0 && (
          <button type="button" className="ghost chap-reset" onClick={clearScores}>
            기록 지우기
          </button>
        )}
      </aside>

      <section className="chap-main">
        <h2 className="chap-title">
          {ch.no}. {ch.title}
        </h2>
        <p className="math-intro">{ch.summary}</p>

        <div className="chap-links">
          <span className="hint">함께 보기</span>
          <button type="button" className="ghost" onClick={() => gotoTab('basics')}>
            📖 기초 개념 {ch.no}절
          </button>
          {ch.math?.map((m) => (
            <button key={m.sub} type="button" className="ghost" onClick={() => gotoMath(m.sub)}>
              📐 {m.label}
            </button>
          ))}
          {ch.problemTopics?.map((t) => (
            <button key={t} type="button" className="ghost" onClick={() => gotoProblems(t)}>
              📝 단계별 풀이: {TOPIC_LABEL[t]}
            </button>
          ))}
        </div>

        <div className="row chap-modes">
          <div className="seg-btns">
            {(
              [
                { id: 'mix', label: '섞어서' },
                { id: 'mc', label: `개념 문제 (${ch.mc.length})`, off: ch.mc.length === 0 },
                { id: 'calc', label: `계산 문제 (${ch.calc.length}종)`, off: ch.calc.length === 0 },
              ] as { id: Mode; label: string; off?: boolean }[]
            ).map((o) => (
              <button
                key={o.id}
                type="button"
                className={mode === o.id ? 'active' : ''}
                disabled={o.off}
                onClick={() => selectMode(o.id)}
              >
                {o.label}
              </button>
            ))}
          </div>
          {chScore && chScore.total > 0 && (
            <span className="hint">
              이 장: {chScore.total}문제 중 {chScore.right}개 정답
            </span>
          )}
        </div>

        {question.kind === 'mc' ? (
          <div className="rev-scenario">
            <div className="chap-qtype">💡 개념 문제{question.q.reverse ? ' · 결과 → 원인' : ''}</div>
            <div className="rev-given">{question.q.given}</div>
            <div className="rev-options">
              {question.order.map((i) => {
                const opt = question.q.options[i];
                const answered = picked !== null;
                let cls = 'rev-opt';
                if (answered && opt.correct) cls += ' correct';
                else if (answered && picked === i) cls += ' wrong';
                return (
                  <button
                    key={i}
                    type="button"
                    className={cls}
                    disabled={answered}
                    onClick={() => {
                      setPicked(i);
                      record(opt.correct);
                    }}
                  >
                    {answered && opt.correct ? '✅ ' : answered && picked === i ? '❌ ' : ''}
                    {opt.text}
                  </button>
                );
              })}
            </div>
            {picked !== null && (
              <div className="rev-explain">
                <div>
                  {question.q.options[picked].correct ? '정답이에요! ' : '아쉬워요. '}
                  {question.q.explain}
                </div>
                {question.q.concept && <div className="rev-concept">{question.q.concept}</div>}
                <div style={{ marginTop: 12 }}>
                  <button type="button" className="primary" onClick={next}>
                    다음 문제 →
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="rev-scenario">
            <div className="chap-qtype">🧮 계산 문제 · 매번 새 숫자로 나와요</div>
            <div className="rev-given">{question.q.prompt}</div>
            <div className="row chap-answer">
              <input
                value={input}
                placeholder={question.q.inputHint ?? '숫자 입력'}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') checkCalc();
                }}
                disabled={verdict === 'ok' || revealed}
              />
              {question.q.unit && <span className="hint">{question.q.unit}</span>}
              <button
                type="button"
                className="primary"
                onClick={checkCalc}
                disabled={verdict === 'ok' || revealed}
              >
                채점
              </button>
              {verdict !== 'ok' && !revealed && (
                <button type="button" className="ghost" onClick={reveal}>
                  정답 보기
                </button>
              )}
            </div>
            {question.q.inputHint && <p className="hint chap-inhint">{question.q.inputHint} · 2% 이내면 정답</p>}
            {verdict === 'no' && !revealed && (
              <p className="fb no">
                ❌ 아직 아니에요 (입력값을{' '}
                {formatValue(parseAnswer(input), question.q.unit, question.q.check === 'angle')}(으)로 읽음). 다시 해
                보거나 정답을 확인하세요.
              </p>
            )}
            {(verdict === 'ok' || revealed) && (
              <div className="rev-explain">
                <div>
                  {verdict === 'ok' ? '⭕ 정답이에요! ' : ''}정답:{' '}
                  <b className="mono">{formatValue(question.q.answer, question.q.unit, question.q.check === 'angle')}</b>
                </div>
                <ol className="ops-steps chap-steps">
                  {question.q.steps.map((s, i) => (
                    <li key={i} className="mono">
                      {s}
                    </li>
                  ))}
                </ol>
                <div style={{ marginTop: 12 }}>
                  <button type="button" className="primary" onClick={next}>
                    다음 문제 →
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
