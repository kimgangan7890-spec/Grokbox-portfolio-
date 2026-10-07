/**
 * 개념 지도 데이터 (docs/MVP-개념-지도.md).
 *
 * 목차의 각 장(chapters.ts 의 Chapter id 그대로)을 회로도 위의 "블록"으로 놓고,
 * "이걸 알아야 저걸 안다"를 배선(prereq)으로 잇는다. 위치는 열(col)·행(row)으로 직접 적는다.
 * 수학 기초는 배선 대신 회로도의 "넷 라벨"처럼 이름으로 연결한다(MATH_NETS).
 * 장 이름·요약은 CHAPTERS 에서 가져오므로 여기에는 지도에 쓸 짧은 이름과 대표 식만 둔다.
 */

/** 부품 도감에 나오는 실물 부품 */
export type PartId = 'R' | 'L' | 'C' | 'AC' | 'DC';

export interface GraphNode {
  /** chapters.ts 의 Chapter id */
  id: string;
  /** 지도에 쓰는 짧은 이름 */
  short: string;
  /** 대표 식 한 줄 */
  formula: string;
  col: number;
  row: number;
  /** 먼저 알아야 할 장 */
  prereq: string[];
  /** 먼저 알아야 할 수학 기초 (MATH_NETS 의 id) */
  math: string[];
  /** 이 장에 나오는 부품 */
  parts: PartId[];
  /** 주요 개념 — 지도에서 크게, 회로 기호와 함께 보인다 */
  key?: boolean;
  /**
   * 배선이 다른 블록을 지나가지 않게 가운데 가로 통로 y(행 단위)를 정해 줄 때.
   * 키 = prereq id. 없으면 도착 블록 바로 앞에서 꺾는다.
   */
  via?: Record<string, number>;
}

export const GRAPH: GraphNode[] = [
  { id: 'basic', short: '전압·전류·저항', formula: 'V = I·R', col: 0, row: 1, prereq: [], math: [], parts: ['R'], key: true },
  { id: 'dcac', short: '직류와 교류', formula: 'DC f = 0 · AC f > 0', col: 1, row: 0, prereq: ['basic'], math: [], parts: ['DC', 'AC'] },
  { id: 'rlc', short: 'R · L · C 소자', formula: 'v_L = L·di/dt', col: 1, row: 2, prereq: ['basic'], math: ['derivative'], parts: ['R', 'L', 'C'], key: true },
  { id: 'sine', short: '사인파 읽기', formula: 'Vm·sin(ωt + θ)', col: 2, row: 0, prereq: ['dcac'], math: ['radian'], parts: ['AC'] },
  { id: 'rlc-response', short: '소자 응답(위상)', formula: 'L 지상 · C 진상', col: 2, row: 2, prereq: ['rlc', 'sine'], math: ['derivative'], parts: ['L', 'C'] },
  { id: 'sine-factor', short: '평균·실효값', formula: 'V = Vm / √2', col: 3, row: 0, prereq: ['sine'], math: ['integral'], parts: [] },
  { id: 'sine-complex', short: '페이저·복소수', formula: 'V∠θ = a + jb', col: 3, row: 1, prereq: ['sine'], math: ['complex', 'polarops'], parts: [] },
  { id: 'reactance', short: '리액턴스', formula: 'X_L=ωL · X_C=1/ωC', col: 3, row: 2, prereq: ['rlc-response'], math: [], parts: ['L', 'C'], key: true },
  { id: 'impedance', short: '직렬 · 임피던스', formula: 'Z = R + jX', col: 4, row: 1, prereq: ['sine-complex', 'reactance'], math: ['arctan'], parts: ['R', 'L', 'C'], key: true },
  { id: 'resonance', short: '직렬 공진', formula: 'f₀ = 1 / 2π√(LC)', col: 5, row: 0, prereq: ['impedance'], math: [], parts: ['L', 'C'], key: true },
  { id: 'parallel', short: '병렬 · 어드미턴스', formula: 'Y = 1/Z', col: 5, row: 2, prereq: ['impedance'], math: ['polarops'], parts: ['R', 'L', 'C'] },
  { id: 'filter', short: '그래프·필터', formula: 'f_c = 1 / 2πRC', col: 6, row: 1, prereq: ['resonance', 'reactance'], math: [], parts: ['R', 'C'], via: { reactance: 1.5 } },
  { id: 'resonance-par', short: '병렬 공진', formula: 'Z 최대 · I 확대', col: 6, row: 2, prereq: ['parallel', 'resonance'], math: [], parts: ['L', 'C'] },
];

/** 수학 기초 넷 라벨 — sub 는 "수학 기초" 하위 탭 id */
export const MATH_NETS: { id: string; sub: string; label: string }[] = [
  { id: 'radian', sub: 'radian', label: '호도법·삼각함수' },
  { id: 'integral', sub: 'integral', label: '적분' },
  { id: 'complex', sub: 'complex', label: '복소수·페이저' },
  { id: 'polarops', sub: 'polarops', label: '극형식 계산' },
  { id: 'arctan', sub: 'arctan', label: '역삼각함수' },
  { id: 'derivative', sub: 'derivative', label: '미분' },
];

export function nodeById(id: string): GraphNode | undefined {
  return GRAPH.find((n) => n.id === id);
}

/** prereq 를 거슬러 올라간 모든 장 (자기 자신 제외) */
export function ancestors(id: string): Set<string> {
  const out = new Set<string>();
  const walk = (cur: string) => {
    for (const p of nodeById(cur)?.prereq ?? []) {
      if (!out.has(p)) {
        out.add(p);
        walk(p);
      }
    }
  };
  walk(id);
  return out;
}

/** 이 장을 prereq 로 삼는 모든 장 (자기 자신 제외) */
export function descendants(id: string): Set<string> {
  const out = new Set<string>();
  const walk = (cur: string) => {
    for (const n of GRAPH) {
      if (n.prereq.includes(cur) && !out.has(n.id)) {
        out.add(n.id);
        walk(n.id);
      }
    }
  };
  walk(id);
  return out;
}

/** 데이터 검사: 없는 id 를 가리키는 배선·넷 라벨, 순환. 문제가 없으면 빈 배열 */
export function validateGraph(chapterIds: string[]): string[] {
  const errs: string[] = [];
  const ids = new Set(GRAPH.map((n) => n.id));
  const nets = new Set(MATH_NETS.map((m) => m.id));
  for (const n of GRAPH) {
    if (!chapterIds.includes(n.id)) errs.push(`${n.id}: chapters.ts 에 없는 장`);
    for (const p of n.prereq) if (!ids.has(p)) errs.push(`${n.id}: 없는 선행 장 ${p}`);
    for (const m of n.math) if (!nets.has(m)) errs.push(`${n.id}: 없는 수학 넷 ${m}`);
    if (ancestors(n.id).has(n.id)) errs.push(`${n.id}: 순환`);
  }
  for (const c of chapterIds) if (!ids.has(c)) errs.push(`${c}: 지도에 없는 장`);
  return errs;
}
