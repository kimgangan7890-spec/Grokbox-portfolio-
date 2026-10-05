/**
 * 목차별 문제 은행. 목차 = "기초 개념" 탭의 1~8절 순서.
 * 각 장은 개념 문제(객관식, 고정 문항)와 계산 문제(숫자 입력, 매번 새 숫자로 생성)를 가진다.
 * 문제에는 그림(회로도·파형·페이저·보드 선도·그래프)이 붙을 수 있고, 그림의 값이 곧 문제의 값이다.
 * reverse: true 인 객관식은 "결과 → 원인" 문항이라 역해석 연습 탭에도 나온다.
 */
import { ladder } from './circuits';
import { Complex } from './complex';
import { bodeMagDb, circuitFigure, degWave, type Figure } from './figures';
import { approxEqual } from './formulas';
import type { Topic } from './problems';
import { formatQty, parseEng } from './units';
import { normDeg, piFraction } from './wave';

export interface McQuestion {
  id: string;
  given: string;
  options: { text: string; correct: boolean }[];
  explain: string;
  concept?: string;
  reverse?: boolean;
  figure?: Figure;
}

export interface CalcQuestion {
  prompt: string;
  unit: string;
  answer: number;
  /** 'angle' 이면 각도 오차(angleTol, 기본 ±1.5°)로 채점 */
  check?: 'angle';
  /** 상대오차 허용 % (기본 2). 그래프를 눈으로 읽는 문제는 넓게 */
  tolPct?: number;
  angleTol?: number;
  steps: string[];
  inputHint?: string;
  figure?: Figure;
}

export interface CalcGenerator {
  id: string;
  make: () => CalcQuestion;
}

