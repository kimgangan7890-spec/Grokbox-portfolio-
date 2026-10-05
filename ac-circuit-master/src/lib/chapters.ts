/**
 * 목차별 문제 은행. 목차 = "기초 개념" 탭의 1~8절 순서.
 * 각 장은 개념 문제(객관식, 고정 문항)와 계산 문제(숫자 입력, 매번 새 숫자로 생성)를 가진다.
 * reverse: true 인 객관식은 "결과 → 원인" 문항이라 역해석 연습 탭에도 나온다.
 */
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
}

export interface CalcQuestion {
  prompt: string;
  unit: string;
  answer: number;
  /** 'angle' 이면 ±1.5° 로 채점, 아니면 상대오차 2% */
  check?: 'angle';
  steps: string[];
  inputHint?: string;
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

export const CHAPTERS: Chapter[] = [
  // ───────────────────────────── 1
  {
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
    ],
    calc: [
      {
        id: 'ohm-i',
        make: () => {
          const V = pick([5, 9, 12, 24]);
          const R = pick([100, 220, 470, 1000]);
          const I = V / R;
          return {
            prompt: `${V} V 전원에 ${e(R, 'Ω')} 저항을 연결했다. 흐르는 전류 I 는?`,
            unit: 'A',
            answer: I,
            inputHint: '예: 0.025 또는 25m (m = 1/1000)',
            steps: ['옴의 법칙 V = I·R 을 I 에 대해 풀면 I = V / R', `I = ${V} / ${R} = ${e(I, 'A')}`],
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
            prompt: `저항에 ${V} V 를 걸었더니 ${e(I, 'A')} 가 흘렀다. 저항 R 은?`,
            unit: 'Ω',
            answer: R,
            steps: ['R = V / I', `R = ${V} / ${I} = ${e(R, 'Ω')}`],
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
            prompt: `${e(R, 'Ω')} 저항에 ${e(I, 'A')} 가 흐르고 있다. 저항 양단 전압 V 는?`,
            unit: 'V',
            answer: V,
            steps: ['V = I · R', `V = ${I} × ${R} = ${e(V, 'V')}`],
          };
        },
      },
    ],
  },

