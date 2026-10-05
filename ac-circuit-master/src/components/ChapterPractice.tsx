import { useEffect, useState } from 'react';
import {
  CHAPTERS,
  gradeCalc,
  parseAnswer,
  type CalcQuestion,
  type Chapter,
  type McQuestion,
} from '../lib/chapters';
import { clearPending, gotoBasics, gotoMath, gotoProblems, peekPending } from '../lib/nav';
import { TOPIC_LABEL } from '../lib/problems';
import { formatQty } from '../lib/units';
import { loadNotes, saveNotes, upsertWrong, type WrongNote } from '../lib/wrongNotes';
import { MiniAnalysis } from './MiniAnalysis';
import { ProblemFigure } from './ProblemFigure';
import { WrongNotes } from './WrongNotes';

/**
 * 목차별 문제. 목차 = "기초 개념" 1~8절. 장을 고르면 그 장의 개념 문제(객관식)와
 * 계산 문제(매번 새 숫자)가 나온다. 틀린 문제는 오답노트에 자동 저장된다.
 * 장별 점수·오답노트는 이 브라우저에만 저장된다.
 */
type Mode = 'mix' | 'mc' | 'calc';

type Question =
  | { kind: 'mc'; key: string; q: McQuestion; order: number[] }
  | { kind: 'calc'; key: string; q: CalcQuestion };

interface Score {
  right: number;
  total: number;
}

interface Snapshot {
  view: 'chapter' | 'notes';
  chId: string;
  mode: Mode;
  question: Question;
  picked: number | null;
  input: string;
  verdict: 'ok' | 'no' | null;
  revealed: boolean;
  scored: boolean;
  noteId: string | null;
}

// 탭을 옮기면 이 화면이 새로 마운트되므로, 풀던 문제를 여기 보관했다가 돌아오면 이어서 보여 준다
let snapshot: Snapshot | null = null;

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

const ENG_UNITS = new Set(['A', 'V', 'Ω', 'Hz', 's', 'H', 'F', 'J', 'C', 'S', 'Wb']);

function formatValue(x: number, unit: string, angle?: boolean): string {
  if (angle) return `${parseFloat(x.toFixed(1))}°`;
  if (ENG_UNITS.has(unit)) return formatQty(x, unit, 4);
  return `${parseFloat(x.toPrecision(4))}${unit ? ` ${unit}` : ''}`;
}