export interface Chapter {
  id: string;
  no: number;
  /** 목차에 보일 번호 (같은 절을 나눌 때 '3-1' 처럼). 없으면 no */
  label?: string;
  title: string;
  summary: string;
  mc: McQuestion[];
  calc: CalcGenerator[];
  /** 관련 "수학 기초" 하위 탭 */
  math?: { sub: string; label: string }[];
  /** 관련 "문제 연습" 단계별 문제 주제 */
  problemTopics?: Topic[];
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** 유효숫자 d자리 일반 숫자 표기 */
function n(x: number, d = 3): string {
  const v = parseFloat(x.toPrecision(d));
  return Object.is(v, -0) ? '0' : String(v);
}

const e = formatQty;
const rad = (deg: number) => (deg * Math.PI) / 180;
const TWO_PI = 2 * Math.PI;

function signedDegTerm(deg: number): string {
  if (deg === 0) return 'ωt';
  return `ωt ${deg < 0 ? '−' : '+'} ${Math.abs(deg)}°`;
}

const TRIPLES: [number, number, number][] = [
  [3, 4, 5],
  [6, 8, 10],
  [5, 12, 13],
  [8, 6, 10],
  [30, 40, 50],
  [60, 80, 100],
  [12, 5, 13],
];

/** 리액턴스 X[Ω]를 f[Hz]에서 내는 인덕터/커패시터 값 */
const lFor = (x: number, f: number) => x / (TWO_PI * f);
const cFor = (x: number, f: number) => 1 / (TWO_PI * f * x);

// ─────────────────────────────────────────────────────────────
// 1. 전기의 기본
// ─────────────────────────────────────────────────────────────
const CH1: Chapter = {
  id: 'basic',
  no: 1,
  title: '전기의 기본 — 전압·전류·저항',
  summary: '전압은 미는 힘, 전류는 흐름, 저항은 방해. 셋은 옴의 법칙 V = I·R 로 묶여 있어요.',
  mc: [
    {
      id: 'water-voltage',
      given: '물이 흐르는 파이프에 비유할 때 "전압"에 해당하는 것은?',
      options: [
        { text: '물의 높이차(수압) — 물을 미는 힘', correct: true },
        { text: '흐르는 물의 양', correct: false },
        { text: '파이프가 좁은 정도', correct: false },
        { text: '파이프의 길이', correct: false },
      ],
      explain:
        '전압은 전하를 "미는 힘"이라 물의 높이차(수압)에 해당해요. 흐르는 물의 양은 전류, 좁은 파이프는 저항입니다.',
    },
    {
      id: 'double-v',
      given: '저항은 그대로 두고 전압만 2배로 올렸다. 전류는 어떻게 될까?',
      options: [
        { text: '2배가 된다', correct: true },
        { text: '절반이 된다', correct: false },
        { text: '그대로다', correct: false },
        { text: '4배가 된다', correct: false },
      ],
      explain: 'I = V / R 이라 R 이 같으면 전류는 전압에 정비례해요. 전압 2배 → 전류 2배.',
      concept: '관련 개념: 옴의 법칙 V = I·R',
    },
    {
      id: 'bigger-r',
      given: '같은 전압을 건 채로 저항을 더 큰 것으로 바꿨더니 전류가 줄었다. 이유는?',
      options: [
        { text: '저항이 클수록 흐름을 더 방해해서 I = V/R 이 작아진다', correct: true },
        { text: '저항이 전압을 높여서', correct: false },
        { text: '저항이 전류를 저장해서', correct: false },
      ],
      explain: '저항은 흐름을 방해하는 정도예요. I = V / R 에서 분모 R 이 커지면 전류 I 는 작아집니다.',
      reverse: true,
    },
    {
      id: 'unit-a',
      given: '전류의 단위는?',
      options: [
        { text: 'A (암페어)', correct: true },
        { text: 'V (볼트)', correct: false },
        { text: 'Ω (옴)', correct: false },
        { text: 'Hz (헤르츠)', correct: false },
      ],
      explain: '전류 A, 전압 V, 저항 Ω, 주파수 Hz. 계산 문제에서 단위를 같이 적으면 실수가 줄어요.',
    },
    {
      id: 'unit-ohm',
      given: '1 Ω 의 뜻으로 맞는 것은?',
      options: [
        { text: '1 V 를 걸었을 때 1 A 가 흐르는 저항', correct: true },
        { text: '1 A 가 흐를 때 1 W 를 쓰는 저항', correct: false },
        { text: '1초에 1번 진동하는 저항', correct: false },
      ],
      explain: 'R = V / I 이므로 1 V ÷ 1 A = 1 Ω.',
    },
    {
      id: 'half-r',
      given: '전압은 그대로 두고 저항을 절반으로 줄였다. 전류는?',
      options: [
        { text: '2배가 된다', correct: true },
        { text: '절반이 된다', correct: false },
        { text: '그대로다', correct: false },
      ],
      explain: 'I = V / R 에서 R 이 절반이면 I 는 2배.',
    },
  ],
  calc: [
    {
      id: 'ohm-i',
      make: () => {
        const V = pick([5, 9, 12, 24]);
        const R = pick([100, 220, 470, 1000]);
        const I = V / R;
        return {
          prompt: `그림처럼 ${V} V 직류 전원에 ${e(R, 'Ω')} 저항을 연결했다. 흐르는 전류 I 는?`,
          unit: 'A',
          answer: I,
          inputHint: '예: 0.025 또는 25m (m = 1/1000)',
          steps: ['옴의 법칙 V = I·R 을 I 에 대해 풀면 I = V / R', `I = ${V} / ${R} = ${e(I, 'A')}`],
          figure: circuitFigure(
            ladder({
              source: { kind: 'dcsource', value: V, text: `${V} V` },
              series: [],
              shunt: [{ kind: 'resistor', value: R, text: e(R, 'Ω') }],
            }),
          ),
        };
      },
    },
    {
      id: 'ohm-r',
      make: () => {
        const V = pick([6, 12, 24]);
        const I = pick([0.02, 0.05, 0.1, 0.2, 0.5]);
        const R = V / I;
        return {
          prompt: `그림의 저항에 ${V} V 를 걸었더니 ${e(I, 'A')} 가 흘렀다. 저항 R 은?`,
          unit: 'Ω',
          answer: R,
          steps: ['R = V / I', `R = ${V} / ${I} = ${e(R, 'Ω')}`],
          figure: circuitFigure(
            ladder({
              source: { kind: 'dcsource', value: V, text: `${V} V` },
              series: [],
              shunt: [{ kind: 'resistor', value: R, text: 'R = ?' }],
            }),
          ),
        };
      },
    },
    {
      id: 'ohm-v',
      make: () => {
        const I = pick([0.01, 0.02, 0.05, 0.1]);
        const R = pick([100, 220, 330, 1000]);
        const V = I * R;
        return {
          prompt: `그림의 ${e(R, 'Ω')} 저항에 ${e(I, 'A')} 가 흐르고 있다. 전원 전압 V 는?`,
          unit: 'V',
          answer: V,
          steps: ['V = I · R', `V = ${I} × ${R} = ${e(V, 'V')}`],
          figure: circuitFigure(
            ladder({
              source: { kind: 'dcsource', value: V, text: 'V = ?' },
              series: [],
              shunt: [{ kind: 'resistor', value: R, text: e(R, 'Ω') }],
            }),
          ),
        };
      },
    },
    {
      id: 'g-vi-slope',
      make: () => {
        const R = pick([100, 200, 500, 1000]);
        const k = 1000 / R; // mA per V
        const I10 = 10 * k;
        return {
          prompt: '그래프는 어떤 저항에 건 전압 V 와 흐른 전류 I 의 관계다. V = 10 V 일 때의 전류를 읽고 저항 R 을 구하라.',
          unit: 'Ω',
          answer: R,
          tolPct: 4,
          steps: [
            `그래프에서 V = 10 V 일 때 I = ${n(I10)} mA`,
            `R = V / I = 10 / ${n(I10 / 1000)} = ${e(R, 'Ω')}`,
            '직선이 원점을 지난다 = 전압과 전류가 정비례 = 옴의 법칙',
          ],
          figure: {
            type: 'xy',
            xLabel: 'V [V]',
            yLabel: 'I [mA]',
            xMax: 12,
            xStep: 2,
            yMax: 12 * k,
            yStep: (12 * k) / 6,
            curve: 'line',
            k,
          },
        };
      },
    },
  ],
};

// ─────────────────────────────────────────────────────────────
// 2. 직류와 교류
// ─────────────────────────────────────────────────────────────
const CH2: Chapter = {
  id: 'dcac',
  no: 2,
  title: '직류(DC)와 교류(AC)',
  summary: '방향이 그대로면 직류, 주기적으로 뒤집히면 교류. DC는 "주파수 0인 교류"와 같아요.',
  mc: [
    {
      id: 'dcac-def',
      given: '직류와 교류를 가르는 기준은 무엇일까?',
      options: [
        { text: '전류의 방향이 시간에 따라 주기적으로 바뀌는가', correct: true },
        { text: '전압이 큰가 작은가', correct: false },
        { text: '전선이 굵은가 얇은가', correct: false },
        { text: '건전지에서 나오는가 콘센트에서 나오는가', correct: false },
      ],
      explain:
        '정의는 "방향"이에요. 방향이 변하지 않으면 직류, 주기적으로 뒤집히면 교류. 건전지·콘센트는 대표적인 예일 뿐 정의는 아닙니다.',
    },
    {
      id: 'ac-electron',
      given: '교류 회로에서 전자는 실제로 어떻게 움직일까?',
      options: [
        { text: '제자리에서 앞뒤로 진동한다', correct: true },
        { text: '전원에서 나와 한 방향으로 계속 흘러간다', correct: false },
        { text: '전혀 움직이지 않는다', correct: false },
      ],
      explain: '교류는 미는 힘이 밀었다 당겼다를 반복해서, 전자는 멀리 가지 않고 제자리에서 앞뒤로 흔들려요.',
    },
    {
      id: 'dc-cap',
      given: 'DC 전원을 켜고 충분히 시간이 지났더니, 커패시터만 있는 가지에는 전류가 전혀 흐르지 않았다. 왜일까?',
      options: [
        { text: '직류는 주파수가 0이라 X_C = 1/(2πfC) 가 무한대 → 커패시터가 끊긴 것(개방)처럼 동작', correct: true },
        { text: '커패시터가 고장 나서', correct: false },
        { text: '직류에서는 커패시터가 전선(단락)처럼 동작해서', correct: false },
      ],
      explain:
        '커패시터는 전압이 "변할 때만" 전하가 드나들어요. 직류는 변화가 없으니(f = 0) 다 충전된 뒤엔 전류가 0, 즉 끊긴 것처럼 보입니다. 반대로 인덕터는 직류에서 전선처럼 동작해요.',
      reverse: true,
    },
    {
      id: 'g-pulsating',
      given: '그래프의 전압은 크기가 계속 변하지만 항상 + 쪽에 있다. 직류일까 교류일까?',
      options: [
        { text: '직류 — 크기는 변해도 방향(부호)이 바뀌지 않는다', correct: true },
        { text: '교류 — 크기가 계속 변하니까', correct: false },
        { text: '둘 다 아니다', correct: false },
      ],
      explain:
        '직류·교류를 가르는 건 "방향"이에요. 이 파형은 크기만 출렁이고 0 아래로 내려가지 않으니 직류(맥류)입니다. 교류를 다이오드로 정류하면 이런 모양이 나와요.',
      figure: {
        type: 'wave',
        xUnit: 'ms',
        periodX: 20,
        xMax: 40,
        xStep: 5,
        yMax: 150,
        yStep: 50,
        yUnit: 'V',
        traces: [{ amp: 141, phaseDeg: 0, label: 'v', tone: 'v', shape: 'abs' }],
      },
    },
    {
      id: 'g-ac-sign',
      given: '그래프의 전압을 저항에 걸면 전류는 어떻게 흐를까?',
      options: [
        { text: '10 ms 마다 방향이 바뀌며 앞뒤로 흐른다(교류)', correct: true },
        { text: '한 방향으로만 흐르고 크기만 바뀐다', correct: false },
        { text: '흐르지 않는다', correct: false },
      ],
      explain: '전압이 + 와 − 를 오가니 전류도 방향이 뒤집혀요. 주기가 20 ms 이므로 반주기(10 ms)마다 방향이 바뀝니다.',
      figure: {
        type: 'wave',
        xUnit: 'ms',
        periodX: 20,
        xMax: 40,
        xStep: 5,
        yMax: 150,
        yStep: 50,
        yUnit: 'V',
        traces: [{ amp: 141, phaseDeg: 0, label: 'v', tone: 'v' }],
      },
    },
    {
      id: 'g-dc-flat',
      given: '그래프처럼 시간이 지나도 12 V 로 일정한 전압을 100 Ω 저항에 걸면 전류는?',
      options: [
        { text: '한 방향으로 0.12 A 가 일정하게 흐른다', correct: true },
        { text: '0.12 A 를 중심으로 앞뒤로 진동한다', correct: false },
        { text: '시간이 지나면 0 이 된다', correct: false },
      ],
      explain: '직류라서 방향·크기 모두 일정해요. I = 12 / 100 = 0.12 A.',
      figure: {
        type: 'wave',
        xUnit: 'ms',
        periodX: 20,
        xMax: 40,
        xStep: 5,
        yMax: 15,
        yStep: 5,
        yUnit: 'V',
        traces: [{ amp: 12, phaseDeg: 0, label: 'v', tone: 'v', shape: 'dc' }],
      },
    },
    {
      id: 'why-ac',
      given: '발전소에서 멀리 있는 집까지 전기를 보낼 때 교류를 쓰는 가장 큰 이유는?',
      options: [
        { text: '변압기로 전압을 쉽게 높이고 낮출 수 있어 먼 거리 손실을 줄일 수 있어서', correct: true },
        { text: '교류가 직류보다 항상 안전해서', correct: false },
        { text: '교류는 전선이 필요 없어서', correct: false },
      ],
      explain: '전압을 높여 보내면 같은 전력을 작은 전류로 보낼 수 있어 전선 손실이 줄어요. 교류는 변압기로 전압을 바꾸기 쉽습니다.',
    },
  ],
  calc: [
    {
      id: 'ac-flip',
      make: () => {
        const f = pick([50, 60]);
        return {
          prompt: `${f} Hz 교류는 1초 동안 전류 방향이 몇 번 바뀔까?`,
          unit: '번',
          answer: 2 * f,
          steps: [
            '한 주기(한 번 오르내림) 동안 + → −, − → + 로 방향이 2번 바뀐다',
            `1초에 ${f}주기 → ${f} × 2 = ${2 * f}번`,
          ],
        };
      },
    },
    {
      id: 'dc-lr',
      make: () => {
        const V = pick([6, 12, 24]);
        const R = pick([100, 200, 500]);
        const L = pick([0.01, 0.1]);
        return {
          prompt: `그림처럼 ${V} V 직류에 ${e(R, 'Ω')} 저항과 ${e(L, 'H')} 인덕터를 직렬로 연결했다. 충분히 시간이 지난 뒤 흐르는 전류는?`,
          unit: 'A',
          answer: V / R,
          steps: [
            '직류(f = 0)에서 X_L = 2πfL = 0 → 인덕터는 전선처럼 동작',
            `남는 건 저항뿐: I = V / R = ${V} / ${R} = ${e(V / R, 'A')}`,
          ],
          figure: circuitFigure(
            ladder({
              source: { kind: 'dcsource', value: V, text: `${V} V` },
              series: [{ kind: 'resistor', value: R, text: e(R, 'Ω') }],
              shunt: [{ kind: 'inductor', value: L, text: e(L, 'H') }],
            }),
          ),
        };
      },
    },
    {
      id: 'dc-rc',
      make: () => {
        const V = pick([5, 9, 12]);
        const R = pick([1000, 4700, 10000]);
        const C = pick([1e-6, 10e-6, 100e-6]);
        return {
          prompt: `그림처럼 ${V} V 직류에 ${e(R, 'Ω')} 저항과 ${e(C, 'F')} 커패시터를 직렬로 연결했다. 충분히 시간이 지난 뒤 커패시터 양단 전압은?`,
          unit: 'V',
          answer: V,
          steps: [
            '직류에서 커패시터는 다 충전되면 전류가 0 (끊긴 것처럼)',
            '전류 0 → 저항에 걸리는 전압 = I·R = 0',
            `→ 전원 전압이 전부 커패시터에: V_C = ${V} V`,
          ],
          figure: circuitFigure(
            ladder({
              source: { kind: 'dcsource', value: V, text: `${V} V` },
              series: [{ kind: 'resistor', value: R, text: e(R, 'Ω') }],
              shunt: [{ kind: 'capacitor', value: C, text: e(C, 'F') }],
            }),
          ),
        };
      },
    },
  ],
};

// ─────────────────────────────────────────────────────────────
// 3. 사인파 읽기 — 교재 2장(정현파 교류)이 커서 3-1 · 3-2 · 3-3 으로 나눈다
// ─────────────────────────────────────────────────────────────
const RAD_FRACTIONS = [30, 45, 60, 90, 120, 135, 150, 180, 270] as const;

/** 위상 각도를 식에 쓰는 라디안 분수로: −30 → "− π/6", 0 → "" */
function radTerm(deg: number): string {
  if (deg === 0) return '';
  return ` ${deg < 0 ? '−' : '+'} ${piFraction(Math.abs(deg))}`;
}

// ── 3-1
const CH3: Chapter = {
  id: 'sine',
  no: 3,
  label: '3-1',
  title: '사인파 읽기 — 각도·주기·위상',
  summary:
    'v(t) = Vm·sin(ωt + θ) 에서 ω = 2πf, T = 1/f, θ 는 출발 각도. 위상은 주파수가 같은 파형끼리만 비교하고, cos 은 sin 보다 90° 앞서요.',
  math: [
    { sub: 'radian', label: '호도법' },
    { sub: 'period', label: '주기·각속도' },
    { sub: 'leadlag', label: '앞섬·뒤짐' },
  ],
  mc: [
    {
      id: 'lead-compare',
      given: 'v₁ = Vm·sin(ωt + 30°), v₂ = Vm·sin(ωt − 20°) 일 때 맞는 것은?',
      options: [
        { text: 'v₁ 이 v₂ 보다 50° 앞선다', correct: true },
        { text: 'v₁ 이 v₂ 보다 10° 앞선다', correct: false },
        { text: 'v₂ 가 v₁ 보다 50° 앞선다', correct: false },
        { text: '둘은 같은 위상이다', correct: false },
      ],
      explain: '위상차 = 30° − (−20°) = 50°. 괄호 안 각도가 더 큰 v₁ 이 먼저 출발하므로 v₁ 이 50° 앞섭니다.',
    },
    {
      id: 'half-pi',
      given: 'π/2 rad 는 몇 도일까?',
      options: [
        { text: '90°', correct: true },
        { text: '180°', correct: false },
        { text: '45°', correct: false },
        { text: '60°', correct: false },
      ],
      explain: 'π rad = 180° 이므로 π/2 = 90°.',
    },
    {
      id: 'f-double-t',
      given: '주파수가 2배가 되면 주기는?',
      options: [
        { text: '절반이 된다', correct: true },
        { text: '2배가 된다', correct: false },
        { text: '그대로다', correct: false },
      ],
      explain: 'T = 1/f. 1초에 2배 많이 반복하면 한 번 반복하는 시간은 절반이에요.',
    },
    {
      id: 'omega-unit',
      given: '각속도 ω 의 단위는?',
      options: [
        { text: 'rad/s', correct: true },
        { text: 'Hz', correct: false },
        { text: 'm/s', correct: false },
        { text: '°', correct: false },
      ],
      explain: 'ω 는 1초에 도는 각도를 라디안으로 잰 값이라 rad/s. 주파수 f 의 단위가 Hz 예요.',
    },
    {
      id: 'g-lead-mc',
      given: '그래프는 같은 회로의 전압(빨강)과 전류(파랑)다. 맞는 설명은?',
      options: [
        { text: '전류가 전압보다 60° 앞선다', correct: true },
        { text: '전류가 전압보다 60° 뒤진다', correct: false },
        { text: '전압과 전류는 같은 위상이다', correct: false },
      ],
      explain:
        '파랑(전류)이 0 을 지나 올라가는 지점이 빨강(전압)보다 60° 왼쪽, 즉 먼저예요. 먼저 출발한 쪽이 앞선 것.',
      figure: degWave(
        [
          { amp: 100, phaseDeg: 0, label: 'v', tone: 'v' },
          { amp: 60, phaseDeg: 60, label: 'i', tone: 'i' },
        ],
        100,
        50,
      ),
    },
    {
      id: 'cos-vs-sin',
      given: 'i₁ = Im·sin ωt, i₂ = Im·cos ωt 일 때 두 전류의 관계는? (그래프: 빨강 i₁, 파랑 i₂)',
      options: [
        { text: 'i₂ 가 i₁ 보다 90° 앞선다 — cos ωt = sin(ωt + 90°)', correct: true },
        { text: 'i₂ 가 i₁ 보다 90° 뒤진다', correct: false },
        { text: '같은 위상이다 (모양이 같으니까)', correct: false },
        { text: '180° 반대다', correct: false },
      ],
      explain:
        'cos 은 sin 을 90° 왼쪽으로 민 모양이라 cos ωt = sin(ωt + 90°). 그래서 cos 쪽이 90° 앞서요. 한쪽이 cos 으로 주어지면 sin 으로 바꾼 뒤 각도를 비교하세요.',
      figure: degWave(
        [
          { amp: 100, phaseDeg: 0, label: 'i₁', tone: 'v' },
          { amp: 70, phaseDeg: 90, label: 'i₂', tone: 'i' },
        ],
        100,
        50,
      ),
    },
    {
      id: 'diff-freq',
      given: 'v₁ = 100·sin(314t + 30°), v₂ = 100·sin(942t + 30°) 의 위상 관계로 맞는 것은?',
      options: [
        { text: '주파수가 달라서(50 Hz, 150 Hz) 위상을 비교하는 것 자체가 의미가 없다', correct: true },
        { text: '괄호 안 각도가 같으니 같은 위상이다', correct: false },
        { text: 'v₂ 가 3배 빠르니 v₂ 가 앞선다', correct: false },
      ],
      explain:
        '위상(앞섬·뒤짐)은 "같은 박자로 도는 두 파형의 출발 시점 차이"예요. 주파수가 다르면 간격이 계속 변해서 위상차를 하나로 정할 수 없어요. 위상 비교는 주파수가 같을 때만 의미가 있어요.',
    },
    {
      id: 'two-wave-read',
      given: 'v₁ = 50·sin(314t + π/3) [V], v₂ = 50√2·sin(314t + π/6) [V] 에 대해 옳은 것은?',
      options: [
        { text: '두 전압 모두 주기가 1/50 초다', correct: true },
        { text: '두 전압의 주파수는 314 Hz 다', correct: false },
        { text: '두 전압은 같은 위상이다', correct: false },
        { text: '실효값은 v₁ = 50 V, v₂ = 50√2 V 다', correct: false },
      ],
      explain:
        'ω = 314 rad/s 는 각속도이고 f = 314/2π ≈ 50 Hz, T = 1/50 s. 위상은 π/3 = 60°, π/6 = 30° 라 v₁ 이 30° 앞서요. sin 앞 숫자는 최대값이라 실효값은 v₁ = 50/√2 ≈ 35.4 V, v₂ = 50 V.',
    },
    {
      id: 'half-rising',
      given: 'Vm·sin θ 의 값이 Vm/2 이고 그 순간 값이 커지는 중이다. θ 는? (0° ~ 360°)',
      options: [
        { text: '30°', correct: true },
        { text: '150°', correct: false },
        { text: '60°', correct: false },
        { text: '210°', correct: false },
      ],
      explain:
        'sin θ = 1/2 인 각은 30° 와 150° 두 개예요. 30° 에서는 파형이 올라가는 중, 150° 에서는 내려가는 중이에요. "커지는 중" 이라는 조건으로 30° 를 골라요.',
    },
    {
      id: 'rad-deg-trap',
      given: 'v = 10·sin(377t + 30°) 에 t = 2 ms 를 넣어 계산할 때 가장 중요한 주의점은?',
      options: [
        { text: '377t 는 라디안, 30° 는 도라서 단위를 하나로 맞춘 뒤 더해야 한다', correct: true },
        { text: '377 을 60 으로 바꿔 넣어야 한다', correct: false },
        { text: 't 를 초 대신 ms 그대로 넣어야 한다', correct: false },
      ],
      explain:
        '377 × 0.002 = 0.754 는 라디안이에요. 도로 바꾸면 0.754 × 180/π ≈ 43.2° 이고, 여기에 30° 를 더해 73.2° → v = 10·sin 73.2° ≈ 9.57 V. 단위를 안 맞추고 0.754 + 30 을 하면 완전히 틀려요.',
    },
  ],
  calc: [
    {
      id: 'deg2rad',
      make: () => {
        const deg = pick(RAD_FRACTIONS);
        const ans = rad(deg);
        return {
          prompt: `${deg}° 를 라디안으로 바꾸면? (소수로)`,
          unit: 'rad',
          answer: ans,
          inputHint: '예: 1.047',
          steps: ['도 → 라디안: × π/180', `${deg} × π/180 = ${piFraction(deg)} ≈ ${n(ans, 4)} rad`],
        };
      },
    },
    {
      id: 'rad2deg',
      make: () => {
        const deg = pick(RAD_FRACTIONS);
        return {
          prompt: `${piFraction(deg)} rad 는 몇 도일까?`,
          unit: '°',
          answer: deg,
          check: 'angle',
          steps: ['라디안 → 도: × 180/π (π 를 180° 로 바꿔 넣으면 끝)', `${piFraction(deg)} → ${deg}°`],
        };
      },
    },
    {
      id: 'omega',
      make: () => {
        const f = pick([50, 60, 100, 400, 1000]);
        const w = TWO_PI * f;
        return {
          prompt: `주파수 ${e(f, 'Hz')} 인 교류의 각속도 ω 는?`,
          unit: 'rad/s',
          answer: w,
          steps: ['ω = 2πf', `ω = 2π × ${f} = ${n(w, 4)} rad/s`],
        };
      },
    },
    {
      id: 'omega2f',
      make: () => {
        const w = pick([314, 377, 628, 2513, 6283]);
        const f = w / TWO_PI;
        return {
          prompt: `i(t) = 20√2·sin(${w}t − π/6) [A] 의 주파수 f 는?`,
          unit: 'Hz',
          answer: f,
          steps: [
            `t 앞의 숫자 ${w} 가 각속도 ω [rad/s] (주파수가 아님!)`,
            `f = ω / 2π = ${w} / 2π ≈ ${n(f, 4)} Hz`,
            '외워 두면 편한 값: ω ≈ 314 → 50 Hz, ω ≈ 377 → 60 Hz',
          ],
        };
      },
    },
    {
      id: 'period',
      make: () => {
        const f = pick([50, 60, 100, 200, 1000]);
        const T = 1 / f;
        return {
          prompt: `주파수 ${e(f, 'Hz')} 인 교류의 주기 T 는?`,
          unit: 's',
          answer: T,
          inputHint: '예: 0.0167 또는 16.7m',
          steps: ['T = 1 / f', `T = 1 / ${f} = ${e(T, 's')}`],
        };
      },
    },
    {
      id: 'phase-diff',
      make: () => {
        let t1 = 0;
        let t2 = 0;
        while (t1 === t2) {
          t1 = pick([10, 20, 30, 45, 60, -15]);
          t2 = pick([-10, -20, -30, -45, 0, 15]);
        }
        const d = t1 - t2;
        return {
          prompt: `v₁ = Vm·sin(${signedDegTerm(t1)}), v₂ = Vm·sin(${signedDegTerm(t2)}). v₁ 은 v₂ 보다 몇 도 앞설까? (뒤지면 음수로)`,
          unit: '°',
          answer: d,
          check: 'angle',
          steps: [
            '위상차 = (v₁ 의 위상) − (v₂ 의 위상)',
            `${t1}° − (${t2}°) = ${d}° → ${d > 0 ? `v₁ 이 ${d}° 앞섬` : `v₁ 이 ${-d}° 뒤짐`}`,
          ],
        };
      },
    },
    {
      id: 'cos-sin-diff',
      make: () => {
        const a = pick([0, 30, -30, 60]);
        const b = pick([0, 30, -30, -60]);
        const d = normDeg(b + 90 - a);
        return {
          prompt: `i₁ = Im·sin(${signedDegTerm(a)}), i₂ = Im·cos(${signedDegTerm(b)}). i₂ 는 i₁ 보다 몇 도 앞서는가? (뒤지면 음수, −180° ~ 180°)`,
          unit: '°',
          answer: d,
          check: 'angle',
          steps: [
            'cos 을 sin 으로 바꾼다: cos x = sin(x + 90°)',
            `i₂ = Im·sin(${signedDegTerm(b + 90)})`,
            `위상차 = (${b + 90}°) − (${a}°) = ${b + 90 - a}°${normDeg(b + 90 - a) !== b + 90 - a ? ` → ${d}°` : ''}`,
          ],
        };
      },
    },
    {
      id: 'phase2time',
      make: () => {
        const f = pick([50, 60, 100, 1000]);
        const dth = pick([30, 45, 60, 90, 120, 180]);
        const dt = dth / (360 * f);
        const den = (360 * f) / dth;
        return {
          prompt: `주파수 ${e(f, 'Hz')} 인 두 사인파의 위상차가 ${dth}° 다. 이 위상차를 시간으로 나타내면?`,
          unit: 's',
          answer: dt,
          inputHint: '예: 4.17m (m = 1/1000)',
          steps: [
            `한 주기 T = 1/f = 1/${f} s 가 360° 에 해당`,
            `${dth}° 는 한 주기의 ${dth}/360 = 1/${n(360 / dth)}`,
            `Δt = T × ${dth}/360 = ${Number.isInteger(den) ? `1/${den} s ≈ ` : ''}${e(dt, 's')}`,
          ],
        };
      },
    },
    {
      id: 'write-phase',
      make: () => {
        const base = pick([-30, -45, 30, 60, 0]);
        const dd = pick([30, 45, 60, 90]);
        const lead = pick([true, false]);
        const th = normDeg(base + (lead ? dd : -dd));
        return {
          prompt: `전류 i = 10√2·sin(377t${radTerm(base)}) [A] 와 주파수가 같고 위상이 ${dd}° ${lead ? '앞선' : '뒤진'} 전압을 v = Vm·sin(377t + θ) 로 쓸 때 θ 는 몇 도?`,
          unit: '°',
          answer: th,
          check: 'angle',
          steps: [
            `전류의 위상: ${base === 0 ? '0' : piFraction(base)} = ${base}°`,
            `${lead ? '앞서면 더하고' : '뒤지면 빼고'}: ${base}° ${lead ? '+' : '−'} ${dd}° = ${base + (lead ? dd : -dd)}°`,
            `θ = ${th}°${Number.isInteger(th) && th !== 0 ? ` (= ${piFraction(th)} rad)` : ''}`,
          ],
        };
      },
    },
    {
      id: 'inst-at-t',
      make: () => {
        const Vm = pick([10, 20, 100]);
        const start = pick([
          { ratio: 0.5, th: 30, txt: 'Vm/2' },
          { ratio: Math.SQRT1_2, th: 45, txt: 'Vm/√2' },
          { ratio: Math.sqrt(3) / 2, th: 60, txt: '√3·Vm/2' },
        ] as const);
        const tms = pick([1, 2, 3]);
        const wtDeg = 360 * 60 * (tms / 1000);
        const total = wtDeg + start.th;
        const v = Vm * Math.sin(rad(total));
        return {
          prompt: `최대값 ${Vm} V, 60 Hz 사인파 전압이 t = 0 에서 ${n(Vm * start.ratio, 4)} V 이고 그 순간 커지는 중이다. t = ${tms} ms 일 때의 순시값은?`,
          unit: 'V',
          answer: v,
          steps: [
            `t = 0: Vm·sin θ = ${n(Vm * start.ratio, 4)} → sin θ = ${n(start.ratio, 4)} (${start.txt}) → 커지는 중이므로 θ = ${start.th}°`,
            `식: v = ${Vm}·sin(377t + ${start.th}°)`,
            `377t 는 라디안: 377 × ${tms / 1000} = ${n(377 * (tms / 1000), 3)} rad = ${n(wtDeg, 3)}° (× 180/π)`,
            `v = ${Vm}·sin(${n(wtDeg, 3)}° + ${start.th}°) = ${Vm}·sin ${n(total, 3)}° ≈ ${n(v, 4)} V`,
          ],
        };
      },
    },
    {
      id: 'g-period-f',
      make: () => {
        const [T, step] = pick([
          [2, 0.5],
          [4, 1],
          [5, 1],
          [10, 2],
          [20, 5],
        ] as const);
        const f = 1000 / T;
        return {
          prompt: '그래프에서 한 주기 T 를 읽고 주파수 f 를 구하라. (가로축 단위 ms)',
          unit: 'Hz',
          answer: f,
          tolPct: 3,
          steps: [
            `0 에서 올라가 다시 같은 모양으로 돌아오는 데 걸린 시간 T = ${T} ms`,
            `f = 1 / T = 1 / ${T / 1000} s = ${e(f, 'Hz')}`,
          ],
          figure: {
            type: 'wave',
            xUnit: 'ms',
            periodX: T,
            xMax: 2 * T,
            xStep: step,
            xLabelStep: step,
            yMax: 150,
            yStep: 50,
            yUnit: 'V',
            traces: [{ amp: 100, phaseDeg: 0, label: 'v', tone: 'v' }],
          },
        };
      },
    },
    {
      id: 'g-phase-diff',
      make: () => {
        const th = pick([-90, -60, -30, 30, 60, 90]);
        return {
          prompt: '그래프는 전압(빨강)과 전류(파랑)다. 전류는 전압보다 몇 도 앞서는가? (뒤지면 음수, 가로축 ωt [도])',
          unit: '°',
          answer: th,
          check: 'angle',
          angleTol: 5,
          steps: [
            '각 파형이 0 을 지나 올라가는 지점(출발점)을 찾는다',
            `전압 출발점 0°, 전류 출발점 ${-th}°`,
            th > 0
              ? `전류가 ${th}° 먼저(왼쪽) 출발 → ${th}° 앞섬`
              : `전류가 ${-th}° 늦게(오른쪽) 출발 → ${-th}° 뒤짐 → 답 ${th}°`,
          ],
          figure: degWave([
            { amp: 100, phaseDeg: 0, label: 'v', tone: 'v' },
            { amp: 60, phaseDeg: th, label: 'i', tone: 'i' },
          ]),
        };
      },
    },
    {
      id: 'g-theta',
      make: () => {
        const th = pick([-90, -60, -30, 30, 60, 90]);
        const start = normDeg(-th) < 0 ? normDeg(-th) + 360 : normDeg(-th);
        return {
          prompt: '그래프의 전압을 v = Vm·sin(ωt + θ) 로 쓸 때 θ 는 몇 도인가? (−180° ~ 180°, 가로축 ωt [도])',
          unit: '°',
          answer: th,
          check: 'angle',
          angleTol: 5,
          steps: [
            '0 을 지나 올라가는 지점에서 괄호 안 (ωt + θ) = 0 → 그 지점은 ωt = −θ',
            `그래프에서 올라가는 0 지점 = ${start}°${start > 180 ? ` (= ${start - 360}° 와 같은 위치)` : ''}`,
            `θ = −(${start > 180 ? start - 360 : start}°) = ${th}°`,
          ],
          figure: degWave([{ amp: 100, phaseDeg: th, label: 'v', tone: 'v' }]),
        };
      },
    },
  ],
};

// ── 3-2
interface WaveKind {
  name: string;
  rms: number;
  avg: number;
  rmsS: string;
  avgS: string;
  crestS: string;
  formS: string;
}

/** 진폭 Vm = 1 기준. 평균값은 교재 관례(대칭 파형은 반주기, 반파 파형은 한 주기 전체) */
const WAVE_KINDS: WaveKind[] = [
  { name: '정현파(사인파)', rms: 1 / Math.SQRT2, avg: 2 / Math.PI, rmsS: 'Vm/√2', avgS: '2Vm/π', crestS: '√2', formS: 'π/(2√2)' },
  { name: '반파 정류 사인파', rms: 0.5, avg: 1 / Math.PI, rmsS: 'Vm/2', avgS: 'Vm/π', crestS: '2', formS: 'π/2' },
  { name: '구형파', rms: 1, avg: 1, rmsS: 'Vm', avgS: 'Vm', crestS: '1', formS: '1' },
  { name: '반파 구형파', rms: Math.SQRT1_2, avg: 0.5, rmsS: 'Vm/√2', avgS: 'Vm/2', crestS: '√2', formS: '√2' },
  { name: '삼각파(톱니파)', rms: 1 / Math.sqrt(3), avg: 0.5, rmsS: 'Vm/√3', avgS: 'Vm/2', crestS: '√3', formS: '2/√3' },
];

const SINE_FORM = Math.PI / (2 * Math.SQRT2);

const CH3B: Chapter = {
  id: 'sine-factor',
  no: 3,
  label: '3-2',
  title: '평균값·실효값·파고율·파형률',
  summary:
    '실효값 = 최대값/√2(사인파), 파고율 = 최대값 ÷ 실효값, 파형률 = 실효값 ÷ 평균값. 파형마다 값이 정해져 있고, 일부 구간만 있는 파형은 √(차지하는 비율) 을 곱해요.',
  math: [
    { sub: 'rms', label: '최대값·실효값' },
    { sub: 'factors', label: '파형별 평균·실효값' },
  ],
  mc: [
    {
      id: 'inst-rms',
      given: 'v(t) = 100√2 · sin(ωt + 30°) [V] 의 실효값은?',
      options: [
        { text: '100 V', correct: true },
        { text: '141.4 V', correct: false },
        { text: '70.7 V', correct: false },
        { text: '200 V', correct: false },
      ],
      explain: 'sin 앞의 숫자 100√2 ≈ 141.4 V 는 최대값이에요. 실효값 = 최대값 / √2 = 100 V.',
      concept: '관련 개념: Vm = √2 · V',
    },
    {
      id: 'outlet-220',
      given: '가정용 콘센트의 "220 V" 는 무엇을 말할까?',
      options: [
        { text: '실효값 (실제로는 약 ±311 V 를 오간다)', correct: true },
        { text: '최대값', correct: false },
        { text: '평균값', correct: false },
        { text: '피크-피크 값', correct: false },
      ],
      explain: '전기 제품의 전압은 실효값으로 표기해요. 최대값은 220 × √2 ≈ 311 V.',
    },
    {
      id: 'avg-zero',
      given: '사인파를 한 주기 전체로 평균하면 0 이 된다. 이유는?',
      options: [
        { text: '위쪽(+) 넓이와 아래쪽(−) 넓이가 똑같아서 서로 상쇄된다', correct: true },
        { text: '사인파는 대부분의 시간 동안 0 이라서', correct: false },
        { text: '측정 장비가 평균을 못 재서', correct: false },
      ],
      explain: '그래서 사인파의 평균값은 반주기(위쪽 절반)만 평균한 2Vm/π ≈ 0.637·Vm 를 써요.',
    },
    {
      id: 'g-amp-mc',
      given: '그래프 전압의 최대값과 실효값으로 맞는 것은?',
      options: [
        { text: '최대값 100 V, 실효값 약 70.7 V', correct: true },
        { text: '최대값 200 V, 실효값 100 V', correct: false },
        { text: '최대값 70.7 V, 실효값 100 V', correct: false },
      ],
      explain: '꼭대기 높이가 100 V 이니 최대값 100 V. 실효값 = 100 / √2 ≈ 70.7 V. 위아래 폭(200 V)은 피크-피크 값이에요.',
      figure: {
        type: 'wave',
        xUnit: 'ms',
        periodX: 20,
        xMax: 40,
        xStep: 5,
        yMax: 150,
        yStep: 50,
        yUnit: 'V',
        traces: [{ amp: 100, phaseDeg: 0, label: 'v', tone: 'v' }],
      },
    },
    {
      id: 'crest-def',
      given: '파고율의 정의는?',
      options: [
        { text: '최대값 ÷ 실효값', correct: true },
        { text: '실효값 ÷ 평균값', correct: false },
        { text: '평균값 ÷ 최대값', correct: false },
        { text: '최대값 ÷ 평균값', correct: false },
      ],
      explain: '파고율은 "꼭대기(파고)가 실효값의 몇 배로 솟았나" 예요. 실효값 ÷ 평균값은 파형률이에요.',
    },
    {
      id: 'form-def',
      given: '파형률의 정의는?',
      options: [
        { text: '실효값 ÷ 평균값', correct: true },
        { text: '최대값 ÷ 실효값', correct: false },
        { text: '평균값 ÷ 실효값', correct: false },
      ],
      explain: '파형률 = 실효값 / 평균값. 사인파는 π/(2√2) ≈ 1.11 이라 "평균값 × 1.11 = 실효값" 으로 쓸 수 있어요.',
    },
    {
      id: 'rms-formula-wrong',
      given: '사인파 교류의 실효값을 구하는 식으로 틀린 것은?',
      options: [
        { text: '파고율 × 평균값', correct: true },
        { text: '√( (1/T)·∫₀ᵀ v² dt )', correct: false },
        { text: '최대값 / √2', correct: false },
        { text: '파형률 × 평균값', correct: false },
      ],
      explain:
        '실효값은 정의(제곱 평균의 제곱근), 최대값/√2, 파형률 × 평균값 으로 구해요. 파고율은 최대값 ÷ 실효값이라 평균값에 곱해도 실효값이 안 나와요.',
    },
    {
      id: 'square-crest',
      given: '구형파(+Vm 과 −Vm 을 번갈아 유지)의 파고율은?',
      options: [
        { text: '1', correct: true },
        { text: '√2', correct: false },
        { text: '2', correct: false },
        { text: '√3', correct: false },
      ],
      explain: '구형파는 늘 Vm 크기라 실효값도 Vm. 파고율 = Vm ÷ Vm = 1. (파형률도 1)',
    },
    {
      id: 'halfsine-crest',
      given: '반파 정류 사인파의 파고율은?',
      options: [
        { text: '2', correct: true },
        { text: '√2', correct: false },
        { text: '1', correct: false },
        { text: 'π/2', correct: false },
      ],
      explain: '반파 정류파의 실효값은 Vm/2 라서 파고율 = Vm ÷ (Vm/2) = 2. 파형률은 π/2 ≈ 1.57.',
    },
    {
      id: 'sawtooth-form',
      given: '톱니파의 파형률은?',
      options: [
        { text: '2/√3 ≈ 1.155', correct: true },
        { text: 'π/(2√2) ≈ 1.11', correct: false },
        { text: '√2 ≈ 1.414', correct: false },
        { text: '1', correct: false },
      ],
      explain: '톱니파와 삼각파는 실효값 Vm/√3, 평균값 Vm/2 로 같아요. 파형률 = (Vm/√3) ÷ (Vm/2) = 2/√3 ≈ 1.155, 파고율은 √3.',
    },
    {
      id: 'fullwave-same',
      given: '전파 정류파(사인파의 아래쪽을 위로 뒤집은 파형)의 실효값·평균값·파형률은 어떤 파형과 같을까?',
      options: [
        { text: '정현파(사인파)와 같다', correct: true },
        { text: '반파 정류파와 같다', correct: false },
        { text: '구형파와 같다', correct: false },
      ],
      explain: '아래쪽을 뒤집어도 크기(절댓값)는 그대로라 제곱 평균·반주기 평균이 사인파와 똑같아요. 파형률 1.11, 파고율 √2.',
    },
    {
      id: 'rms-to-avg-factor',
      given: '사인파의 실효값에 어떤 수를 곱하면 평균값이 될까?',
      options: [
        { text: '2√2/π (≈ 0.9) — 파형률의 역수', correct: true },
        { text: 'π/(2√2) (≈ 1.11)', correct: false },
        { text: '√2', correct: false },
        { text: '2/π', correct: false },
      ],
      explain: '파형률 = 실효 ÷ 평균 = π/(2√2) 이므로 평균 = 실효 × 2√2/π ≈ 실효 × 0.9.',
    },
  ],
  calc: [
    {
      id: 'rms2peak',
      make: () => {
        const V = pick([100, 110, 220, 380]);
        return {
          prompt: `실효값 ${V} V 인 사인파 교류의 최대값 Vm 은?`,
          unit: 'V',
          answer: V * Math.SQRT2,
          steps: ['Vm = √2 · V', `Vm = √2 × ${V} ≈ ${n(V * Math.SQRT2, 4)} V`],
        };
      },
    },
    {
      id: 'peak2rms',
      make: () => {
        const Vm = pick([100, 141.4, 200, 311]);
        return {
          prompt: `최대값 ${Vm} V 인 사인파 교류의 실효값 V 는?`,
          unit: 'V',
          answer: Vm / Math.SQRT2,
          steps: ['V = Vm / √2 ≈ 0.707 · Vm', `V = ${Vm} / √2 ≈ ${n(Vm / Math.SQRT2, 4)} V`],
        };
      },
    },
    {
      id: 'avg-value',
      make: () => {
        const Vm = pick([100, 157, 200, 314]);
        const avg = (2 * Vm) / Math.PI;
        return {
          prompt: `최대값 ${Vm} V 인 사인파의 평균값(반주기 평균) Vav 는?`,
          unit: 'V',
          answer: avg,
          steps: ['한 주기 평균은 0 이라, 위쪽 반주기만 평균: Vav = 2·Vm / π ≈ 0.637 · Vm', `2 × ${Vm} / π ≈ ${n(avg, 4)} V`],
        };
      },
    },
    {
      id: 'rms2avg',
      make: () => {
        const V = pick([100, 111, 220, 314]);
        const avg = V / SINE_FORM;
        return {
          prompt: `실효값이 ${V} V 인 사인파 교류의 평균값은?`,
          unit: 'V',
          answer: avg,
          steps: [
            '파형률 = 실효값 ÷ 평균값, 사인파는 π/(2√2) ≈ 1.11',
            `평균값 = 실효값 ÷ 파형률 = ${V} ÷ 1.11 ≈ ${n(avg, 4)} V`,
          ],
        };
      },
    },
    {
      id: 'avg2rms',
      make: () => {
        const avg = pick([90, 100, 198, 283]);
        const V = avg * SINE_FORM;
        return {
          prompt: `평균값이 ${avg} V 인 사인파 교류의 실효값은?`,
          unit: 'V',
          answer: V,
          steps: ['실효값 = 평균값 × 파형률', `${avg} × π/(2√2) = ${avg} × 1.11 ≈ ${n(V, 4)} V`],
        };
      },
    },
    {
      id: 'factor-table',
      make: () => {
        const w = pick(WAVE_KINDS);
        const ask = pick(['crest', 'form'] as const);
        const val = ask === 'crest' ? 1 / w.rms : w.rms / w.avg;
        return {
          prompt: `${w.name}의 ${ask === 'crest' ? '파고율' : '파형률'}은? (소수로)`,
          unit: '',
          answer: val,
          inputHint: '예: 1.414',
          steps: [
            `${w.name}: 실효값 ${w.rmsS}, 평균값 ${w.avgS}`,
            ask === 'crest'
              ? `파고율 = 최대값 ÷ 실효값 = Vm ÷ ${w.rmsS} = ${w.crestS} ≈ ${n(val, 4)}`
              : `파형률 = 실효값 ÷ 평균값 = (${w.rmsS}) ÷ (${w.avgS}) = ${w.formS} ≈ ${n(val, 4)}`,
          ],
        };
      },
    },
    {
      id: 'wave-rms-avg',
      make: () => {
        const w = pick(WAVE_KINDS);
        const Vm = pick([10, 20, 100]);
        const ask = pick(['rms', 'avg'] as const);
        const val = Vm * (ask === 'rms' ? w.rms : w.avg);
        return {
          prompt: `최대값 ${Vm} V 인 ${w.name}의 ${ask === 'rms' ? '실효값' : '평균값'}은?`,
          unit: 'V',
          answer: val,
          steps: [
            ask === 'rms' ? `${w.name}의 실효값 = ${w.rmsS}` : `${w.name}의 평균값 = ${w.avgS} (대칭 파형은 반주기, 반파 파형은 한 주기 전체 평균)`,
            `= ${n(val, 4)} V`,
          ],
        };
      },
    },
    {
      id: 'g-pulse',
      make: () => {
        const nSlot = pick([2, 4, 5]);
        const k = nSlot === 2 ? 1 : pick([1, 2, 3].filter((x) => x < nSlot));
        const Vm = pick([10, 20]);
        const ask = pick(['rms', 'avg'] as const);
        const ratio = k / nSlot;
        const val = ask === 'rms' ? Vm * Math.sqrt(ratio) : Vm * ratio;
        return {
          prompt: `그래프는 한 주기 중 일부 동안만 일정한 전압이 걸리는 펄스 파형이다. 이 파형의 ${ask === 'rms' ? '실효값' : '평균값'}은?`,
          unit: 'V',
          answer: val,
          tolPct: 3,
          steps: [
            `그래프: 최대값 ${Vm} V 가 한 주기 ${nSlot} 칸 중 ${k} 칸 동안 → 비율 ${k}/${nSlot}`,
            ask === 'rms'
              ? `실효값 = (계속 있을 때 실효값 ${Vm}) × √(${k}/${nSlot}) = ${n(val, 4)} V  (제곱 평균이라 비율에 √)`
              : `평균값 = ${Vm} × ${k}/${nSlot} = ${n(val, 4)} V  (넓이 평균이라 비율 그대로)`,
          ],
          figure: {
            type: 'pwave',
            period: nSlot,
            xMax: 2 * nSlot,
            xStep: 1,
            xUnit: 's',
            yMax: Vm * 1.5,
            yStep: Vm / 2,
            yUnit: 'V',
            segs: [
              { from: 0, to: k, shape: 'flat', amp: Vm },
              { from: k, to: nSlot, shape: 'zero', amp: 0 },
            ],
          },
        };
      },
    },
    {
      id: 'g-composite-rms',
      make: () => {
        const nSlot = pick([3, 4]);
        const Vm = pick([6, 10, 12]);
        const triRms = Vm / Math.sqrt(3) / Math.sqrt(nSlot);
        const sqRms = Vm / Math.sqrt(nSlot);
        const total = Math.sqrt(triRms ** 2 + sqRms ** 2);
        return {
          prompt: `그래프는 한 주기(${nSlot} s) 중 첫 1 s 는 톱니 모양으로 올라가고, 다음 1 s 는 ${Vm} V 로 일정하고, 나머지는 0 인 전압이다. 이 파형의 실효값은?`,
          unit: 'V',
          answer: total,
          tolPct: 3,
          steps: [
            `톱니 조각: 실효값 Vm/√3 = ${n(Vm / Math.sqrt(3), 4)} V 가 ${nSlot} 칸 중 1 칸 → × √(1/${nSlot}) = ${n(triRms, 4)} V`,
            `일정 조각: 실효값 Vm = ${Vm} V 가 ${nSlot} 칸 중 1 칸 → × √(1/${nSlot}) = ${n(sqRms, 4)} V`,
            `이어 붙인 파형: √(${n(triRms, 4)}² + ${n(sqRms, 4)}²) ≈ ${n(total, 4)} V  (실효값끼리는 제곱해서 더하고 √)`,
          ],
          figure: {
            type: 'pwave',
            period: nSlot,
            xMax: 2 * nSlot,
            xStep: 1,
            xUnit: 's',
            yMax: Vm * 1.5,
            yStep: Vm / 2,
            yUnit: 'V',
            segs: [
              { from: 0, to: 1, shape: 'ramp', amp: Vm },
              { from: 1, to: 2, shape: 'flat', amp: Vm },
              { from: 2, to: nSlot, shape: 'zero', amp: 0 },
            ],
          },
        };
      },
    },
    {
      id: 'g-peak-rms',
      make: () => {
        const amp = pick([100, 150, 200, 300]);
        const yStep = amp === 300 ? 100 : 50;
        return {
          prompt: '그래프는 어떤 교류 전압이다. 최대값을 읽고 실효값을 구하라.',
          unit: 'V',
          answer: amp / Math.SQRT2,
          tolPct: 3,
          steps: [`그래프 꼭대기 = 최대값 Vm = ${amp} V`, `실효값 V = Vm / √2 = ${amp} / √2 ≈ ${n(amp / Math.SQRT2, 4)} V`],
          figure: {
            type: 'wave',
            xUnit: 'ms',
            periodX: 20,
            xMax: 40,
            xStep: 5,
            yMax: amp + yStep,
            yStep,
            yUnit: 'V',
            traces: [{ amp, phaseDeg: 0, label: 'v', tone: 'v' }],
          },
        };
      },
    },
  ],
};

// ── 3-3
function rectText(z: Complex): string {
  return `${n(z.re, 4)} ${z.im < 0 ? '−' : '+'} j${n(Math.abs(z.im), 4)}`;
}

/** 극형식 두 개의 뺄셈 문제 숫자 (결과가 0 에 가깝지 않게) */
function polarPair(): { a: number; ta: number; b: number; tb: number; A: Complex; B: Complex; D: Complex } {
  for (;;) {
    const a = pick([4, 6, 8, 10, 200]);
    const b = a === 200 ? 200 : pick([4, 6, 8, 10]);
    const ta = pick([0, 30, 60]);
    const tb = pick([-90, -60, -30, 0, 90]);
    const A = Complex.polar(a, rad(ta));
    const B = Complex.polar(b, rad(tb));
    const D = A.sub(B);
    if (D.mag > 1) return { a, ta, b, tb, A, B, D };
  }
}

const CH3C: Chapter = {
  id: 'sine-complex',
  no: 3,
  label: '3-3',
  title: '페이저와 복소수 계산',
  summary:
    '사인파를 실효값 V 와 각도 θ 로 V∠θ = V(cosθ + j·sinθ) = a + jb 로 적어요. 곱·나눗셈은 극형식, 덧셈·뺄셈은 a + jb 로 계산해요.',
  math: [
    { sub: 'forms', label: '표시법' },
    { sub: 'polarops', label: '극형식 계산' },
  ],
  mc: [
    {
      id: 'polar-add',
      given: '극형식(V∠θ) 그대로는 바로 계산할 수 없어서 직각좌표형(a + jb)으로 바꿔야 하는 연산은?',
      options: [
        { text: '덧셈·뺄셈', correct: true },
        { text: '곱셈', correct: false },
        { text: '나눗셈', correct: false },
      ],
      explain:
        '곱셈·나눗셈은 극형식에서 크기는 곱하고/나누고, 각도는 더하고/빼면 끝. 덧셈·뺄셈은 화살표를 이어 붙이는 거라 실수부끼리·허수부끼리 더해야 해요.',
    },
    {
      id: 'quadrant',
      given: '복소수 −3 + j4 를 극형식으로 바꿀 때 각도는 어느 범위일까?',
      options: [
        { text: '90° ~ 180° (2사분면)', correct: true },
        { text: '0° ~ 90° (1사분면)', correct: false },
        { text: '−90° ~ 0° (4사분면)', correct: false },
      ],
      explain:
        '실수부 −3(왼쪽), 허수부 +4(위쪽) → 2사분면. 계산기로 arctan(4/−3) 하면 −53.1° 가 나오는데, 실수부가 음수라 180° 를 더해 126.9° 가 맞아요.',
    },
    {
      id: 'polar-mag-rms',
      given: 'v = 50√2·sin(ωt + π/3) [V] 를 극형식으로 바르게 쓴 것은?',
      options: [
        { text: '50 ∠ 60°', correct: true },
        { text: '50√2 ∠ 60°', correct: false },
        { text: '70.7 ∠ π/3 (최대값 그대로)', correct: false },
        { text: '50 ∠ −60°', correct: false },
      ],
      explain: '극형식의 크기는 실효값이에요: 50√2 / √2 = 50. 각도는 π/3 = 60° 그대로. → 50∠60°',
    },
    {
      id: 'exp-j90',
      given: 'e^(jπ/2) 를 직각좌표형으로 나타내면?',
      options: [
        { text: 'j  (= 0 + j1)', correct: true },
        { text: '1', correct: false },
        { text: '−1', correct: false },
        { text: '−j', correct: false },
      ],
      explain: 'e^(jθ) = cosθ + j·sinθ. θ = 90° 이면 cos90° = 0, sin90° = 1 → j.',
    },
    {
      id: 'j-rotate',
      given: '어떤 페이저에 j 를 곱하면 어떻게 될까?',
      options: [
        { text: '크기는 그대로, 90° 앞으로(반시계) 회전', correct: true },
        { text: '크기가 2배가 된다', correct: false },
        { text: '90° 뒤로(시계) 회전', correct: false },
        { text: '방향이 반대로 뒤집힌다', correct: false },
      ],
      explain: 'j = 1∠90° 이라서 곱하면 크기는 ×1, 각도는 +90°. −j 를 곱하면 90° 뒤로, j² = −1 은 180° 뒤집기예요.',
    },
  ],
  calc: [
    {
      id: 'inst2rms',
      make: () => {
        const V = pick([50, 100, 220]);
        const Vm = V * Math.SQRT2;
        const th = pick([0, 30, 45, 60, -30]);
        return {
          prompt: `v(t) = ${n(Vm, 4)} · sin(${signedDegTerm(th)}) [V] 를 극형식 V∠θ 로 쓸 때 크기 V(실효값)는?`,
          unit: 'V',
          answer: V,
          steps: [
            `sin 앞 숫자 ${n(Vm, 4)} V 는 최대값 Vm`,
            `극형식의 크기는 실효값: V = Vm / √2 = ${n(Vm, 4)} / √2 ≈ ${V} V`,
            `→ ${V} ∠ ${th}°`,
          ],
        };
      },
    },
    {
      id: 'polar2rect',
      make: () => {
        const Im = pick([10, 20, 100]);
        const th = pick([30, 45, 60, -30, -45, -60]);
        const ask = pick(['re', 'im'] as const);
        const I = Im / Math.SQRT2;
        const z = Complex.polar(I, rad(th));
        return {
          prompt: `i(t) = ${Im}·sin(ωt${radTerm(th)}) [A] 를 실효값 기준 복소수 a + jb 로 나타낼 때 ${ask === 're' ? '실수부 a' : '허수부 b (음수면 − 붙여서)'} 는?`,
          unit: 'A',
          answer: ask === 're' ? z.re : z.im,
          steps: [
            `극형식: 실효값 ${Im}/√2 ≈ ${n(I, 4)}, 각도 ${th}° → ${n(I, 4)} ∠ ${th}°`,
            `a = ${n(I, 4)}·cos(${th}°) = ${n(z.re, 4)},  b = ${n(I, 4)}·sin(${th}°) = ${n(z.im, 4)}`,
            `→ ${rectText(z)}`,
          ],
        };
      },
    },
    {
      id: 'exp2rect',
      make: () => {
        const mag = pick([1, 2, 10]);
        const deg = pick([30, 45, 60, 120, 135, 150, 180, -60, -90]);
        const ask = pick(['re', 'im'] as const);
        const z = Complex.polar(mag, rad(deg));
        const val = ask === 're' ? z.re : z.im;
        return {
          prompt: `${mag === 1 ? '' : mag}e^(j${piFraction(deg)}) 를 a + jb 로 바꿀 때 ${ask === 're' ? '실수부 a' : '허수부 b'} 는? (소수로)`,
          unit: '',
          answer: Math.abs(val) < 1e-12 ? 0 : val,
          inputHint: '예: -0.5',
          steps: [
            `e^(jθ) = cosθ + j·sinθ, θ = ${piFraction(deg)} = ${deg}°`,
            `${mag === 1 ? '' : `${mag} × `}(cos ${deg}° + j·sin ${deg}°) = ${rectText(z)}`,
          ],
        };
      },
    },
    {
      id: 'vec-sum-345',
      make: () => {
        const mag = pick([5, 10, 15, 20]);
        const k = mag / 5;
        const ask = pick(['re', 'mag'] as const);
        const sum = new Complex(7 * k, 7 * k);
        return {
          prompt: `I₁ = ${mag} ∠ θ₁ (tan θ₁ = 4/3), I₂ = ${mag} ∠ θ₂ (tan θ₂ = 3/4) 일 때 I₁ + I₂ 의 ${ask === 're' ? '실수부' : '크기'}는?`,
          unit: 'A',
          answer: ask === 're' ? sum.re : sum.mag,
          steps: [
            `tan = 높이/밑변 → 3·4·5 직각삼각형. 크기 ${mag} 는 5 의 ${k}배`,
            `I₁ = ${3 * k} + j${4 * k}, I₂ = ${4 * k} + j${3 * k}`,
            `I₁ + I₂ = ${7 * k} + j${7 * k}${ask === 'mag' ? ` → 크기 √(${7 * k}² + ${7 * k}²) = ${n(sum.mag, 4)}` : ''}`,
          ],
        };
      },
    },
    {
      id: 'polar-sub-mag',
      make: () => {
        const { a, ta, b, tb, A, B, D } = polarPair();
        return {
          prompt: `E₁ = ${a} ∠ ${ta}°, E₂ = ${b} ∠ ${tb}° 일 때 E₁ − E₂ 의 크기는?`,
          unit: '',
          answer: D.mag,
          steps: [
            `E₁ = ${rectText(A)},  E₂ = ${rectText(B)}`,
            `E₁ − E₂ = ${rectText(D)}  (실수부끼리, 허수부끼리 빼기)`,
            `크기 = √(${n(D.re, 4)}² + ${n(D.im, 4)}²) ≈ ${n(D.mag, 4)}`,
          ],
        };
      },
    },
    {
      id: 'polar-sub-rect',
      make: () => {
        const { a, ta, b, tb, A, B, D } = polarPair();
        const ask = pick(['re', 'im'] as const);
        return {
          prompt: `V₁ = ${a} ∠ ${ta}°, V₂ = ${b} ∠ ${tb}° 일 때 V₁ − V₂ 를 a + jb 로 쓰면 ${ask === 're' ? '실수부' : '허수부'}는?`,
          unit: '',
          answer: ask === 're' ? D.re : D.im,
          steps: [
            `V₁ = ${a}(cos ${ta}° + j·sin ${ta}°) = ${rectText(A)}`,
            `V₂ = ${b}(cos ${tb}° + j·sin ${tb}°) = ${rectText(B)}`,
            `V₁ − V₂ = ${rectText(D)}`,
          ],
        };
      },
    },
    {
      id: 'polar-muldiv',
      make: () => {
        const op = pick(['mul', 'div'] as const);
        const ask = pick(['mag', 'ang'] as const);
        const bm = pick([2, 4, 5]);
        const am = op === 'div' ? bm * pick([2, 3, 4, 5]) : pick([2, 3, 4, 5, 10]);
        const aa = pick([0, 30, 45, 60, 90, -30]);
        const ba = pick([0, 30, 45, 60, -45, -60]);
        const sym = op === 'mul' ? '×' : '÷';
        const mag = op === 'mul' ? am * bm : am / bm;
        const raw = op === 'mul' ? aa + ba : aa - ba;
        const ang = normDeg(raw);
        return {
          prompt: `A = ${am} ∠ ${aa}°, B = ${bm} ∠ ${ba}° 일 때 A ${sym} B 의 ${ask === 'mag' ? '크기' : '각도(°)'}는?`,
          unit: ask === 'mag' ? '' : '°',
          answer: ask === 'mag' ? mag : ang,
          check: ask === 'ang' ? 'angle' : undefined,
          steps: [
            op === 'mul'
              ? `곱셈: 크기는 곱한다 ${am} × ${bm} = ${n(mag)}, 각도는 더한다 ${aa}° + (${ba}°) = ${raw}°`
              : `나눗셈: 크기는 나눈다 ${am} ÷ ${bm} = ${n(mag)}, 각도는 뺀다 ${aa}° − (${ba}°) = ${raw}°`,
            `→ A ${sym} B = ${n(mag)} ∠ ${ang}°`,
          ],
        };
      },
    },
    {
      id: 'polar-addmag',
      make: () => {
        const [a, b, c] = pick(TRIPLES);
        return {
          prompt: `A = ${a} ∠ 0°, B = ${b} ∠ 90° 일 때 A + B 의 크기는?`,
          unit: '',
          answer: c,
          steps: [
            `직각좌표형으로: A = ${a} + j0, B = 0 + j${b}`,
            `A + B = ${a} + j${b}`,
            `크기 = √(${a}² + ${b}²) = ${c}  (크기끼리 ${a} + ${b} = ${a + b} 로 더하면 틀려요)`,
          ],
        };
      },
    },
    {
      id: 'rect2mag',
      make: () => {
        const [a, b0, c] = pick(TRIPLES);
        const b = pick([1, -1]) * b0;
        return {
          prompt: `복소수 ${a} ${b < 0 ? '−' : '+'} j${Math.abs(b)} 의 크기(극형식의 V)는?`,
          unit: '',
          answer: c,
          steps: ['크기 = √(a² + b²)', `√(${a}² + ${Math.abs(b)}²) = √${a * a + b * b} = ${c}`],
        };
      },
    },
    {
      id: 'g-phasor-angle',
      make: () => {
        const deg = pick([30, 60, 90, 120, 150, -30, -60, -120]);
        const mag = pick([10, 15, 20]);
        return {
          prompt: '페이저도에서 V 의 위상각 θ 는 몇 도인가? (−180° ~ 180°)',
          unit: '°',
          answer: deg,
          check: 'angle',
          angleTol: 5,
          steps: ['페이저의 각도 = 오른쪽 가로축(0°)에서 반시계 방향으로 잰 각', `V = ${mag} ∠ ${deg}°`],
          figure: { type: 'phasor', maxMag: 20, ringStep: 5, unit: 'V', vecs: [{ mag, deg, label: 'V', tone: 'v' }] },
        };
      },
    },
    {
      id: 'g-phasor-real',
      make: () => {
        const mag = pick([10, 20]);
        const deg = pick([30, 60, -30, -60]);
        const a = mag * Math.cos(rad(deg));
        return {
          prompt: '페이저도에서 V 의 크기와 각도를 읽고, 직각좌표형 a + jb 의 실수부 a 를 구하라.',
          unit: '',
          answer: a,
          tolPct: 3,
          steps: [`그림에서 V = ${mag} ∠ ${deg}°`, `a = V·cosθ = ${mag} × cos(${deg}°) = ${n(a, 4)}`],
          figure: { type: 'phasor', maxMag: 20, ringStep: 5, unit: '', vecs: [{ mag, deg, label: 'V', tone: 'v' }] },
        };
      },
    },
  ],
};

// ─────────────────────────────────────────────────────────────
// 4. 소자 3형제 — 교재 3장 앞부분. 4-1 성질·에너지 / 4-2 응답(위상)
// ─────────────────────────────────────────────────────────────
const vi = (iPhase: number) =>
  degWave(
    [
      { amp: 100, phaseDeg: 0, label: 'v', tone: 'v' },
      { amp: 60, phaseDeg: iPhase, label: 'i', tone: 'i' },
    ],
    100,
    50,
    '빨강 = 전압 v, 파랑 = 전류 i',
  );

/** 시간에 따라 직선으로 늘어나는 전류·전압 그래프 (기울기 = 변화율) */
function rampFigure(yLabel: string, yEnd: number, tEndMs: number): Figure {
  return {
    type: 'xy',
    xLabel: 't [ms]',
    yLabel,
    xMax: tEndMs,
    xStep: tEndMs / 5,
    yMax: yEnd,
    yStep: yEnd / 5,
    curve: 'line',
    k: yEnd / tEndMs,
  };
}

// ── 4-1
const CH4: Chapter = {
  id: 'rlc',
  no: 4,
  label: '4-1',
  title: '수동소자 — 성질·단위·에너지',
  summary:
    'R 은 에너지를 열로 소비(W = I²Rt), L 은 전류를 자속으로 저장(Φ = LI, W = ½LI²), C 는 전압을 전하로 저장(Q = CV, W = ½CV²). 컨덕턴스 G = 1/R [S].',
  mc: [
    {
      id: 'r-consume',
      given: '에너지를 열로 "소모"하는 소자는?',
      options: [
        { text: '저항 R', correct: true },
        { text: '인덕터 L', correct: false },
        { text: '커패시터 C', correct: false },
        { text: '셋 다 똑같이 소모한다', correct: false },
      ],
      explain: 'R 만 실제로 에너지를 태워 없애요. L 은 자기장으로, C 는 전기장으로 잠시 저장했다가 돌려줄 뿐입니다.',
    },
    {
      id: 'l-change',
      given: '인덕터(코일)가 방해하는 것은?',
      options: [
        { text: '전류의 "변화"', correct: true },
        { text: '전압의 크기', correct: false },
        { text: '일정하게 흐르는 직류 전류', correct: false },
        { text: '전하가 쌓이는 것', correct: false },
      ],
      explain:
        '인덕터는 전류가 바뀌려 하면 반대 전압(역기전력)을 만들어 막아요. 변화가 없는 직류는 막지 않아서 직류에선 전선처럼 동작합니다.',
    },
    {
      id: 'store-form',
      given: '인덕터와 커패시터는 에너지를 각각 어떤 형태로 저장할까?',
      options: [
        { text: '인덕터 = 자기장(자속), 커패시터 = 전기장(전하)', correct: true },
        { text: '인덕터 = 전기장, 커패시터 = 자기장', correct: false },
        { text: '둘 다 열', correct: false },
      ],
      explain: '코일에 전류가 흐르면 자속이 생기고(Φ = LI), 커패시터 판 사이에 전하가 쌓이면(Q = CV) 전기장이 생겨요.',
    },
    {
      id: 'dc-lc',
      given: '직류(DC)에서 충분히 시간이 지난 뒤 인덕터와 커패시터는 각각 어떻게 보일까?',
      options: [
        { text: '인덕터 = 전선(단락), 커패시터 = 끊김(개방)', correct: true },
        { text: '인덕터 = 끊김(개방), 커패시터 = 전선(단락)', correct: false },
        { text: '둘 다 전선(단락)', correct: false },
        { text: '둘 다 끊김(개방)', correct: false },
      ],
      explain:
        '직류는 f = 0 이라 X_L = 2πfL = 0 (방해 없음 = 단락), X_C = 1/(2πfC) = ∞ (전혀 못 흐름 = 개방). 그래서 직류 전류는 커패시터를 지나지 못해요.',
    },
    {
      id: 'g-unit',
      given: '컨덕턴스 G 에 대한 설명으로 맞는 것은?',
      options: [
        { text: '저항의 역수(G = 1/R), 단위는 S(지멘스) 또는 ℧(모)', correct: true },
        { text: '저항과 같은 것, 단위는 Ω', correct: false },
        { text: '인덕턴스의 역수, 단위는 H', correct: false },
      ],
      explain: '저항이 "얼마나 막는가"라면 컨덕턴스는 "얼마나 잘 통하는가"예요. 100 Ω 이면 G = 1/100 = 0.01 S. ℧ 는 Ω 을 뒤집은 기호예요.',
    },
    {
      id: 'l-energy-mc',
      given: '인덕턴스 L 인 코일에 전류 I 가 흐를 때 저장되는 에너지는?',
      options: [
        { text: '½·L·I² [J]', correct: true },
        { text: 'L·I [J]', correct: false },
        { text: '½·C·V² [J]', correct: false },
        { text: 'I²·R·t [J]', correct: false },
      ],
      explain: 'W = ∫ v·i dt 에 v = L·di/dt 를 넣으면 L∫ i di = ½LI². L·I 는 에너지가 아니라 자속 Φ 예요.',
    },
    {
      id: 'c-energy-mc',
      given: '정전용량 C 인 커패시터에 전압 V 가 걸려 있을 때 저장되는 에너지는?',
      options: [
        { text: '½·C·V² [J]', correct: true },
        { text: 'C·V [J]', correct: false },
        { text: '½·L·I² [J]', correct: false },
        { text: 'V²·t / R [J]', correct: false },
      ],
      explain: 'W = ∫ v·i dt 에 i = C·dv/dt 를 넣으면 C∫ v dv = ½CV². C·V 는 에너지가 아니라 전하량 Q 예요.',
    },
    {
      id: 'double-i-energy',
      given: '같은 코일에 흐르는 전류를 2배로 늘리면 자속 Φ 와 저장 에너지 W 는?',
      options: [
        { text: 'Φ 는 2배, W 는 4배', correct: true },
        { text: '둘 다 2배', correct: false },
        { text: 'Φ 는 4배, W 는 2배', correct: false },
        { text: '둘 다 그대로', correct: false },
      ],
      explain: 'Φ = LI 라 전류에 정비례(2배), W = ½LI² 는 전류의 제곱에 비례(4배). 커패시터도 같아요: Q = CV 는 2배, ½CV² 는 4배.',
    },
    {
      id: 'c-like-battery',
      given: '커패시터를 "작은 배터리"에 비유하는 이유는?',
      options: [
        { text: '전압을 걸면 전하를 담아 두었다가(충전) 내보낼(방전) 수 있어서', correct: true },
        { text: '스스로 전기를 만들어 내서', correct: false },
        { text: '에너지를 열로 바꿔서', correct: false },
      ],
      explain: 'Q = CV: 전압이 높을수록, 그릇(C)이 클수록 전하를 많이 담아요. 다만 화학 배터리와 달리 스스로 전기를 만들지는 못해요.',
    },
  ],
  calc: [
    {
      id: 'conductance',
      make: () => {
        const askG = pick([true, false]);
        if (askG) {
          const R = pick([10, 20, 50, 100, 250]);
          return {
            prompt: `저항이 ${R} Ω 인 소자의 컨덕턴스 G 는?`,
            unit: 'S',
            answer: 1 / R,
            inputHint: '예: 0.02 또는 20m',
            steps: ['G = 1 / R (단위 S, 지멘스 = ℧)', `G = 1 / ${R} = ${n(1 / R)} S`],
          };
        }
        const G = pick([0.5, 0.25, 0.1, 0.02]);
        return {
          prompt: `컨덕턴스가 ${G} S 인 소자의 저항 R 은?`,
          unit: 'Ω',
          answer: 1 / G,
          steps: ['R = 1 / G', `R = 1 / ${G} = ${n(1 / G)} Ω`],
        };
      },
    },
    {
      id: 'r-energy',
      make: () => {
        const V = pick([10, 12, 20, 100]);
        const R = pick([10, 20, 50, 100]);
        const t = pick([10, 60, 100]);
        const W = (V * V * t) / R;
        return {
          prompt: `그림처럼 ${V} V 직류 전원에 ${R} Ω 저항을 ${t}초 동안 연결했다. 저항이 열로 소비한 에너지는?`,
          unit: 'J',
          answer: W,
          inputHint: '예: 1200 또는 1.2k',
          steps: [
            'W = P·t, P = V·I = I²R = V²/R',
            `I = ${V}/${R} = ${n(V / R)} A,  P = V²/R = ${V}²/${R} = ${n((V * V) / R)} W`,
            `W = ${n((V * V) / R)} × ${t} = ${n(W)} J`,
          ],
          figure: circuitFigure(
            ladder({
              source: { kind: 'dcsource', value: V, text: `${V} V` },
              series: [],
              shunt: [{ kind: 'resistor', value: R, text: `${R} Ω` }],
            }),
          ),
        };
      },
    },
    {
      id: 'l-energy',
      make: () => {
        const V = pick([6, 10, 12, 20]);
        const R = pick([2, 4, 5, 10]);
        const L = pick([0.1, 0.2, 0.5, 1]);
        const I = V / R;
        const W = 0.5 * L * I * I;
        return {
          prompt: `그림처럼 ${V} V 직류에 ${R} Ω 저항과 ${e(L, 'H')} 코일을 직렬로 연결하고 충분히 시간이 지났다. 코일에 저장된 에너지는?`,
          unit: 'J',
          answer: W,
          steps: [
            '직류에서 코일은 전선처럼 동작 → 전류는 저항만으로 정해짐',
            `I = V/R = ${V}/${R} = ${n(I)} A`,
            `W = ½·L·I² = ½ × ${L} × ${n(I)}² = ${n(W)} J`,
          ],
          figure: circuitFigure(
            ladder({
              source: { kind: 'dcsource', value: V, text: `${V} V` },
              series: [{ kind: 'resistor', value: R, text: `${R} Ω` }],
              shunt: [{ kind: 'inductor', value: L, text: e(L, 'H') }],
            }),
          ),
        };
      },
    },
    {
      id: 'c-energy',
      make: () => {
        const V = pick([10, 12, 50, 100]);
        const C = pick([10e-6, 100e-6, 1000e-6]);
        const W = 0.5 * C * V * V;
        return {
          prompt: `그림처럼 ${V} V 직류에 저항과 ${e(C, 'F')} 커패시터를 연결하고 충분히 충전했다. 커패시터에 저장된 에너지는?`,
          unit: 'J',
          answer: W,
          inputHint: '예: 0.5 또는 500m',
          steps: [
            '충전이 끝나면 전류 0 → 저항 전압 0 → 커패시터 전압 = 전원 전압',
            `V_C = ${V} V`,
            `W = ½·C·V² = ½ × ${e(C, 'F')} × ${V}² = ${n(W)} J`,
          ],
          figure: circuitFigure(
            ladder({
              source: { kind: 'dcsource', value: V, text: `${V} V` },
              series: [{ kind: 'resistor', value: 1000, text: '1 kΩ' }],
              shunt: [{ kind: 'capacitor', value: C, text: e(C, 'F') }],
            }),
          ),
        };
      },
    },
    {
      id: 'flux',
      make: () => {
        const L = pick([0.01, 0.05, 0.2, 0.5]);
        const I = pick([2, 4, 5, 10]);
        return {
          prompt: `인덕턴스 ${e(L, 'H')} 인 코일에 ${I} A 가 흐를 때 만들어지는 자속 Φ 는?`,
          unit: 'Wb',
          answer: L * I,
          steps: ['Φ = L·I (자속은 전류에 비례, 비례상수가 L)', `Φ = ${L} × ${I} = ${n(L * I)} Wb`],
        };
      },
    },
    {
      id: 'charge',
      make: () => {
        const C = pick([1e-6, 10e-6, 47e-6, 100e-6]);
        const V = pick([5, 10, 50, 100]);
        return {
          prompt: `${e(C, 'F')} 커패시터에 ${V} V 를 걸었을 때 저장되는 전하량 Q 는?`,
          unit: 'C',
          answer: C * V,
          inputHint: '예: 0.001 또는 1m',
          steps: ['Q = C·V (전하량은 전압에 비례, 비례상수 = 그릇 크기 C)', `Q = ${e(C, 'F')} × ${V} = ${e(C * V, 'C')}`],
        };
      },
    },
    {
      id: 'g-l-didt',
      make: () => {
        const L = pick([0.01, 0.05, 0.1]);
        const I1 = pick([1, 2, 5]);
        const T1 = pick([5, 10, 20]);
        const slope = I1 / (T1 / 1000);
        const v = L * slope;
        return {
          prompt: `그래프처럼 ${e(L, 'H')} 코일의 전류가 일정하게 늘어나고 있다. 이 동안 코일 양단에 걸리는 전압은?`,
          unit: 'V',
          answer: v,
          tolPct: 3,
          steps: [
            `그래프 기울기: ${T1} ms 동안 ${I1} A 증가 → di/dt = ${I1} / ${T1 / 1000} = ${n(slope)} A/s`,
            `v = L·di/dt = ${L} × ${n(slope)} = ${n(v)} V`,
            '전류가 일정하면(기울기 0) 코일 전압은 0 — 코일은 "변화"에만 반응',
          ],
          figure: rampFigure('i [A]', I1, T1),
        };
      },
    },
    {
      id: 'g-c-dvdt',
      make: () => {
        const C = pick([1e-6, 10e-6, 100e-6]);
        const V1 = pick([5, 10, 20]);
        const T1 = pick([1, 2, 5]);
        const slope = V1 / (T1 / 1000);
        const i = C * slope;
        return {
          prompt: `그래프처럼 ${e(C, 'F')} 커패시터의 전압이 일정하게 늘어나고 있다. 이 동안 흐르는 충전 전류는?`,
          unit: 'A',
          answer: i,
          tolPct: 3,
          inputHint: '예: 0.1 또는 100m',
          steps: [
            `그래프 기울기: ${T1} ms 동안 ${V1} V 증가 → dv/dt = ${V1} / ${T1 / 1000} = ${n(slope)} V/s`,
            `i = C·dv/dt = ${e(C, 'F')} × ${n(slope)} = ${e(i, 'A')}`,
            '전압이 일정하면(기울기 0) 전류는 0 — 그래서 직류에선 커패시터에 전류가 안 흘러요',
          ],
          figure: rampFigure('v [V]', V1, T1),
        };
      },
    },
  ],
};

// ── 4-2
const CH4B: Chapter = {
  id: 'rlc-response',
  no: 4,
  label: '4-2',
  title: '수동소자의 응답 — 전압·전류·위상',
  summary:
    'R 은 전압·전류가 같은 위상(동상), L 은 전류가 90° 뒤지고(지상, V = X_L·I), C 는 전류가 90° 앞서요(진상, I = ωC·V). sin 을 미분하면 cos(+90°), 적분하면 −cos(−90°) 이 되는 게 이유예요.',
  math: [
    { sub: 'phase', label: 'R·L·C 위상 관계' },
    { sub: 'derivative', label: '미분과 AC' },
    { sub: 'integral', label: '적분과 AC' },
  ],
  mc: [
    {
      id: 'l-phase',
      given: '인덕터만 있는 회로에 사인파 전압을 걸었다. 전류는 전압에 비해?',
      options: [
        { text: '90° 뒤진다', correct: true },
        { text: '90° 앞선다', correct: false },
        { text: '같은 위상이다', correct: false },
        { text: '180° 반대다', correct: false },
      ],
      explain: '인덕터는 전류 변화를 늦추니까 전류가 전압보다 늦게(90°) 따라와요. (외우기: ELI — L 에선 E(전압)가 I 보다 먼저)',
    },
    {
      id: 'c-phase',
      given: '커패시터만 있는 회로에 사인파 전압을 걸었다. 전류는 전압에 비해?',
      options: [
        { text: '90° 앞선다', correct: true },
        { text: '90° 뒤진다', correct: false },
        { text: '같은 위상이다', correct: false },
      ],
      explain: '커패시터는 전하가 먼저 들어와야(전류) 전압이 쌓여요. 그래서 전류가 90° 앞섭니다. (외우기: ICE — C 에선 I 가 E 보다 먼저)',
    },
    {
      id: 'lag-lead-term',
      given: '"지상"과 "진상"에 대한 설명으로 맞는 것은?',
      options: [
        { text: 'L 만의 회로는 전류가 뒤지니 지상, C 만의 회로는 전류가 앞서니 진상', correct: true },
        { text: 'L 만의 회로는 진상, C 만의 회로는 지상', correct: false },
        { text: '저항만의 회로가 지상이다', correct: false },
      ],
      explain: '지상(遲相) = 전류가 늦은 것, 진상(進相) = 전류가 앞선 것. 기준은 항상 "전압에 대한 전류"예요.',
    },
    {
      id: 'diff-sin',
      given: 'sin ωt 를 시간으로 미분하면? (인덕터 전압 v = L·di/dt 를 구할 때 필요)',
      options: [
        { text: 'ω·cos ωt  = ω·sin(ωt + 90°)', correct: true },
        { text: '−ω·cos ωt', correct: false },
        { text: '(1/ω)·cos ωt', correct: false },
        { text: 'sin ωt 그대로', correct: false },
      ],
      explain: '그래서 i = Im·sin ωt 를 넣으면 v = ωL·Im·sin(ωt + 90°) → 전압이 90° 앞섬(= 전류가 90° 뒤짐), 크기는 ωL 배.',
    },
    {
      id: 'int-sin',
      given: 'sin ωt 를 시간으로 적분하면? (커패시터 전압 v = (1/C)∫i dt 를 구할 때 필요)',
      options: [
        { text: '−(1/ω)·cos ωt  = (1/ω)·sin(ωt − 90°)', correct: true },
        { text: 'ω·cos ωt', correct: false },
        { text: '(1/ω)·cos ωt', correct: false },
      ],
      explain: '그래서 i = Im·sin ωt 면 v = (Im/ωC)·sin(ωt − 90°) → 전압이 90° 뒤짐(= 전류가 90° 앞섬), 크기는 1/ωC 배.',
    },
    {
      id: 'v-eq-xl',
      given: '인덕터만 있는 회로에서 실효값 전압 V 와 전류 I 의 관계는?',
      options: [
        { text: 'V = ωL·I = X_L·I', correct: true },
        { text: 'V = I / (ωL)', correct: false },
        { text: 'V = L·I', correct: false },
      ],
      explain: '옴의 법칙에서 R 자리에 X_L = ωL 이 들어가요. 커패시터는 V = I/(ωC) = X_C·I, 즉 I = ωC·V.',
    },
    {
      id: 'g-which-l',
      given: '소자 하나만 연결된 회로의 파형이다. 이 소자는?',
      options: [
        { text: '인덕터 L — 전류가 90° 뒤진다', correct: true },
        { text: '커패시터 C — 전류가 90° 앞선다', correct: false },
        { text: '저항 R — 같은 위상', correct: false },
      ],
      explain: '파랑(전류)이 빨강(전압)보다 90° 오른쪽, 즉 늦게 출발해요. 전류가 뒤지는 소자는 인덕터입니다.',
      reverse: true,
      figure: vi(-90),
    },
    {
      id: 'g-which-c',
      given: '소자 하나만 연결된 회로의 파형이다. 이 소자는?',
      options: [
        { text: '커패시터 C — 전류가 90° 앞선다', correct: true },
        { text: '인덕터 L — 전류가 90° 뒤진다', correct: false },
        { text: '저항 R — 같은 위상', correct: false },
      ],
      explain: '파랑(전류)이 빨강(전압)보다 90° 왼쪽, 즉 먼저 출발해요. 전류가 앞서는 소자는 커패시터입니다.',
      reverse: true,
      figure: vi(90),
    },
    {
      id: 'g-which-r',
      given: '소자 하나만 연결된 회로의 파형이다. 이 소자는?',
      options: [
        { text: '저항 R — 전압과 전류가 같은 위상', correct: true },
        { text: '인덕터 L', correct: false },
        { text: '커패시터 C', correct: false },
      ],
      explain: '두 파형이 같은 순간에 0 을 지나고 같은 순간에 꼭대기에 닿아요. 위상차 0 → 저항.',
      reverse: true,
      figure: vi(0),
    },
    {
      id: 'g-phasor-l',
      given: '페이저도에서 V 는 0°, I 는 −90° 에 있다. 어떤 소자 하나만 있는 회로일까?',
      options: [
        { text: '인덕터', correct: true },
        { text: '커패시터', correct: false },
        { text: '저항', correct: false },
      ],
      explain: '전류 페이저가 전압보다 90° 시계 방향(뒤쪽)에 있으니 전류가 90° 뒤진다 → 인덕터.',
      figure: {
        type: 'phasor',
        maxMag: 10,
        ringStep: 5,
        unit: '',
        vecs: [
          { mag: 10, deg: 0, label: 'V', tone: 'v' },
          { mag: 6, deg: -90, label: 'I', tone: 'i' },
        ],
      },
    },
  ],
  calc: [
    {
      id: 'r-only-im',
      make: () => {
        const Vm = pick([10, 100, 200, 311]);
        const R = pick([10, 50, 100]);
        return {
          prompt: `그림처럼 v(t) = ${Vm} · sin ωt [V] 를 ${R} Ω 저항에 걸었다. 전류의 최대값 Im 은?`,
          unit: 'A',
          answer: Vm / R,
          steps: [
            '저항은 위상을 바꾸지 않아서 매 순간 V = I·R 이 그대로 성립',
            `Im = Vm / R = ${Vm} / ${R} = ${n(Vm / R)} A`,
            `→ i(t) = ${n(Vm / R)} · sin ωt (전압과 같은 위상)`,
          ],
          figure: circuitFigure(
            ladder({
              source: { kind: 'acsource', value: Vm, freqHz: 60, text: `Vm = ${Vm} V` },
              series: [],
              shunt: [{ kind: 'resistor', value: R, text: `${R} Ω` }],
            }),
          ),
        };
      },
    },
    {
      id: 'l-only-im',
      make: () => {
        const Vm = pick([10, 100]);
        const f = pick([50, 60]);
        const L = pick([0.1, 0.2, 0.5]);
        const XL = TWO_PI * f * L;
        return {
          prompt: `그림처럼 최대값 ${Vm} V, ${f} Hz 전압을 ${e(L, 'H')} 인덕터에 걸었다. 전류의 최대값 Im 은?`,
          unit: 'A',
          answer: Vm / XL,
          steps: [
            `X_L = 2πfL = 2π × ${f} × ${L} = ${n(XL, 4)} Ω`,
            `Im = Vm / X_L = ${Vm} / ${n(XL, 4)} = ${e(Vm / XL, 'A')}`,
            '전류는 전압보다 90° 뒤진다 (지상)',
          ],
          figure: circuitFigure(
            ladder({
              source: { kind: 'acsource', value: Vm, freqHz: f, text: `${Vm} V · ${f} Hz` },
              series: [],
              shunt: [{ kind: 'inductor', value: L, text: e(L, 'H') }],
            }),
          ),
        };
      },
    },
    {
      id: 'c-only-im',
      make: () => {
        const Vm = pick([10, 100]);
        const f = pick([60, 1000]);
        const C = pick([1e-6, 10e-6]);
        const XC = 1 / (TWO_PI * f * C);
        return {
          prompt: `그림처럼 최대값 ${Vm} V, ${e(f, 'Hz')} 전압을 ${e(C, 'F')} 커패시터에 걸었다. 전류의 최대값 Im 은?`,
          unit: 'A',
          answer: Vm / XC,
          steps: [
            `X_C = 1/(2πfC) = ${n(XC, 4)} Ω`,
            `Im = Vm / X_C = ${Vm} / ${n(XC, 4)} = ${e(Vm / XC, 'A')}`,
            '전류는 전압보다 90° 앞선다 (진상)',
          ],
          figure: circuitFigure(
            ladder({
              source: { kind: 'acsource', value: Vm, freqHz: f, text: `${Vm} V · ${e(f, 'Hz')}` },
              series: [],
              shunt: [{ kind: 'capacitor', value: C, text: e(C, 'F') }],
            }),
          ),
        };
      },
    },
    {
      id: 'i-rms-c',
      make: () => {
        const V = pick([100, 220]);
        const f = 60;
        const C = pick([10e-6, 20e-6, 50e-6]);
        const I = TWO_PI * f * C * V;
        return {
          prompt: `그림처럼 실효값 ${V} V, 60 Hz 전원에 ${e(C, 'F')} 커패시터만 연결했다. 흐르는 전류(실효값)는?`,
          unit: 'A',
          answer: I,
          steps: ['커패시터만의 회로: I = V / X_C = ωC·V', `I = 2π × 60 × ${e(C, 'F')} × ${V} = ${n(I)} A (전압보다 90° 앞섬)`],
          figure: circuitFigure(
            ladder({
              source: { kind: 'acsource', value: V * Math.SQRT2, freqHz: f, text: `${V} V(실효) · 60 Hz` },
              series: [],
              shunt: [{ kind: 'capacitor', value: C, text: e(C, 'F') }],
            }),
          ),
        };
      },
    },
    {
      id: 'v-rms-l',
      make: () => {
        const I = pick([2, 5, 10]);
        const f = pick([50, 60]);
        const L = pick([0.02, 0.05, 0.1]);
        const V = TWO_PI * f * L * I;
        return {
          prompt: `${e(L, 'H')} 코일에 ${f} Hz, 실효값 ${I} A 의 전류가 흐른다. 코일 양단 전압(실효값)은?`,
          unit: 'V',
          answer: V,
          steps: [`X_L = ωL = 2π × ${f} × ${L} = ${n(TWO_PI * f * L, 4)} Ω`, `V = X_L·I = ${n(TWO_PI * f * L, 4)} × ${I} = ${n(V)} V`],
        };
      },
    },
    {
      id: 'v-phase-from-i',
      make: () => {
        const el = pick(['R', 'L', 'C'] as const);
        const a = pick([0, 30, -30, 60]);
        const shift = el === 'R' ? 0 : el === 'L' ? 90 : -90;
        const th = normDeg(a + shift);
        const name = el === 'R' ? '저항' : el === 'L' ? '인덕터' : '커패시터';
        return {
          prompt: `${name}만 있는 회로에 i = Im·sin(${signedDegTerm(a)}) 가 흐른다. 양단 전압을 v = Vm·sin(ωt + θ) 로 쓸 때 θ 는 몇 도?`,
          unit: '°',
          answer: th,
          check: 'angle',
          steps: [
            el === 'R'
              ? '저항: 전압과 전류가 같은 위상 → 각도 그대로'
              : el === 'L'
                ? '인덕터: v = L·di/dt, sin 을 미분하면 +90° → 전압이 전류보다 90° 앞섬'
                : '커패시터: v = (1/C)∫i dt, sin 을 적분하면 −90° → 전압이 전류보다 90° 뒤짐',
            `θ = ${a}° ${shift >= 0 ? '+' : '−'} ${Math.abs(shift)}° = ${th}°`,
          ],
        };
      },
    },
  ],
};

// ─────────────────────────────────────────────────────────────
// 5. 리액턴스
// ─────────────────────────────────────────────────────────────
const CH5: Chapter = {
  id: 'reactance',
  no: 5,
  title: '리액턴스 — 주파수에 따라 변하는 저항',
  summary: 'X_L = 2πfL 은 주파수에 비례, X_C = 1/(2πfC) 는 반비례. 주파수를 바꾸면 L 과 C 가 반대로 움직여요.',
  math: [{ sub: 'derivative', label: '미분과 AC' }],
  mc: [
    {
      id: 'double-f',
      given: '주파수를 2배로 올리면 X_L 과 X_C 는?',
      options: [
        { text: 'X_L 은 2배, X_C 는 절반', correct: true },
        { text: 'X_L 은 절반, X_C 는 2배', correct: false },
        { text: '둘 다 2배', correct: false },
        { text: '둘 다 그대로', correct: false },
      ],
      explain: 'X_L = 2πfL 은 f 에 비례, X_C = 1/(2πfC) 는 f 에 반비례해요.',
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
      reverse: true,
    },
    {
      id: 'cap-current-up',
      given: '전압 크기는 그대로 두고 주파수만 올렸더니, 어떤 소자 하나에 흐르는 전류가 점점 커졌다. 이 소자는?',
      options: [
        { text: '커패시터 — 주파수가 오르면 X_C 가 작아져서', correct: true },
        { text: '인덕터 — 주파수가 오르면 X_L 이 작아져서', correct: false },
        { text: '저항 — 주파수가 오르면 R 이 작아져서', correct: false },
      ],
      explain: 'X_C = 1/(2πfC) 라 주파수가 오를수록 커패시터의 방해가 줄어 전류가 커져요. 인덕터는 반대로 전류가 줄고, 저항은 주파수와 무관합니다.',
      reverse: true,
    },
    {
      id: 'xl-zero',
      given: '인덕터의 리액턴스 X_L 이 0 이 되는 경우는?',
      options: [
        { text: '주파수가 0 일 때 (직류)', correct: true },
        { text: '주파수가 아주 높을 때', correct: false },
        { text: '전압이 0 일 때', correct: false },
      ],
      explain: 'X_L = 2πfL 이라 f = 0 이면 0. 그래서 직류에서 인덕터는 전선과 같아요.',
    },
    {
      id: 'x-unit',
      given: '리액턴스의 단위는?',
      options: [
        { text: 'Ω — 저항처럼 "전압 ÷ 전류" 이니까', correct: true },
        { text: 'H', correct: false },
        { text: 'F', correct: false },
        { text: 'rad/s', correct: false },
      ],
      explain: '리액턴스도 "얼마나 전류를 막는가"라서 V/I, 즉 Ω 단위예요. H·F 는 L·C 자체의 단위입니다.',
    },
    {
      id: 'g-xy-which',
      given: '그래프처럼 주파수가 오를수록 작아지는 리액턴스는?',
      options: [
        { text: 'X_C (커패시터)', correct: true },
        { text: 'X_L (인덕터)', correct: false },
        { text: 'R (저항)', correct: false },
      ],
      explain: 'X_C = 1/(2πfC) 는 f 에 반비례라 이런 곡선(반비례)을 그려요. X_L 은 원점을 지나는 직선, R 은 수평선입니다.',
      figure: {
        type: 'xy',
        xLabel: 'f [Hz]',
        yLabel: 'X [Ω]',
        xMax: 1000,
        xStep: 200,
        yMax: 1000,
        yStep: 200,
        curve: 'inverse',
        k: 100000,
      },
    },
    {
      id: 'g-xy-line',
      given: '그래프처럼 원점을 지나는 직선으로 커지는 리액턴스는?',
      options: [
        { text: 'X_L (인덕터)', correct: true },
        { text: 'X_C (커패시터)', correct: false },
        { text: 'R (저항)', correct: false },
      ],
      explain: 'X_L = 2πfL 은 f 에 정비례라 원점을 지나는 직선이에요. 기울기 = 2πL.',
      figure: {
        type: 'xy',
        xLabel: 'f [Hz]',
        yLabel: 'X [Ω]',
        xMax: 1000,
        xStep: 200,
        yMax: 500,
        yStep: 100,
        curve: 'line',
        k: 0.5,
      },
    },
    {
      id: 'x-notation',
      given: 'R = 30 Ω 에 리액턴스 40 Ω 이 직렬로 붙었다. 인덕터일 때와 커패시터일 때 임피던스 Z 를 바르게 쓴 것은?',
      options: [
        { text: '인덕터: 30 + j40 Ω,  커패시터: 30 − j40 Ω', correct: true },
        { text: '인덕터: 30 − j40 Ω,  커패시터: 30 + j40 Ω', correct: false },
        { text: '둘 다 30 + j40 Ω', correct: false },
        { text: '둘 다 70 Ω', correct: false },
      ],
      explain:
        '리액턴스는 저항과 90° 어긋난 방향이라 j 를 붙여 따로 써요. 인덕터(유도성)는 +j 쪽이라 R + jX_L, 커패시터(용량성)는 −j 쪽이라 R − jX_C. 그냥 더해 70 Ω 이라고 하면 안 돼요.',
      concept: '관련 개념: 유도성 Z = R + jX_L, 용량성 Z = R − jX_C',
    },
    {
      id: 'one-over-j',
      given: '커패시터의 임피던스 Z_C = 1/(jωC) 를 −jX_C 로 쓰는 이유는?',
      options: [
        { text: '1/j = −j 이기 때문 (j·j = −1 이라 1/j = j/(j·j) = j/(−1) = −j)', correct: true },
        { text: '커패시터는 전기를 반대로 흘려서', correct: false },
        { text: '1/j = j 이고, 부호는 관례로 붙인 것', correct: false },
        { text: 'X_C 가 항상 음수라서', correct: false },
      ],
      explain:
        '분자·분모에 j 를 곱하면 1/j = j/j² = j/(−1) = −j. 그래서 1/(jωC) = −j·1/(ωC) = −jX_C. X_C 자체는 양수이고, −j 는 "전류보다 전압이 90° 뒤진다"는 방향을 뜻해요.',
      concept: '관련 개념: j² = −1, 1/j = −j',
    },
  ],
  calc: [
    {
      id: 'xl',
      make: () => {
        const f = pick([50, 60, 1000]);
        const L = pick([0.01, 0.05, 0.1, 0.2]);
        const X = TWO_PI * f * L;
        return {
          prompt: `그림의 ${e(L, 'H')} 인덕터에 ${e(f, 'Hz')} 교류를 걸었다. 유도성 리액턴스 X_L 은?`,
          unit: 'Ω',
          answer: X,
          steps: ['X_L = 2πfL', `X_L = 2π × ${f} × ${L} = ${e(X, 'Ω')}`],
          figure: circuitFigure(
            ladder({
              source: { kind: 'acsource', value: 10, freqHz: f, text: e(f, 'Hz') },
              series: [],
              shunt: [{ kind: 'inductor', value: L, text: e(L, 'H') }],
            }),
          ),
        };
      },
    },
    {
      id: 'xc',
      make: () => {
        const f = pick([60, 1000, 10000]);
        const C = pick([1e-6, 10e-6, 100e-9, 47e-6]);
        const X = 1 / (TWO_PI * f * C);
        return {
          prompt: `그림의 ${e(C, 'F')} 커패시터에 ${e(f, 'Hz')} 교류를 걸었다. 용량성 리액턴스 X_C 는?`,
          unit: 'Ω',
          answer: X,
          inputHint: '예: 159 또는 1.59k',
          steps: ['X_C = 1 / (2πfC)', `X_C = 1 / (2π × ${f} × ${e(C, 'F')}) = ${e(X, 'Ω')}`],
          figure: circuitFigure(
            ladder({
              source: { kind: 'acsource', value: 10, freqHz: f, text: e(f, 'Hz') },
              series: [],
              shunt: [{ kind: 'capacitor', value: C, text: e(C, 'F') }],
            }),
          ),
        };
      },
    },
    {
      id: 'x-scale',
      make: () => {
        const X = pick([10, 20, 50, 100]);
        const k = pick([2, 3, 0.5]);
        const isL = pick([true, false]);
        const ans = isL ? X * k : X / k;
        return {
          prompt: `${isL ? 'X_L' : 'X_C'} = ${X} Ω 이었다. 주파수를 ${k}배로 바꾸면 ${isL ? 'X_L' : 'X_C'} 는?`,
          unit: 'Ω',
          answer: ans,
          steps: isL
            ? ['X_L = 2πfL 은 f 에 비례', `${X} × ${k} = ${n(ans)} Ω`]
            : ['X_C = 1/(2πfC) 는 f 에 반비례', `${X} ÷ ${k} = ${n(ans)} Ω`],
        };
      },
    },
    {
      id: 'f-for-xl',
      make: () => {
        const L = pick([0.01, 0.05, 0.1]);
        const X = pick([100, 314, 628]);
        const f = X / (TWO_PI * L);
        return {
          prompt: `${e(L, 'H')} 인덕터의 리액턴스가 ${X} Ω 이 되는 주파수 f 는?`,
          unit: 'Hz',
          answer: f,
          steps: ['X_L = 2πfL → f = X_L / (2πL)', `f = ${X} / (2π × ${L}) = ${e(f, 'Hz')}`],
          figure: circuitFigure(
            ladder({
              source: { kind: 'acsource', value: 10, freqHz: f, text: 'f = ?' },
              series: [],
              shunt: [{ kind: 'inductor', value: L, text: e(L, 'H') }],
            }),
          ),
        };
      },
    },
    {
      id: 'c-for-xc',
      make: () => {
        const f = pick([60, 1000]);
        const X = pick([100, 1000]);
        const C = 1 / (TWO_PI * f * X);
        return {
          prompt: `${e(f, 'Hz')} 에서 리액턴스가 ${e(X, 'Ω')} 인 커패시터의 용량 C 는?`,
          unit: 'F',
          answer: C,
          inputHint: '예: 26.5µ 또는 2.65e-5 (µ = u 로 써도 돼요)',
          steps: ['X_C = 1/(2πfC) → C = 1 / (2πf·X_C)', `C = 1 / (2π × ${f} × ${X}) = ${e(C, 'F')}`],
          figure: circuitFigure(
            ladder({
              source: { kind: 'acsource', value: 10, freqHz: f, text: e(f, 'Hz') },
              series: [],
              shunt: [{ kind: 'capacitor', value: C, text: 'C = ?' }],
            }),
          ),
        };
      },
    },
    {
      id: 'g-xl-slope',
      make: () => {
        const X1000 = pick([100, 200, 300, 400, 500]);
        const L = X1000 / (TWO_PI * 1000);
        return {
          prompt: '그래프는 어떤 인덕터의 X_L 을 주파수에 따라 그린 것이다. f = 1000 Hz 에서 X_L 을 읽고 인덕턴스 L 을 구하라.',
          unit: 'H',
          answer: L,
          tolPct: 4,
          inputHint: '예: 0.0318 또는 31.8m',
          steps: [`그래프에서 f = 1000 Hz 일 때 X_L = ${X1000} Ω`, `L = X_L / (2πf) = ${X1000} / (2π × 1000) = ${e(L, 'H')}`],
          figure: {
            type: 'xy',
            xLabel: 'f [Hz]',
            yLabel: 'X_L [Ω]',
            xMax: 1000,
            xStep: 200,
            yMax: X1000,
            yStep: X1000 / 5,
            curve: 'line',
            k: X1000 / 1000,
          },
        };
      },
    },
    {
      id: 'g-xc-read',
      make: () => {
        const fr = pick([200, 500]);
        const Xr = pick([100, 200, 400]);
        const C = 1 / (TWO_PI * fr * Xr);
        return {
          prompt: `그래프는 어떤 커패시터의 X_C 를 주파수에 따라 그린 것이다. f = ${fr} Hz 에서 X_C 를 읽고 용량 C 를 구하라.`,
          unit: 'F',
          answer: C,
          tolPct: 4,
          inputHint: '예: 1.59µ (µ = u 로 써도 돼요)',
          steps: [`그래프에서 f = ${fr} Hz 일 때 X_C = ${Xr} Ω`, `C = 1 / (2πf·X_C) = 1 / (2π × ${fr} × ${Xr}) = ${e(C, 'F')}`],
          figure: {
            type: 'xy',
            xLabel: 'f [Hz]',
            yLabel: 'X_C [Ω]',
            xMax: 1000,
            xStep: 100,
            yMax: 1000,
            yStep: 100,
            curve: 'inverse',
            k: fr * Xr,
          },
        };
      },
    },
  ],
};

// ─────────────────────────────────────────────────────────────
// 6. 임피던스와 위상각
// ─────────────────────────────────────────────────────────────
/** R 과 순리액턴스 X(+ 유도성, − 용량성)로 만든 60 Hz 직렬 회로 */
function rxCircuit(R: number, X: number, opts: { vPeak?: number; srcText?: string; rText?: string; xText?: string } = {}) {
  const f = 60;
  const xPart =
    X >= 0
      ? { kind: 'inductor' as const, value: lFor(X, f), text: opts.xText ?? `X_L = ${X} Ω` }
      : { kind: 'capacitor' as const, value: cFor(-X, f), text: opts.xText ?? `X_C = ${-X} Ω` };
  return circuitFigure(
    ladder({
      source: { kind: 'acsource', value: opts.vPeak ?? 10, freqHz: f, text: opts.srcText ?? '60 Hz' },
      series: [{ kind: 'resistor', value: R, text: opts.rText ?? `${R} Ω` }],
      shunt: [xPart],
    }),
  );
}

const CH6: Chapter = {
  id: 'impedance',
  no: 6,
  label: '6-1',
  title: '직렬 회로 — 임피던스와 위상각',
  summary:
    'Z = R + jX. 크기 |Z| = √(R² + X²), 위상각 φ = arctan(X/R). X > 0 이면 유도성(전압이 앞섬), X < 0 이면 용량성. 역률 cosθ = R/|Z| = V_R/V, 소자 전압은 벡터로 더한다.',
  math: [
    { sub: 'arctan', label: '역삼각함수 & 위상각' },
    { sub: 'complex', label: '복소수 & 페이저' },
  ],
  problemTopics: ['rlc-series'],
  mc: [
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
      reverse: true,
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
      reverse: true,
    },
    {
      id: 'neg-x',
      given: '임피던스가 Z = 40 − j30 Ω 로 나왔다. 이 회로는?',
      options: [
        { text: '용량성 (허수부가 음수 → X_C 가 더 큼)', correct: true },
        { text: '유도성 (허수부가 양수)', correct: false },
        { text: '공진 상태', correct: false },
      ],
      explain: 'Z = R + j(X_L − X_C). 허수부 −30 은 X_C 가 X_L 보다 30 Ω 크다는 뜻이라 용량성이에요. |Z| = √(40² + 30²) = 50 Ω.',
    },
    {
      id: 'z-hyp',
      given: '임피던스 삼각형(밑변 R, 높이 X)에서 빗변은 무엇일까?',
      options: [
        { text: '임피던스 크기 |Z|', correct: true },
        { text: '위상각 φ', correct: false },
        { text: 'R + X', correct: false },
      ],
      explain: '피타고라스: |Z| = √(R² + X²). 그래서 |Z| 는 R + X 보다 항상 작거나 같아요.',
    },
    {
      id: 'phi-45',
      given: '직렬 회로에서 R = X 이면 위상각 φ 는?',
      options: [
        { text: '45°', correct: true },
        { text: '90°', correct: false },
        { text: '0°', correct: false },
        { text: '60°', correct: false },
      ],
      explain: 'φ = arctan(X/R) = arctan(1) = 45°.',
    },
    {
      id: 'g-vi-cap',
      given: '페이저도는 직렬 회로의 전압 V 와 전류 I 다. 이 회로는?',
      options: [
        { text: '용량성 — 전류가 전압보다 앞선다', correct: true },
        { text: '유도성 — 전류가 전압보다 뒤진다', correct: false },
        { text: '순저항 — 같은 위상', correct: false },
      ],
      explain: 'I 가 V 보다 반시계 방향(앞쪽) 30° 에 있으니 전류가 앞서요 → 용량성 (φ = −30°).',
      reverse: true,
      figure: {
        type: 'phasor',
        maxMag: 10,
        ringStep: 5,
        unit: '',
        vecs: [
          { mag: 10, deg: 0, label: 'V', tone: 'v' },
          { mag: 7, deg: 30, label: 'I', tone: 'i' },
        ],
      },
    },
    {
      id: 'x-zero',
      given: '직렬 회로에서 순리액턴스 X = X_L − X_C = 0 이면 위상각은?',
      options: [
        { text: '0° — 전압과 전류가 같은 위상(순저항처럼)', correct: true },
        { text: '90°', correct: false },
        { text: '−90°', correct: false },
      ],
      explain: 'φ = arctan(0/R) = 0°. X_L 과 X_C 가 상쇄된 이 상태가 다음 장의 공진이에요.',
    },
    {
      id: 'pf-def',
      given: '직렬 회로의 역률 cosθ 를 나타낸 식으로 옳은 것은? (θ = 전압과 전류의 위상차)',
      options: [
        { text: 'cosθ = R / |Z| = V_R / V', correct: true },
        { text: 'cosθ = |Z| / R = V / V_R', correct: false },
        { text: 'cosθ = X / R = V_X / V_R', correct: false },
        { text: 'cosθ = X / |Z|', correct: false },
      ],
      explain:
        '역률은 전압·전류 위상차의 코사인. 임피던스 삼각형(R, X, |Z|)과 전압 삼각형(V_R, V_X, V)은 닮은꼴이라 cosθ = 밑변/빗변 = R/|Z| = V_R/V 예요. 빗변이 항상 더 기니 역률은 1 이하. (X/R 은 tanθ, X/|Z| 는 sinθ)',
      concept: '관련 개념: 직렬이면 전류가 같으니 V_R = IR, V = I|Z| → V_R/V = R/|Z|',
    },
    {
      id: 'pf-lead-lag',
      given: 'R–C 직렬 회로에서 전류와 전압의 관계로 옳은 것은?',
      options: [
        { text: '전류가 전압보다 θ 만큼 앞선다(진상)', correct: true },
        { text: '전류가 전압보다 θ 만큼 뒤진다(지상)', correct: false },
        { text: '항상 같은 위상이다', correct: false },
      ],
      explain:
        'R–L 직렬은 인덕터 때문에 전류가 뒤지고(지상), R–C 직렬은 커패시터 때문에 전류가 앞서요(진상). R–L–C 는 X_L > X_C 면 지상, X_L < X_C 면 진상.',
    },
    {
      id: 'v-vector-sum',
      given:
        'R = 3 Ω, X_L = 8 Ω, X_C = 4 Ω 직렬 회로에 전류 2 A 가 흐른다. 각 소자 전압은 V_R = 6 V, V_L = 16 V, V_C = 8 V. 전원 전압은?',
      options: [
        { text: '10 V', correct: true },
        { text: '30 V', correct: false },
        { text: '14 V', correct: false },
        { text: '18 V', correct: false },
      ],
      explain:
        '교류에서 소자 전압은 방향(위상)이 달라 벡터로 더해요. V_L(+j16)과 V_C(−j8)는 반대 방향이라 상쇄되어 j8 이 남고, V = √(6² + 8²) = 10 V. 숫자만 더한 30 V 는 함정이에요. 검산: |Z| = √(3² + 4²) = 5 Ω, V = 2 × 5 = 10 V.',
      concept: '관련 개념: V = V_R + V_L + V_C 는 벡터합 → |V| = √(V_R² + (V_L − V_C)²)',
    },
  ],
  calc: [
    {
      id: 'zmag',
      make: () => {
        const [R, X0, Z] = pick(TRIPLES);
        const X = pick([1, -1]) * X0;
        return {
          prompt: `그림의 직렬 회로(R = ${R} Ω, ${X < 0 ? `X_C = ${-X} Ω` : `X_L = ${X} Ω`})의 임피던스 크기 |Z| 는?`,
          unit: 'Ω',
          answer: Z,
          steps: [
            `순리액턴스 X = ${X} Ω (${X < 0 ? '용량성' : '유도성'})`,
            `|Z| = √(R² + X²) = √(${R}² + ${X0}²) = √${R * R + X0 * X0} = ${Z} Ω`,
          ],
          figure: rxCircuit(R, X),
        };
      },
    },
    {
      id: 'phi',
      make: () => {
        const R = pick([10, 50, 100]);
        const X = Math.round(pick([1, -1]) * R * pick([1, Math.sqrt(3), 1 / Math.sqrt(3)]) * 10) / 10;
        const phi = (Math.atan2(X, R) * 180) / Math.PI;
        return {
          prompt: `그림의 직렬 회로(R = ${R} Ω, ${X < 0 ? `X_C = ${-X} Ω` : `X_L = ${X} Ω`})의 위상각 φ 는 몇 도? (용량성이면 음수)`,
          unit: '°',
          answer: phi,
          check: 'angle',
          steps: [
            `φ = arctan(X / R), X = ${X} Ω`,
            `arctan(${n(X, 4)} / ${R}) = arctan(${n(X / R, 4)}) = ${n(phi, 3)}°`,
            phi > 0 ? 'φ > 0 → 유도성 (전압이 전류보다 앞섬)' : 'φ < 0 → 용량성 (전압이 전류보다 뒤짐)',
          ],
          figure: rxCircuit(R, X),
        };
      },
    },
    {
      // 임피던스를 복소수(직각좌표형)로 주고 크기·위상각을 구하기 (예: 3 − j4 Ω 꼴)
      id: 'z-rect',
      make: () => {
        const [R, X0, Z] = pick(TRIPLES);
        const X = pick([1, -1]) * X0;
        const zs = `${R} ${X < 0 ? '−' : '+'} j${X0} Ω`;
        const kind = X < 0 ? '용량성(−j → 커패시터 쪽)' : '유도성(+j → 인덕터 쪽)';
        if (pick([true, false])) {
          return {
            prompt: `임피던스가 Z = ${zs} 일 때 크기 |Z| 는?`,
            unit: 'Ω',
            answer: Z,
            steps: [
              `실수부 = R = ${R} Ω, 허수부 = X = ${X} Ω — ${kind}`,
              `|Z| = √(R² + X²) = √(${R}² + ${X0}²) = √${R * R + X0 * X0} = ${Z} Ω`,
            ],
          };
        }
        const phi = (Math.atan2(X, R) * 180) / Math.PI;
        return {
          prompt: `임피던스가 Z = ${zs} 일 때 위상각 θ 는 몇 도? (용량성이면 음수)`,
          unit: '°',
          answer: phi,
          check: 'angle',
          steps: [
            `실수부 R = ${R}, 허수부 X = ${X} — ${kind}`,
            `tanθ = X / R = ${X} / ${R} = ${n(X / R, 4)}`,
            `θ = arctan(${n(X / R, 4)}) = ${n(phi, 3)}°`,
          ],
        };
      },
    },
    {
      id: 'rlc-z',
      make: () => {
        const [R, X, Z] = pick(TRIPLES);
        const XC = pick([10, 20, 40]);
        const XL = X + XC;
        return {
          prompt: `그림의 직렬 RLC 회로: R = ${R} Ω, X_L = ${XL} Ω, X_C = ${XC} Ω. 임피던스 크기 |Z| 는?`,
          unit: 'Ω',
          answer: Z,
          steps: [
            `순리액턴스 X = X_L − X_C = ${XL} − ${XC} = ${X} Ω`,
            `|Z| = √(R² + X²) = √(${R}² + ${X}²) = ${Z} Ω`,
          ],
          figure: circuitFigure(
            ladder({
              source: { kind: 'acsource', value: 10, freqHz: 60, text: '60 Hz' },
              series: [
                { kind: 'inductor', value: lFor(XL, 60), text: `X_L = ${XL} Ω` },
                { kind: 'capacitor', value: cFor(XC, 60), text: `X_C = ${XC} Ω` },
              ],
              shunt: [{ kind: 'resistor', value: R, text: `${R} Ω` }],
            }),
          ),
        };
      },
    },
    {
      id: 'z-current',
      make: () => {
        const [R, X, Z] = pick(TRIPLES);
        const V = pick([100, 200, 220]);
        return {
          prompt: `그림처럼 실효값 ${V} V 전원에 R = ${R} Ω, X_L = ${X} Ω 직렬 회로를 연결했다. 전류(실효값) I 는?`,
          unit: 'A',
          answer: V / Z,
          steps: [
            `|Z| = √(${R}² + ${X}²) = ${Z} Ω`,
            `I = V / |Z| = ${V} / ${Z} = ${n(V / Z)} A (전압이 실효값이면 전류도 실효값)`,
          ],
          figure: rxCircuit(R, X, { vPeak: V * Math.SQRT2, srcText: `${V} V(실효) · 60 Hz` }),
        };
      },
    },
    {
      id: 'z-from-vi',
      make: () => {
        const V = pick([100, 200]);
        const I = pick([2, 4, 5]);
        return {
          prompt: `어떤 교류 회로에 실효값 ${V} V 를 걸었더니 실효값 ${I} A 가 흘렀다. 임피던스 크기 |Z| 는?`,
          unit: 'Ω',
          answer: V / I,
          steps: ['교류에서도 크기끼리는 옴의 법칙: |Z| = V / I', `${V} / ${I} = ${n(V / I)} Ω`],
        };
      },
    },
    {
      id: 'r-from-z',
      make: () => {
        const [R, X, Z] = pick(TRIPLES);
        return {
          prompt: `직렬 회로의 |Z| = ${Z} Ω, X_L = ${X} Ω 이다. 저항 R 은?`,
          unit: 'Ω',
          answer: R,
          steps: ['|Z|² = R² + X² → R = √(|Z|² − X²)', `√(${Z}² − ${X}²) = √${Z * Z - X * X} = ${R} Ω`],
          figure: rxCircuit(R, X, { rText: 'R = ?' }),
        };
      },
    },
    {
      id: 'g-vi-phasor',
      make: () => {
        const thI = pick([-60, -45, -30, 30, 45, 60]);
        const phi = -thI;
        return {
          prompt: '페이저도는 직렬 회로의 전압 V 와 전류 I 다. 위상각 φ (전압이 전류보다 앞선 각, 뒤지면 음수)는?',
          unit: '°',
          answer: phi,
          check: 'angle',
          angleTol: 5,
          steps: [
            `V 는 0°, I 는 ${thI}°`,
            `φ = (V 의 각) − (I 의 각) = 0° − (${thI}°) = ${phi}°`,
            phi > 0 ? 'φ > 0 → 유도성' : 'φ < 0 → 용량성',
          ],
          figure: {
            type: 'phasor',
            maxMag: 10,
            ringStep: 5,
            unit: '',
            vecs: [
              { mag: 10, deg: 0, label: 'V', tone: 'v' },
              { mag: 7, deg: thI, label: 'I', tone: 'i' },
            ],
          },
        };
      },
    },
    {
      id: 'pf',
      make: () => {
        const [R, X0, Z] = pick(TRIPLES);
        const X = pick([1, -1]) * X0;
        const theta = (Math.atan2(X0, R) * 180) / Math.PI;
        return {
          prompt: `그림의 직렬 회로(R = ${R} Ω, ${X < 0 ? `X_C = ${-X} Ω` : `X_L = ${X} Ω`})의 역률 cosθ 는?`,
          unit: '',
          answer: R / Z,
          inputHint: '0 ~ 1 사이 소수. 예: 0.6',
          steps: [
            `|Z| = √(${R}² + ${X0}²) = ${Z} Ω`,
            `cosθ = R / |Z| = ${R} / ${Z} = ${n(R / Z)}`,
            `θ = ${n(theta)}° — ${X < 0 ? '용량성이라 전류가 앞선다(진상)' : '유도성이라 전류가 뒤진다(지상)'}`,
          ],
          figure: rxCircuit(R, X),
        };
      },
    },
    {
      // 소자 전압(V_R, V_L, V_C)만 주고 전원 전압·역률·위상각 구하기 — 벡터합 + tanθ = (V_L − V_C)/V_R, cosθ = V_R/V
      id: 'v-elements',
      make: () => {
        const [a, b, c] = pick(TRIPLES);
        const k = pick([1, 2]);
        const VR = a * k;
        const VX = b * k; // |V_L − V_C|
        const V = c * k;
        const VC = pick([2, 3, 4, 5]) * k;
        const inductive = pick([true, false]);
        const VL = inductive ? VC + VX : VC; // 용량성이면 V_C 쪽이 VX 만큼 크다
        const VCc = inductive ? VC : VC + VX;
        const theta = (Math.atan2(VL - VCc, VR) * 180) / Math.PI;
        const given = `직렬 RLC 회로의 각 소자 전압(실효값)이 V_R = ${VR} V, V_L = ${VL} V, V_C = ${VCc} V 이다.`;
        const sum = [
          `V_L 과 V_C 는 서로 반대 방향(+j, −j)이라 빼요: V_L − V_C = ${VL} − ${VCc} = ${VL - VCc} V`,
          `V = √(V_R² + (V_L − V_C)²) = √(${VR}² + ${VX}²) = ${V} V`,
        ];
        const ask = pick(['v', 'pf', 'theta'] as const);
        if (ask === 'v') {
          return { prompt: `${given} 전원 전압 V 는?`, unit: 'V', answer: V, steps: [...sum, '그냥 더하면(' + (VR + VL + VCc) + ' V) 틀려요 — 위상이 달라 벡터로 더해야 해요.'] };
        }
        if (ask === 'pf') {
          return {
            prompt: `${given} 이 회로의 역률 cosθ 는?`,
            unit: '',
            answer: VR / V,
            steps: [...sum, `cosθ = V_R / V = ${VR} / ${V} = ${n(VR / V)}`],
          };
        }
        return {
          prompt: `${given} 전원 전압과 전류의 위상차 θ 는 몇 도? (전압이 앞서면 +, 뒤지면 −)`,
          unit: '°',
          answer: theta,
          check: 'angle',
          steps: [
            sum[0],
            `tanθ = (V_L − V_C) / V_R = ${VL - VCc} / ${VR} = ${n((VL - VCc) / VR, 4)}`,
            `θ = arctan(${n((VL - VCc) / VR, 4)}) = ${n(theta, 3)}° — ${inductive ? 'V_L 이 커서 유도성(전류가 뒤짐)' : 'V_C 가 커서 용량성(전류가 앞섬)'}`,
          ],
        };
      },
    },
    {
      id: 'v-split',
      make: () => {
        const [R, X, Z] = pick(TRIPLES);
        const XC = pick([2, 3, 4, 5]) * (X >= 10 ? 10 : 1);
        const XL = X + XC;
        const I = pick([1, 2, 5]);
        const V = I * Z;
        const ask = pick(['VR', 'VL', 'VC'] as const);
        const val = { VR: I * R, VL: I * XL, VC: I * XC }[ask];
        const name = { VR: 'V_R(저항 전압)', VL: 'V_L(인덕터 전압)', VC: 'V_C(커패시터 전압)' }[ask];
        return {
          prompt: `그림의 직렬 RLC 회로(R = ${R} Ω, X_L = ${XL} Ω, X_C = ${XC} Ω)에 실효값 ${V} V 를 걸었다. ${name} 는?`,
          unit: 'V',
          answer: val,
          steps: [
            `X = X_L − X_C = ${XL} − ${XC} = ${X} Ω → |Z| = √(${R}² + ${X}²) = ${Z} Ω`,
            `직렬이라 전류는 모두 같다: I = V / |Z| = ${V} / ${Z} = ${I} A`,
            `V_R = ${I} × ${R} = ${I * R} V, V_L = ${I} × ${XL} = ${I * XL} V, V_C = ${I} × ${XC} = ${I * XC} V`,
            `검산(벡터합): √(${I * R}² + (${I * XL} − ${I * XC})²) = ${V} V — 숫자 합 ${I * (R + XL + XC)} V 가 아니다`,
          ],
          figure: circuitFigure(
            ladder({
              source: { kind: 'acsource', value: V * Math.SQRT2, freqHz: 60, text: `${V} V(실효) · 60 Hz` },
              series: [
                { kind: 'inductor', value: lFor(XL, 60), text: `X_L = ${XL} Ω` },
                { kind: 'capacitor', value: cFor(XC, 60), text: `X_C = ${XC} Ω` },
              ],
              shunt: [{ kind: 'resistor', value: R, text: `${R} Ω` }],
            }),
          ),
        };
      },
    },
    {
      id: 'g-v-triangle',
      make: () => {
        // 학생이 읽어야 하는 길이(V_R, V)가 원 눈금 위에 딱 오도록 경우마다 원 간격을 정한다
        const [VR, VX, V, maxMag, ring] = pick([
          [6, 8, 10, 10, 2],
          [8, 6, 10, 10, 2],
          [5, 5 * Math.sqrt(3), 10, 10, 5],
          [12, 16, 20, 20, 4],
          [16, 12, 20, 20, 4],
        ] as const);
        const sign = pick([1, -1]);
        const theta = (Math.atan2(VX, VR) * 180) / Math.PI;
        return {
          prompt: '페이저도는 직렬 회로의 저항 전압 V_R(전류와 같은 방향)과 전원 전압 V 다. 이 회로의 역률 cosθ 는?',
          unit: '',
          answer: VR / V,
          tolPct: 4,
          inputHint: `눈금(원 간격 ${ring} V)으로 길이를 읽어요. 예: 0.8`,
          steps: [
            `V_R ≈ ${n(VR)} V, V ≈ ${V} V (원 눈금으로 읽기)`,
            `cosθ = V_R / V = ${n(VR)} / ${V} = ${n(VR / V)}`,
            `θ = ${n(theta)}° — V 가 V_R(=전류)보다 ${sign > 0 ? '앞서니 유도성(전류 지상)' : '뒤지니 용량성(전류 진상)'}`,
          ],
          figure: {
            type: 'phasor',
            maxMag,
            ringStep: ring,
            unit: 'V',
            vecs: [
              { mag: VR, deg: 0, label: 'V_R', tone: 'v' },
              { mag: V, deg: sign * theta, label: 'V', tone: 'v' },
            ],
          },
        };
      },
    },
  ],
};

