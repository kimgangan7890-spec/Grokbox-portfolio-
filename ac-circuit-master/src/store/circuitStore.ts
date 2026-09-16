import { create } from 'zustand';
import type {
  BodePoint,
  Circuit,
  CircuitComponent,
  ComponentKind,
  Rotation,
  SolveResult,
} from '../types';
import { defaultValue } from '../lib/geometry';
import { solveAC, sweepBode } from '../lib/mna';
import { buildNetlist } from '../lib/netlist';
import { EXAMPLES, emptyCircuit } from '../lib/examples';

let idCounter = 0;
function newId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter}`;
}

const LABEL_PREFIX: Record<ComponentKind, string> = {
  resistor: 'R',
  inductor: 'L',
  capacitor: 'C',
  acsource: 'V',
  dcsource: 'B',
  junction: 'J',
  ground: 'GND',
};

/** 되돌리기 스택 최대 깊이 */
const HISTORY_LIMIT = 50;

function nextLabel(components: CircuitComponent[], kind: ComponentKind): string {
  if (kind === 'ground') return 'GND';
  const prefix = LABEL_PREFIX[kind];
  let max = 0;
  for (const c of components) {
    if (c.kind !== kind) continue;
    const m = c.label.match(new RegExp(`^${prefix}(\\d+)$`));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${max + 1}`;
}

interface CircuitState {
  circuit: Circuit;
  selectedId: string | null;
  pendingKind: ComponentKind | null;
  wiringFrom: string | null;

  analysisFreqHz: number | null; // null = 전원 주파수 사용
  result: SolveResult | null;

  bode: BodePoint[] | null;
  bodeOutNode: number | null;
  bodeInNode: number | null;
  sweepMin: number;
  sweepMax: number;
  sweepPoints: number;

  animRunning: boolean;
  animSpeed: number; // 화면 표시용 주파수 [Hz]

  /** 회로가 통째로 새로 로드될 때마다 +1. 캔버스가 이 값을 보고 팬/줌 뷰를 리셋한다. */
  loadSeq: number;

  /** 되돌리기/다시하기 스택(회로 데이터 스냅샷만). 배열이므로 .length로 가능 여부 판단. */
  undoStack: Circuit[];
  redoStack: Circuit[];

  // --- 편집 ---
  setPendingKind: (k: ComponentKind | null) => void;
  placeAt: (x: number, y: number) => void;
  moveComponent: (id: string, x: number, y: number) => void;
  /** 드래그 등 연속 동작을 시작하기 전에 한 번만 호출 — 그 지점으로 되돌릴 수 있게 스냅샷 */
  snapshotHistory: () => void;
  rotateComponent: (id: string) => void;
  updateComponent: (id: string, patch: Partial<CircuitComponent>) => void;
  deleteComponent: (id: string) => void;
  select: (id: string | null) => void;
  terminalClick: (terminalId: string) => void;
  /** 드래그로 소자를 가까이 붙였을 때(자석 스냅) 바로 배선 연결 */
  autoConnect: (from: string, to: string) => void;
  cancelWiring: () => void;
  deleteWire: (id: string) => void;
  undo: () => void;
  redo: () => void;

  // --- 회로 로드 ---
  loadExample: (id: string) => void;
  loadCircuit: (c: Circuit, outHint?: string) => void;
  clearCircuit: () => void;

  // --- 해석 ---
  setAnalysisFreq: (hz: number | null) => void;
  run: () => void;
  runBode: () => void;
  setBodeNodes: (out: number | null, inn: number | null) => void;
  setSweepRange: (min: number, max: number, points: number) => void;

  // --- 애니메이션 ---
  setAnimRunning: (v: boolean) => void;
  setAnimSpeed: (v: number) => void;
}

