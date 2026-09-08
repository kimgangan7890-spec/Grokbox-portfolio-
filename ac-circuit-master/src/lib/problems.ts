/**
 * 예시문제 자동 생성 + 단계별 풀이 (PRD 3.4 지능형 문제 풀이).
 *
 * ⚡ 핵심: Claude API 없이 **결정적(deterministic)** 으로 표준 RLC 문제를 만들고
 *    정확한 단계별 풀이를 계산한다. LLM 비용/백엔드/네트워크가 전혀 필요 없다.
 *    (자유서술형·이미지 문제 등 LLM이 필요한 부분은 이후 Phase에서 추가)
 *
 * 각 풀이 단계(SolutionStep)는:
 *  - [사용된 수학] 태그 (mathTags)
 *  - ⚠️ 흔한 오류 경고 (warn)
 *  - 즉시 피드백을 위한 정답 수치(value)와 단위(askUnit)
 * 를 포함한다.
 */
import { formatEng, parseEng } from './units';
import {
  approxEqual,
  bandwidth,
  cutoffRC,
  cutoffRL,
  omega,
  qualityFactorSeries,
  reactanceC,
  reactanceL,
  resonanceFreq,
  seriesImpedance,
} from './formulas';

export type Difficulty = 'basic' | 'intermediate' | 'advanced';
export type Topic = 'rc' | 'rl' | 'rlc-series' | 'resonance';

export const TOPIC_LABEL: Record<Topic, string> = {
  rc: 'RC 저역통과',
  rl: 'RL 회로',
  'rlc-series': '직렬 RLC',
  resonance: '공진 주파수',
};

export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  basic: '기초',
  intermediate: '중급',
  advanced: '고급',
};

/** 풀이 한 단계 */
export interface SolutionStep {
  /** 이 단계에서 구하는 양의 짧은 이름 (예: "X_L") */
  key: string;
  title: string;
  /** 일반식 (예: "X_L = 2πfL") */
  formula: string;
  /** 값 대입 (예: "= 2π · 1000 · 0.01") */
  substitution: string;
  /** 사람이 읽는 결과 (예: "62.8 Ω") */
  resultText: string;
  /** 채점용 SI 수치 */
  value: number;
  /** 사용자가 입력할 단위 (예: "Ω", "°", "Hz") */
  askUnit: string;
  /** [사용된 수학] 태그 */
  mathTags: string[];
  /** ⚠️ 흔한 오류 */
  warn?: string;
  /** 이 공식을 왜 쓰는지 */
  concept?: string;
}

export interface Problem {
  id: string;
  topic: Topic;
  difficulty: Difficulty;
  title: string;
  statement: string;
  given: { label: string; value: string }[];
  /** 📋 풀이 전략 가이드 */
  strategy: string[];
  ask: string;
  steps: SolutionStep[];
  /** 최종 답 (마지막 핵심 단계) */
  answer: { value: number; unit: string; display: string };
  /** ❌ 흔한 실수 vs ✅ 올바른 접근 */
  pitfalls: { wrong: string; right: string; why: string }[];
}

// ---------- 값 선택 유틸 ----------

const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** E12 계열의 "그럴듯한" 저항값 [Ω] */
function niceR(): number {
  return pick(E12) * pick([10, 100, 1000]);
}
/** 인덕턴스 [H] */
function niceL(): number {
  return pick(E12) * pick([1e-3, 1e-2]); // 1mH ~ 82mH
}
/** 커패시턴스 [F] */
function niceC(): number {
  return pick(E12) * pick([1e-9, 1e-8, 1e-7]); // 1nF ~ 820nF
}
/** 주파수 [Hz] */
function niceF(): number {
  return pick([1, 2, 5]) * pick([100, 1000, 10000]);
}

let seq = 0;
function pid(): string {
  seq += 1;
  return `prob_${Date.now().toString(36)}_${seq}`;
}

// ---------- 개별 문제 생성기 ----------