// ─────────────────────────────────────────────────────────────
// 6-2. 병렬 회로와 어드미턴스 — 교재 3장 R·L·C 병렬 (다산에듀 9강 대조)
// 직렬과 "뒤집히는" 것들이 핵심: 같은 것은 전압, 더하는 것은 전류(벡터합),
// Y = 1/Z = G + jB, 위상각 θ = arctan(R/X), 역률 cosθ = I_R/I = G/Y = X/√(R² + X²).
// ─────────────────────────────────────────────────────────────

/** 병렬 회로 그림: 전원(실효값 V, 60 Hz) 옆에 소자를 모두 나란히 */
function parallelFigure(V: number, parts: { kind: 'resistor' | 'inductor' | 'capacitor'; X: number }[]) {
  const f = 60;
  return circuitFigure(
    ladder({
      source: { kind: 'acsource', value: V * Math.SQRT2, freqHz: f, text: `${V} V(실효) · 60 Hz` },
      series: [],
      shunt: parts.map((p) =>
        p.kind === 'resistor'
          ? { kind: 'resistor' as const, value: p.X, text: `${p.X} Ω` }
          : p.kind === 'inductor'
            ? { kind: 'inductor' as const, value: lFor(p.X, f), text: `X_L = ${p.X} Ω` }
            : { kind: 'capacitor' as const, value: cFor(p.X, f), text: `X_C = ${p.X} Ω` },
      ),
    }),
  );
}

