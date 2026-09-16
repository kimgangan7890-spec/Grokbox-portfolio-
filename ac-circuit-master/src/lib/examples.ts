import type { Circuit, CircuitComponent, Rotation } from '../types';

export interface Example {
  id: string;
  name: string;
  description: string;
  circuit: Circuit;
  /** 보드 선도 기본 출력으로 삼을 단자 id */
  outHint?: string;
}

type Spec = {
  id: string;
  kind: CircuitComponent['kind'];
  label: string;
  x: number;
  y: number;
  rotation?: Rotation;
  value?: number;
  phaseDeg?: number;
  frequencyHz?: number;
};

function comp(s: Spec): CircuitComponent {
  return {
    id: s.id,
    kind: s.kind,
    label: s.label,
    x: s.x,
    y: s.y,
    rotation: s.rotation ?? 0,
    value: s.value ?? 0,
    phaseDeg: s.phaseDeg,
    frequencyHz: s.frequencyHz,
  };
}

function wire(from: string, to: string) {
  return { id: `w_${from}_${to}`, from, to };
}

/** RC 저역통과 필터 */
const rcLowPass: Example = {
  id: 'rc-lowpass',
  name: 'RC 저역통과 필터',
  description:
    '직렬 R, 병렬 C. 커패시터 양단 전압이 출력. 차단 주파수 fc = 1/(2πRC).',
  outHint: 'C1:0',
  circuit: {
    components: [
      comp({ id: 'V1', kind: 'acsource', label: 'V1', x: 120, y: 240, rotation: 90, value: 5, phaseDeg: 0, frequencyHz: 1000 }),
      comp({ id: 'R1', kind: 'resistor', label: 'R1', x: 220, y: 200, value: 1600 }),
      comp({ id: 'C1', kind: 'capacitor', label: 'C1', x: 300, y: 240, rotation: 90, value: 100e-9 }),
      comp({ id: 'GND1', kind: 'ground', label: 'GND', x: 120, y: 340 }),
    ],
    wires: [
      wire('V1:0', 'R1:0'),
      wire('R1:1', 'C1:0'),
      wire('C1:1', 'V1:1'),
      wire('V1:1', 'GND1:0'),
    ],
  },
};

/**
 * 직렬 V-L-C-R 회로를 만든다. 공식 계산기(Calculator.tsx)의 값을 시뮬레이터에
 * 그대로 적용("→ 시뮬레이터에 적용")할 때와, 아래 기본 예제 둘 다 이 배치를 쓴다.
 */
export function seriesRlcCircuit(params: {
  r: number;
  l: number;
  c: number;
  freqHz: number;
  vPeak: number;
}): Circuit {
  const { r, l, c, freqHz, vPeak } = params;
  return {
    components: [
      comp({
        id: 'V1',
        kind: 'acsource',
        label: 'V1',
        x: 120,
        y: 260,
        rotation: 90,
        value: vPeak,
        phaseDeg: 0,
        frequencyHz: freqHz,
      }),
      comp({ id: 'L1', kind: 'inductor', label: 'L1', x: 220, y: 220, value: l }),
      comp({ id: 'C1', kind: 'capacitor', label: 'C1', x: 340, y: 220, value: c }),
      comp({
        id: 'R1',
        kind: 'resistor',
        label: 'R1',
        x: 420,
        y: 260,
        rotation: 90,
        value: r,
      }),
      comp({ id: 'GND1', kind: 'ground', label: 'GND', x: 120, y: 360 }),
    ],
    wires: [
      wire('V1:0', 'L1:0'),
      wire('L1:1', 'C1:0'),
      wire('C1:1', 'R1:0'),
      wire('R1:1', 'V1:1'),
      wire('V1:1', 'GND1:0'),
    ],
  };
}

/** 직렬 RLC 공진 회로 */
const seriesRLC: Example = {
  id: 'series-rlc',
  name: '직렬 RLC 공진',
  description:
    'L, C, R 직렬. 공진 주파수 f0 = 1/(2π√(LC)) 에서 임피던스 최소 → 전류 최대.',
  outHint: 'R1:0',
  circuit: seriesRlcCircuit({ r: 100, l: 10e-3, c: 100e-9, freqHz: 5000, vPeak: 5 }),
};

/** RL 1차 회로 */
const rlCircuit: Example = {
  id: 'rl-highpass',
  name: 'RL 고역통과',
  description: '직렬 R, 인덕터 양단 전압이 출력. 코너 주파수 fc = R/(2πL).',
  outHint: 'L1:0',
  circuit: {
    components: [
      comp({ id: 'V1', kind: 'acsource', label: 'V1', x: 120, y: 240, rotation: 90, value: 5, phaseDeg: 0, frequencyHz: 1000 }),
      comp({ id: 'R1', kind: 'resistor', label: 'R1', x: 220, y: 200, value: 1000 }),
      comp({ id: 'L1', kind: 'inductor', label: 'L1', x: 300, y: 240, rotation: 90, value: 100e-3 }),
      comp({ id: 'GND1', kind: 'ground', label: 'GND', x: 120, y: 340 }),
    ],
    wires: [
      wire('V1:0', 'R1:0'),
      wire('R1:1', 'L1:0'),
      wire('L1:1', 'V1:1'),
      wire('V1:1', 'GND1:0'),
    ],
  },
};

export const EXAMPLES: Example[] = [rcLowPass, seriesRLC, rlCircuit];

export function emptyCircuit(): Circuit {
  return { components: [], wires: [] };
}