function genSeriesRLC(difficulty: Difficulty): Problem {
  const R = niceR();
  const L = niceL();
  const C = niceC();
  const f = niceF();
  const Vp = pick([5, 10, 12, 15]);

  const w = omega(f);
  const XL = reactanceL(f, L);
  const XC = reactanceC(f, C);
  const Z = seriesImpedance(R, XL, XC);
  const Zmag = Z.mag;
  const phiDeg = Z.phaseDeg; // atan2((XL-XC), R)
  const Ip = Vp / Zmag;

  const steps: SolutionStep[] = [
    {
      key: 'omega',
      title: '각속도 ω 계산',
      formula: 'ω = 2πf',
      substitution: `= 2π · ${formatEng(f, 'Hz')}`,
      resultText: `${formatEng(w, 'rad/s')}`,
      value: w,
      askUnit: 'rad/s',
      mathTags: ['각속도'],
      concept: '주파수 f(Hz)를 각속도 ω(rad/s)로 바꿔야 리액턴스 공식에 넣을 수 있다.',
    },
    {
      key: 'XL',
      title: '유도성 리액턴스 X_L',
      formula: 'X_L = ωL',
      substitution: `= ${formatEng(w)} · ${formatEng(L, 'H')}`,
      resultText: `${formatEng(XL, 'Ω')}`,
      value: XL,
      askUnit: 'Ω',
      mathTags: ['리액턴스'],
      warn: '인덕턴스 L은 반드시 H로! (mH면 ×10⁻³)',
      concept: '인덕터는 주파수가 높을수록 큰 저항처럼 작용한다.',
    },
    {
      key: 'XC',
      title: '용량성 리액턴스 X_C',
      formula: 'X_C = 1 / (ωC)',
      substitution: `= 1 / (${formatEng(w)} · ${formatEng(C, 'F')})`,
      resultText: `${formatEng(XC, 'Ω')}`,
      value: XC,
      askUnit: 'Ω',
      mathTags: ['리액턴스'],
      warn: '커패시턴스 C는 반드시 F로! (nF면 ×10⁻⁹). 분모라서 실수하기 쉽다.',
      concept: '커패시터는 주파수가 높을수록 작은 저항처럼 작용한다 (X_C ∝ 1/f).',
    },
    {
      key: 'Z',
      title: '임피던스 크기 |Z|',
      formula: '|Z| = √(R² + (X_L − X_C)²)',
      substitution: `= √(${formatEng(R)}² + (${formatEng(XL)} − ${formatEng(XC)})²)`,
      resultText: `${formatEng(Zmag, 'Ω')}`,
      value: Zmag,
      askUnit: 'Ω',
      mathTags: ['복소수', '피타고라스'],
      warn: 'X_L − X_C 는 부호가 있는 값! 그대로 제곱해야 한다.',
      concept: '저항 R(실수축)과 순리액턴스 X(허수축)를 직각삼각형의 두 변으로 보면 빗변이 |Z|.',
    },
    {
      key: 'phi',
      title: '위상각 φ',
      formula: 'φ = arctan((X_L − X_C) / R)',
      substitution: `= arctan((${formatEng(XL)} − ${formatEng(XC)}) / ${formatEng(R)})`,
      resultText: `${phiDeg.toFixed(2)} °`,
      value: phiDeg,
      askUnit: '°',
      mathTags: ['역삼각함수', '복소수'],
      warn: 'arctan 결과는 라디안 → 도(°)로 변환 확인! (×180/π). φ>0이면 유도성.',
      concept: '전압이 전류보다 φ만큼 앞서는지(유도성, +) 뒤지는지(용량성, −)를 알려준다.',
    },
    {
      key: 'I',
      title: '전류 크기 I (peak)',
      formula: 'I = V / |Z|',
      substitution: `= ${formatEng(Vp, 'V')} / ${formatEng(Zmag, 'Ω')}`,
      resultText: `${formatEng(Ip, 'A')}`,
      value: Ip,
      askUnit: 'A',
      mathTags: ['옴의 법칙'],
      concept: '옴의 법칙의 AC 버전. 전류 위상은 전압보다 φ만큼 뒤진다(∠−φ).',
    },
  ];

  return {
    id: pid(),
    topic: 'rlc-series',
    difficulty,
    title: '직렬 RLC 회로 해석',
    statement:
      '아래 값을 갖는 직렬 RLC 회로에 정현파 전원이 인가된다. 임피던스, 위상각, 전류를 구하시오.',
    given: [
      { label: 'R', value: formatEng(R, 'Ω') },
      { label: 'L', value: formatEng(L, 'H') },
      { label: 'C', value: formatEng(C, 'F') },
      { label: 'f', value: formatEng(f, 'Hz') },
      { label: 'V (peak)', value: formatEng(Vp, 'V') },
    ],
    strategy: [
      'ω = 2πf 로 각속도부터 구한다.',
      'X_L = ωL, X_C = 1/(ωC) 로 두 리액턴스를 구한다.',
      '|Z| = √(R² + (X_L−X_C)²) 로 임피던스 크기.',
      'φ = arctan((X_L−X_C)/R) 로 위상각.',
      'I = V/|Z| 로 전류. (핵심 개념: 공진은 X_L = X_C 일 때)',
    ],
    ask: '임피던스 |Z|, 위상각 φ, 전류 I 를 구하시오.',
    steps,
    answer: {
      value: Zmag,
      unit: 'Ω',
      display: `|Z| = ${formatEng(Zmag, 'Ω')}, φ = ${phiDeg.toFixed(2)}°, I = ${formatEng(Ip, 'A')}`,
    },
    pitfalls: [
      {
        wrong: 'Z = R + jωL (커패시터를 빼먹음)',
        right: 'Z = R + j(ωL − 1/ωC)',
        why: '직렬 RLC에서는 용량성 리액턴스 X_C 도 허수부에 포함해야 한다. 빼먹으면 |Z|와 φ 모두 틀린다.',
      },
      {
        wrong: 'φ 를 라디안 그대로 답으로 제출',
        right: 'φ(rad) → φ(°) = φ · 180/π',
        why: '대부분의 시험은 도(°) 단위를 요구한다. 단위 변환을 잊으면 값이 57.3배 어긋난다.',
      },
    ],
  };
}

