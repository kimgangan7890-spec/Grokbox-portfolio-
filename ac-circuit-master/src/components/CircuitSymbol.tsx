import type { ComponentKind } from '../types';
import { LEAD } from '../lib/geometry';

/**
 * 소자 심볼을 로컬 좌표계(중심 원점, 수평 배치)로 그린다.
 * 단자는 (-LEAD, 0) 와 (LEAD, 0). 접지는 (0,0) 한 개.
 */
export function CircuitSymbol({ kind }: { kind: ComponentKind }) {
  switch (kind) {
    case 'resistor':
      return (
        <>
          <line x1={-LEAD} y1={0} x2={-20} y2={0} className="comp-body" />
          <polyline
            className="comp-body"
            points="-20,0 -16,-9 -8,9 0,-9 8,9 16,-9 20,0"
          />
          <line x1={20} y1={0} x2={LEAD} y2={0} className="comp-body" />
        </>
      );
    case 'inductor':
      return (
        <>
          <line x1={-LEAD} y1={0} x2={-24} y2={0} className="comp-body" />
          <path
            className="comp-body"
            d="M-24 0 A6 6 0 0 1 -12 0 A6 6 0 0 1 0 0 A6 6 0 0 1 12 0 A6 6 0 0 1 24 0"
          />
          <line x1={24} y1={0} x2={LEAD} y2={0} className="comp-body" />
        </>
      );
    case 'capacitor':
      return (
        <>
          <line x1={-LEAD} y1={0} x2={-6} y2={0} className="comp-body" />
          <line x1={-6} y1={-14} x2={-6} y2={14} className="comp-body" />
          <line x1={6} y1={-14} x2={6} y2={14} className="comp-body" />
          <line x1={6} y1={0} x2={LEAD} y2={0} className="comp-body" />
        </>
      );
    case 'acsource':
      return (
        <>
          <line x1={-LEAD} y1={0} x2={-16} y2={0} className="comp-body" />
          <circle cx={0} cy={0} r={16} className="comp-body" />
          <path className="comp-body" d="M-9 0 q4.5 -9 9 0 t9 0" />
          <line x1={16} y1={0} x2={LEAD} y2={0} className="comp-body" />
          <text x={-24} y={-6} className="comp-value">
            +
          </text>
        </>
      );
    case 'dcsource':
      // 배터리 기호: 긴 선(+) · 짧은 선(−). 파형이 없어서 AC(원+물결)와 한눈에 구분됨.
      return (
        <>
          <line x1={-LEAD} y1={0} x2={-8} y2={0} className="comp-body" />
          <line x1={-8} y1={-14} x2={-8} y2={14} className="comp-body" />
          <line x1={4} y1={-7} x2={4} y2={7} className="comp-body" />
          <line x1={4} y1={0} x2={LEAD} y2={0} className="comp-body" />
          <text x={-18} y={-18} className="comp-value">
            +
          </text>
        </>
      );
    case 'junction':
      // 접점: 배선 여러 개가 만나는 점. 리드 없이 점 하나뿐.
      return <circle cx={0} cy={0} r={4.5} className="comp-junction" />;
    case 'ground':
      return (
        <>
          <line x1={0} y1={0} x2={0} y2={14} className="comp-body" />
          <line x1={-12} y1={14} x2={12} y2={14} className="comp-body" />
          <line x1={-8} y1={19} x2={8} y2={19} className="comp-body" />
          <line x1={-4} y1={24} x2={4} y2={24} className="comp-body" />
        </>
      );
    default:
      return null;
  }
}
