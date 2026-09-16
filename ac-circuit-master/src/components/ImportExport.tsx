import { useState, type ChangeEvent } from 'react';
import { useCircuitStore } from '../store/circuitStore';
import { downloadText, copyText } from '../lib/download';
import type { Circuit } from '../types';

/**
 * 회로 가져오기 / 내보내기 (JSON).
 * - 내보내기: 현재 회로를 JSON으로 저장/복사 → 나중에 다시 불러오거나 백업.
 * - 가져오기: JSON을 붙여넣거나 파일로 올려 시뮬레이터에 로드.
 *   (클로드가 문제를 회로로 바꿔 준 JSON을 여기 붙여넣으면 바로 시각화됨)
 * 모두 브라우저 안에서 동작 — 서버/백엔드 불필요.
 */

const KINDS = new Set([
  'resistor',
  'inductor',
  'capacitor',
  'acsource',
  'dcsource',
  'junction',
  'ground',
]);

/** 붙여넣은 JSON이 올바른 회로인지 검사 */
function validateCircuit(
  text: string,
): { ok: true; circuit: Circuit } | { ok: false; error: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'JSON 형식이 아니에요.' };
  }
  const d = data as { components?: unknown; wires?: unknown };
  if (!d || !Array.isArray(d.components) || !Array.isArray(d.wires)) {
    return { ok: false, error: 'components / wires 배열이 필요해요.' };
  }
  for (const c of d.components as Array<Record<string, unknown>>) {
    if (
      typeof c.id !== 'string' ||
      typeof c.kind !== 'string' ||
      !KINDS.has(c.kind) ||
      typeof c.x !== 'number' ||
      typeof c.y !== 'number'
    ) {
      return { ok: false, error: `소자 형식 오류: ${JSON.stringify(c).slice(0, 60)}…` };
    }
  }
  for (const w of d.wires as Array<Record<string, unknown>>) {
    if (typeof w.from !== 'string' || typeof w.to !== 'string') {
      return { ok: false, error: '배선 형식 오류(from/to 문자열 필요).' };
    }
  }
  return { ok: true, circuit: { components: d.components, wires: d.wires } as Circuit };
}

export function ImportExport() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'export' | 'import'>('export');
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const circuit = useCircuitStore((s) => s.circuit);
  const loadCircuit = useCircuitStore((s) => s.loadCircuit);

  const json = JSON.stringify(circuit, null, 2);

  function doImport() {
    const r = validateCircuit(text);
    if (!r.ok) {
      setErr(r.error);
      return;
    }
    loadCircuit(r.circuit);
    setErr(null);
    setOpen(false);
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      setText(String(reader.result));
      setTab('import');
      setErr(null);
    };
    reader.readAsText(f);
  }

  return (
    <>
      <button onClick={() => { setOpen(true); setErr(null); setMsg(null); }}>
        가져오기/내보내기
      </button>

      {open && (
        <div className="modal-backdrop" onClick={() => setOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="modal-tabs">
                <button
                  className={tab === 'export' ? 'active' : ''}
                  onClick={() => setTab('export')}
                >
                  내보내기
                </button>
                <button
                  className={tab === 'import' ? 'active' : ''}
                  onClick={() => setTab('import')}
                >
                  가져오기
                </button>
              </div>
              <button className="ghost" onClick={() => setOpen(false)}>✕</button>
            </div>

            {tab === 'export' ? (
              <div className="modal-body">
                <p className="hint">현재 회로를 JSON으로 저장하거나 복사하세요.</p>
                <textarea className="mono" readOnly value={json} rows={12} />
                <div className="modal-actions">
                  <button
                    className="primary"
                    onClick={() => downloadText('circuit.json', json, 'application/json')}
                  >
                    .json 파일로 저장
                  </button>
                  <button
                    onClick={async () => setMsg((await copyText(json)) ? '복사됨!' : '복사 실패')}
                  >
                    클립보드 복사
                  </button>
                  {msg && <span className="fb ok">{msg}</span>}
                </div>
              </div>
            ) : (
              <div className="modal-body">
                <p className="hint">
                  회로 JSON을 붙여넣거나 파일을 선택하세요. (클로드가 만들어 준 회로도 여기에 붙여넣으면 됨)
                </p>
                <textarea
                  className="mono"
                  value={text}
                  rows={12}
                  placeholder='{ "components": [...], "wires": [...] }'
                  onChange={(e) => { setText(e.target.value); setErr(null); }}
                />
                {err && <div className="step-warn">⚠️ {err}</div>}
                <div className="modal-actions">
                  <button className="primary" onClick={doImport}>불러오기</button>
                  <label className="file-btn">
                    파일 선택
                    <input type="file" accept=".json,application/json" onChange={onFile} hidden />
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