export const useCircuitStore = create<CircuitState>()((set, get) => {
  /** 회로가 풀 수 있는 상태면 자동으로 다시 계산 */
  function recompute() {
    const { circuit, analysisFreqHz } = get();
    const hasSource = circuit.components.some(
      (c) => c.kind === 'acsource' || c.kind === 'dcsource',
    );
    const hasGround = circuit.components.some((c) => c.kind === 'ground');
    if (!hasSource || !hasGround) {
      set({ result: null });
      return;
    }
    try {
      const result = solveAC(circuit, {
        frequencyHz: analysisFreqHz ?? undefined,
      });
      set({ result });
    } catch (e) {
      set({
        result: {
          ok: false,
          error: e instanceof Error ? e.message : String(e),
          frequencyHz: analysisFreqHz ?? 0,
          nodeVoltages: new Map(),
          branchCurrents: new Map(),
          nodeOfTerminal: new Map(),
          groundNode: null,
          nodeCount: 0,
        },
      });
    }
  }

  /**
   * 되돌리기 스냅샷 push. circuit 은 모든 편집 액션이 불변 갱신(새 객체)만 하므로
   * 참조만 저장해도 안전 — 딥 클론 불필요. 새 작업이 생기면 redo 스택은 버린다(표준 동작).
   */
  function pushHistory() {
    const { circuit, undoStack } = get();
    set({
      undoStack: [...undoStack, circuit].slice(-HISTORY_LIMIT),
      redoStack: [],
    });
  }

  /** 배선이 없을 때만 추가. terminalClick(클릭 배선)과 autoConnect(자석 스냅)가 공유. */
  function addWireIfMissing(from: string, to: string) {
    const { circuit } = get();
    const exists = circuit.wires.some(
      (w) => (w.from === from && w.to === to) || (w.from === to && w.to === from),
    );
    if (!exists) {
      pushHistory();
      set({
        circuit: {
          ...circuit,
          wires: [...circuit.wires, { id: newId('w'), from, to }],
        },
      });
    }
    recompute();
  }

  return {
    circuit: emptyCircuit(),
    selectedId: null,
    pendingKind: null,
    wiringFrom: null,

    analysisFreqHz: null,
    result: null,

    bode: null,
    bodeOutNode: null,
    bodeInNode: null,
    sweepMin: 10,
    sweepMax: 1e6,
    sweepPoints: 220,

    animRunning: true,
    animSpeed: 0.6,

    loadSeq: 0,
    undoStack: [],
    redoStack: [],

    setPendingKind: (k) => set({ pendingKind: k, wiringFrom: null }),

    placeAt: (x, y) => {
      const { pendingKind, circuit } = get();
      if (!pendingKind) return;
      const c: CircuitComponent = {
        id: newId(pendingKind),
        kind: pendingKind,
        label: nextLabel(circuit.components, pendingKind),
        x,
        y,
        rotation: 0,
        value: defaultValue(pendingKind),
        ...(pendingKind === 'acsource'
          ? { phaseDeg: 0, frequencyHz: 1000 }
          : {}),
      };
      pushHistory();
      set({
        circuit: { ...circuit, components: [...circuit.components, c] },
        selectedId: c.id,
        pendingKind: null,
      });
      recompute();
    },

    // 드래그 중 매 pointermove 마다 호출되므로 여기서는 스냅샷하지 않음.
    // 드래그를 시작하는 쪽(Canvas)이 snapshotHistory() 를 한 번만 부른다.
    moveComponent: (id, x, y) => {
      const { circuit } = get();
      set({
        circuit: {
          ...circuit,
          components: circuit.components.map((c) =>
            c.id === id ? { ...c, x, y } : c,
          ),
        },
      });
      recompute();
    },

    snapshotHistory: () => pushHistory(),

    rotateComponent: (id) => {
      pushHistory();
      const { circuit } = get();
      set({
        circuit: {
          ...circuit,
          components: circuit.components.map((c) =>
            c.id === id
              ? { ...c, rotation: (((c.rotation + 90) % 360) as Rotation) }
              : c,
          ),
        },
      });
      recompute();
    },

    updateComponent: (id, patch) => {
      pushHistory();
      const { circuit } = get();
      set({
        circuit: {
          ...circuit,
          components: circuit.components.map((c) =>
            c.id === id ? { ...c, ...patch } : c,
          ),
        },
      });
      recompute();
    },

    deleteComponent: (id) => {
      pushHistory();
      const { circuit, selectedId } = get();
      set({
        circuit: {
          components: circuit.components.filter((c) => c.id !== id),
          wires: circuit.wires.filter(
            (w) => !w.from.startsWith(id + ':') && !w.to.startsWith(id + ':'),
          ),
        },
        selectedId: selectedId === id ? null : selectedId,
      });
      recompute();
    },

    select: (id) => set({ selectedId: id, pendingKind: null }),

    terminalClick: (terminalId) => {
      const { wiringFrom } = get();
      if (!wiringFrom) {
        set({ wiringFrom: terminalId });
        return;
      }
      if (wiringFrom === terminalId) {
        set({ wiringFrom: null });
        return;
      }
      // 같은 소자의 두 단자를 잇는 건 무의미하므로 무시
      const a = wiringFrom.split(':')[0];
      const b = terminalId.split(':')[0];
      if (a === b) {
        set({ wiringFrom: null });
        return;
      }
      addWireIfMissing(wiringFrom, terminalId);
      set({ wiringFrom: null });
    },

    autoConnect: (from, to) => {
      if (!from || !to || from === to) return;
      const a = from.split(':')[0];
      const b = to.split(':')[0];
      if (a === b) return;
      addWireIfMissing(from, to);
    },

    cancelWiring: () => set({ wiringFrom: null }),

    deleteWire: (id) => {
      pushHistory();
      const { circuit } = get();
      set({
        circuit: { ...circuit, wires: circuit.wires.filter((w) => w.id !== id) },
      });
      recompute();
    },

    undo: () => {
      const { undoStack, redoStack, circuit } = get();
      if (undoStack.length === 0) return;
      const prev = undoStack[undoStack.length - 1];
      set({
        circuit: prev,
        undoStack: undoStack.slice(0, -1),
        redoStack: [circuit, ...redoStack].slice(0, HISTORY_LIMIT),
        selectedId: null,
        wiringFrom: null,
        pendingKind: null,
      });
      recompute();
    },

    redo: () => {
      const { undoStack, redoStack, circuit } = get();
      if (redoStack.length === 0) return;
      const next = redoStack[0];
      set({
        circuit: next,
        redoStack: redoStack.slice(1),
        undoStack: [...undoStack, circuit].slice(-HISTORY_LIMIT),
        selectedId: null,
        wiringFrom: null,
        pendingKind: null,
      });
      recompute();
    },

    loadExample: (id) => {
      const ex = EXAMPLES.find((e) => e.id === id);
      if (!ex) return;
      get().loadCircuit(
        JSON.parse(JSON.stringify(ex.circuit)) as Circuit,
        ex.outHint,
      );
    },

    loadCircuit: (c, outHint) => {
      pushHistory();
      set({
        circuit: c,
        selectedId: null,
        pendingKind: null,
        wiringFrom: null,
        analysisFreqHz: null,
        bode: null,
        loadSeq: get().loadSeq + 1,
      });
      recompute();
      // 보드 기본 출력 노드 힌트 적용. 입력 기준은 AC 전원의 + 단자 노드.
      if (outHint) {
        const net = buildNetlist(c);
        const outNode = net.nodeOfTerminal.get(outHint) ?? null;
        const src = c.components.find((x) => x.kind === 'acsource');
        const inNode = src
          ? net.nodeOfTerminal.get(`${src.id}:0`) ?? null
          : null;
        set({
          bodeOutNode: outNode,
          bodeInNode: inNode !== null && inNode !== net.groundNode ? inNode : null,
        });
      } else {
        set({ bodeOutNode: null, bodeInNode: null });
      }
      get().runBode();
    },

    clearCircuit: () => {
      pushHistory();
      set({
        circuit: emptyCircuit(),
        selectedId: null,
        pendingKind: null,
        wiringFrom: null,
        result: null,
        bode: null,
        bodeOutNode: null,
        bodeInNode: null,
        loadSeq: get().loadSeq + 1,
      });
    },

    setAnalysisFreq: (hz) => {
      set({ analysisFreqHz: hz });
      recompute();
    },

    run: () => recompute(),

    runBode: () => {
      const { circuit, sweepMin, sweepMax, sweepPoints, bodeOutNode, bodeInNode } =
        get();
      if (bodeOutNode === null) {
        set({ bode: null });
        return;
      }
      try {
        const bode = sweepBode(
          circuit,
          sweepMin,
          sweepMax,
          sweepPoints,
          bodeOutNode,
          bodeInNode ?? undefined,
        );
        set({ bode });
      } catch {
        set({ bode: null });
      }
    },

    setBodeNodes: (out, inn) => {
      set({ bodeOutNode: out, bodeInNode: inn });
      get().runBode();
    },

    setSweepRange: (min, max, points) => {
      set({ sweepMin: min, sweepMax: max, sweepPoints: points });
      get().runBode();
    },

    setAnimRunning: (v) => set({ animRunning: v }),
    setAnimSpeed: (v) => set({ animSpeed: v }),
  };
});