/** R‖X 두 소자 병렬: 전류가 정수로 떨어지도록 V = a·b·m, R = b·m, X = a·m → I_R = a, I_X = b, I = c */
function parallelPair() {
  for (;;) {
    const [a, b, c] = pick(TRIPLES);
    const m = pick([2, 3, 4, 5, 6, 10]);
    const V = a * b * m;
    if (V > 300) continue;
    return { V, R: b * m, X: a * m, IR: a, IX: b, I: c };
  }
}

/** R‖L‖C 세 소자 병렬: 전류가 모두 정수이고 전체 전류도 정수인 조합 (강의 예제 120 V·15·12·30 Ω 은 제외) */
const PAR_RLC: { V: number; R: number; XL: number; XC: number; IR: number; IL: number; IC: number; I: number }[] = (() => {
  const out: { V: number; R: number; XL: number; XC: number; IR: number; IL: number; IC: number; I: number }[] = [];
  for (const V of [24, 30, 36, 48, 60, 72, 90, 100, 120]) {
    const divs: number[] = [];
    for (let d = 2; d <= V; d++) if (V % d === 0 && V / d <= 20) divs.push(d);
    for (const R of divs)
      for (const XL of divs)
        for (const XC of divs) {
          const IR = V / R;
          const IL = V / XL;
          const IC = V / XC;
          if (IL === IC) continue;
          const I = Math.hypot(IR, IC - IL);
          if (!Number.isInteger(I)) continue;
          if (V === 120 && R === 15 && XL === 12 && XC === 30) continue;
          out.push({ V, R, XL, XC, IR, IL, IC, I });
        }
  }
  return out;
})();

