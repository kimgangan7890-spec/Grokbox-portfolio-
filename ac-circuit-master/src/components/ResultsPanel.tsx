import { useCircuitStore } from '../store/circuitStore';
import { formatEng } from '../lib/units';
import { Complex } from '../lib/complex';

export function ResultsPanel() {
  const result = useCircuitStore((s) => s.result);
  const circuit = useCircuitStore((s) => s.circuit);

  if (!result) {
    return (
      <>
        <h3>해석 결과</h3>
        <p className="hint">
          AC 전원(또는 DC 전원)과 접지를 포함한 닫힌 회로를 만들면 자동으로
          계산됩니다.
        </p>
      </>
    );
  }

  if (!result.ok) {
    return (
      <>
        <h3>해석 결과</h3>
        <p className="hint" style={{ color: '#fca5a5' }}>
          {result.error ?? '계산할 수 없습니다.'}
        </p>
      </>
    );
  }

  const nodes = [...result.nodeVoltages.entries()].sort((a, b) => a[0] - b[0]);

  // ── 결과 해석 가이드 (PRD 3.9.4) ──
  // 회로가 지금 유도성/용량성/공진 중 무엇인지 자동 판정해 쉬운 말로 설명한다.
  // 부호는 전류 방향 규약과 무관하도록 "총 리액턴스(X_L합 − X_C합)"로 결정한다.
  const f = result.frequencyHz;
  const w = 2 * Math.PI * f;
  let XLsum = 0;
  let XCsum = 0;
  let nL = 0;
  let nC = 0;
  let Lone = 0;
  let Cone = 0;
  if (w > 0) {
    for (const c of circuit.components) {
      if (c.kind === 'inductor') {
        XLsum += w * c.value;
        nL += 1;
        Lone = c.value;
      }
      if (c.kind === 'capacitor') {
        XCsum += 1 / (w * c.value);
        nC += 1;
        Cone = c.value;
      }
    }
  }
  const netX = XLsum - XCsum;

  // 전원이 보는 임피던스 |Z|, 위상각 크기 (V/I)
  const src = circuit.components.find(
    (c) => c.kind === 'acsource' || c.kind === 'dcsource',
  );
  let Zmag: number | null = null;
  let phiMag = 0;
  if (src) {
    const I = result.branchCurrents.get(src.id);
    const t0 = result.nodeOfTerminal.get(`${src.id}:0`);
    const t1 = result.nodeOfTerminal.get(`${src.id}:1`);
    const v0 = t0 !== undefined ? result.nodeVoltages.get(t0) : undefined;
    const v1 = t1 !== undefined ? result.nodeVoltages.get(t1) : undefined;
    if (I && I.mag > 1e-15 && v0 && v1) {
      const Z = v0.sub(v1).div(I);
      Zmag = Z.mag;
      phiMag = Math.abs(Z.phaseDeg);
    }
  }
  const phi = netX > 0 ? phiMag : netX < 0 ? -phiMag : 0;

  let verdict: string;
  if (f === 0) {
    verdict =
      'DC 정상상태 — 인덕터는 거의 단락(0Ω), 커패시터는 완전 개방(∞Ω)으로 동작해 결국 저항만 전류를 결정합니다.';
  } else if (nL === 0 && nC === 0) {
    verdict = '순저항 회로 — 전압과 전류가 같은 위상(φ≈0°)입니다. 리액턴스가 없어요.';
  } else if (phiMag < 5) {
    verdict =
      '공진 근처! X_L ≈ X_C 로 리액턴스가 거의 상쇄되어 회로가 순저항처럼 동작합니다. 임피던스 최소·전류 최대.';
  } else if (phi > 0) {
    verdict = `유도성(inductive) — 전압이 전류보다 약 ${phiMag.toFixed(0)}° 앞섭니다. 인덕터의 영향이 더 커요 (X_L > X_C).`;
  } else {
    verdict = `용량성(capacitive) — 전압이 전류보다 약 ${phiMag.toFixed(0)}° 뒤집니다. 커패시터의 영향이 더 커요 (X_C > X_L).`;
  }

  let resonanceLine: string | null = null;
  if (nL === 1 && nC === 1 && Lone > 0 && Cone > 0) {
    const f0 = 1 / (2 * Math.PI * Math.sqrt(Lone * Cone));
    resonanceLine = `공진 주파수 f₀ ≈ ${formatEng(f0, 'Hz')} (현재 f = ${formatEng(f, 'Hz')})`;
  }

  return (
    <>
      <h3>노드 전압 (peak)</h3>
      <table className="results mono">
        <thead>
          <tr>
            <th>노드</th>
            <th>|V|</th>
            <th>∠</th>
            <th>Vrms</th>
          </tr>
        </thead>
        <tbody>
          {nodes.map(([node, v]) => (
            <tr key={node}>
              <td>{node === result.groundNode ? 'GND' : `n${node}`}</td>
              <td>{formatEng(v.mag, 'V')}</td>
              <td>{v.phaseDeg.toFixed(1)}°</td>
              <td>{formatEng(v.mag / Math.SQRT2, 'V')}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>소자 전류 / 임피던스</h3>
      <table className="results mono">
        <thead>
          <tr>
            <th>소자</th>
            <th>|I|</th>
            <th>∠</th>
            <th>|Z|</th>
          </tr>
        </thead>
        <tbody>
          {circuit.components
            .filter((c) => c.kind !== 'ground' && c.kind !== 'junction')
            .map((c) => {
              const I = result.branchCurrents.get(c.id) ?? Complex.ZERO;
              // 단자 전압차로 |Z| 추정
              const t0 = result.nodeOfTerminal.get(`${c.id}:0`);
              const t1 = result.nodeOfTerminal.get(`${c.id}:1`);
              const v0 = t0 !== undefined ? result.nodeVoltages.get(t0) : undefined;
              const v1 = t1 !== undefined ? result.nodeVoltages.get(t1) : undefined;
              const vdiff =
                v0 && v1 ? v0.sub(v1).mag : undefined;
              const z =
                vdiff !== undefined && I.mag > 1e-12 ? vdiff / I.mag : undefined;
              return (
                <tr key={c.id}>
                  <td>{c.label}</td>
                  <td>{formatEng(I.mag, 'A')}</td>
                  <td>{I.phaseDeg.toFixed(1)}°</td>
                  <td>{z !== undefined ? formatEng(z, 'Ω') : '—'}</td>
                </tr>
              );
            })}
        </tbody>
      </table>
      <p className="hint">
        전류 방향 기준: 각 소자의 단자 0 → 단자 1. 전원은 + 단자에서 나오는
        전류가 +.
      </p>

      <h3>💡 결과 해석</h3>
      <div className="interp">
        <p>{verdict}</p>
        {Zmag !== null && (
          <p className="mono interp-num">
            전원이 보는 |Z| ≈ {formatEng(Zmag, 'Ω')} · φ ≈ {phi.toFixed(1)}°
          </p>
        )}
        {resonanceLine && <p className="mono interp-num">{resonanceLine}</p>}
      </div>
    </>
  );
}