function genResonance(difficulty: Difficulty): Problem {
  const L = niceL();
  const C = niceC();
  const R = niceR();
  const f0 = resonanceFreq(L, C);
  const w0 = 1 / Math.sqrt(L * C);
  const Q = qualityFactorSeries(R, L, C);
  const BW = bandwidth(f0, Q);

  const steps: SolutionStep[] = [
    {
      key: 'condition',
      title: '공진 조건',
      formula: 'X_L = X_C  →  ωL = 1/(ωC)',
      substitution: '허수항 (ωL − 1/ωC) = 0 이 되는 지점',
      resultText: 'ω²LC = 1',
      value: 1,
      askUnit: '(조건)',
      mathTags: ['공진'],
      concept: '인덕터와 커패시터의 리액턴스가 정확히 상쇄되어 회로가 순저항처럼 동작한다.',
    },
    {
      key: 'omega0',
      title: '공진 각속도 ω₀',
      formula: 'ω₀ = 1 / √(LC)',
      substitution: `= 1 / √(${formatEng(L, 'H')} · ${formatEng(C, 'F')})`,
      resultText: `${formatEng(w0, 'rad/s')}`,
      value: w0,
      askUnit: 'rad/s',
      mathTags: ['공진', '제곱근'],
      warn: 'L·C의 곱을 먼저 계산한 뒤 제곱근! √L·√C 로 나눠 쓰지 말 것.',
    },
    {
      key: 'f0',
      title: '공진 주파수 f₀',
      formula: 'f₀ = ω₀ / (2π) = 1 / (2π√(LC))',
      substitution: `= ${formatEng(w0)} / (2π)`,
      resultText: `${formatEng(f0, 'Hz')}`,
      value: f0,
      askUnit: 'Hz',
      mathTags: ['공진'],
      concept: '이 주파수에서 직렬 회로의 임피던스가 최소(=R)가 되고 전류가 최대가 된다.',
    },
    {
      key: 'Q',
      title: '품질계수 Q',
      formula: 'Q = (1/R)·√(L/C)',
      substitution: `= (1/${formatEng(R, 'Ω')})·√(${formatEng(L, 'H')}/${formatEng(C, 'F')})`,
      resultText: `${Q.toFixed(2)}`,
      value: Q,
      askUnit: '(무차원)',
      mathTags: ['품질계수'],
      concept: 'Q가 클수록 공진이 날카롭다(선택도 높음).',
    },
    {
      key: 'BW',
      title: '대역폭 BW',
      formula: 'BW = f₀ / Q',
      substitution: `= ${formatEng(f0, 'Hz')} / ${Q.toFixed(2)}`,
      resultText: `${formatEng(BW, 'Hz')}`,
      value: BW,
      askUnit: 'Hz',
      mathTags: ['대역폭'],
    },
  ];

  return {
    id: pid(),
    topic: 'resonance',
    difficulty,
    title: '직렬 RLC 공진',
    statement:
      '아래 직렬 RLC 회로의 공진 주파수 f₀, 품질계수 Q, 대역폭 BW 를 구하시오.',
    given: [
      { label: 'R', value: formatEng(R, 'Ω') },
      { label: 'L', value: formatEng(L, 'H') },
      { label: 'C', value: formatEng(C, 'F') },
    ],
    strategy: [
      '공진 조건 X_L = X_C 에서 시작한다.',
      'ω₀ = 1/√(LC) → f₀ = ω₀/(2π).',
      'Q = (1/R)√(L/C) 로 선택도를 구한다.',
      'BW = f₀/Q.',
    ],
    ask: '공진 주파수 f₀, 품질계수 Q, 대역폭 BW.',
    steps,
    answer: {
      value: f0,
      unit: 'Hz',
      display: `f₀ = ${formatEng(f0, 'Hz')}, Q = ${Q.toFixed(2)}, BW = ${formatEng(BW, 'Hz')}`,
    },
    pitfalls: [
      {
        wrong: 'f₀ = 1/(2πLC)',
        right: 'f₀ = 1/(2π√(LC))',
        why: '제곱근을 빠뜨리는 실수가 매우 흔하다. LC에 반드시 √ 를 씌운다.',
      },
    ],
  };
}