export function ChapterPractice() {
  // 기초 개념 등에서 gotoChapter(id)로 들어오면 그 장을 새로 연다(직전 화면 상태는 버림)
  const pendingCh = peekPending('chapters');
  const jump = pendingCh && CHAPTERS.some((c) => c.id === pendingCh) ? pendingCh : null;
  const init = jump ? null : snapshot;
  const [view, setView] = useState<'chapter' | 'notes'>(init?.view ?? 'chapter');
  const [chId, setChId] = useState(jump ?? init?.chId ?? loadLastChapter());
  const ch = CHAPTERS.find((c) => c.id === chId) ?? CHAPTERS[0];
  const [mode, setMode] = useState<Mode>(init?.mode ?? 'mix');
  const [question, setQuestion] = useState<Question>(() => init?.question ?? nextQuestion(ch, 'mix'));
  const [picked, setPicked] = useState<number | null>(init?.picked ?? null);
  const [input, setInput] = useState(init?.input ?? '');
  const [verdict, setVerdict] = useState<'ok' | 'no' | null>(init?.verdict ?? null);
  const [revealed, setRevealed] = useState(init?.revealed ?? false);
  const [scored, setScored] = useState(init?.scored ?? false);
  const [noteId, setNoteId] = useState<string | null>(init?.noteId ?? null);
  const [scores, setScores] = useState<Record<string, Score>>(loadScores);
  const [notes, setNotes] = useState<WrongNote[]>(loadNotes);

  useEffect(() => {
    clearPending('chapters');
  }, []);

  useEffect(() => {
    snapshot = { view, chId, mode, question, picked, input, verdict, revealed, scored, noteId };
  }, [view, chId, mode, question, picked, input, verdict, revealed, scored, noteId]);

  function updateNotes(next: WrongNote[]) {
    setNotes(next);
    saveNotes(next);
  }

  function show(next: Question) {
    setQuestion(next);
    setPicked(null);
    setInput('');
    setVerdict(null);
    setRevealed(false);
    setScored(false);
    setNoteId(null);
  }

  function selectChapter(id: string) {
    const next = CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];
    setView('chapter');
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

  /** 문제당 첫 시도만 점수에 반영, 틀리면 오답노트에 저장 */
  function record(correct: boolean, answerText: string) {
    if (scored) return;
    setScored(true);
    setScores((prev) => {
      const s = prev[ch.id] ?? { right: 0, total: 0 };
      const next = { ...prev, [ch.id]: { right: s.right + (correct ? 1 : 0), total: s.total + 1 } };
      saveScores(next);
      return next;
    });
    if (!correct) {
      const r = upsertWrong(
        notes,
        ch.id,
        question.kind === 'mc' ? { kind: 'mc', mc: question.q } : { kind: 'calc', calc: question.q },
        answerText,
      );
      updateNotes(r.notes);
      setNoteId(r.id);
    }
  }

  function clearScores() {
    setScores({});
    saveScores({});
  }

  function checkCalc() {
    if (question.kind !== 'calc' || input.trim() === '') return;
    const ok = gradeCalc(question.q, input);
    setVerdict(ok ? 'ok' : 'no');
    record(ok, input);
  }

  function reveal() {
    setRevealed(true);
    record(false, input);
  }

  const next = () => show(nextQuestion(ch, mode, question.key));
  const chScore = scores[ch.id];
  const unresolved = notes.filter((n) => !n.resolved).length;
  const note = noteId ? notes.find((n) => n.id === noteId) : undefined;
  const answered = question.kind === 'mc' ? picked !== null : verdict === 'ok' || revealed;
  const figure = question.q.figure;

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
              className={`chap-item${view === 'chapter' && c.id === ch.id ? ' active' : ''}`}
              onClick={() => selectChapter(c.id)}
            >
              <span className="chap-no">{c.label ?? c.no}</span>
              <span className="chap-name">{c.title.split(' — ')[0]}</span>
              {s && s.total > 0 && (
                <span className="chap-score">
                  {s.right}/{s.total}
                </span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          className={`chap-item chap-notes${view === 'notes' ? ' active' : ''}`}
          onClick={() => setView('notes')}
        >
          <span className="chap-no">📒</span>
          <span className="chap-name">오답노트</span>
          {notes.length > 0 && <span className="chap-score">{unresolved}</span>}
        </button>
        {Object.keys(scores).length > 0 && (
          <button type="button" className="ghost chap-reset" onClick={clearScores}>
            점수 기록 지우기
          </button>
        )}
      </aside>

      <section className="chap-main">
        {view === 'notes' ? (
          <WrongNotes notes={notes} onChange={updateNotes} />
        ) : (
          <>
            <h2 className="chap-title">
              {ch.label ?? ch.no}. {ch.title}
            </h2>
            <p className="math-intro">{ch.summary}</p>

            <div className="chap-links">
              <span className="hint">함께 보기</span>
              <button type="button" className="ghost" onClick={() => gotoBasics(ch.label ?? String(ch.no))}>
                📖 기초 개념 {ch.label ?? ch.no}절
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

            <div className="rev-scenario">
              {question.kind === 'mc' ? (
                <>
                  <div className="chap-qtype">
                    💡 개념 문제{question.q.reverse ? ' · 결과 → 원인' : ''}
                    {figure ? ' · 그림 보고 답하기' : ''}
                  </div>
                  <div className="rev-given">{question.q.given}</div>
                  {figure && <ProblemFigure figure={figure} />}
                  <div className="rev-options">
                    {question.order.map((i) => {
                      const opt = question.q.options[i];
                      let cls = 'rev-opt';
                      if (picked !== null && opt.correct) cls += ' correct';
                      else if (picked === i) cls += ' wrong';
                      return (
                        <button
                          key={i}
                          type="button"
                          className={cls}
                          disabled={picked !== null}
                          onClick={() => {
                            setPicked(i);
                            record(opt.correct, opt.text);
                          }}
                        >
                          {picked !== null && opt.correct ? '✅ ' : picked === i ? '❌ ' : ''}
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
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="chap-qtype">
                    🧮 계산 문제 · 매번 새 숫자로 나와요{figure && figure.type !== 'circuit' ? ' · 그래프 읽기' : ''}
                  </div>
                  <div className="rev-given">{question.q.prompt}</div>
                  {figure && <ProblemFigure figure={figure} />}
                  <div className="row chap-answer">
                    <input
                      value={input}
                      placeholder={question.q.inputHint && question.q.inputHint.length <= 18 ? question.q.inputHint : '숫자 입력'}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') checkCalc();
                      }}
                      disabled={answered}
                    />
                    {question.q.unit && <span className="hint">{question.q.unit}</span>}
                    <button type="button" className="primary" onClick={checkCalc} disabled={answered}>
                      채점
                    </button>
                    {!answered && (
                      <button type="button" className="ghost" onClick={reveal}>
                        정답 보기
                      </button>
                    )}
                  </div>
                  <p className="hint chap-inhint">
                    {question.q.inputHint ? `${question.q.inputHint} · ` : ''}
                    {question.q.check === 'angle'
                      ? `±${question.q.angleTol ?? 1.5}° 이내면 정답`
                      : `${question.q.tolPct ?? 2}% 이내면 정답`}
                  </p>
                  {verdict === 'no' && !revealed && (
                    <p className="fb no">
                      ❌ 아직 아니에요 (입력값을{' '}
                      {formatValue(parseAnswer(input), question.q.unit, question.q.check === 'angle')}(으)로 읽음). 다시 해
                      보거나 정답을 확인하세요.
                    </p>
                  )}
                  {answered && (
                    <div className="rev-explain">
                      <div>
                        {verdict === 'ok' ? '⭕ 정답이에요! ' : ''}정답:{' '}
                        <b className="mono">
                          {formatValue(question.q.answer, question.q.unit, question.q.check === 'angle')}
                        </b>
                      </div>
                      <ol className="ops-steps chap-steps">
                        {question.q.steps.map((s, i) => (
                          <li key={i} className="mono">
                            {s}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </>
              )}

              {answered && figure?.type === 'circuit' && <MiniAnalysis fig={figure} />}

              {note && (
                <label className="note-memo chap-memo">
                  <span>📒 오답노트에 저장했어요. 왜 틀렸는지 메모해 두면 복습할 때 좋아요.</span>
                  <textarea
                    value={note.memo}
                    rows={2}
                    placeholder="예: mA 를 A 로 안 바꿔서 1000배 틀림"
                    onChange={(e) =>
                      updateNotes(notes.map((x) => (x.id === note.id ? { ...x, memo: e.target.value, updatedAt: Date.now() } : x)))
                    }
                  />
                </label>
              )}

              {answered && (
                <div style={{ marginTop: 12 }}>
                  <button type="button" className="primary" onClick={next}>
                    다음 문제 →
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
