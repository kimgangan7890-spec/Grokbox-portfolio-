import type { Circuit } from '../types';
import { terminalCount, terminalId, worldTerminal } from './geometry';

export interface Netlist {
  /** 단자 id -> 노드 id (0..nodeCount-1) */
  nodeOfTerminal: Map<string, number>;
  nodeCount: number;
  /** 접지 노드 id. 접지 소자가 없으면 null */
  groundNode: number | null;
  /** 각 노드에 속한 단자 id 목록 */
  terminalsOfNode: Map<number, string[]>;
  error?: string;
}

/** Union-Find */
class DSU {
  parent = new Map<string, string>();

  find(a: string): string {
    if (!this.parent.has(a)) this.parent.set(a, a);
    let root = a;
    while (this.parent.get(root) !== root) root = this.parent.get(root)!;
    // path compression
    let cur = a;
    while (this.parent.get(cur) !== root) {
      const next = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

/**
 * 스키매틱(소자 + 와이어)을 노드 리스트로 변환한다.
 * - 와이어로 연결된 단자들은 같은 노드
 * - 정확히 같은 좌표에 놓인 단자들도 같은 노드로 병합
 * - 접지 소자들의 단자가 접지 노드를 결정
 */
export function buildNetlist(circuit: Circuit): Netlist {
  const dsu = new DSU();
  const allTerminals: string[] = [];

  for (const c of circuit.components) {
    const n = terminalCount(c.kind);
    for (let i = 0; i < n; i++) {
      const tid = terminalId(c.id, i);
      allTerminals.push(tid);
      dsu.find(tid); // 등록
    }
  }

  // 와이어 연결
  for (const w of circuit.wires) {
    dsu.union(w.from, w.to);
  }

  // 좌표가 겹치는 단자 병합
  const byPos = new Map<string, string>();
  for (const c of circuit.components) {
    const n = terminalCount(c.kind);
    for (let i = 0; i < n; i++) {
      const p = worldTerminal(c, i);
      const key = `${Math.round(p.x)},${Math.round(p.y)}`;
      const tid = terminalId(c.id, i);
      const existing = byPos.get(key);
      if (existing) dsu.union(existing, tid);
      else byPos.set(key, tid);
    }
  }

  // 루트 -> 노드 id 부여
  const rootToNode = new Map<string, number>();
  const nodeOfTerminal = new Map<string, number>();
  const terminalsOfNode = new Map<number, string[]>();
  let nextNode = 0;
  for (const tid of allTerminals) {
    const root = dsu.find(tid);
    let node = rootToNode.get(root);
    if (node === undefined) {
      node = nextNode++;
      rootToNode.set(root, node);
      terminalsOfNode.set(node, []);
    }
    nodeOfTerminal.set(tid, node);
    terminalsOfNode.get(node)!.push(tid);
  }

  // 접지 노드 결정 (접지 소자가 여러 개면 서로 같은 노드로 취급)
  let groundNode: number | null = null;
  const groundNodes = new Set<number>();
  for (const c of circuit.components) {
    if (c.kind !== 'ground') continue;
    const node = nodeOfTerminal.get(terminalId(c.id, 0));
    if (node !== undefined) groundNodes.add(node);
  }
  if (groundNodes.size > 0) {
    // 첫 번째를 대표 접지로. (분리된 접지 심볼이 여러 개면 사용자에게 경고는 mna 단계에서)
    groundNode = Math.min(...groundNodes);
  }

  let error: string | undefined;
  if (circuit.components.length === 0) {
    error = '회로가 비어 있습니다. 소자를 배치하세요.';
  } else if (groundNode === null) {
    error = '접지(GND)가 없습니다. 기준 전위를 위해 접지 소자를 하나 배치하세요.';
  } else if (groundNodes.size > 1) {
    error =
      '접지 심볼이 서로 연결되어 있지 않습니다. 모든 접지를 같은 노드에 연결하세요.';
  }

  return { nodeOfTerminal, nodeCount: nextNode, groundNode, terminalsOfNode, error };
}
