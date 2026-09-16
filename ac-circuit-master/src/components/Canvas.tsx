import {
  useEffect,
  useRef,
  useState,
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

// 기준(100%) 캔버스 크기. 팬/줌은 이 크기를 기준으로 SVG viewBox 를 움직인다 —
// 배치/드래그/배선 좌표 계산(toSvg)이 getScreenCTM 을 쓰므로 viewBox 변화에 자동 대응한다.
const BASE_W = 1400;
const BASE_H = 900;
const MIN_VB_W = BASE_W / 4; // 최대 4x 확대
const MAX_VB_W = BASE_W * 3.2; // 최대 ~3x 축소(더 넓게)
const PAN_MARGIN = BASE_W; // 기본 영역 밖으로 허용하는 여유(팬이 무한정 빈 곳으로 새지 않게)
const SNAP_RADIUS = 12; // 자석 연결 반경(SVG 단위, GRID=20보다 작게 — "연결 거리가 넓으면 안 됨")

interface ViewBox {
  x: number;
  y: number;
  w: number;
}

function clampW(w: number): number {
  return Math.min(MAX_VB_W, Math.max(MIN_VB_W, w));
}
function vbHeight(vb: { w: number }): number {
  return vb.w * (BASE_H / BASE_W);
}
/** 0..1 범위로 순환시킨다(음수도 안전). DC 전류 애니메이션의 컨베이어 흐름에 쓴다. */
function wrap01(u: number): number {
  return ((u % 1) + 1) % 1;
}
/** 팬/줌 결과가 항상 유효한(그림에서 너무 멀리 벗어나지 않는) 범위 안에 있도록 자른다 */
function clampViewBox(next: ViewBox): ViewBox {
  const w = clampW(next.w);
  const h = vbHeight({ w });
  const minX = Math.min(-PAN_MARGIN, BASE_W + PAN_MARGIN - w);
  const maxX = Math.max(-PAN_MARGIN, BASE_W + PAN_MARGIN - w);
  const minY = Math.min(-PAN_MARGIN, BASE_H + PAN_MARGIN - h);
  const maxY = Math.max(-PAN_MARGIN, BASE_H + PAN_MARGIN - h);
  return {
    x: Math.min(maxX, Math.max(minX, next.x)),
    y: Math.min(maxY, Math.max(minY, next.y)),
    w,
  };
}

interface DragState {
  id: string;
  offsetX: number;
  offsetY: number;
}

interface SnapHit {
  myIndex: number;
  myPos: { x: number; y: number };
  otherTerminalId: string;
  otherPos: { x: number; y: number };
  dist: number;
}

/**
 * 드래그 중인 소자가 (candX, candY) 에 있다면, 다른 소자의 단자와 자석처럼 붙을 수
 * 있는지 검사. 반경(SNAP_RADIUS) 안에서 가장 가까운 단자 쌍 하나만 돌려준다.
 */
function findSnap(
  dragged: CircuitComponent,
  candX: number,
  candY: number,
  all: CircuitComponent[],
): SnapHit | null {
  const hypo = { ...dragged, x: candX, y: candY };
  let best: SnapHit | null = null;
  const n = terminalCount(hypo.kind);
  for (let i = 0; i < n; i++) {
    const myPos = worldTerminal(hypo, i);
    for (const other of all) {
      if (other.id === dragged.id) continue;
      const m = terminalCount(other.kind);
      for (let j = 0; j < m; j++) {
        const otherPos = worldTerminal(other, j);
        const dist = Math.hypot(myPos.x - otherPos.x, myPos.y - otherPos.y);
        if (dist <= SNAP_RADIUS && (!best || dist < best.dist)) {
          best = {
            myIndex: i,
            myPos,
            otherTerminalId: terminalId(other.id, j),
            otherPos,
            dist,
          };
        }
      }
    }
  }
  return best;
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
  const loadSeq = useCircuitStore((s) => s.loadSeq);

  const placeAt = useCircuitStore((s) => s.placeAt);
  const select = useCircuitStore((s) => s.select);
  const moveComponent = useCircuitStore((s) => s.moveComponent);
  const snapshotHistory = useCircuitStore((s) => s.snapshotHistory);
  const terminalClick = useCircuitStore((s) => s.terminalClick);
  const autoConnect = useCircuitStore((s) => s.autoConnect);
  const cancelWiring = useCircuitStore((s) => s.cancelWiring);
  const deleteComponent = useCircuitStore((s) => s.deleteComponent);
  const deleteWire = useCircuitStore((s) => s.deleteWire);
  const undo = useCircuitStore((s) => s.undo);
  const redo = useCircuitStore((s) => s.redo);

  const [drag, setDrag] = useState<DragState | null>(null);
  const [snapTarget, setSnapTarget] = useState<{ from: string; to: string } | null>(null);
  const clock = useClock(animRunning, 1);

  // ---------- 팬/줌 ----------
  const [vb, setVbRaw] = useState<ViewBox>({ x: 0, y: 0, w: BASE_W });
  function setVb(next: ViewBox | ((prev: ViewBox) => ViewBox)) {
    setVbRaw((prev) => clampViewBox(typeof next === 'function' ? next(prev) : next));
  }
  const vbH = vbHeight(vb);

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const [viewDrag, setViewDrag] = useState<{
    startClientX: number;
    startClientY: number;
    startVb: ViewBox;
    moved: boolean;
  } | null>(null);
  const [pinch, setPinch] = useState<{ startDist: number; startW: number } | null>(null);

  // 새 회로를 통째로 불러오면(예제 선택/새 회로/JSON 가져오기) 뷰를 리셋
  useEffect(() => {
    setVbRaw({ x: 0, y: 0, w: BASE_W });
  }, [loadSeq]);

  // 마우스 휠 줌. React onWheel 대신 네이티브 리스너를 써서 preventDefault 가 확실히 먹게 한다.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    function handleWheel(ev: WheelEvent) {
      ev.preventDefault();
      const p = toSvg(ev);
      const factor = ev.deltaY > 0 ? 1.12 : 1 / 1.12;
      setVb((prev) => {
        const newW = clampW(prev.w * factor);
        const scaleFactor = newW / prev.w;
        return {
          x: p.x - (p.x - prev.x) * scaleFactor,
          y: p.y - (p.y - prev.y) * scaleFactor,
          w: newW,
        };
      });
    }
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function zoomBy(factor: number) {
    setVb((prev) => {
      const newW = clampW(prev.w * factor);
      const scaleFactor = newW / prev.w;
      const cx = prev.x + prev.w / 2;
      const cy = prev.y + vbHeight(prev) / 2;
      return {
        x: cx - (cx - prev.x) * scaleFactor,
        y: cy - (cy - prev.y) * scaleFactor,
        w: newW,
      };
    });
  }
  function resetView() {
    setVb({ x: 0, y: 0, w: BASE_W });
  }
  function fitView() {
    if (circuit.components.length === 0) {
      resetView();
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const c of circuit.components) {
      minX = Math.min(minX, c.x);
      maxX = Math.max(maxX, c.x);
      minY = Math.min(minY, c.y);
      maxY = Math.max(maxY, c.y);
    }
    const pad = 90;
    const w = Math.max(200, maxX - minX + pad * 2);
    const h = Math.max(150, maxY - minY + pad * 2);
    const targetW = Math.max(w, h * (BASE_W / BASE_H));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    setVb({ x: cx - targetW / 2, y: cy - vbHeight({ w: targetW }) / 2, w: targetW });
  }

  // 키보드: Esc(배선 취소), Delete(선택 삭제), Ctrl+Z(되돌리기), Ctrl+Shift+Z/Ctrl+Y(다시하기)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cancelWiring();
        useCircuitStore.getState().setPendingKind(null);
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        deleteComponent(selectedId);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, cancelWiring, deleteComponent, undo, redo]);

  function toSvg(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return { x: pt.x, y: pt.y };
  }

  // 빈 배경(그리드) 포인터 다운 — 팬(1손가락)/핀치줌(2손가락) 시작, 또는 클릭(배치/선택)의 후보
  function onBgPointerDown(e: ReactPointerEvent) {
    (e.target as Element).setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size >= 2) {
      setViewDrag(null);
      const [pA, pB] = [...pointersRef.current.values()];
      setPinch({ startDist: Math.hypot(pB.x - pA.x, pB.y - pA.y), startW: vb.w });
    } else {
      setPinch(null);
      setViewDrag({
        startClientX: e.clientX,
        startClientY: e.clientY,
        startVb: vb,
        moved: false,
      });
    }
  }

  function onCompPointerDown(e: ReactPointerEvent, c: CircuitComponent) {
    e.stopPropagation();
    snapshotHistory(); // 드래그로 위치가 바뀌기 전 상태를 한 번만 스냅샷
    select(c.id);
    const p = toSvg(e);
    (e.target as Element).setPointerCapture(e.pointerId);
    setDrag({ id: c.id, offsetX: p.x - c.x, offsetY: p.y - c.y });
  }

  function onPointerMove(e: ReactPointerEvent) {
    // 소자 드래그 — 자석 스냅 검사 포함
    if (drag) {
      const p = toSvg(e);
      const rawX = snap(p.x - drag.offsetX);
      const rawY = snap(p.y - drag.offsetY);
      const comp = circuit.components.find((x) => x.id === drag.id);
      let finalX = rawX;
      let finalY = rawY;
      let nextSnap: { from: string; to: string } | null = null;
      if (comp) {
        const hit = findSnap(comp, rawX, rawY, circuit.components);
        if (hit) {
          finalX = rawX + (hit.otherPos.x - hit.myPos.x);
          finalY = rawY + (hit.otherPos.y - hit.myPos.y);
          nextSnap = { from: terminalId(comp.id, hit.myIndex), to: hit.otherTerminalId };
        }
      }
      setSnapTarget(nextSnap);
      moveComponent(drag.id, finalX, finalY);
      return;
    }

    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // 핀치 줌 (두 손가락)
    if (pinch && pointersRef.current.size === 2) {
      const [pA, pB] = [...pointersRef.current.values()];
      const dist = Math.hypot(pB.x - pA.x, pB.y - pA.y);
      if (dist < 1) return;
      const midScreen = { clientX: (pA.x + pB.x) / 2, clientY: (pA.y + pB.y) / 2 };
      const midSvg = toSvg(midScreen);
      setVb((prev) => {
        const newW = clampW(pinch.startW * (pinch.startDist / dist));
        const scaleFactor = newW / prev.w;
        return {
          x: midSvg.x - (midSvg.x - prev.x) * scaleFactor,
          y: midSvg.y - (midSvg.y - prev.y) * scaleFactor,
          w: newW,
        };
      });
      return;
    }

    // 팬 (한 손가락/마우스 드래그). 임계값 넘기 전엔 안 움직여 — 탭/클릭과 구분.
    if (viewDrag) {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const scale = viewDrag.startVb.w / rect.width;
      const dxScreen = e.clientX - viewDrag.startClientX;
      const dyScreen = e.clientY - viewDrag.startClientY;
      if (Math.hypot(dxScreen, dyScreen) > 4) {
        if (!viewDrag.moved) setViewDrag((v) => (v ? { ...v, moved: true } : v));
        setVb({
          x: viewDrag.startVb.x - dxScreen * scale,
          y: viewDrag.startVb.y - dyScreen * scale,
          w: viewDrag.startVb.w,
        });
      }
    }
  }

  function onPointerUp(e: ReactPointerEvent) {
    pointersRef.current.delete(e.pointerId);

    if (drag) {
      try {
        (e.target as Element).releasePointerCapture(e.pointerId);
      } catch {
        /* noop */
      }
      if (snapTarget) autoConnect(snapTarget.from, snapTarget.to);
      setSnapTarget(null);
      setDrag(null);
      return;
    }

    if (pinch) {
      setPinch(null);
      // 손가락 하나가 남아있으면 그 손가락으로 팬을 이어감
      if (pointersRef.current.size === 1) {
        const [[, p]] = pointersRef.current;
        setViewDrag({ startClientX: p.x, startClientY: p.y, startVb: vb, moved: true });
      }
      return;
    }

    if (viewDrag) {
      try {
        (e.target as Element).releasePointerCapture(e.pointerId);
      } catch {
        /* noop */
      }
      if (!viewDrag.moved) {
        // 움직이지 않았으면 진짜 클릭/탭 — 배치 또는 선택 해제
        if (pendingKind) {
          const p = toSvg(e);
          placeAt(snap(p.x), snap(p.y));
        } else {
          select(null);
          cancelWiring();
        }
      }
      setViewDrag(null);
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
        {` · ${Math.round((BASE_W / vb.w) * 100)}%`}
      </div>
      <div className="canvas-zoom">
        <button onClick={() => zoomBy(1 / 1.25)} title="확대">
          ＋
        </button>
        <button onClick={() => zoomBy(1.25)} title="축소">
          －
        </button>
        <button onClick={resetView} title="100%로">
          100%
        </button>
        <button onClick={fitView} title="회로 전체가 보이게">
          ⤢
        </button>
      </div>

      <svg
        ref={svgRef}
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vbH}`}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        style={{
          cursor: pendingKind ? 'copy' : viewDrag?.moved ? 'grabbing' : 'default',
        }}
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
        {/* 팬/줌으로 갈 수 있는 범위를 넉넉히 덮는 그리드 배경 */}
        <rect
          x={-2000}
          y={-1800}
          width={5500}
          height={4600}
          fill="url(#grid)"
          onPointerDown={onBgPointerDown}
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

            // A→B 방향 전류: A쪽 소자(접지·접점 제외)에서 나가는 전류가 곧 A→B.
            // 접지/접점은 "이 소자를 지나는 전류"라는 개념 자체가 없어(접점은 단자가
            // 3개 이상 배선에 물릴 수 있음) B쪽 값을 대신 쓴다.
            let Iw: Complex | null = null;
            if (ca.kind !== 'ground' && ca.kind !== 'junction') Iw = outOf(aId, Number(aIdx));
            if (!Iw && cb.kind !== 'ground' && cb.kind !== 'junction') {
              const outB = outOf(bId, Number(bIdx));
              Iw = outB ? outB.neg() : null;
            }
            if (!Iw || !Iw.isFinite() || Iw.mag < iMax * 0.02) return null;

            const pa = worldTerminal(ca, Number(aIdx));
            const pb = worldTerminal(cb, Number(bIdx));
            const isDc = result.frequencyHz === 0;
            const arg = 2 * Math.PI * animSpeed * clock + Iw.phase;
            const inst = isDc ? Math.sign(Math.cos(Iw.phase)) || 1 : Math.cos(arg); // 순시 전류 (색/부호)
            const slosh = Math.sin(arg); // AC: 전하 변위 (∫cos)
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
            // DC: 컨베이어처럼 한 방향으로 계속 흘러가며 끝에서 다시 처음으로(wrap)
            const drift = wrap01(inst * animSpeed * clock * 0.5);

            return (
              <g key={`iw_${w.id}`} opacity={opacity}>
                {Array.from({ length: n }, (_, k) => {
                  const base = (k + 0.5) / n; // 배선 위 균등 배치
                  const p = at(isDc ? wrap01(base + drift) : base + gain * slosh);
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
              {c.kind !== 'ground' && c.kind !== 'junction' && (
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
                  c.kind === 'ground' || c.kind === 'junction'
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
                    className={`term${wiringFrom === tid ? ' armed' : ''}${
                      snapTarget?.to === tid ? ' snap' : ''
                    }`}
                    cx={l.x}
                    cy={l.y}
                    r={5}
                    onClick={(e) => {
                      e.stopPropagation();
                      // 접점처럼 몸체가 없어 단자 자체가 클릭 가능한 전부인 소자도
                      // 선택되게 한다 — 안 그러면 Inspector(삭제 버튼 등)를 띄울 방법이 없다.
                      select(c.id);
                      terminalClick(tid);
                    }}
                  />
                );
              })}
            </g>
          );
        })}

        {/* 전류 흐름 애니메이션 (AC = 전하가 앞뒤로 진동, DC = 한 방향으로 꾸준히 흐름) */}
        {result?.ok &&
          circuit.components.map((c) => {
            if (c.kind === 'ground' || c.kind === 'junction') return null;
            const I = result.branchCurrents.get(c.id);
            if (!I || I.mag < iMax * 0.02) return null;
            const t0 = worldTerminal(c, 0);
            const t1 = worldTerminal(c, 1);
            const center = { x: c.x, y: c.y };
            const isDc = result.frequencyHz === 0;
            // DC는 위상이 흔들리지 않으니(0° 또는 180°) 순시전류가 곧 방향 부호로 고정된다.
            const arg = 2 * Math.PI * animSpeed * clock + I.phase;
            const inst = isDc ? Math.sign(Math.cos(I.phase)) || 1 : Math.cos(arg);
            const slosh = Math.sin(arg); // AC: ∫cos — 전하 변위(제자리 진동)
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

            // DC: 컨베이어처럼 한 방향으로 계속 흘러가며 끝에서 다시 처음으로(wrap)
            const drift = wrap01(inst * animSpeed * clock * 0.5);

            return (
              <g key={`i_${c.id}`} opacity={opacity}>
                {[0.2, 0.4, 0.6, 0.8].map((base, k) => {
                  const u = isDc ? wrap01(base + drift) : base + gain * slosh;
                  const p = pointAt(u);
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