function genRC(difficulty: Difficulty): Problem {
  const R = niceR();
  const C = niceC();
  const f = niceF();
  const fc = cutoffRC(R, C);
  const XC = reactanceC(f, C);
  const ratio = XC / Math.hypot(R, XC); // |Vout/Vin| (C 양단 출력)
  const gainDb = 20 * Math.log10(ratio);

  const steps: SolutionStep[] = [
    {
      key: 'fc',
      title: '차단 주파수 f_c',
      formula: 'f_c = 1 / (2πRC)',
      substitution: `= 1 / (2π · ${formatEng(R, 'Ω')} · ${formatEng(C, 'F')})`,
      resultText: `${formatEng(fc, 'Hz')}`,
      value: fc,
      askUnit: 'Hz',
      mathTags: ['차단주파수'],
      concept: '이 주파수에서 출력이 입력의 1/√2 (−3 dB)로 떨어진다.',
    },
    {
      key: 'XC',
      title: `동작 주파수에서 X_C (f = ${formatEng(f, 'Hz')})`,
      formula: 'X_C = 1 / (2πfC)',
      substitution: `= 1 / (2π · ${formatEng(f, 'Hz')} · ${formatEng(C, 'F')})`,
      resultText: `${formatEng(XC, 'Ω')}`,
      value: XC,
      askUnit: 'Ω',
      mathTags: ['리액턴스'],
      warn: 'C 단위 F 확인! nF면 ×10⁻⁹.',
    },
    {
      key: 'gain',
      title: '이득 |Vout/Vin| (C 양단 출력)',
      formula: '|H| = X_C / √(R² + X_C²)',
      substitution: `= ${formatEng(XC)} / √(${formatEng(R)}² + ${formatEng(XC)}²)`,
      resultText: `${ratio.toFixed(3)} (${gainDb.toFixed(1)} dB)`,
      value: ratio,
      askUnit: '(비율)',
      mathTags: ['전압분배', '복소수'],
      concept: '저역통과: f ≪ f_c 이면 |H|≈1(통과), f ≫ f_c 이면 감쇠.',
    },
  ];

  return {
    id: pid(),
    topic: 'rc',
    difficulty,
    title: 'RC 저역통과 필터',
    statement:
      '직렬 R, 병렬 C로 구성된 저역통과 필터다. 차단 주파수와 동작 주파수에서의 이득을 구하시오.',
    given: [
      { label: 'R', value: formatEng(R, 'Ω') },
      { label: 'C', value: formatEng(C, 'F') },
      { label: 'f (동작)', value: formatEng(f, 'Hz') },
    ],
    strategy: [
      'f_c = 1/(2πRC) 로 차단 주파수.',
      '동작 주파수 f 에서 X_C = 1/(2πfC).',
      '전압분배 |H| = X_C/√(R²+X_C²).',
    ],
    ask: '차단 주파수 f_c, 동작 주파수에서의 이득 |H|.',
    steps,
    answer: {
      value: fc,
      unit: 'Hz',
      display: `f_c = ${formatEng(fc, 'Hz')}, |H| = ${ratio.toFixed(3)} (${gainDb.toFixed(1)} dB)`,
    },
    pitfalls: [
      {
        wrong: '출력을 R 양단으로 잡음',
        right: '저역통과는 C 양단이 출력',
        why: 'R 양단을 출력으로 잡으면 고역통과가 된다. 어느 소자 양단이 출력인지 먼저 확인한다.',
      },
    ],
  };
}

