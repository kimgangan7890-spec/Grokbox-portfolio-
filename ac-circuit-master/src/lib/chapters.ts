/**
 * 목차별 문제 은행. 목차 = "기초 개념" 탭의 1~8절 순서.
 * 각 장은 개념 문제(객관식, 고정 문항)와 계산 문제(숫자 입력, 매번 새 숫자로 생성)를 가진다.
 * 문제에는 그림(회로도·파형·페이저·보드 선도·그래프)이 붙을 수 있고, 그림의 값이 곧 문제의 값이다.
 * reverse: true 인 객관식은 "결과 → 원인" 문항이라 역해석 연습 탭에도 나온다.
 */
import { ladder } from './circuits';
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
// 3. 사인파 읽기
// ─────────────────────────────────────────────────────────────
const RAD_FRACTIONS = [30, 45, 60, 90, 120, 135, 150, 180, 270] as const;

const CH3: Chapter = {
  id: 'sine',
  no: 3,
  title: '사인파 읽기 — 각도·주기·실효값·위상·극형식',
  summary:
    'v(t) = Vm·sin(ωt + θ) 하나에 최대값 Vm, 각속도 ω = 2πf, 위상 θ 가 다 들어 있어요. 같은 사인파를 V∠θ(극형식), a + jb 로도 적어요.',
  math: [
    { sub: 'radian', label: '호도법' },
    { sub: 'period', label: '주기·각속도' },
    { sub: 'rms', label: '최대값·실효값' },
    { sub: 'leadlag', label: '앞섬·뒤짐' },
    { sub: 'forms', label: '표시법' },
    { sub: 'polarops', label: '극형식 계산' },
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
      id: 'avg-zero',
      given: '사인파를 한 주기 전체로 평균하면 0 이 된다. 이유는?',
      options: [
        { text: '위쪽(+) 넓이와 아래쪽(−) 넓이가 똑같아서 서로 상쇄된다', correct: true },
        { text: '사인파는 대부분의 시간 동안 0 이라서', correct: false },
        { text: '측정 장비가 평균을 못 재서', correct: false },
      ],
      explain: '그래서 교류의 "크기"는 평균 대신 실효값(같은 열을 내는 직류값)이나 반주기 평균으로 말해요.',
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
// 4. 소자 3형제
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

const CH4: Chapter = {
  id: 'rlc',
  no: 4,
  title: '소자 3형제 — 저항 R · 인덕터 L · 커패시터 C',
  summary:
    'R 은 에너지를 열로 소모, L·C 는 저장했다 돌려줘요. 그래서 R 은 위상이 그대로, L 은 전류가 90° 뒤지고, C 는 90° 앞서요.',
  math: [{ sub: 'phase', label: 'R·L·C 위상 관계' }],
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
      id: 'dc-lc',
      given: '직류(DC)에서 충분히 시간이 지난 뒤 인덕터와 커패시터는 각각 어떻게 보일까?',
      options: [
        { text: '인덕터 = 전선(단락), 커패시터 = 끊김(개방)', correct: true },
        { text: '인덕터 = 끊김(개방), 커패시터 = 전선(단락)', correct: false },
        { text: '둘 다 전선(단락)', correct: false },
        { text: '둘 다 끊김(개방)', correct: false },
      ],
      explain: '직류는 변화가 없어요. 변화를 막는 인덕터는 막을 게 없어 전선이 되고, 변화가 있어야 전류가 흐르는 커패시터는 끊긴 것처럼 됩니다.',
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
    {
      id: 'store-form',
      given: '인덕터와 커패시터는 에너지를 각각 어떤 형태로 저장할까?',
      options: [
        { text: '인덕터 = 자기장, 커패시터 = 전기장', correct: true },
        { text: '인덕터 = 전기장, 커패시터 = 자기장', correct: false },
        { text: '둘 다 열', correct: false },
      ],
      explain: '코일에 전류가 흐르면 자기장이 생기고, 커패시터 판 사이에 전하가 쌓이면 전기장이 생겨요.',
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
            '전류는 전압보다 90° 뒤진다',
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
            '전류는 전압보다 90° 앞선다',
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
  title: '임피던스와 위상각 — 크기 + 시간차',
  summary:
    'Z = R + jX. 크기 |Z| = √(R² + X²), 위상각 φ = arctan(X/R). X > 0 이면 유도성(전압이 앞섬), X < 0 이면 용량성.',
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
  title: '공진 — L 과 C 가 서로 상쇄되는 순간',
  summary: 'X_L = X_C 가 되는 주파수 f₀ = 1/(2π√(LC)) 에서 리액턴스가 사라져 Z = R(최소), 전류는 최대.',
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
  ],
  calc: [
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

export const CHAPTERS: Chapter[] = [CH1, CH2, CH3, CH4, CH5, CH6, CH7, CH8];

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
    .replace(/\s*(rad\/s|rad|°|도|번|dB|db)$/u, '')
    .replace(/u(?=[A-Za-zΩ]*$)/u, 'µ');
  return parseEng(s);
}

export function gradeCalc(q: CalcQuestion, raw: string): boolean {
  const x = parseAnswer(raw);
  if (!Number.isFinite(x)) return false;
  if (q.check === 'angle') return Math.abs(normDeg(x - q.answer)) <= (q.angleTol ?? 1.5);
  return approxEqual(x, q.answer, q.tolPct ?? 2);
}