  // ───────────────────────────── 2
  {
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
    ],
  },

  // ───────────────────────────── 3
  {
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
    ],
    calc: [
      {
        id: 'deg2rad',
        make: () => {
          const deg = pick([30, 45, 60, 90, 120, 135, 150, 180, 270]);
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
        id: 'omega',
        make: () => {
          const f = pick([50, 60, 100, 400, 1000]);
          const w = 2 * Math.PI * f;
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
    ],
  },

  // ───────────────────────────── 4
  {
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
    ],
    calc: [
      {
        id: 'r-only-im',
        make: () => {
          const Vm = pick([10, 100, 200, 311]);
          const R = pick([10, 50, 100]);
          return {
            prompt: `v(t) = ${Vm} · sin ωt [V] 를 ${R} Ω 저항에 걸었다. 전류의 최대값 Im 은?`,
            unit: 'A',
            answer: Vm / R,
            steps: [
              '저항은 위상을 바꾸지 않아서 매 순간 V = I·R 이 그대로 성립',
              `Im = Vm / R = ${Vm} / ${R} = ${n(Vm / R)} A`,
              `→ i(t) = ${n(Vm / R)} · sin ωt (전압과 같은 위상)`,
            ],
          };
        },
      },
    ],
  },

  // ───────────────────────────── 5
  {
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
    ],
    calc: [
      {
        id: 'xl',
        make: () => {
          const f = pick([50, 60, 1000]);
          const L = pick([0.01, 0.05, 0.1, 0.2]);
          const X = 2 * Math.PI * f * L;
          return {
            prompt: `L = ${e(L, 'H')} 인덕터에 ${e(f, 'Hz')} 교류를 걸었다. 유도성 리액턴스 X_L 은?`,
            unit: 'Ω',
            answer: X,
            steps: ['X_L = 2πfL', `X_L = 2π × ${f} × ${L} = ${e(X, 'Ω')}`],
          };
        },
      },
      {
        id: 'xc',
        make: () => {
          const f = pick([60, 1000, 10000]);
          const C = pick([1e-6, 10e-6, 100e-9, 47e-6]);
          const X = 1 / (2 * Math.PI * f * C);
          return {
            prompt: `C = ${e(C, 'F')} 커패시터에 ${e(f, 'Hz')} 교류를 걸었다. 용량성 리액턴스 X_C 는?`,
            unit: 'Ω',
            answer: X,
            inputHint: '예: 159 또는 1.59k',
            steps: ['X_C = 1 / (2πfC)', `X_C = 1 / (2π × ${f} × ${e(C, 'F')}) = ${e(X, 'Ω')}`],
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
    ],
  },

  // ───────────────────────────── 6
  {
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
    ],
    calc: [
      {
        id: 'zmag',
        make: () => {
          const [R, X0, Z] = pick(TRIPLES);
          const X = pick([1, -1]) * X0;
          return {
            prompt: `R = ${R} Ω, X = ${X} Ω${X < 0 ? ' (용량성)' : ' (유도성)'} 인 직렬 회로의 임피던스 크기 |Z| 는?`,
            unit: 'Ω',
            answer: Z,
            steps: ['|Z| = √(R² + X²)', `√(${R}² + ${Math.abs(X)}²) = √${R * R + X * X} = ${Z} Ω`],
          };
        },
      },
      {
        id: 'phi',
        make: () => {
          const R = pick([10, 50, 100]);
          const X = pick([1, -1]) * R * pick([1, Math.sqrt(3), 1 / Math.sqrt(3)]);
          const phi = (Math.atan2(X, R) * 180) / Math.PI;
          return {
            prompt: `R = ${R} Ω, X = ${n(X, 4)} Ω 인 직렬 회로의 위상각 φ 는 몇 도?`,
            unit: '°',
            answer: phi,
            check: 'angle',
            steps: [
              'φ = arctan(X / R)',
              `arctan(${n(X, 4)} / ${R}) = arctan(${n(X / R, 4)}) = ${n(phi, 3)}°`,
              phi > 0 ? 'φ > 0 → 유도성 (전압이 전류보다 앞섬)' : 'φ < 0 → 용량성 (전압이 전류보다 뒤짐)',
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
            prompt: `직렬 RLC: R = ${R} Ω, X_L = ${XL} Ω, X_C = ${XC} Ω. 임피던스 크기 |Z| 는?`,
            unit: 'Ω',
            answer: Z,
            steps: [
              `순리액턴스 X = X_L − X_C = ${XL} − ${XC} = ${X} Ω`,
              `|Z| = √(R² + X²) = √(${R}² + ${X}²) = ${Z} Ω`,
            ],
          };
        },
      },
      {
        id: 'z-current',
        make: () => {
          const [R, X, Z] = pick(TRIPLES);
          const V = pick([100, 200, 220]);
          return {
            prompt: `실효값 ${V} V 전원에 R = ${R} Ω, X_L = ${X} Ω 직렬 회로를 연결했다. 전류(실효값) I 는?`,
            unit: 'A',
            answer: V / Z,
            steps: [
              `|Z| = √(${R}² + ${X}²) = ${Z} Ω`,
              `I = V / |Z| = ${V} / ${Z} = ${n(V / Z)} A (전압이 실효값이면 전류도 실효값)`,
            ],
          };
        },
      },
    ],
  },

  // ───────────────────────────── 7
  {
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
    ],
    calc: [
      {
        id: 'f0',
        make: () => {
          const L = pick([1e-3, 10e-3, 100e-3]);
          const C = pick([10e-9, 100e-9, 1e-6]);
          const f0 = 1 / (2 * Math.PI * Math.sqrt(L * C));
          return {
            prompt: `L = ${e(L, 'H')}, C = ${e(C, 'F')} 직렬 RLC 의 공진 주파수 f₀ 는?`,
            unit: 'Hz',
            answer: f0,
            inputHint: '예: 1590 또는 1.59k',
            steps: ['f₀ = 1 / (2π√(LC))', `√(${e(L, 'H')} × ${e(C, 'F')}) = ${n(Math.sqrt(L * C), 3)}`, `f₀ = 1 / (2π × ${n(Math.sqrt(L * C), 3)}) = ${e(f0, 'Hz')}`],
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
            prompt: `L = ${e(L, 'H')}, C = ${e(C, 'F')} 일 때 공진 각속도 ω₀ 는?`,
            unit: 'rad/s',
            answer: w0,
            steps: ['ω₀ = 1 / √(LC)', `1 / √(${L} × ${C}) = 1 / ${n(Math.sqrt(L * C))} = ${n(w0)} rad/s`],
          };
        },
      },
      {
        id: 'res-current',
        make: () => {
          const V = pick([10, 100, 220]);
          const R = pick([10, 20, 50, 100]);
          return {
            prompt: `R = ${R} Ω 인 직렬 RLC 회로에 ${V} V(실효값)를 공진 주파수로 걸었다. 전류(실효값)는?`,
            unit: 'A',
            answer: V / R,
            steps: ['공진: X_L = X_C 로 상쇄 → Z = R', `I = V / R = ${V} / ${R} = ${n(V / R)} A`],
          };
        },
      },
    ],
  },

  // ───────────────────────────── 8
  {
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
    ],
    calc: [
      {
        id: 'fc-rc',
        make: () => {
          const R = pick([1000, 4700, 10000]);
          const C = pick([10e-9, 100e-9, 1e-6]);
          const fc = 1 / (2 * Math.PI * R * C);
          return {
            prompt: `R = ${e(R, 'Ω')}, C = ${e(C, 'F')} RC 저역통과 필터의 차단 주파수 f_c 는?`,
            unit: 'Hz',
            answer: fc,
            steps: ['f_c = 1 / (2πRC)', `1 / (2π × ${e(R, 'Ω')} × ${e(C, 'F')}) = ${e(fc, 'Hz')}`],
          };
        },
      },
      {
        id: 'fc-rl',
        make: () => {
          const R = pick([100, 1000]);
          const L = pick([10e-3, 100e-3]);
          const fc = R / (2 * Math.PI * L);
          return {
            prompt: `R = ${e(R, 'Ω')}, L = ${e(L, 'H')} RL 회로의 차단(코너) 주파수 f_c 는?`,
            unit: 'Hz',
            answer: fc,
            steps: ['f_c = R / (2πL)', `${R} / (2π × ${L}) = ${e(fc, 'Hz')}`],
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
    ],
  },
];

/** 역해석 연습 탭용: 결과 → 원인 문항만 */
export function reverseScenarios(): McQuestion[] {
  return CHAPTERS.flatMap((c) => c.mc.filter((q) => q.reverse));
}

/** 답 입력 해석: "25m", "1.59k", "377 rad/s", "45°" 등 */
export function parseAnswer(raw: string): number {
  const s = raw
    .replace(/,/g, '')
    .replace(/−/g, '-')
    .trim()
    .replace(/\s*(rad\/s|rad|°|도|번)$/u, '');
  return parseEng(s);
}

export function gradeCalc(q: CalcQuestion, raw: string): boolean {
  const x = parseAnswer(raw);
  if (!Number.isFinite(x)) return false;
  if (q.check === 'angle') return Math.abs(normDeg(x - q.answer)) <= 1.5;
  return approxEqual(x, q.answer, 2);
}
