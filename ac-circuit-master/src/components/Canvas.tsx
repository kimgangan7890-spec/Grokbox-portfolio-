import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useCircuitStore } from '../store/circuitStore';
import {
  KIND_UNIT,
  snap,
  terminalCount,
  terminalId,
  worldTerminal,
} from '../lib/geometry';
import { formatEng } from '../lib/units';
import { useClock } from '../lib/useClock';
import { CircuitSymbol } from './CircuitSymbol';
import type { CircuitComponent } from '../types';
import type { Complex } from '../lib/complex';

const W = 1400;
const H = 900;

interface DragState {
  id: string;
  offsetX: number;
  offsetY: number;
}

export function Canvas() {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const circuit = useCircuitStore((s) => s.circuit);
  const selectedId = useCircuitStore((s) => s.selectedId);
  const pendingKind = useCircuitStore((s) => s.pendingKind);
  const wiringFrom = useCircuitStore((s) => s.wiringFrom);
  const result = useCircuitStore((s) => s.result);
  const animRunning = useCircuitStore((s) => s.animRunning);
  const animSpeed = useCircuitStore((s) => s.animSpeed);

  const placeAt = useCircuitStore((s) => s.placeAt);
  const select = useCircuitStore((s) => s.select);
  const moveComponent = useCircuitStore((s) => s.moveComponent);
  const terminalClick = useCircuitStore((s) => s.terminalClick);
  const cancelWiring = useCircuitStore((s) => s.cancelWiring);
  const deleteComponent = useCircuitStore((s) => s.deleteComponent);
  const deleteWire = useCircuitStore((s) => s.deleteWire);

  const [drag, setDrag] = useState<DragState | null>(null);
  const clock = useClock(animRunning, 1);

  // 키보드: Esc(배선 취소), Delete(선택 삭제)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cancelWiring();
        useCircuitStore.getState().setPendingKind(null);
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        deleteComponent(selectedId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, cancelWiring, deleteComponent]);

  function toSvg(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return { x: pt.x, y: pt.y };
  }

  // 배경(그리드 rect) 클릭 = 빈 곳 클릭
  function onBackgroundClick(e: ReactMouseEvent) {
    const p = toSvg(e);
    if (pendingKind) {
      placeAt(snap(p.x), snap(p.y));
    } else {
      select(null);
      cancelWiring();
    }
  }

  function onCompPointerDown(e: ReactPointerEvent, c: CircuitComponent) {
    e.stopPropagation();
    select(c.id);
    const p = toSvg(e);
    (e.target as Element).setPointerCapture(e.pointerId);
    setDrag({ id: c.id, offsetX: p.x - c.x, offsetY: p.y - c.y });
  }

  function onPointerMove(e: ReactPointerEvent) {
    if (!drag) return;
    const p = toSvg(e);
    moveComponent(drag.id, snap(p.x - drag.offsetX), snap(p.y - drag.offsetY));
  }

  function onPointerUp(e: ReactPointerEvent) {
    if (drag) {
      try {
        (e.target as Element).releasePointerCapture(e.pointerId);
      } catch {
        /* noop */
      }
      setDrag(null);
    }
  }

  // 애니메이션 인자
  const branch = result?.branchCurrents;
  let iMax = 1e-12;
  if (branch) for (const i of branch.values()) iMax = Math.max(iMax, i.mag);

  // 회로 소자들의 무게중심. 전류 방향 색을 "회로 전체 기준"으로 통일하는 데 쓴다.
  let cenX = 0;
  let cenY = 0;
  if (circuit.components.length > 0) {
    for (const c of circuit.components) {
      cenX += c.x;
      cenY += c.y;
    }
    cenX /= circuit.components.length;
    cenY /= circuit.components.length;
  }

  /**
   * 한 순간의 전류 방향을 "무게중심 기준 시계/반시계"로 판정해 색을 정한다.
   * dir = 순시전류(inst>0)일 때의 실제 진행 방향(월드 좌표), mid = 선분 중점.
   * 이렇게 하면 소자/배선의 단자 순서(규약)와 무관하게, 직렬 루프에서는
   * 한 순간 모든 입자가 같은 색이 되고 반주기마다 함께 뒤집힌다.
   */
  const flowColor = (
    midX: number,
    midY: number,
    dirX: number,
    dirY: number,
    inst: number,
  ): string => {
    const rx = midX - cenX;
    const ry = midY - cenY;
    const circ = inst * (rx * dirY - ry * dirX); // inst · (r × dir)
    return circ >= 0 ? 'var(--pos)' : 'var(--neg)';
  };

  // 노드별 대표 위치 & 전압 (배지용)
  const nodeBadges: Array<{ x: number; y: number; node: number; text: string }> = [];
  if (result?.ok) {
    const acc = new Map<number, { x: number; y: number; n: number }>();
    for (const c of circuit.components) {
      for (let i = 0; i < terminalCount(c.kind); i++) {
        const node = result.nodeOfTerminal.get(terminalId(c.id, i));
        if (node === undefined) continue;
        const w = worldTerminal(c, i);
        const cur = acc.get(node) ?? { x: 0, y: 0, n: 0 };
        acc.set(node, { x: cur.x + w.x, y: cur.y + w.y, n: cur.n + 1 });
      }
    }
    for (const [node, a] of acc) {
      const v = result.nodeVoltages.get(node);
      const isGnd = node === result.groundNode;
      nodeBadges.push({
        x: a.x / a.n,
        y: a.y / a.n,
        node,
        text: isGnd
          ? 'GND'
          : v
            ? `${v.mag.toPrecision(3)}V ∠${v.phaseDeg.toFixed(0)}°`
            : `n${node}`,
      });
    }
  }

  return (
    <div className="canvas-wrap">
      {result && !result.ok && result.error && (
        <div className="canvas-error">⚠ {result.error}</div>
      )}
      <div className="canvas-status">
        {circuit.components.length} 소자 · {circuit.wires.length} 배선
        {result?.ok && ` · f = ${formatEng(result.frequencyHz, 'Hz')}`}
      </div>

      <svg
        ref={svgRef}
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        style={{ cursor: pendingKind ? 'copy' : 'default' }}
      >
        <defs>
          <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path
              d="M20 0 H0 V20"
              fill="none"
              stroke="var(--grid-line)"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect
          x={0}
          y={0}
          width={W}
          height={H}
          fill="url(#grid)"
          onClick={onBackgroundClick}
        />

        {/* 배선 */}
        {circuit.wires.map((w) => {
          const [aId, aIdx] = w.from.split(':');
          const [bId, bIdx] = w.to.split(':');
          const ca = circuit.components.find((c) => c.id === aId);
          const cb = circuit.components.find((c) => c.id === bId);
          if (!ca || !cb) return null;
          const pa = worldTerminal(ca, Number(aIdx));
          const pb = worldTerminal(cb, Number(bIdx));
          return (
            <line
              key={w.id}
              className="wire"
              x1={pa.x}
              y1={pa.y}
              x2={pb.x}
              y2={pb.y}
              onClick={(e) => {
                e.stopPropagation();
                if (confirm('이 배선을 삭제할까요?')) deleteWire(w.id);
              }}
            />
          );
        })}

        {/*
          배선 전류 애니메이션 (옵션 1).
          연결선 위에도 전하 입자를 그려, 소자 입자와 이어져 회로 전체가 "한 몸으로"
          앞뒤 진동하게 만든다. AC라 계속 한 방향으로 돌지 않고 좌우로 출렁인다.

          핵심: 각 배선에 흐르는 전류를 "A→B 방향" 페이저로 구한다.
          전류 부호 규약은 소자 내부 단자0→단자1 방향이 +. 따라서 소자에서 배선으로
          "나가는" 전류는 단자1이면 +I, 단자0이면 −I. 이 방향을 맞춰야 이음매에서
          입자 움직임이 끊기지 않고 자연스럽게 연결된다.
        */}
        {result?.ok &&
          branch &&
          circuit.wires.map((w) => {
            const [aId, aIdx] = w.from.split(':');
            const [bId, bIdx] = w.to.split(':');
            const ca = circuit.components.find((c) => c.id === aId);
            const cb = circuit.components.find((c) => c.id === bId);
            if (!ca || !cb) return null;

            // 소자에서 배선으로 나가는 전류 (단자1: +I, 단자0: −I)
            const outOf = (id: string, idx: number): Complex | null => {
              const I = branch.get(id);
              if (!I) return null;
              return idx === 1 ? I : I.neg();
            };

            // A→B 방향 전류: A쪽 소자(접지 제외)에서 나가는 전류가 곧 A→B.
            // A가 접지면 B에서 나가는 전류(B→A)를 뒤집어 A→B로.
            let Iw: Complex | null = null;
            if (ca.kind !== 'ground') Iw = outOf(aId, Number(aIdx));
            if (!Iw && cb.kind !== 'ground') {
              const outB = outOf(bId, Number(bIdx));
              Iw = outB ? outB.neg() : null;
            }
            if (!Iw || !Iw.isFinite() || Iw.mag < iMax * 0.02) return null;

            const pa = worldTerminal(ca, Number(aIdx));
            const pb = worldTerminal(cb, Number(bIdx));
            const arg = 2 * Math.PI * animSpeed * clock + Iw.phase;
            const inst = Math.cos(arg); // 순시 전류 (색/부호)
            const slosh = Math.sin(arg); // 전하 변위 (∫cos)
            const rel = Iw.mag / iMax;
            const gain = 0.28 * rel;
            const midX = (pa.x + pb.x) / 2;
            const midY = (pa.y + pb.y) / 2;
            const color = flowColor(midX, midY, pb.x - pa.x, pb.y - pa.y, inst);
            const opacity = 0.2 + 0.8 * rel;

            // 배선 길이에 맞춰 입자 수 조절 (짧으면 2개, 길면 최대 5개)
            const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
            const n = Math.max(2, Math.min(5, Math.round(len / 34)));
            const at = (u: number) => {
              const uu = Math.max(0, Math.min(1, u));
              return { x: pa.x + (pb.x - pa.x) * uu, y: pa.y + (pb.y - pa.y) * uu };
            };

            return (
              <g key={`iw_${w.id}`} opacity={opacity}>
                {Array.from({ length: n }, (_, k) => {
                  const base = (k + 0.5) / n; // 배선 위 균등 배치
                  const p = at(base + gain * slosh);
                  return (
                    <circle
                      key={k}
                      cx={p.x}
                      cy={p.y}
                      r={2.2 + 1.3 * Math.abs(inst) * rel}
                      fill={color}
                    />
                  );
                })}
              </g>
            );
          })}

        {/* 노드 배지 */}
        {nodeBadges.map((b) => (
          <text
            key={b.node}
            className="node-badge"
            x={b.x + 8}
            y={b.y - 8}
          >
            {b.text}
          </text>
        ))}

        {/* 소자 */}
        {circuit.components.map((c) => {
          const isSel = c.id === selectedId;
          return (
            <g
              key={c.id}
              className={`comp${isSel ? ' selected' : ''}`}
              transform={`translate(${c.x} ${c.y}) rotate(${c.rotation})`}
            >
              {/* 드래그 히트 영역 */}
              <rect
                className="comp-hit"
                x={-44}
                y={-24}
                width={88}
                height={48}
                onPointerDown={(e) => onCompPointerDown(e, c)}
              />
              <CircuitSymbol kind={c.kind} />
              {c.kind !== 'ground' && (
                <>
                  <text
                    className="comp-label"
                    x={0}
                    y={-20}
                    transform={`rotate(${-c.rotation})`}
                  >
                    {c.label}
                  </text>
                  <text
                    className="comp-value"
                    x={0}
                    y={30}
                    transform={`rotate(${-c.rotation})`}
                  >
                    {c.kind === 'acsource'
                      ? `${formatEng(c.value, 'V')} · ${formatEng(
                          c.frequencyHz ?? 0,
                          'Hz',
                        )}`
                      : formatEng(c.value, KIND_UNIT[c.kind])}
                  </text>
                </>
              )}

              {/* 단자 */}
              {Array.from({ length: terminalCount(c.kind) }).map((_, i) => {
                const locals =
                  c.kind === 'ground'
                    ? [{ x: 0, y: 0 }]
                    : [
                        { x: -40, y: 0 },
                        { x: 40, y: 0 },
                      ];
                const l = locals[i];
                const tid = terminalId(c.id, i);
                return (
                  <circle
                    key={i}
                    className={`term${wiringFrom === tid ? ' armed' : ''}`}
                    cx={l.x}
                    cy={l.y}
                    r={5}
                    onClick={(e) => {
                      e.stopPropagation();
                      terminalClick(tid);
                    }}
                  />
                );
              })}
            </g>
          );
        })}

        {/* 전류 흐름 애니메이션 (AC = 전하가 앞뒤로 진동) */}
        {result?.ok &&
          circuit.components.map((c) => {
            if (c.kind === 'ground') return null;
            const I = result.branchCurrents.get(c.id);
            if (!I || I.mag < iMax * 0.02) return null;
            const t0 = worldTerminal(c, 0);
            const t1 = worldTerminal(c, 1);
            const center = { x: c.x, y: c.y };
            const arg = 2 * Math.PI * animSpeed * clock + I.phase;
            const inst = Math.cos(arg); // 순시 전류 (자기 peak 대비)
            const slosh = Math.sin(arg); // ∫cos — 전하 변위
            const rel = I.mag / iMax;
            const gain = 0.32 * rel;
            const color = flowColor(center.x, center.y, t1.x - t0.x, t1.y - t0.y, inst);
            const opacity = 0.2 + 0.8 * rel;

            const pointAt = (u: number) => {
              const uu = Math.max(0, Math.min(1, u));
              if (uu < 0.5) {
                const k = uu * 2;
                return {
                  x: t0.x + (center.x - t0.x) * k,
                  y: t0.y + (center.y - t0.y) * k,
                };
              }
              const k = (uu - 0.5) * 2;
              return {
                x: center.x + (t1.x - center.x) * k,
                y: center.y + (t1.y - center.y) * k,
              };
            };

            return (
              <g key={`i_${c.id}`} opacity={opacity}>
                {[0.2, 0.4, 0.6, 0.8].map((base, k) => {
                  const p = pointAt(base + gain * slosh);
                  return (
                    <circle
                      key={k}
                      cx={p.x}
                      cy={p.y}
                      r={2.6 + 1.6 * Math.abs(inst) * rel}
                      fill={color}
                    />
                  );
                })}
              </g>
            );
          })}
      </svg>
    </div>
  );
}