function genRL(difficulty: Difficulty): Problem {
  const R = niceR();
  const L = niceL();
  const f = niceF();
  const fc = cutoffRL(R, L);
  const XL = reactanceL(f, L);
  const ratio = XL / Math.hypot(R, XL); // 고역통과 (L 양단 출력)
  const gainDb = 20 * Math.log10(ratio);

  const steps: SolutionStep[] = [
    {
      key: 'fc',
      title: '코너 주파수 f_c',
      formula: 'f_c = R / (2πL)',
      substitution: `= ${formatEng(R, 'Ω')} / (2π · ${formatEng(L, 'H')})`,
      resultText: `${formatEng(fc, 'Hz')}`,
      value: fc,
      askUnit: 'Hz',
      mathTags: ['차단주파수'],
    },
    {
      key: 'XL',
      title: `동작 주파수에서 X_L (f = ${formatEng(f, 'Hz')})`,
      formula: 'X_L = 2πfL',
      substitution: `= 2π · ${formatEng(f, 'Hz')} · ${formatEng(L, 'H')}`,
      resultText: `${formatEng(XL, 'Ω')}`,
      value: XL,
      askUnit: 'Ω',
      mathTags: ['리액턴스'],
      warn: 'L 단위 H 확인! mH면 ×10⁻³.',
    },
    {
      key: 'gain',
      title: '이득 |Vout/Vin| (L 양단 출력)',
      formula: '|H| = X_L / √(R² + X_L²)',
      substitution: `= ${formatEng(XL)} / √(${formatEng(R)}² + ${formatEng(XL)}²)`,
      resultText: `${ratio.toFixed(3)} (${gainDb.toFixed(1)} dB)`,
      value: ratio,
      askUnit: '(비율)',
      mathTags: ['전압분배', '복소수'],
      concept: 'L 양단 출력이면 고역통과: 높은 주파수를 통과시킨다.',
    },
  ];

  return {
    id: pid(),
    topic: 'rl',
    difficulty,
    title: 'RL 회로 (고역통과)',
    statement:
      '직렬 R, L 회로에서 인덕터 양단을 출력으로 한다. 코너 주파수와 동작 주파수에서의 이득을 구하시오.',
    given: [
      { label: 'R', value: formatEng(R, 'Ω') },
      { label: 'L', value: formatEng(L, 'H') },
      { label: 'f (동작)', value: formatEng(f, 'Hz') },
    ],
    strategy: [
      'f_c = R/(2πL).',
      '동작 주파수 f 에서 X_L = 2πfL.',
      '전압분배 |H| = X_L/√(R²+X_L²).',
    ],
    ask: '코너 주파수 f_c, 동작 주파수에서의 이득 |H|.',
    steps,
    answer: {
      value: fc,
      unit: 'Hz',
      display: `f_c = ${formatEng(fc, 'Hz')}, |H| = ${ratio.toFixed(3)} (${gainDb.toFixed(1)} dB)`,
    },
    pitfalls: [
      {
        wrong: 'X_L = 2πf/L (L을 나눔)',
        right: 'X_L = 2πf·L (L을 곱함)',
        why: '인덕터 리액턴스는 L에 비례한다. 분모/분자를 헷갈리지 않는다.',
      },
    ],
  };
}

const GENERATORS: Record<Topic, (d: Difficulty) => Problem> = {
  rc: genRC,
  rl: genRL,
  'rlc-series': genSeriesRLC,
  resonance: genResonance,
};

/** 문제 하나 생성 */
export function generateProblem(topic: Topic, difficulty: Difficulty): Problem {
  return GENERATORS[topic](difficulty);
}

/** 문제 여러 개 생성 (1~10개) */
export function generateProblems(
  topic: Topic,
  difficulty: Difficulty,
  count: number,
): Problem[] {
  const n = Math.max(1, Math.min(10, Math.floor(count)));
  return Array.from({ length: n }, () => generateProblem(topic, difficulty));
}

export interface FeedbackResult {
  correct: boolean;
  /** 파싱한 사용자 값 (SI) */
  parsed: number;
  message: string;
}

