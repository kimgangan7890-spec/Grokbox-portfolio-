/**
 * 부품 도감 데이터: 회로 기호 · 실물 생김새 · 실물 읽는 법.
 * 개념 지도의 블록(GraphNode.parts)과 같은 PartId 로 이어진다.
 */
import type { ComponentKind } from '../types';
import type { PartId } from './conceptGraph';

export interface PartInfo {
  id: PartId;
  name: string;
  /** 회로 기호로 그릴 소자 (CircuitSymbol) */
  symbol: ComponentKind;
  unit: string;
  formula: string;
  /** 한 줄 성질 */
  what: string;
  /** 실물 읽는 법 */
  real: string[];
}

export const PARTS: PartInfo[] = [
  {
    id: 'R',
    name: '저항 R',
    symbol: 'resistor',
    unit: 'Ω (옴)',
    formula: 'V = I·R',
    what: '전류를 방해한다. 주파수와 상관없고 전압·전류 위상이 같다.',
    real: [
      '몸통의 색띠로 값을 읽는다: 노랑 4 · 보라 7 · 빨강 ×10² · 금 ±5% → 4.7 kΩ',
      '색 순서: 검0 갈1 빨2 주3 노4 초5 파6 보7 회8 흰9',
      '방향(극성)이 없어서 거꾸로 꽂아도 된다.',
    ],
  },
  {
    id: 'L',
    name: '인덕터(코일) L',
    symbol: 'inductor',
    unit: 'H (헨리)',
    formula: 'X_L = 2πfL',
    what: '전류 변화를 싫어한다. 주파수가 높을수록 더 막고, 전류가 전압보다 90° 뒤진다.',
    real: [
      '심(페라이트) 위에 구리선을 감은 모양. 감은 수가 많을수록 L 이 크다.',
      '작은 칩 인덕터는 "101" 처럼 숫자로 적는다: 10×10¹ µH = 100 µH',
      '극성 없음.',
    ],
  },
  {
    id: 'C',
    name: '커패시터(콘덴서) C',
    symbol: 'capacitor',
    unit: 'F (패럿)',
    formula: 'X_C = 1 / (2πfC)',
    what: '전압 변화를 싫어한다. 주파수가 높을수록 잘 통하고, 전류가 전압보다 90° 앞선다.',
    real: [
      '세라믹(납작한 원판) "104" = 10×10⁴ pF = 100 nF = 0.1 µF',
      '전해(원통형)는 극성이 있다: 흰 띠(−) 쪽이 마이너스, 긴 다리가 +. 거꾸로 꽂으면 터질 수 있다.',
    ],
  },
  {
    id: 'AC',
    name: '교류 전원',
    symbol: 'acsource',
    unit: 'V (실효값), Hz',
    formula: 'v = Vm·sin(2πft)',
    what: '전압의 방향이 주기적으로 뒤집힌다. 원 안의 물결이 교류 표시.',
    real: [
      '벽 콘센트: 220 V(실효값) · 60 Hz → 최대값 Vm = 220·√2 ≈ 311 V',
      '실험실에서는 함수 발생기로 주파수를 바꿔 가며 쓴다.',
    ],
  },
  {
    id: 'DC',
    name: '직류 전원',
    symbol: 'dcsource',
    unit: 'V',
    formula: 'f = 0',
    what: '방향이 변하지 않는 전압. 긴 선이 +, 짧은 선이 −.',
    real: ['건전지 AA = 1.5 V, 튀어나온 쪽이 +.', '교류 이론에서는 "주파수 0 인 교류"로 본다.'],
  },
];

export function partById(id: PartId): PartInfo {
  return PARTS.find((p) => p.id === id)!;
}
