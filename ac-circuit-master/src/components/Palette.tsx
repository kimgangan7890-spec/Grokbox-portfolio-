import type { ReactNode } from 'react';
import type { ComponentKind } from '../types';
import { KIND_LABEL } from '../lib/geometry';
import { useCircuitStore } from '../store/circuitStore';

const ICONS: Record<ComponentKind, ReactNode> = {
  resistor: (
    <polyline
      points="2,10 7,10 9,4 13,16 17,4 21,16 25,10 30,10"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    />
  ),
  inductor: (
    <path
      d="M2 10 H6 A3 3 0 0 1 12 10 A3 3 0 0 1 18 10 A3 3 0 0 1 24 10 H30"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    />
  ),
  capacitor: (
    <g fill="none" stroke="currentColor" strokeWidth="2">
      <line x1="2" y1="10" x2="13" y2="10" />
      <line x1="13" y1="2" x2="13" y2="18" />
      <line x1="19" y1="2" x2="19" y2="18" />
      <line x1="19" y1="10" x2="30" y2="10" />
    </g>
  ),
  acsource: (
    <g fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="16" cy="10" r="8" />
      <path d="M10 10 q3 -6 6 0 t6 0" />
    </g>
  ),
  dcsource: (
    <g fill="none" stroke="currentColor" strokeWidth="2">
      <line x1="2" y1="10" x2="12" y2="10" />
      <line x1="12" y1="3" x2="12" y2="17" />
      <line x1="19" y1="6" x2="19" y2="14" />
      <line x1="19" y1="10" x2="30" y2="10" />
    </g>
  ),
  junction: (
    <circle cx="16" cy="10" r="4" fill="currentColor" stroke="none" />
  ),
  ground: (
    <g fill="none" stroke="currentColor" strokeWidth="2">
      <line x1="16" y1="2" x2="16" y2="10" />
      <line x1="9" y1="10" x2="23" y2="10" />
      <line x1="12" y1="14" x2="20" y2="14" />
      <line x1="14" y1="18" x2="18" y2="18" />
    </g>
  ),
};

const ORDER: ComponentKind[] = [
  'resistor',
  'inductor',
  'capacitor',
  'acsource',
  'dcsource',
  'junction',
  'ground',
];

export function Palette() {
  const pendingKind = useCircuitStore((s) => s.pendingKind);
  const setPendingKind = useCircuitStore((s) => s.setPendingKind);
  const wiringFrom = useCircuitStore((s) => s.wiringFrom);

  return (
    <div className="panel">
      <h3>소자</h3>
      {ORDER.map((kind) => (
        <button
          key={kind}
          className={`palette-item${pendingKind === kind ? ' active' : ''}`}
          onClick={() => setPendingKind(pendingKind === kind ? null : kind)}
        >
          <svg width="32" height="20" viewBox="0 0 32 20">
            {ICONS[kind]}
          </svg>
          <span>{KIND_LABEL[kind]}</span>
        </button>
      ))}

      <p className="hint">
        {pendingKind
          ? '캔버스를 클릭해 배치하세요.'
          : wiringFrom
            ? '연결할 다른 단자를 클릭하세요. (Esc 취소)'
            : '소자를 고른 뒤 캔버스를 클릭. 단자(○)를 두 번 클릭하면 배선됩니다.'}
      </p>
    </div>
  );
}
