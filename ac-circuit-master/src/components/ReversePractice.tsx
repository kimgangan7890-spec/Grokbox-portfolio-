import { useState } from 'react';
import { reverseScenarios, type McQuestion } from '../lib/chapters';
import { GlossaryTerm } from './GlossaryTerm';

/**
 * 역해석 연습 (PRD 3.9.2 / 흐름 8).
 * 보통은 "회로 → 계산 → 결과" 순서지만, 여기서는 거꾸로 **결과(현상)를 주고
 * 원인(회로 상태)을 추론**하게 한다. 객관식으로 고르면 즉시 채점 + 해설.
 * 문항은 목차별 문제 은행(lib/chapters.ts)에서 reverse 표시된 것만 모은다.
 */
type Scenario = McQuestion;

const SCENARIOS: Scenario[] = reverseScenarios();

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

interface Round {
  s: Scenario;
  order: number[]; // 보기 표시 순서(섞음)
}

function newRound(prevId?: string): Round {
  let pool = SCENARIOS;
  if (prevId && SCENARIOS.length > 1) {
    pool = SCENARIOS.filter((s) => s.id !== prevId); // 연속 중복 피하기
  }
  const s = pool[Math.floor(Math.random() * pool.length)];
  return { s, order: shuffle(s.options.map((_, i) => i)) };
}

export function ReversePractice() {
  const [round, setRound] = useState<Round>(() => newRound());
  const [picked, setPicked] = useState<number | null>(null);

  const { s, order } = round;
  const answered = picked !== null;

  return (
    <div className="reverse">
      <p className="math-intro">
        <b>역해석 연습</b> — 보통은 “회로 → 계산 → 결과”지만, 여기선 거꾸로 <b>결과(현상)</b>를
        보고 <b>원인(회로 상태)</b>을 맞혀 봅니다. 개념을 진짜 이해했는지 점검하는 연습이에요.
      </p>

      <div className="rev-scenario">
        <div className="rev-given">🔎 {s.given}</div>

        <div className="rev-options">
          {order.map((optIdx) => {
            const opt = s.options[optIdx];
            let cls = 'rev-opt';
            if (answered) {
              if (opt.correct) cls += ' correct';
              else if (picked === optIdx) cls += ' wrong';
            }
            return (
              <button
                key={optIdx}
                className={cls}
                disabled={answered}
                onClick={() => setPicked(optIdx)}
              >
                {answered && opt.correct ? '✅ ' : answered && picked === optIdx ? '❌ ' : ''}
                {opt.text}
              </button>
            );
          })}
        </div>

        {picked !== null && (
          <div className="rev-explain">
            <div>
              {s.options[picked].correct ? '정답이에요! ' : '아쉬워요. '}
              {s.explain}
            </div>
            {s.concept && <div className="rev-concept">{s.concept}</div>}
            <div style={{ marginTop: 12 }}>
              <button
                className="primary"
                onClick={() => {
                  setRound(newRound(s.id));
                  setPicked(null);
                }}
              >
                다음 문제 →
              </button>
            </div>
          </div>
        )}
      </div>

      <p className="math-note">
        더 다양한 현상으로 연습하고 싶으면 <GlossaryTerm t="공진">공진</GlossaryTerm>,{' '}
        <GlossaryTerm t="위상각">위상각</GlossaryTerm>,{' '}
        <GlossaryTerm t="리액턴스">리액턴스</GlossaryTerm> 개념을 먼저 익혀 두면 좋아요.
      </p>
    </div>
  );
}
