import type { Complex } from './lib/complex';

/** 지원 소자 종류 (MVP: 수동소자 + AC/DC 전원 + 접지 + 접점) */
export type ComponentKind =
  | 'resistor'
  | 'inductor'
  | 'capacitor'
  | 'acsource'
  | 'dcsource'
  | 'junction'
  | 'ground';

export type Rotation = 0 | 90 | 180 | 270;

export interface CircuitComponent {
  id: string;
  kind: ComponentKind;
  /** 표시 이름: R1, L1, C1, V1 ... */
  label: string;
  /** 캔버스 좌표(그리드 스냅됨) — 소자 중심 */
  x: number;
  y: number;
  rotation: Rotation;
  /**
   * 주 파라미터:
   *  - resistor  : 저항 [Ω]
   *  - inductor  : 인덕턴스 [H]
   *  - capacitor : 커패시턴스 [F]
   *  - acsource  : 진폭(peak) [V]
   *  - dcsource  : 전압 [V]
   *  - junction  : 사용 안 함(배선 접점)
   *  - ground    : 사용 안 함
   */
  value: number;
  /** acsource 전용: 위상 [deg] */
  phaseDeg?: number;
  /** acsource 전용: 주파수 [Hz] — 해석 주파수로 사용 */
  frequencyHz?: number;
}

export interface Wire {
  id: string;
  /** 단자 id: `${componentId}:${terminalIndex}` */
  from: string;
  to: string;
}

export interface Circuit {
  components: CircuitComponent[];
  wires: Wire[];
}

/** 단일 주파수 AC 해석 결과 */
export interface SolveResult {
  ok: boolean;
  error?: string;
  frequencyHz: number;
  /** 노드 id -> 전압 페이저 (peak 진폭) */
  nodeVoltages: Map<number, Complex>;
  /** component id -> 전류 페이저 (단자0 → 단자1 방향이 +) */
  branchCurrents: Map<string, Complex>;
  /** 단자 id -> 노드 id */
  nodeOfTerminal: Map<string, number>;
  groundNode: number | null;
  nodeCount: number;
}

export interface BodePoint {
  f: number;
  magDb: number;
  phaseDeg: number;
}

export type AnalysisMode = 'ac' | 'transient' | 'bode';