const CH6B: Chapter = {
  id: 'parallel',
  no: 6,
  label: '6-2',
  title: '병렬 회로 — 어드미턴스·전류 벡터합',
  summary:
    '병렬은 전압이 같고 전류를 벡터로 더해요: I = √(I_R² + (I_C − I_L)²). 임피던스의 역수 어드미턴스 Y = 1/Z = G + jB(G 컨덕턴스, B 서셉턴스, 단위 S). 위상각 θ = arctan(R/X), 역률 cosθ = I_R/I = G/Y = X/√(R² + X²) — 직렬과 R·X 자리가 뒤집혀요.',
  math: [
    { sub: 'arctan', label: '역삼각함수 & 위상각' },
    { sub: 'polarops', label: '극형식 사칙연산' },
  ],
  mc: [
    {
      id: 'p-same-v',
      given: 'R, L, C 를 병렬로 연결했다. 세 소자에 똑같이 걸리는 것은?',
      options: [
        { text: '전압 — 모두 같은 두 점 사이에 연결돼 있으니까', correct: true },
        { text: '전류', correct: false },
        { text: '위상차', correct: false },
        { text: '임피던스', correct: false },
      ],
      explain: '병렬은 각 소자가 같은 두 점에 걸려 있어 전압이 같아요. 그래서 전압을 기준(가로축)으로 두고, 소자마다 다른 전류를 벡터로 더해요. (직렬은 반대로 전류가 같고 전압을 더해요.)',
      concept: '관련 개념: 직렬 = 전류 공통·전압 합, 병렬 = 전압 공통·전류 합',
    },
    {
      id: 'p-admittance',
      given: '어드미턴스 Y 에 대한 설명으로 옳은 것은?',
      options: [
        { text: '임피던스의 역수 Y = 1/Z 이고, 단위는 S(지멘스)', correct: true },
        { text: '임피던스와 같은 것이고 단위는 Ω', correct: false },
        { text: '저항만의 역수이고 리액턴스와는 관계없다', correct: false },
        { text: '전압과 전류를 곱한 값', correct: false },
      ],
      explain: '어드미턴스는 "전류가 얼마나 잘 흐르나"를 나타내는 값으로 Y = 1/Z = I/V. 병렬에서는 각 소자의 어드미턴스를 그냥 더하면 돼서 계산이 편해요(직렬에서 임피던스를 더하는 것처럼).',
      concept: '관련 개념: Y = 1/Z, 병렬은 Y 끼리 더한다',
    },
    {
      id: 'p-g-b',
      given: '어드미턴스를 Y = G + jB 로 쓸 때 G 와 B 의 이름은?',
      options: [
        { text: 'G = 컨덕턴스(저항 쪽), B = 서셉턴스(리액턴스 쪽)', correct: true },
        { text: 'G = 서셉턴스, B = 컨덕턴스', correct: false },
        { text: 'G = 리액턴스, B = 저항', correct: false },
        { text: 'G = 임피던스, B = 어드미턴스', correct: false },
      ],
      explain: '임피던스 Z = R + jX 의 R(저항)·X(리액턴스)에 대응해서, 어드미턴스 Y = G + jB 의 G 는 컨덕턴스(R‖ 이면 1/R), B 는 서셉턴스예요. 둘 다 단위는 S.',
    },
    {
      id: 'p-y-sign',
      given: '병렬 회로의 어드미턴스에서 인덕터와 커패시터 항의 부호로 옳은 것은?',
      options: [
        { text: '인덕터 −j(1/X_L), 커패시터 +j(1/X_C) — 임피던스와 부호가 반대', correct: true },
        { text: '인덕터 +j(1/X_L), 커패시터 −j(1/X_C) — 임피던스와 같은 부호', correct: false },
        { text: '둘 다 +j', correct: false },
      ],
      explain: '역수를 취하면 j 가 뒤집혀요: 1/(jX_L) = −j/X_L, 1/(−jX_C) = +j/X_C (1/j = −j 이므로). 그래서 Y = 1/R + j(1/X_C − 1/X_L) = 1/R + j(ωC − 1/(ωL)).',
      concept: '관련 개념: 1/j = −j',
    },
    {
      id: 'p-pf-flip',
      given: 'R 과 X 가 병렬로 연결된 회로의 역률 cosθ 는?',
      options: [
        { text: 'X / √(R² + X²)', correct: true },
        { text: 'R / √(R² + X²)', correct: false },
        { text: 'R / X', correct: false },
        { text: '√(R² + X²) / R', correct: false },
      ],
      explain: '병렬 역률은 cosθ = I_R / I = G / Y. 전압이 같으니 I_R = V/R, I_X = V/X 를 넣고 정리하면 X / √(R² + X²) 가 돼요. 직렬의 R / √(R² + X²) 와 R·X 자리가 바뀌니 시험에서 자주 함정으로 나와요.',
      concept: '관련 개념: 직렬 cosθ = R/|Z|, 병렬 cosθ = X/√(R² + X²)',
    },
    {
      id: 'p-theta-flip',
      given: 'R 과 X 가 병렬일 때 전압과 전류의 위상차 θ 는?',
      options: [
        { text: 'θ = arctan(R / X)', correct: true },
        { text: 'θ = arctan(X / R)', correct: false },
        { text: 'θ = arctan(R · X)', correct: false },
      ],
      explain: '병렬에서는 tanθ = I_X / I_R = (V/X) / (V/R) = R / X. 직렬의 arctan(X/R) 과 반대예요. 전류로 쓰면 θ = arctan(I_X / I_R).',
    },
    {
      id: 'p-rc-lead',
      given: 'R–C 병렬 회로에서 전체 전류와 전압의 관계는?',
      options: [
        { text: '전류가 전압보다 θ 만큼 앞선다 (용량성)', correct: true },
        { text: '전류가 전압보다 θ 만큼 뒤진다 (유도성)', correct: false },
        { text: '항상 같은 위상이다', correct: false },
      ],
      explain: '커패시터에 흐르는 전류는 전압보다 90° 앞서요. 저항 전류(전압과 같은 위상)와 벡터로 더하면 전체 전류는 그 사이, 전압보다 θ 앞선 방향이 돼요. R–L 병렬이면 반대로 뒤져요.',
      reverse: true,
    },
    {
      id: 'p-il-big',
      given: 'R–L–C 병렬 회로에서 I_L 이 I_C 보다 컸다. 이 회로는?',
      options: [
        { text: '유도성 — 전체 전류가 전압보다 뒤진다', correct: true },
        { text: '용량성 — 전체 전류가 전압보다 앞선다', correct: false },
        { text: '공진 — 위상차 0', correct: false },
      ],
      explain: 'I_L(−j 방향)과 I_C(+j 방향)는 서로 상쇄되고, 큰 쪽이 남아요. I_L 이 크면 −j 쪽이 남아 전류가 뒤지는 유도성. 병렬에서는 리액턴스가 "작은" 소자 쪽 전류가 커진다는 점에 주의하세요.',
      concept: '관련 개념: I = √(I_R² + (I_C − I_L)²)',
    },
  ],
  calc: [
    {
      id: 'p-current',
      make: () => {
        const { V, R, X, IR, IX, I } = parallelPair();
        const ind = pick([true, false]);
        const nm = ind ? 'X_L' : 'X_C';
        return {
          prompt: `그림처럼 실효값 ${V} V 전원에 R = ${R} Ω 과 ${nm} = ${X} Ω 을 병렬로 연결했다. 전원에서 나오는 전체 전류(실효값)는?`,
          unit: 'A',
          answer: I,
          steps: [
            `병렬이라 전압이 같아요: I_R = V/R = ${V}/${R} = ${IR} A, I_${ind ? 'L' : 'C'} = V/${nm} = ${V}/${X} = ${IX} A`,
            `${ind ? 'I_L 은 90° 뒤져 −j' : 'I_C 는 90° 앞서 +j'}: I = ${IR} ${ind ? '−' : '+'} j${IX} A`,
            `|I| = √(${IR}² + ${IX}²) = ${I} A (그냥 더한 ${IR + IX} A 가 아니에요)`,
          ],
          figure: parallelFigure(V, [
            { kind: 'resistor', X: R },
            { kind: ind ? 'inductor' : 'capacitor', X },
          ]),
        };
      },
    },
    {
      id: 'p-pf',
      make: () => {
        const { V, R, X, IR, IX, I } = parallelPair();
        const ind = pick([true, false]);
        const nm = ind ? 'X_L' : 'X_C';
        return {
          prompt: `그림처럼 실효값 ${V} V 에 R = ${R} Ω 과 ${nm} = ${X} Ω 이 병렬로 연결돼 있다. 이 회로의 역률 cosθ 는?`,
          unit: '',
          answer: IR / I,
          steps: [
            `I_R = ${V}/${R} = ${IR} A, I_X = ${V}/${X} = ${IX} A → I = √(${IR}² + ${IX}²) = ${I} A`,
            `cosθ = I_R / I = ${IR} / ${I} = ${n(IR / I)}`,
            `공식으로: X / √(R² + X²) = ${X} / √(${R}² + ${X}²) = ${n(X / Math.hypot(R, X))} — 직렬의 R/|Z| 와 반대`,
          ],
          figure: parallelFigure(V, [
            { kind: 'resistor', X: R },
            { kind: ind ? 'inductor' : 'capacitor', X },
          ]),
        };
      },
    },
    {
      id: 'p-theta',
      make: () => {
        const { V, R, X, IR, IX } = parallelPair();
        const ind = pick([true, false]);
        const nm = ind ? 'X_L' : 'X_C';
        // 전압이 전류보다 앞선 각(+). 병렬 R‖L 은 전류가 뒤지므로 +, R‖C 는 −
        const phi = ((ind ? 1 : -1) * Math.atan2(R, X) * 180) / Math.PI;
        return {
          prompt: `그림처럼 R = ${R} Ω 과 ${nm} = ${X} Ω 을 병렬로 연결했다. 전압이 전류보다 앞선 각 θ 는 몇 도? (전압이 뒤지면 음수)`,
          unit: '°',
          answer: phi,
          check: 'angle',
          steps: [
            `병렬은 tanθ = I_X / I_R = R / X = ${R} / ${X} = ${n(R / X, 4)} (직렬의 X/R 과 반대)`,
            `θ = arctan(${n(R / X, 4)}) = ${n(Math.abs(phi), 3)}°`,
            ind ? 'R‖L: 전류가 뒤지니 전압이 앞섬 → +' : 'R‖C: 전류가 앞서니 전압이 뒤짐 → −',
          ],
          figure: parallelFigure(V, [
            { kind: 'resistor', X: R },
            { kind: ind ? 'inductor' : 'capacitor', X },
          ]),
        };
      },
    },
    {
      id: 'p-rlc-current',
      make: () => {
        const s = pick(PAR_RLC);
        return {
          prompt: `그림의 R–L–C 병렬 회로(R = ${s.R} Ω, X_L = ${s.XL} Ω, X_C = ${s.XC} Ω)에 실효값 ${s.V} V 를 걸었다. 전체 전류(실효값)는?`,
          unit: 'A',
          answer: s.I,
          steps: [
            `I_R = ${s.V}/${s.R} = ${s.IR} A, I_L = ${s.V}/${s.XL} = ${s.IL} A, I_C = ${s.V}/${s.XC} = ${s.IC} A`,
            `I_L(−j)과 I_C(+j)는 상쇄: I_C − I_L = ${s.IC - s.IL} A`,
            `|I| = √(${s.IR}² + ${Math.abs(s.IC - s.IL)}²) = ${s.I} A — ${s.IL > s.IC ? 'I_L 이 커서 유도성(전류 뒤짐)' : 'I_C 가 커서 용량성(전류 앞섬)'}`,
          ],
          figure: parallelFigure(s.V, [
            { kind: 'resistor', X: s.R },
            { kind: 'inductor', X: s.XL },
            { kind: 'capacitor', X: s.XC },
          ]),
        };
      },
    },
    {
      id: 'p-rlc-pf',
      make: () => {
        const s = pick(PAR_RLC);
        return {
          prompt: `그림의 R–L–C 병렬 회로(R = ${s.R} Ω, X_L = ${s.XL} Ω, X_C = ${s.XC} Ω, 전원 ${s.V} V)의 역률 cosθ 는?`,
          unit: '',
          answer: s.IR / s.I,
          steps: [
            `I_R = ${s.IR} A, I_L = ${s.IL} A, I_C = ${s.IC} A → I = √(${s.IR}² + (${s.IC} − ${s.IL})²) = ${s.I} A`,
            `cosθ = I_R / I = ${s.IR} / ${s.I} = ${n(s.IR / s.I)}`,
          ],
          figure: parallelFigure(s.V, [
            { kind: 'resistor', X: s.R },
            { kind: 'inductor', X: s.XL },
            { kind: 'capacitor', X: s.XC },
          ]),
        };
      },
    },
    {
      id: 'p-ymag',
      make: () => {
        const { R, X } = parallelPair();
        const Y = Math.hypot(1 / R, 1 / X);
        const ind = pick([true, false]);
        return {
          prompt: `R = ${R} Ω 과 ${ind ? 'X_L' : 'X_C'} = ${X} Ω 이 병렬일 때 어드미턴스의 크기 |Y| 는? (단위 S)`,
          unit: 'S',
          answer: Y,
          steps: [
            `컨덕턴스 G = 1/R = 1/${R} = ${n(1 / R, 4)} S, 서셉턴스 |B| = 1/X = 1/${X} = ${n(1 / X, 4)} S`,
            `Y = ${n(1 / R, 4)} ${ind ? '−' : '+'} j${n(1 / X, 4)} S (${ind ? '인덕터는 −j' : '커패시터는 +j'})`,
            `|Y| = √(G² + B²) = ${n(Y, 4)} S  (참고: |Z| = 1/|Y| = ${n(1 / Y, 4)} Ω)`,
          ],
        };
      },
    },
  ],
};

