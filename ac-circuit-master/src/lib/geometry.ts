import type { CircuitComponent, ComponentKind, Rotation } from '../types';

export const GRID = 20;
/** 단자까지의 리드 길이 (소자 중심 기준) */
export const LEAD = 40;

export function snap(v: number): number {
  return Math.round(v / GRID) * GRID;
}

/** 회전 전, 소자 로컬 좌표계에서의 단자 위치 */
export function localTerminals(kind: ComponentKind): Array<{ x: number; y: number }> {
  if (kind === 'ground' || kind === 'junction') {
    // 접지·접점은 1단자, 소자 중심이 곧 단자 위치
    return [{ x: 0, y: 0 }];
  }
  // 2단자 소자는 모두 수평 배치. 회전은 rotation 으로 처리.
  return [
    { x: -LEAD, y: 0 },
    { x: LEAD, y: 0 },
  ];
}

function rotate(p: { x: number; y: number }, rot: Rotation): { x: number; y: number } {
  switch (rot) {
    case 90:
      return { x: -p.y, y: p.x };
    case 180:
      return { x: -p.x, y: -p.y };
    case 270:
      return { x: p.y, y: -p.x };
    default:
      return p;
  }
}

/** 소자의 index 번째 단자의 월드(캔버스) 좌표 */
export function worldTerminal(c: CircuitComponent, index: number): { x: number; y: number } {
  const locals = localTerminals(c.kind);
  const local = locals[index] ?? locals[0];
  const r = rotate(local, c.rotation);
  return { x: c.x + r.x, y: c.y + r.y };
}

export function terminalId(componentId: string, index: number): string {
  return `${componentId}:${index}`;
}

export function parseTerminalId(tid: string): { componentId: string; index: number } {
  const i = tid.lastIndexOf(':');
  return { componentId: tid.slice(0, i), index: Number(tid.slice(i + 1)) };
}

export function terminalCount(kind: ComponentKind): number {
  return kind === 'ground' || kind === 'junction' ? 1 : 2;
}

export const KIND_LABEL: Record<ComponentKind, string> = {
  resistor: '저항 R',
  inductor: '인덕터 L',
  capacitor: '커패시터 C',
  acsource: 'AC 전원 V',
  dcsource: 'DC 전원 V',
  junction: '접점',
  ground: '접지 GND',
};

/** 소자 종류별 파라미터 표시 단위 */
export const KIND_UNIT: Record<ComponentKind, string> = {
  resistor: 'Ω',
  inductor: 'H',
  capacitor: 'F',
  acsource: 'V',
  dcsource: 'V',
  junction: '',
  ground: '',
};

/** 새 소자 기본값 */
export function defaultValue(kind: ComponentKind): number {
  switch (kind) {
    case 'resistor':
      return 1000; // 1 kΩ
    case 'inductor':
      return 10e-3; // 10 mH
    case 'capacitor':
      return 100e-9; // 100 nF
    case 'acsource':
      return 5; // 5 V peak
    case 'dcsource':
      return 5; // 5 V
    default:
      return 0;
  }
}
