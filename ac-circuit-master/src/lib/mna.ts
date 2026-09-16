import type { BodePoint, Circuit, SolveResult } from '../types';
import { Complex } from './complex';
import { solveComplexLinearSystem, zeroMatrix, zeroVector } from './linalg';
import { terminalId } from './geometry';
import { buildNetlist } from './netlist';

/**
 * 소자의 단자 0 -> 단자 1 방향 어드미턴스 Y(ω) 를 반환.
 * (저항/인덕터/커패시터만. 전원은 별도 처리)
 */
function admittance(kind: string, value: number, omega: number): Complex | null {
  switch (kind) {
    case 'resistor':
      if (value <= 0) return null;
      return new Complex(1 / value, 0);
    case 'capacitor':
      // Y = jωC
      return new Complex(0, omega * value);
    case 'inductor': {
      // Y = 1 / (jωL) = -j / (ωL)
      if (omega === 0 || value === 0) return new Complex(0, -1e12); // DC에서 인덕터 ≈ 단락
      return new Complex(0, -1 / (omega * value));
    }
    default:
      return null;
  }
}

export interface MnaOptions {
  /** 해석 주파수 [Hz]. 지정 안 하면 첫 AC 전원의 주파수를 사용 */
  frequencyHz?: number;
}

/**
 * 수정 노드 해석법(Modified Nodal Analysis)으로 단일 주파수 AC 정상상태를 푼다.
 * 전압/전류 페이저는 peak 진폭 기준.
 */