// ─────────────────────────────────────────────────────────────
// 7. 공진
// ─────────────────────────────────────────────────────────────
function seriesRlcFigure(L: number, C: number, R: number, opts: { vPeak?: number; srcText?: string; lText?: string; cText?: string; rText?: string } = {}) {
  const f0 = 1 / (TWO_PI * Math.sqrt(L * C));
  return circuitFigure(
    ladder({
      source: { kind: 'acsource', value: opts.vPeak ?? 10, freqHz: f0, text: opts.srcText ?? 'f₀ 로 구동' },
      series: [
        { kind: 'inductor', value: L, text: opts.lText ?? e(L, 'H') },
        { kind: 'capacitor', value: C, text: opts.cText ?? e(C, 'F') },
      ],
      shunt: [{ kind: 'resistor', value: R, text: opts.rText ?? e(R, 'Ω') }],
    }),
  );
}

const CH7: Chapter = {
  id: 'resonance',
  no: 7,
  label: '7-1',
  title: '직렬 공진 — L 과 C 가 서로 상쇄되는 순간',
  summary: 'X_L = X_C 가 되는 주파수 f₀ = 1/(2π√(LC)) 에서 리액턴스가 사라져 Z = R(최소), 전류는 최대. 이때 L·C 전압은 전원의 Q = (1/R)√(L/C) 배로 커진다(전압 확대율).',
  problemTopics: ['resonance'],
  mc: [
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
      reverse: true,
    },
    {
      id: 'res-z',
      given: '직렬 RLC 회로가 공진했을 때 임피던스 Z 는?',
      options: [
        { text: '최소, 그리고 Z = R', correct: true },
        { text: '최대', correct: false },
        { text: '0', correct: false },
        { text: '무한대', correct: false },
      ],
      explain: 'X_L − X_C = 0 이 되어 허수부가 사라지고 Z = R 만 남아요. R 보다 작아질 수는 없으니 최소.',
    },
    {
      id: 'res-l4',
      given: 'L 을 4배로 키우면 공진 주파수 f₀ 는?',
      options: [
        { text: '1/2 배', correct: true },
        { text: '2 배', correct: false },
        { text: '1/4 배', correct: false },
        { text: '4 배', correct: false },
      ],
      explain: 'f₀ = 1/(2π√(LC)) 라 L 이 4배면 √(4) = 2 가 분모로 가서 f₀ 는 1/2 배.',
    },
    {
      id: 'res-phase',
      given: '직렬 공진 상태에서 전원 전압과 전류의 위상차는?',
      options: [
        { text: '0° (같은 위상)', correct: true },
        { text: '90°', correct: false },
        { text: '180°', correct: false },
      ],
      explain: '리액턴스가 상쇄되어 회로가 저항만 있는 것처럼 동작하니 위상차가 0 이에요.',
    },
    {
      id: 'below-res',
      given: '직렬 RLC 에서 공진 주파수보다 낮은 주파수를 걸면 회로는?',
      options: [
        { text: '용량성 — 낮은 주파수에선 X_C 가 X_L 보다 크다', correct: true },
        { text: '유도성', correct: false },
        { text: '여전히 순저항', correct: false },
      ],
      explain: '주파수가 낮을수록 X_C = 1/(2πfC) 는 커지고 X_L = 2πfL 은 작아져요. 그래서 공진보다 아래는 용량성.',
    },
    {
      id: 'above-res',
      given: '직렬 RLC 에서 공진 주파수보다 높은 주파수를 걸면 회로는?',
      options: [
        { text: '유도성 — 높은 주파수에선 X_L 이 X_C 보다 크다', correct: true },
        { text: '용량성', correct: false },
        { text: '여전히 순저항', correct: false },
      ],
      explain: '주파수가 높을수록 X_L 은 커지고 X_C 는 작아져요. 그래서 공진보다 위는 유도성.',
    },
    {
      id: 'g-peak-mc',
      given: '그래프는 직렬 RLC 회로의 저항 양단 전압(출력)을 주파수에 따라 그린 것이다. 봉우리 위치의 뜻은?',
      options: [
        { text: '공진 주파수 — 전류가 최대인 곳', correct: true },
        { text: '차단 주파수 — 출력이 −3 dB 인 곳', correct: false },
        { text: '주파수 0 (직류)', correct: false },
      ],
      explain: '공진에서 Z 가 최소(=R)라 전류가 최대, 저항 전압도 최대가 돼요. 그래서 대역통과 필터처럼 봉우리가 생깁니다.',
      figure: { type: 'bode', kind: 'bandpass', f0: 1000, q: 2, fMin: 10, fMax: 100000 },
    },
    {
      id: 'res-5points',
      given: '직렬 공진의 특징으로 틀린 것은?',
      options: [
        { text: '임피던스가 최대가 되어 전류가 최소가 된다', correct: true },
        { text: '임피던스의 허수부가 0 이다 (X_L = X_C)', correct: false },
        { text: '공진 주파수는 f₀ = 1/(2π√(LC)) 이다', correct: false },
        { text: '전압 확대율 Q = (1/R)√(L/C) 이다', correct: false },
      ],
      explain:
        '직렬 공진 5가지: ① 허수부 = 0 (X_L = X_C) ② 임피던스 최소 (Z = R) ③ 전류 최대 (I = V/R) ④ f₀ = 1/(2π√(LC)) ⑤ Q = (1/R)√(L/C). “임피던스 최대·전류 최소”는 병렬 공진 쪽 성질이에요.',
    },
    {
      id: 'q-ratio',
      given: '직렬 공진에서 전압 확대율 Q 를 나타낸 식이 아닌 것은?',
      options: [
        { text: 'Q = R / (ω₀L)', correct: true },
        { text: 'Q = V_L / V', correct: false },
        { text: 'Q = ω₀L / R', correct: false },
        { text: 'Q = 1 / (ω₀CR)', correct: false },
      ],
      explain:
        '공진이면 V = V_R 이니 Q = V_L/V = V_L/V_R = IX_L/IR = ω₀L/R. 커패시터 쪽으로 보면 Q = V_C/V = X_C/R = 1/(ω₀CR). 두 식을 곱하면 Q² = L/(CR²) → Q = (1/R)√(L/C). R/(ω₀L) 은 뒤집힌 식이에요.',
    },
    {
      id: 'q-danger',
      given: '직렬 공진 회로에서 인덕터 양단 전압이 전원 전압보다 클 수 있을까?',
      options: [
        { text: '그렇다 — Q 배까지 커진다', correct: true },
        { text: '아니다 — 소자 전압은 전원 전압을 넘을 수 없다', correct: false },
        { text: '공진 때는 0 이 된다', correct: false },
      ],
      explain:
        '예: R = 5 Ω, X_L = X_C = 50 Ω, 전원 10 V → I = 2 A, V_L = V_C = 100 V. 전원의 10배(Q = 10)! V_L 과 V_C 는 반대 방향이라 서로 상쇄돼 전원 쪽에서는 안 보일 뿐이에요. 그래서 공진 회로의 L·C 는 내압을 넉넉히 골라야 합니다.',
      reverse: true,
    },
    {
      id: 'q-trap',
      given: 'R = 10 Ω, X_L = 40 Ω, X_C = 20 Ω 직렬 회로에서 Q = X_L/R = 4 로 “전압 확대율 4배”라고 했다. 옳을까?',
      options: [
        { text: '틀렸다 — X_L ≠ X_C 라 공진이 아니므로 이 식을 쓸 수 없다', correct: true },
        { text: '옳다 — Q = X_L/R 은 언제나 성립한다', correct: false },
        { text: '옳다 — X_C 는 Q 와 상관없다', correct: false },
      ],
      explain:
        'Q = V_L/V = X_L/R 은 공진(X_L = X_C, Z = R)일 때만 성립해요. 여기선 |Z| = √(10² + 20²) ≈ 22.4 Ω 이라 V_L/V = 40/22.4 ≈ 1.79 배일 뿐이에요.',
    },
  ],
  calc: [
    {
      id: 'q-mag',
      make: () => {
        const R = pick([2, 5, 10]);
        const X = R * pick([5, 10, 20]);
        const V = pick([1, 10, 20]);
        const I = V / R;
        return {
          prompt: `그림의 직렬 RLC (R = ${R} Ω, X_L = X_C = ${X} Ω) 에 ${V} V(실효값)를 걸었다. 인덕터 양단 전압 V_L 은?`,
          unit: 'V',
          answer: I * X,
          steps: [
            `X_L = X_C → 공진, Z = R = ${R} Ω`,
            `I = V / R = ${V} / ${R} = ${n(I)} A`,
            `V_L = I × X_L = ${n(I)} × ${X} = ${n(I * X)} V (V_C 도 같은 크기)`,
            `전원의 ${X / R} 배 → 전압 확대율 Q = X_L / R = ${X / R}`,
          ],
          figure: seriesRlcFigure(lFor(X, 1000), cFor(X, 1000), R, {
            vPeak: V * Math.SQRT2,
            srcText: `${V} V`,
            lText: `X_L = ${X} Ω`,
            cText: `X_C = ${X} Ω`,
            rText: `${R} Ω`,
          }),
        };
      },
    },
    {
      id: 'q-formula',
      make: () => {
        const [L, C] = pick([
          [10e-3, 1e-6],
          [0.1, 10e-6],
          [1, 1e-6],
          [40e-3, 100e-9],
        ] as const);
        const R = pick([5, 10, 20]);
        const root = Math.sqrt(L / C);
        const Q = root / R;
        return {
          prompt: `그림의 직렬 RLC (R = ${R} Ω, L = ${e(L, 'H')}, C = ${e(C, 'F')}) 의 전압 확대율(선택도) Q 는?`,
          unit: '',
          answer: Q,
          steps: [
            'Q = (1/R) · √(L/C)',
            `√(L/C) = √(${e(L, 'H')} / ${e(C, 'F')}) = ${n(root)} Ω`,
            `Q = ${n(root)} / ${R} = ${n(Q)}`,
          ],
          figure: seriesRlcFigure(L, C, R),
        };
      },
    },
    {
      id: 'f0',
      make: () => {
        const L = pick([1e-3, 10e-3, 100e-3]);
        const C = pick([10e-9, 100e-9, 1e-6]);
        const f0 = 1 / (TWO_PI * Math.sqrt(L * C));
        return {
          prompt: `그림의 직렬 RLC (L = ${e(L, 'H')}, C = ${e(C, 'F')}) 의 공진 주파수 f₀ 는?`,
          unit: 'Hz',
          answer: f0,
          inputHint: '예: 1590 또는 1.59k',
          steps: [
            'f₀ = 1 / (2π√(LC))',
            `√(${e(L, 'H')} × ${e(C, 'F')}) = ${n(Math.sqrt(L * C), 3)}`,
            `f₀ = 1 / (2π × ${n(Math.sqrt(L * C), 3)}) = ${e(f0, 'Hz')}`,
          ],
          figure: seriesRlcFigure(L, C, 100, { srcText: 'f = ?' }),
        };
      },
    },
    {
      id: 'w0',
      make: () => {
        const [L, C] = pick([
          [0.1, 10e-6],
          [0.01, 1e-6],
          [1, 1e-6],
          [0.04, 25e-6],
        ] as const);
        const w0 = 1 / Math.sqrt(L * C);
        return {
          prompt: `그림의 직렬 RLC (L = ${e(L, 'H')}, C = ${e(C, 'F')}) 의 공진 각속도 ω₀ 는?`,
          unit: 'rad/s',
          answer: w0,
          steps: ['ω₀ = 1 / √(LC)', `1 / √(${L} × ${C}) = 1 / ${n(Math.sqrt(L * C))} = ${n(w0)} rad/s`],
          figure: seriesRlcFigure(L, C, 100, { srcText: 'ω₀ = ?' }),
        };
      },
    },
    {
      id: 'res-current',
      make: () => {
        const V = pick([10, 100, 220]);
        const R = pick([10, 20, 50, 100]);
        return {
          prompt: `그림의 직렬 RLC (R = ${R} Ω) 에 ${V} V(실효값)를 공진 주파수로 걸었다. 전류(실효값)는?`,
          unit: 'A',
          answer: V / R,
          steps: ['공진: X_L = X_C 로 상쇄 → Z = R', `I = V / R = ${V} / ${R} = ${n(V / R)} A`],
          figure: seriesRlcFigure(10e-3, 100e-9, R, { vPeak: V * Math.SQRT2, srcText: `${V} V(실효) · f₀` }),
        };
      },
    },
    {
      id: 'res-c',
      make: () => {
        const L = pick([0.01, 0.1]);
        const f0 = pick([500, 1000, 5000]);
        const C = 1 / ((TWO_PI * f0) ** 2 * L);
        return {
          prompt: `L = ${e(L, 'H')} 와 직렬로 연결해 ${e(f0, 'Hz')} 에서 공진시키려면 커패시터 C 는?`,
          unit: 'F',
          answer: C,
          inputHint: '예: 2.53µ (µ = u 로 써도 돼요)',
          steps: ['f₀ = 1/(2π√(LC)) → C = 1 / ((2πf₀)² · L)', `C = 1 / ((2π × ${f0})² × ${L}) = ${e(C, 'F')}`],
          figure: seriesRlcFigure(L, C, 100, { cText: 'C = ?', srcText: e(f0, 'Hz') }),
        };
      },
    },
    {
      id: 'res-xc',
      make: () => {
        const XL = pick([50, 100, 200]);
        return {
          prompt: `직렬 RLC 가 공진 중이고 이때 X_L = ${XL} Ω 이다. X_C 는?`,
          unit: 'Ω',
          answer: XL,
          steps: ['공진의 조건이 X_L = X_C', `X_C = ${XL} Ω`],
        };
      },
    },
    {
      id: 'g-res-f0',
      make: () => {
        const f0 = pick([100, 200, 500, 1000, 2000, 5000]);
        return {
          prompt: '그래프는 직렬 RLC 회로의 출력(저항 전압)을 주파수에 따라 그린 것이다. 공진 주파수 f₀ 를 읽어라.',
          unit: 'Hz',
          answer: f0,
          tolPct: 10,
          inputHint: '가로축은 로그 눈금 (1 → 2 → 5 → 10). 예: 2k',
          steps: ['봉우리(출력 최대) 위치가 공진 주파수', `f₀ ≈ ${e(f0, 'Hz')}`],
          figure: { type: 'bode', kind: 'bandpass', f0, q: 2, fMin: f0 / 100, fMax: f0 * 100 },
        };
      },
    },
  ],
};

