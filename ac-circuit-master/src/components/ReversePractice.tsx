import { useState } from 'react';
import { GlossaryTerm } from './GlossaryTerm';

/**
 * 역해석 연습 (PRD 3.9.2 / 흐름 8).
 * 보통은 "회로 → 계산 → 결과" 순서지만, 여기서는 거꾸로 **결과(현상)를 주고
 * 원인(회로 상태)을 추론**하게 한다. 객관식으로 고르면 즉시 채점 + 해설.
 * 모든 문항은 정적으로 정의된 결정적 데이터 (외부 AI 불필요).
 */
interface Scenario {
  id: string;
  given: string;
  options: { text: string; correct: boolean }[];
  explain: string;
  concept?: string;
}

const SCENARIOS: Scenario[] = [
  {
    id: 'resonance',
    given:
      'L과 C가 모두 들어간 회로인데, 임피던스가 순저항만 남고(리액턴스 ≈ 0) 위상각이 0°, 이 주파수에서 전류가 최대였다. 무슨 상태일까?',
    options: [
      { text: '공진 상태 (X_L = X_C 로 상쇄됨)', correct: true },
      { text: '회로가 끊어짐(개방)', correct: false },
      { text: '커패시터가 고장나 단락됨', correct: false },
      { text: '전원 주파수가 0(직류)', correct: false },
    ],
    explain:
      '유도성 리액턴스 X_L 과 용량성 리액턴스 X_C 가 정확히 같아져(X_L = X_C) 서로 상쇄되면, 남는 건 저항 R뿐이라 임피던스가 최소가 되고 전류가 최대가 됩니다. 이게 공진이에요.',
    concept: '관련 개념: 공진 주파수 f₀ = 1/(2π√(LC))',
  },
  {
    id: 'inductive',
    given: '측정해보니 전압이 전류보다 위상이 앞서 있었다(φ > 0). 회로는 어떤 성질일까?',
    options: [
      { text: '유도성 — 인덕터의 영향이 더 크다 (X_L > X_C)', correct: true },
      { text: '용량성 — 커패시터의 영향이 더 크다', correct: false },
      { text: '순저항 — 리액턴스가 없다', correct: false },
    ],
    explain:
      '전압이 전류보다 앞서면(φ > 0) 유도성입니다. 인덕터는 전류 변화를 방해해 전류가 전압보다 “늦게” 따라오거든요. 즉 X_L 이 X_C 보다 우세한 상태.',
    concept: '관련 개념: 위상각 φ = arctan((X_L − X_C)/R)',
  },
  {
    id: 'capacitive',
    given: '측정해보니 전압이 전류보다 위상이 뒤처져 있었다(φ < 0). 회로는 어떤 성질일까?',
    options: [
      { text: '용량성 — 커패시터의 영향이 더 크다 (X_C > X_L)', correct: true },
      { text: '유도성 — 인덕터의 영향이 더 크다', correct: false },
      { text: '공진 상태다', correct: false },
    ],
    explain:
      '전압이 전류보다 뒤지면(φ < 0) 용량성입니다. 커패시터는 전류가 전압보다 “먼저” 흐르는 성질이 있어요. X_C 가 X_L 보다 우세한 상태.',
    concept: '관련 개념: X_C = 1/(2πfC) — 주파수가 낮을수록 커진다',
  },
  {
    id: 'lowpass',
    given:
      'RC 회로에서 커패시터 양단을 출력으로 삼았다. 주파수를 점점 높이니 출력이 점점 작아졌다. 이 회로는?',
    options: [
      { text: '저역통과 필터 (낮은 주파수만 통과)', correct: true },
      { text: '고역통과 필터 (높은 주파수만 통과)', correct: false },
      { text: '대역통과 필터', correct: false },
    ],
    explain:
      'X_C = 1/(2πfC) 라서 주파수가 높아질수록 커패시터의 리액턴스가 작아지고, 커패시터 양단 전압(출력)도 작아집니다. 낮은 주파수를 잘 통과시키니 저역통과 필터예요.',
    concept: '관련 개념: 차단 주파수 f_c = 1/(2πRC)',
  },
  {
    id: 'inductor-dc',
    given:
      'RL 회로에서 주파수를 아주 낮춰(거의 직류) 봤더니 인덕터 양단 전압이 거의 0이 되었다. 왜일까?',
    options: [
      { text: 'X_L = 2πfL 이라 f→0 이면 리액턴스도 0 → 인덕터가 단락(선)처럼 됨', correct: true },
      { text: '인덕터가 직류를 완전히 막기 때문', correct: false },
      { text: '커패시터가 없어서', correct: false },
    ],
    explain:
      '인덕터의 리액턴스 X_L = 2πfL 은 주파수에 비례합니다. 주파수가 0에 가까우면 X_L 도 0에 가까워져, 인덕터가 그냥 도선(단락)처럼 동작해 양단 전압이 거의 0이 됩니다. (반대로 커패시터는 직류를 막아요.)',
    concept: '관련 개념: X_L ∝ f, X_C ∝ 1/f',
  },
];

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
