import { useCircuitStore } from '../store/circuitStore';
import { KIND_LABEL, KIND_UNIT } from '../lib/geometry';
import { formatEng, parseEng } from '../lib/units';

export function Inspector() {
  const circuit = useCircuitStore((s) => s.circuit);
  const selectedId = useCircuitStore((s) => s.selectedId);
  const updateComponent = useCircuitStore((s) => s.updateComponent);
  const rotateComponent = useCircuitStore((s) => s.rotateComponent);
  const deleteComponent = useCircuitStore((s) => s.deleteComponent);

  const c = circuit.components.find((x) => x.id === selectedId) ?? null;

  if (!c) {
    return (
      <>
        <h3>속성</h3>
        <p className="hint">소자를 선택하면 값을 편집할 수 있습니다.</p>
      </>
    );
  }

  const isSource = c.kind === 'acsource';

  return (
    <>
      <h3>속성 · {c.label || KIND_LABEL[c.kind]}</h3>

      {c.kind !== 'ground' && (
        <div className="field">
          <label>이름</label>
          <input
            value={c.label}
            onChange={(e) => updateComponent(c.id, { label: e.target.value })}
          />
        </div>
      )}

      {c.kind !== 'ground' && c.kind !== 'junction' && (
        <div className="field">
          <label>
            {isSource
              ? '진폭 (Vpeak)'
              : c.kind === 'dcsource'
                ? '전압 (V)'
                : `값 (${KIND_UNIT[c.kind]})`}
          </label>
          <input
            defaultValue={formatEng(c.value)}
            key={`v-${c.id}-${c.value}`}
            onBlur={(e) => {
              const v = parseEng(e.target.value);
              if (!Number.isNaN(v) && v > 0) updateComponent(c.id, { value: v });
              else e.target.value = formatEng(c.value);
            }}
          />
        </div>
      )}

      {isSource && (
        <>
          <div className="field">
            <label>주파수 (Hz)</label>
            <input
              defaultValue={formatEng(c.frequencyHz ?? 1000)}
              key={`f-${c.id}-${c.frequencyHz}`}
              onBlur={(e) => {
                const v = parseEng(e.target.value);
                if (!Number.isNaN(v) && v > 0)
                  updateComponent(c.id, { frequencyHz: v });
                else e.target.value = formatEng(c.frequencyHz ?? 1000);
              }}
            />
          </div>
          <div className="field">
            <label>위상 (deg)</label>
            <input
              type="number"
              defaultValue={c.phaseDeg ?? 0}
              key={`p-${c.id}-${c.phaseDeg}`}
              onBlur={(e) => {
                const v = Number(e.target.value);
                if (!Number.isNaN(v)) updateComponent(c.id, { phaseDeg: v });
              }}
            />
          </div>
        </>
      )}

      <div className="row" style={{ marginTop: 12 }}>
        <button onClick={() => rotateComponent(c.id)}>↻ 90° 회전</button>
        <button onClick={() => deleteComponent(c.id)}>🗑 삭제</button>
      </div>
    </>
  );
}
