/**
 * 문제용 회로 생성기. 모든 회로를 한 가지 "사다리" 배치로 만든다:
 *   전원(왼쪽, 세로) ─ 직렬 소자들(위쪽 선, 가로) ─ 병렬/귀환 소자들(오른쪽, 세로) ─ 아래쪽 선으로 복귀
 * 좌표가 전부 가로·세로로 맞아떨어져서 배선이 대각선으로 꺾이지 않는다.
 * 시뮬레이터에도 그대로 불러올 수 있는 일반 Circuit 이다(전원 값은 peak 기준).
 */
import type { Circuit, CircuitComponent, ComponentKind } from '../types';

export interface PartSpec {
  kind: Extract<ComponentKind, 'resistor' | 'inductor' | 'capacitor'>;
  value: number;
  /** 회로도에 표시할 글자(값을 숨기거나 "X_L = 40 Ω" 처럼 바꿔 쓸 때) */
  text?: string;
}

export interface LadderSpec {
  source: { kind: 'acsource' | 'dcsource'; value: number; freqHz?: number; text?: string };
  /** 위쪽 선에 가로로 이어지는 직렬 소자 */
  series: PartSpec[];
  /** 오른쪽에 세로로 놓여 위·아래 선을 잇는 소자. 첫 번째 것의 위 단자가 출력 */
  shunt: PartSpec[];
}

export interface ProblemCircuit {
  circuit: Circuit;
  /** 보드 선도 출력 단자 */
  outHint: string;
  /** 회로 전류를 잴 소자 (전원 + 단자에서 나가는 방향이 +) */
  currentId: string;
  /** 소자 id → 회로도 표시 글자 */
  labels: Record<string, string>;
}

const PREFIX: Record<PartSpec['kind'], string> = { resistor: 'R', inductor: 'L', capacitor: 'C' };

const SRC_X = 100;
const MID_Y = 200;
const TOP_Y = MID_Y - 40;
const SERIES_X0 = 200;
const SERIES_STEP = 120;
const SHUNT_STEP = 100;

export function ladder(spec: LadderSpec): ProblemCircuit {
  const components: CircuitComponent[] = [];
  const wires: Circuit['wires'] = [];
  const labels: Record<string, string> = {};
  const count: Record<string, number> = {};
  const wire = (from: string, to: string) => wires.push({ id: `w${wires.length}`, from, to });
  const nextId = (k: PartSpec['kind']) => {
    count[k] = (count[k] ?? 0) + 1;
    return `${PREFIX[k]}${count[k]}`;
  };

  const s = spec.source;
  components.push({
    id: 'V1',
    kind: s.kind,
    label: 'V1',
    x: SRC_X,
    y: MID_Y,
    rotation: 90,
    value: s.value,
    phaseDeg: s.kind === 'acsource' ? 0 : undefined,
    frequencyHz: s.kind === 'acsource' ? s.freqHz ?? 60 : undefined,
  });
  if (s.text) labels.V1 = s.text;
  components.push({ id: 'GND1', kind: 'ground', label: 'GND', x: SRC_X, y: MID_Y + 80, rotation: 0, value: 0 });
  wire('V1:1', 'GND1:0');

  let prevTerm = 'V1:0';
  let x = SERIES_X0;
  let firstId: string | null = null;
  for (const p of spec.series) {
    const id = nextId(p.kind);
    components.push({ id, kind: p.kind, label: id, x, y: TOP_Y, rotation: 0, value: p.value });
    if (p.text) labels[id] = p.text;
    wire(prevTerm, `${id}:0`);
    prevTerm = `${id}:1`;
    firstId ??= id;
    x += SERIES_STEP;
  }

  let shuntX = spec.series.length > 0 ? x - SERIES_STEP + 80 : SERIES_X0;
  let prevShunt: string | null = null;
  let outHint = '';
  for (const p of spec.shunt) {
    const id = nextId(p.kind);
    components.push({ id, kind: p.kind, label: id, x: shuntX, y: MID_Y, rotation: 90, value: p.value });
    if (p.text) labels[id] = p.text;
    if (prevShunt) {
      wire(`${prevShunt}:0`, `${id}:0`);
      wire(`${prevShunt}:1`, `${id}:1`);
    } else {
      wire(prevTerm, `${id}:0`);
      wire(`${id}:1`, 'V1:1');
      outHint = `${id}:0`;
    }
    firstId ??= id;
    prevShunt = id;
    // 라벨은 소자 오른쪽 26px 에서 시작하므로, 다음 가지는 라벨이 끝난 뒤에 둔다 (13px 고정폭 글자 ≈ 8px)
    shuntX += Math.max(SHUNT_STEP, 26 + (p.text ?? '').length * 8 + 30);
  }

  // 직렬 소자가 없고 병렬 가지만 여럿이면 "회로 전류"는 첫 소자 전류가 아니라 전원 전류(전체 전류)
  const currentId = spec.series.length === 0 && spec.shunt.length > 1 ? 'V1' : firstId ?? 'V1';
  return { circuit: { components, wires }, outHint, currentId, labels };
}