/**
 * 즉시 피드백: 사용자가 입력한 값이 해당 단계의 정답과 tolPct% 이내인지.
 * parseEng 로 "6.28k", "62.8" 같은 공학표기도 허용한다.
 */
export function checkStep(
  step: SolutionStep,
  userInput: string,
  tolPct = 2,
): FeedbackResult {
  const parsed = parseEng(userInput);
  if (Number.isNaN(parsed)) {
    return { correct: false, parsed: NaN, message: '숫자를 입력하세요 (예: 62.8 또는 6.28k).' };
  }
  const ok = approxEqual(parsed, step.value, tolPct);
  return {
    correct: ok,
    parsed,
    message: ok
      ? `✅ 맞습니다! (${step.resultText})`
      : `❌ 다시 확인해보세요. 정답: ${step.resultText}`,
  };
}

// ---------- 관련 문제 추천 (PRD 3.9.6) ----------

const NEXT_DIFF: Record<Difficulty, Difficulty> = {
  basic: 'intermediate',
  intermediate: 'advanced',
  advanced: 'advanced',
};
const RELATED_TOPIC: Record<Topic, Topic> = {
  'rlc-series': 'resonance',
  resonance: 'rlc-series',
  rc: 'rl',
  rl: 'rc',
};

/** 방금 푼 문제와 이어지는 추천 문제 스펙 3종 */
export function relatedSpecs(
  p: Problem,
): { label: string; topic: Topic; difficulty: Difficulty }[] {
  return [
    { label: '비슷한 문제 (같은 유형·난이도)', topic: p.topic, difficulty: p.difficulty },
    {
      label: `한 단계 높은 난이도 (${DIFFICULTY_LABEL[NEXT_DIFF[p.difficulty]]})`,
      topic: p.topic,
      difficulty: NEXT_DIFF[p.difficulty],
    },
    {
      label: `관련 유형: ${TOPIC_LABEL[RELATED_TOPIC[p.topic]]}`,
      topic: RELATED_TOPIC[p.topic],
      difficulty: p.difficulty,
    },
  ];
}

// ---------- Obsidian 내보내기 (PRD 3.3.3) ----------

/**
 * 문제+풀이+해설을 Obsidian용 Markdown 노트로 변환.
 * 관련 개념은 [[위키링크]] 로 넣어 Obsidian 백링크가 자동 연결되게 한다.
 */
export function problemToMarkdown(p: Problem): string {
  const date = new Date().toISOString().slice(0, 10);
  const L: string[] = [];
  L.push(`# ${TOPIC_LABEL[p.topic]} — ${p.title}`);
  L.push('');
  L.push(`> 생성: ${date} · 난이도: ${DIFFICULTY_LABEL[p.difficulty]}`);
  L.push(`태그: #AC회로 #${p.topic} #${p.difficulty}`);
  L.push('');
  L.push('## 📌 문제');
  L.push(p.statement);
  L.push('');
  L.push('**주어진 값**');
  for (const g of p.given) L.push(`- ${g.label} = ${g.value}`);
  L.push('');
  L.push(`**구하는 것:** ${p.ask}`);
  L.push('');
  L.push('## 📐 풀이 전략');
  p.strategy.forEach((s, i) => L.push(`${i + 1}. ${s}`));
  L.push('');
  L.push('## 🧮 단계별 풀이');
  p.steps.forEach((s, i) => {
    const tags = s.mathTags.map((t) => `\`${t}\``).join(' ');
    L.push(`### ${i + 1}. ${s.title} ${tags}`);
    L.push('');
    L.push('```');
    L.push(s.formula);
    L.push(`${s.substitution} = ${s.resultText}`);
    L.push('```');
    if (s.warn) L.push(`> ⚠️ ${s.warn}`);
    if (s.concept) L.push(`> 💡 ${s.concept}`);
    L.push('');
  });
  L.push('## ✅ 최종 답');
  L.push(p.answer.display);
  L.push('');
  L.push('## ⚠️ 흔한 오류');
  p.pitfalls.forEach((pf) => {
    L.push(`- ❌ ${pf.wrong}`);
    L.push(`  - ✅ ${pf.right}`);
    L.push(`  - → ${pf.why}`);
  });
  L.push('');
  L.push('## 🔄 복습 / 관련 개념');
  const concepts = [...new Set(p.steps.flatMap((s) => s.mathTags))];
  L.push(concepts.map((t) => `[[${t}]]`).join(' '));
  L.push('');
  return L.join('\n');
}