export function solveAC(circuit: Circuit, opts: MnaOptions = {}): SolveResult {
  const net = buildNetlist(circuit);
  const acSources = circuit.components.filter((c) => c.kind === 'acsource');
  const dcSources = circuit.components.filter((c) => c.kind === 'dcsource');
  // DC 전원은 "주파수 0인 전원"과 수학적으로 같다(인덕터=거의 단락, 커패시터=완전 개방).
  // AC 전원이 있으면 그 주파수를 쓰고(기존과 동일), DC 전원만 있으면 무조건 0Hz로 푼다.
  const sources = [...acSources, ...dcSources];

  const freq =
    acSources.length > 0
      ? (opts.frequencyHz ??
        acSources.find((s) => s.frequencyHz && s.frequencyHz > 0)?.frequencyHz ??
        1000)
      : 0;
  const omega = 2 * Math.PI * freq;

  const empty: SolveResult = {
    ok: false,
    frequencyHz: freq,
    nodeVoltages: new Map(),
    branchCurrents: new Map(),
    nodeOfTerminal: net.nodeOfTerminal,
    groundNode: net.groundNode,
    nodeCount: net.nodeCount,
  };

  if (net.error) return { ...empty, error: net.error };
  if (acSources.length > 0 && dcSources.length > 0) {
    return {
      ...empty,
      error:
        'AC 전원과 DC 전원을 한 회로에 같이 쓸 수 없습니다(중첩의 원리는 이 앱에서 다루지 않아요). 한 종류만 남기고 지워주세요.',
    };
  }
  if (sources.length === 0) {
    return { ...empty, error: '전원이 없습니다. AC 전원이나 DC 전원을 하나 배치하세요.' };
  }
  if (net.groundNode === null) {
    return { ...empty, error: '접지(GND)가 없습니다.' };
  }

  const ground = net.groundNode;

  // 비접지 노드 -> 행렬 인덱스
  const nonGround: number[] = [];
  for (let n = 0; n < net.nodeCount; n++) if (n !== ground) nonGround.push(n);
  const rowOfNode = new Map<number, number>();
  nonGround.forEach((n, i) => rowOfNode.set(n, i));

  const N = nonGround.length;
  const M = sources.length;
  const S = N + M;

  if (S === 0) {
    return { ...empty, error: '해석할 노드가 없습니다.' };
  }

  const A = zeroMatrix(S);
  const z = zeroVector(S);

  const nodeIdx = (tid: string): number | null => {
    const node = net.nodeOfTerminal.get(tid);
    if (node === undefined) return null;
    if (node === ground) return null;
    return rowOfNode.get(node)!;
  };

  // --- 어드미턴스 스탬프 (R / L / C) ---
  for (const c of circuit.components) {
    const Y = admittance(c.kind, c.value, omega);
    if (!Y) continue;
    const a = nodeIdx(terminalId(c.id, 0));
    const b = nodeIdx(terminalId(c.id, 1));
    if (a !== null) A[a][a] = A[a][a].add(Y);
    if (b !== null) A[b][b] = A[b][b].add(Y);
    if (a !== null && b !== null) {
      A[a][b] = A[a][b].sub(Y);
      A[b][a] = A[b][a].sub(Y);
    }
  }

  // --- AC 전압원 스탬프 ---
  // 미지수 x[N+k] = 전원 내부를 단자0(+) -> 단자1(-) 방향으로 흐르는 전류
  sources.forEach((s, k) => {
    const r = N + k;
    const p = nodeIdx(terminalId(s.id, 0)); // + 단자
    const n = nodeIdx(terminalId(s.id, 1)); // - 단자
    if (p !== null) {
      A[p][r] = A[p][r].add(Complex.ONE);
      A[r][p] = A[r][p].add(Complex.ONE);
    }
    if (n !== null) {
      A[n][r] = A[n][r].sub(Complex.ONE);
      A[r][n] = A[r][n].sub(Complex.ONE);
    }
    const phase = ((s.phaseDeg ?? 0) * Math.PI) / 180;
    z[r] = Complex.polar(s.value, phase); // Vp - Vn = Vs
  });

  const x = solveComplexLinearSystem(A, z);
  if (!x) {
    return {
      ...empty,
      error:
        '회로를 풀 수 없습니다. 떠 있는 노드나 닫히지 않은 루프가 있는지 확인하세요.',
    };
  }

  // --- 결과 추출 ---
  const nodeVoltages = new Map<number, Complex>();
  nodeVoltages.set(ground, Complex.ZERO);
  nonGround.forEach((node, i) => nodeVoltages.set(node, x[i]));

  const vAt = (tid: string): Complex => {
    const node = net.nodeOfTerminal.get(tid);
    if (node === undefined) return Complex.ZERO;
    return nodeVoltages.get(node) ?? Complex.ZERO;
  };

  const branchCurrents = new Map<string, Complex>();
  for (const c of circuit.components) {
    if (c.kind === 'ground') continue;
    if (c.kind === 'acsource' || c.kind === 'dcsource') {
      const k = sources.indexOf(c);
      // 내부 p->n 전류가 x[N+k]. 외부 회로 기준 "단자0 -> 단자1" 로 흐르는 전류는 그 반대.
      branchCurrents.set(c.id, x[N + k].neg());
      continue;
    }
    const Y = admittance(c.kind, c.value, omega);
    if (!Y) {
      branchCurrents.set(c.id, Complex.ZERO);
      continue;
    }
    const v0 = vAt(terminalId(c.id, 0));
    const v1 = vAt(terminalId(c.id, 1));
    branchCurrents.set(c.id, Y.mul(v0.sub(v1))); // 단자0 -> 단자1 전류
  }

  return {
    ok: true,
    frequencyHz: freq,
    nodeVoltages,
    branchCurrents,
    nodeOfTerminal: net.nodeOfTerminal,
    groundNode: ground,
    nodeCount: net.nodeCount,
  };
}

/**
 * 주파수 스윕 → 보드 선도용 데이터.
 * outNode 전압 크기/위상을 로그 간격 주파수마다 계산.
 * inNode 를 주면 전달함수 |Vout/Vin| (dB) 로 계산.
 */
export function sweepBode(
  circuit: Circuit,
  fmin: number,
  fmax: number,
  points: number,
  outNode: number,
  inNode?: number,
): BodePoint[] {
  const result: BodePoint[] = [];
  const logMin = Math.log10(Math.max(fmin, 1e-6));
  const logMax = Math.log10(Math.max(fmax, fmin * 10));
  for (let i = 0; i < points; i++) {
    const f = Math.pow(10, logMin + ((logMax - logMin) * i) / (points - 1));
    const r = solveAC(circuit, { frequencyHz: f });
    if (!r.ok) {
      result.push({ f, magDb: NaN, phaseDeg: NaN });
      continue;
    }
    const vout = r.nodeVoltages.get(outNode) ?? Complex.ZERO;
    if (inNode !== undefined) {
      const vin = r.nodeVoltages.get(inNode) ?? Complex.ZERO;
      const h = vout.div(vin);
      result.push({ f, magDb: 20 * Math.log10(h.mag), phaseDeg: h.phaseDeg });
    } else {
      result.push({
        f,
        magDb: 20 * Math.log10(Math.max(vout.mag, 1e-12)),
        phaseDeg: vout.phaseDeg,
      });
    }
  }
  return result;
}