// ─────────────────────────────────────────────────────────────
// 7-2. 병렬 공진 — 직렬 공진과 "반대"인 것들 (다산에듀 9강 대조)
// 허수부 0 · f₀ 같음은 직렬과 같고, 어드미턴스 최소 → 임피던스 최대 → 전원 전류 최소,
// 확대되는 것은 전압이 아니라 전류: Q = I_L/I = I_C/I = R/(ωL) = ωCR = R√(C/L).
// ─────────────────────────────────────────────────────────────

const CH7B: Chapter = {
  id: 'resonance-par',
  no: 7,
  label: '7-2',
  title: '병렬 공진 — 전류 확대와 임피던스 최대',
  summary:
    '병렬 공진도 허수부(서셉턴스)가 0, f₀ = 1/(2π√(LC)) 로 직렬과 같아요. 하지만 어드미턴스 최소 → 임피던스 최대 → 전원 전류 최소. L·C 에는 전원 전류의 Q = R√(C/L) 배 전류가 돌아요(전류 확대율).',
  math: [{ sub: 'period', label: '주기·주파수·각속도' }],
  mc: [
    {
      id: 'p-res-z',
      given: 'R–L–C 병렬 회로가 공진했을 때 회로 전체의 임피던스는?',
      options: [
        { text: '최대 (= R) — 어드미턴스가 최소가 되니까', correct: true },
        { text: '최소 (= R) — 직렬 공진과 같다', correct: false },
        { text: '0', correct: false },
        { text: '무한대로 항상 끊긴 것과 같다', correct: false },
      ],
      explain: '병렬 공진에서는 서셉턴스(허수부)가 0 이 되어 어드미턴스 Y = 1/R 로 최소, 그 역수인 임피던스는 R 로 최대가 돼요. 직렬 공진(임피던스 최소)과 반대라 자주 묻는 함정이에요.',
      concept: '관련 개념: 직렬 공진 Z 최소·I 최대 ↔ 병렬 공진 Z 최대·I 최소',
    },
    {
      id: 'p-res-i',
      given: 'R–L–C 병렬 회로를 공진 주파수로 구동하면 전원에서 나오는 전류는?',
      options: [
        { text: '최소 — 임피던스가 최대라서', correct: true },
        { text: '최대 — 임피던스가 최소라서', correct: false },
        { text: '0 — 아무 전류도 흐르지 않는다', correct: false },
      ],
      explain: 'I = V·Y 인데 공진에서 Y 가 최소(= 1/R)라 전원 전류도 최소(= V/R)예요. 이때 L 과 C 사이에서는 큰 전류가 주고받듯 돌고, 서로 상쇄돼 전원 쪽으로는 저항 전류만 나와요.',
      reverse: true,
    },
    {
      id: 'p-res-f0',
      given: '같은 L, C 로 만든 직렬 공진 회로와 병렬 공진 회로의 공진 주파수는?',
      options: [
        { text: '같다 — 둘 다 f₀ = 1/(2π√(LC))', correct: true },
        { text: '병렬이 2배 높다', correct: false },
        { text: '병렬이 절반이다', correct: false },
        { text: 'R 에 따라 달라진다', correct: false },
      ],
      explain: '병렬 공진 조건은 ωC = 1/(ωL), 직렬은 ωL = 1/(ωC). 정리하면 둘 다 ω₀ = 1/√(LC), f₀ = 1/(2π√(LC)) 로 같아요.',
    },
    {
      id: 'p-res-q',
      given: 'R–L–C 병렬 공진 회로의 선택도(전류 확대율) Q 는?',
      options: [
        { text: 'Q = R√(C/L)', correct: true },
        { text: 'Q = (1/R)√(L/C)', correct: false },
        { text: 'Q = R√(L/C)', correct: false },
        { text: 'Q = √(LC)/R', correct: false },
      ],
      explain: 'Q = I_L/I = (V/ωL)/(V/R) = R/(ωL), Q = I_C/I = ωCR. 둘을 곱하면 Q² = R²C/L → Q = R√(C/L). (1/R)√(L/C) 는 직렬 공진의 전압 확대율이에요 — R 의 위치와 L·C 가 뒤집혀요.',
      concept: '관련 개념: 직렬 Q = (1/R)√(L/C) ↔ 병렬 Q = R√(C/L)',
    },
    {
      id: 'p-res-what',
      given: '병렬 공진에서 "확대"되는 것은?',
      options: [
        { text: 'L 과 C 에 흐르는 전류 (전원 전류의 Q 배)', correct: true },
        { text: 'L 과 C 에 걸리는 전압 (전원 전압의 Q 배)', correct: false },
        { text: '저항에 흐르는 전류', correct: false },
      ],
      explain: '병렬은 전압이 모두 같아서 전압은 커질 수 없어요. 대신 L·C 전류가 전원 전류의 Q 배로 커져요(전류 확대율). 직렬 공진은 반대로 전류가 같고 L·C 전압이 Q 배(전압 확대율)예요.',
    },
    {
      id: 'p-res-5',
      given: 'R–L–C 병렬 공진의 특징으로 틀린 것은?',
      options: [
        { text: '전원 전류가 최대가 된다', correct: true },
        { text: '어드미턴스의 허수부(서셉턴스)가 0 이다', correct: false },
        { text: '임피던스가 최대가 된다', correct: false },
        { text: '공진 주파수는 1/(2π√(LC)) 이다', correct: false },
      ],
      explain: '병렬 공진 5가지: ① 허수부 0 ② 어드미턴스 최소 ③ 임피던스 최대 ④ 전원 전류 최소 ⑤ f₀ = 1/(2π√(LC)), Q = R√(C/L). 전류 최대는 직렬 공진의 특징이에요.',
    },
  ],
  calc: [
    {
      id: 'p-res-qcalc',
      make: () => {
        const r = pick([0.01, 0.02, 0.05, 0.1, 0.2]); // √(C/L)
        const L = pick([1e-3, 4e-3, 10e-3, 25e-3, 100e-3]);
        const C = r * r * L;
        const R = pick([50, 100, 200, 250, 500]);
        const Q = R * r;
        return {
          prompt: `R–L–C 병렬 공진 회로: R = ${e(R, 'Ω')}, L = ${e(L, 'H')}, C = ${e(C, 'F')}. 선택도(전류 확대율) Q 는?`,
          unit: '',
          answer: Q,
          steps: [
            `병렬 공진 Q = R√(C/L) (직렬의 (1/R)√(L/C) 와 반대)`,
            `C/L = ${e(C, 'F')} / ${e(L, 'H')} = ${n(C / L, 4)} → √(C/L) = ${n(r, 4)}`,
            `Q = ${R} × ${n(r, 4)} = ${n(Q, 4)}`,
          ],
        };
      },
    },
    {
      id: 'p-res-currents',
      make: () => {
        const V = pick([10, 20, 50, 100, 120]);
        const X = pick([2, 4, 5, 10, 20, 25]);
        const R = X * pick([5, 8, 10, 20, 40]);
        const IR = V / R;
        const IX = V / X;
        const ask = pick(['i', 'il', 'q'] as const);
        const base = `그림의 R–L–C 병렬 회로(R = ${R} Ω, X_L = X_C = ${X} Ω)에 실효값 ${V} V 를 공진 주파수로 걸었다.`;
        const steps = [
          `공진이라 I_L(−j)과 I_C(+j)가 같은 크기로 상쇄 → 전원 전류 = 저항 전류 I = V/R = ${V}/${R} = ${n(IR, 4)} A (최소)`,
          `L·C 전류: I_L = I_C = V/X = ${V}/${X} = ${n(IX, 4)} A`,
          `Q = I_L / I = ${n(IX, 4)} / ${n(IR, 4)} = ${n(IX / IR, 4)} (= R/X = ${R}/${X})`,
        ];
        const fig = circuitFigure(
          ladder({
            source: { kind: 'acsource', value: V * Math.SQRT2, freqHz: 60, text: `${V} V(실효) · f₀` },
            series: [],
            shunt: [
              { kind: 'resistor', value: R, text: `${R} Ω` },
              { kind: 'inductor', value: lFor(X, 60), text: `X_L = ${X} Ω` },
              { kind: 'capacitor', value: cFor(X, 60), text: `X_C = ${X} Ω` },
            ],
          }),
        );
        if (ask === 'i') return { prompt: `${base} 전원에서 나오는 전류(실효값)는?`, unit: 'A', answer: IR, steps, figure: fig };
        if (ask === 'il') return { prompt: `${base} 인덕터에 흐르는 전류(실효값)는?`, unit: 'A', answer: IX, steps, figure: fig };
        return { prompt: `${base} 전류 확대율 Q 는?`, unit: '', answer: IX / IR, steps, figure: fig };
      },
    },
  ],
};

