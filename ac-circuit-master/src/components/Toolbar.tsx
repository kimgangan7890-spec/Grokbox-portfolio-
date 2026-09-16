import { useCircuitStore } from '../store/circuitStore';
import { EXAMPLES } from '../lib/examples';
import { formatEng, parseEng } from '../lib/units';
import { ImportExport } from './ImportExport';

export function Toolbar() {
  const loadExample = useCircuitStore((s) => s.loadExample);
  const clearCircuit = useCircuitStore((s) => s.clearCircuit);
  const undoStack = useCircuitStore((s) => s.undoStack);
  const redoStack = useCircuitStore((s) => s.redoStack);
  const undo = useCircuitStore((s) => s.undo);
  const redo = useCircuitStore((s) => s.redo);
  const analysisFreqHz = useCircuitStore((s) => s.analysisFreqHz);
  const setAnalysisFreq = useCircuitStore((s) => s.setAnalysisFreq);
  const result = useCircuitStore((s) => s.result);
  const animRunning = useCircuitStore((s) => s.animRunning);
  const setAnimRunning = useCircuitStore((s) => s.setAnimRunning);
  const animSpeed = useCircuitStore((s) => s.animSpeed);
  const setAnimSpeed = useCircuitStore((s) => s.setAnimSpeed);

  const useSourceFreq = analysisFreqHz === null;

  return (
    <div className="toolbar">
      <label>
        예제
        <select
          defaultValue=""
          onChange={(e) => {
            if (e.target.value) loadExample(e.target.value);
            e.target.value = '';
          }}
          style={{ width: 'auto' }}
        >
          <option value="">불러오기…</option>
          {EXAMPLES.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.name}
            </option>
          ))}
        </select>
      </label>
      <button onClick={() => clearCircuit()}>새 회로</button>
      <ImportExport />

      <div className="sep" />

      <button onClick={undo} disabled={undoStack.length === 0} title="Ctrl+Z">
        ↶ 되돌리기
      </button>
      <button onClick={redo} disabled={redoStack.length === 0} title="Ctrl+Shift+Z">
        ↷ 다시하기
      </button>

      <div className="sep" />

      <label>
        <input
          type="checkbox"
          checked={useSourceFreq}
          onChange={(e) =>
            setAnalysisFreq(e.target.checked ? null : result?.frequencyHz ?? 1000)
          }
          style={{ width: 'auto' }}
        />
        전원 주파수 사용
      </label>
      <label>
        해석 f
        <input
          type="text"
          disabled={useSourceFreq}
          defaultValue={formatEng(result?.frequencyHz ?? 1000)}
          key={`af-${analysisFreqHz}`}
          onBlur={(e) => {
            const v = parseEng(e.target.value);
            if (!Number.isNaN(v) && v > 0) setAnalysisFreq(v);
          }}
        />
      </label>

      <div className="sep" />

      <button
        className={animRunning ? 'active' : ''}
        onClick={() => setAnimRunning(!animRunning)}
      >
        {animRunning ? '⏸ 정지' : '▶ 재생'}
      </button>
      <label>
        속도
        <input
          type="range"
          min={0.1}
          max={2}
          step={0.1}
          value={animSpeed}
          onChange={(e) => setAnimSpeed(Number(e.target.value))}
          style={{ width: 90 }}
        />
        {animSpeed.toFixed(1)}×
      </label>

      <div className="sep" />
      <span style={{ color: 'var(--text-dim)', fontSize: 11 }}>
        {result?.ok
          ? `풀림 · ${result.nodeCount} 노드`
          : result?.error
            ? '⚠ ' + result.error
            : '회로 대기 중'}
      </span>
    </div>
  );
}