// ─────────────────────────────────────────────────────────────
// 8. 그래프 읽기와 필터
// ─────────────────────────────────────────────────────────────
const NICE_FC = [100, 200, 500, 1000, 2000, 5000] as const;

function bodeRange(fc: number): { fMin: number; fMax: number } {
  const d = Math.floor(Math.log10(fc));
  return { fMin: 10 ** (d - 2), fMax: 10 ** (d + 2) };
}

const CH8: Chapter = {
  id: 'filter',
  no: 8,
  title: '그래프 읽기와 필터 — 파형·페이저·보드 선도',
  summary:
    '보드 선도는 주파수를 바꿔 가며 출력 크기를 본 그래프. 출력이 입력의 1/√2(−3 dB)로 떨어지는 곳이 차단 주파수 f_c 예요.',
  problemTopics: ['rc', 'rl'],
  mc: [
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
      reverse: true,
    },
    {
      id: 'highpass',
      given: 'RC 회로에서 저항 양단을 출력으로 삼았다. 주파수를 높일수록 출력이 커지다가 입력과 거의 같아졌다. 이 회로는?',
      options: [
        { text: '고역통과 필터', correct: true },
        { text: '저역통과 필터', correct: false },
        { text: '공진 회로', correct: false },
      ],
      explain:
        '주파수가 오르면 X_C 가 작아져 커패시터가 전압을 거의 나눠 갖지 않으니, 저항 쪽(출력)에 전압이 다 걸려요. 높은 주파수를 통과시키는 고역통과 필터입니다.',
      reverse: true,
    },
    {
      id: 'minus3db',
      given: '보드 선도에서 출력이 −3 dB 로 꺾이는 지점은 무엇을 뜻할까?',
      options: [
        { text: '차단 주파수 — 출력이 입력의 약 0.707(1/√2)배', correct: true },
        { text: '공진 주파수 — 출력이 최대', correct: false },
        { text: '출력이 0 이 되는 주파수', correct: false },
      ],
      explain: '−3 dB 는 전압 비로 1/√2 ≈ 0.707, 전력으로는 절반이에요. 통과와 차단의 경계로 정합니다.',
    },
    {
      id: 'phasor-read',
      given: '페이저 다이어그램에서 화살표의 길이와 각도는 각각 무엇일까?',
      options: [
        { text: '길이 = 크기, 각도 = 위상', correct: true },
        { text: '길이 = 주파수, 각도 = 크기', correct: false },
        { text: '길이 = 시간, 각도 = 주파수', correct: false },
      ],
      explain: '페이저는 사인파 하나를 화살표 하나로 압축한 것: 길이가 크기, 가로축에서 기울어진 각이 위상이에요.',
    },
    {
      id: 'g-lp-mc',
      given: '이 보드 선도는 어떤 필터일까?',
      options: [
        { text: '저역통과 — 낮은 주파수는 0 dB 로 통과, 높아질수록 떨어짐', correct: true },
        { text: '고역통과', correct: false },
        { text: '대역통과', correct: false },
      ],
      explain: '왼쪽(낮은 주파수)이 평평하게 통과하고 오른쪽으로 갈수록 내려가요. 낮은 쪽을 통과시키니 저역통과.',
      reverse: true,
      figure: { type: 'bode', kind: 'lowpass', f0: 1000, fMin: 10, fMax: 100000 },
    },
    {
      id: 'g-hp-mc',
      given: '이 보드 선도는 어떤 필터일까?',
      options: [
        { text: '고역통과 — 높은 주파수는 통과, 낮아질수록 떨어짐', correct: true },
        { text: '저역통과', correct: false },
        { text: '대역통과', correct: false },
      ],
      explain: '오른쪽(높은 주파수)이 평평하게 통과하고 왼쪽으로 갈수록 내려가요. 높은 쪽을 통과시키니 고역통과.',
      reverse: true,
      figure: { type: 'bode', kind: 'highpass', f0: 1000, fMin: 10, fMax: 100000 },
    },
    {
      id: 'fc-r-up',
      given: 'RC 저역통과 필터에서 R 을 2배로 키우면 차단 주파수는?',
      options: [
        { text: '절반으로 낮아진다', correct: true },
        { text: '2배로 높아진다', correct: false },
        { text: '그대로다', correct: false },
      ],
      explain: 'f_c = 1/(2πRC) 라 R 이 분모에 있어요. R 2배 → f_c 절반.',
    },
    {
      id: 'db-20',
      given: '출력이 −20 dB 라면 출력 전압은 입력의 몇 배일까?',
      options: [
        { text: '0.1 배', correct: true },
        { text: '0.5 배', correct: false },
        { text: '0.01 배', correct: false },
        { text: '20 배', correct: false },
      ],
      explain: 'dB = 20·log₁₀(출력/입력). −20 dB → log 값 −1 → 10⁻¹ = 0.1 배. (−40 dB 면 0.01 배)',
    },
  ],
  calc: [
    {
      id: 'fc-rc',
      make: () => {
        const R = pick([1000, 4700, 10000]);
        const C = pick([10e-9, 100e-9, 1e-6]);
        const fc = 1 / (TWO_PI * R * C);
        return {
          prompt: `그림의 RC 저역통과 필터 (R = ${e(R, 'Ω')}, C = ${e(C, 'F')}) 의 차단 주파수 f_c 는?`,
          unit: 'Hz',
          answer: fc,
          steps: ['f_c = 1 / (2πRC)', `1 / (2π × ${e(R, 'Ω')} × ${e(C, 'F')}) = ${e(fc, 'Hz')}`],
          figure: circuitFigure(
            ladder({
              source: { kind: 'acsource', value: 1, freqHz: fc, text: '입력' },
              series: [{ kind: 'resistor', value: R, text: e(R, 'Ω') }],
              shunt: [{ kind: 'capacitor', value: C, text: `${e(C, 'F')} (출력)` }],
            }),
          ),
        };
      },
    },
    {
      id: 'fc-rl',
      make: () => {
        const R = pick([100, 1000]);
        const L = pick([10e-3, 100e-3]);
        const fc = R / (TWO_PI * L);
        return {
          prompt: `그림의 RL 고역통과 필터 (R = ${e(R, 'Ω')}, L = ${e(L, 'H')}, 출력 = 인덕터 양단) 의 차단 주파수 f_c 는?`,
          unit: 'Hz',
          answer: fc,
          steps: ['f_c = R / (2πL)', `${R} / (2π × ${L}) = ${e(fc, 'Hz')}`],
          figure: circuitFigure(
            ladder({
              source: { kind: 'acsource', value: 1, freqHz: fc, text: '입력' },
              series: [{ kind: 'resistor', value: R, text: e(R, 'Ω') }],
              shunt: [{ kind: 'inductor', value: L, text: `${e(L, 'H')} (출력)` }],
            }),
          ),
        };
      },
    },
    {
      id: 'fc-to-r',
      make: () => {
        const fc = pick([100, 1000]);
        const C = pick([100e-9, 1e-6]);
        const R = 1 / (TWO_PI * fc * C);
        return {
          prompt: `C = ${e(C, 'F')} 로 차단 주파수 ${e(fc, 'Hz')} 인 RC 저역통과 필터를 만들려면 R 은?`,
          unit: 'Ω',
          answer: R,
          inputHint: '예: 1.59k',
          steps: ['f_c = 1/(2πRC) → R = 1 / (2π·f_c·C)', `R = 1 / (2π × ${fc} × ${e(C, 'F')}) = ${e(R, 'Ω')}`],
          figure: circuitFigure(
            ladder({
              source: { kind: 'acsource', value: 1, freqHz: fc, text: '입력' },
              series: [{ kind: 'resistor', value: R, text: 'R = ?' }],
              shunt: [{ kind: 'capacitor', value: C, text: `${e(C, 'F')} (출력)` }],
            }),
          ),
        };
      },
    },
    {
      id: 'vout-3db',
      make: () => {
        const Vin = pick([1, 5, 10, 12]);
        return {
          prompt: `입력 전압 ${Vin} V 인 필터가 차단 주파수(−3 dB)에서 내는 출력 전압은?`,
          unit: 'V',
          answer: Vin / Math.SQRT2,
          steps: ['−3 dB = 입력의 1/√2 ≈ 0.707 배', `${Vin} / √2 = ${n(Vin / Math.SQRT2)} V`],
        };
      },
    },
    {
      id: 'db-from-ratio',
      make: () => {
        const r = pick([0.1, 0.5, 0.01, 2, 10]);
        const db = 20 * Math.log10(r);
        return {
          prompt: `출력 전압이 입력의 ${r}배일 때 이득은 몇 dB 인가?`,
          unit: 'dB',
          answer: db,
          steps: ['이득[dB] = 20 · log₁₀(출력 / 입력)', `20 × log₁₀(${r}) = ${n(db, 3)} dB`],
        };
      },
    },
    {
      id: 'g-bode-fc',
      make: () => {
        const fc = pick(NICE_FC);
        const kind = pick(['lowpass', 'highpass'] as const);
        return {
          prompt: `그래프는 어떤 ${kind === 'lowpass' ? '저역' : '고역'}통과 필터의 보드 선도다. 차단 주파수 f_c 를 읽어라.`,
          unit: 'Hz',
          answer: fc,
          tolPct: 10,
          inputHint: '가로축은 로그 눈금 (1 → 2 → 5 → 10). 예: 500',
          steps: ['곡선이 −3 dB 점선과 만나는 주파수가 차단 주파수', `f_c ≈ ${e(fc, 'Hz')}`],
          figure: { type: 'bode', kind, f0: fc, ...bodeRange(fc) },
        };
      },
    },
    {
      id: 'g-bode-c',
      make: () => {
        const fc = pick(NICE_FC);
        const R = pick([1000, 10000]);
        const C = 1 / (TWO_PI * R * fc);
        return {
          prompt: `그래프는 R = ${e(R, 'Ω')} 인 RC 저역통과 필터의 보드 선도다. 차단 주파수를 읽고 커패시터 C 를 구하라.`,
          unit: 'F',
          answer: C,
          tolPct: 10,
          inputHint: '예: 159n (n = 10⁻⁹)',
          steps: [`그래프에서 f_c ≈ ${e(fc, 'Hz')}`, `C = 1 / (2πR·f_c) = 1 / (2π × ${R} × ${fc}) = ${e(C, 'F')}`],
          figure: { type: 'bode', kind: 'lowpass', f0: fc, ...bodeRange(fc) },
        };
      },
    },
    {
      id: 'g-bode-db',
      make: () => {
        const fc = pick(NICE_FC);
        const at = fc * 10;
        const db = bodeMagDb('lowpass', at, fc);
        return {
          prompt: `그래프의 저역통과 필터에서 주파수 ${e(at, 'Hz')} 일 때 이득은 약 몇 dB 인가?`,
          unit: 'dB',
          answer: db,
          tolPct: 8,
          steps: [
            `차단 주파수 ${e(fc, 'Hz')} 의 10배 지점`,
            `1차 필터는 차단 주파수 위에서 10배마다 약 −20 dB → 약 ${n(db, 3)} dB`,
          ],
          figure: { type: 'bode', kind: 'lowpass', f0: fc, ...bodeRange(fc) },
        };
      },
    },
  ],
};

export const CHAPTERS: Chapter[] = [CH1, CH2, CH3, CH3B, CH3C, CH4, CH4B, CH5, CH6, CH6B, CH7, CH7B, CH8];

/** 역해석 연습 탭용: 결과 → 원인 문항만 */
export function reverseScenarios(): McQuestion[] {
  return CHAPTERS.flatMap((c) => c.mc.filter((q) => q.reverse));
}

export function findMc(id: string): McQuestion | undefined {
  for (const c of CHAPTERS) {
    const q = c.mc.find((m) => m.id === id);
    if (q) return q;
  }
  return undefined;
}

/** 답 입력 해석: "25m", "1.59k", "377 rad/s", "45°", "26.5u" 등 */
export function parseAnswer(raw: string): number {
  const s = raw
    .replace(/,/g, '')
    .replace(/−/g, '-')
    .trim()
    .replace(/\s*(rad\/s|rad|°|도|번|dB|db|Wb|J|S|C)$/u, '')
    .replace(/u(?=[A-Za-zΩ]*$)/u, 'µ');
  return parseEng(s);
}

export function gradeCalc(q: CalcQuestion, raw: string): boolean {
  const x = parseAnswer(raw);
  if (!Number.isFinite(x)) return false;
  if (q.check === 'angle') return Math.abs(normDeg(x - q.answer)) <= (q.angleTol ?? 1.5);
  return approxEqual(x, q.answer, q.tolPct ?? 2);
}
