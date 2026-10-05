import { useMemo } from 'react';
import { Complex } from '../lib/complex';
import type { Figure } from '../lib/figures';
import { solveAC, sweepBode } from '../lib/mna';
import { gotoTab } from '../lib/nav';
import { formatQty } from '../lib/units';
import { wavePath } from '../lib/wave';
import { useCircuitStore } from '../store/circuitStore';
import type { BodePoint } from '../types';

type CircuitFigure = Extract<Figure, { type: 'circuit' }>;

interface Analysis {
  error?: string;
  f: number;
  V: Complex;
  I: Complex;
  Vout: Complex;
  outIsSource: boolean;
  bode: BodePoint[] | null;
}

function analyze(fig: CircuitFigure): Analysis {
  const empty = { f: 0, V: Complex.ZERO, I: Complex.ZERO, Vout: Complex.ZERO, outIsSource: true, bode: null };
  const r = solveAC(fig.circuit);
  if (!r.ok) return { ...empty, error: r.error ?? '해석할 수 없는 회로예요' };
  const nodeV = (tid: string) => {
    const nd = r.nodeOfTerminal.get(tid);
    if (nd === undefined || nd === r.groundNode) return Complex.ZERO;
    return r.nodeVoltages.get(nd) ?? Complex.ZERO;
  };
  const V = nodeV('V1:0').sub(nodeV('V1:1'));
  const I = r.branchCurrents.get(fig.currentId) ?? Complex.ZERO;
  const Vout = nodeV(fig.outHint).sub(nodeV('V1:1'));
  const outNode = r.nodeOfTerminal.get(fig.outHint);
  const inNode = r.nodeOfTerminal.get('V1:0');
  const outIsSource = outNode === inNode;
  let bode: BodePoint[] | null = null;
  if (r.frequencyHz > 0 && !outIsSource && outNode !== undefined && inNode !== undefined) {
    bode = sweepBode(fig.circuit, r.frequencyHz / 100, r.frequencyHz * 100, 81, outNode, inNode);
  }
  return { f: r.frequencyHz, V, I, Vout, outIsSource, bode };
}

const q = formatQty;

/** 계산 잔여 오차(예: 직류에서 코일 양단 1e-24 V)는 0 으로 — 기준값의 10억분의 1 이하면 0 */
function snap(x: number, ref: number): number {
  return Math.abs(x) <= Math.max(Math.abs(ref), 1) * 1e-9 ? 0 : x;
}

export function MiniAnalysis({ fig }: { fig: CircuitFigure }) {
  const loadCircuit = useCircuitStore((s) => s.loadCircuit);
  const a = useMemo(() => analyze(fig), [fig]);

  function openSimulator() {
    loadCircuit(JSON.parse(JSON.stringify(fig.circuit)), fig.outHint || undefined);
    gotoTab('simulator');
  }

  if (a.error) {
    return <p className="calc-warn">⚠️ {a.error}</p>;
  }

  const dc = a.f === 0;
  const zMag = a.I.mag > 1e-15 ? a.V.mag / a.I.mag : Infinity;
  const phi = a.I.mag > 1e-15 ? a.V.phaseDeg - a.I.phaseDeg : 0;
  const phiN = ((phi + 540) % 360) - 180;
  const nature = Math.abs(phiN) < 0.5 ? '순저항(같은 위상)' : phiN > 0 ? '유도성 — 전압이 앞섬' : '용량성 — 전류가 앞섬';
  const ratio = a.V.mag > 0 ? a.Vout.mag / a.V.mag : 0;

  return (
    <div className="mini">
      <div className="mini-head">
        🔬 이 회로를 실제로 계산해 보면 <span className="hint">(시뮬레이터와 같은 계산 엔진)</span>
      </div>
      <table className="results calc-results mini-table">
        <tbody>
          {dc ? (
            <>
              <tr>
                <td>전원 전압 (직류)</td>
                <td className="mono calc-val">{q(a.V.re, 'V')}</td>
              </tr>
              <tr>
                <td>회로 전류</td>
                <td className="mono calc-val">{q(snap(Math.abs(a.I.re), a.V.mag), 'A')}</td>
              </tr>
              {!a.outIsSource && (
                <tr>
                  <td>출력(오른쪽 소자) 전압</td>
                  <td className="mono calc-val">{q(snap(a.Vout.re, a.V.mag), 'V')}</td>
                </tr>
              )}
            </>
          ) : (
            <>
              <tr>
                <td>주파수</td>
                <td className="mono calc-val">{q(a.f, 'Hz')}</td>
              </tr>
              <tr>
                <td>전원 전압 (최대값 / 실효값)</td>
                <td className="mono calc-val">
                  {q(a.V.mag, 'V')} / {q(a.V.mag / Math.SQRT2, 'V')}
                </td>
              </tr>
              <tr>
                <td>전류 (최대값 / 실효값)</td>
                <td className="mono calc-val">
                  {q(a.I.mag, 'A')} / {q(a.I.mag / Math.SQRT2, 'A')}
                </td>
              </tr>
              <tr>
                <td>임피던스 |Z| = V / I</td>
                <td className="mono calc-val">{Number.isFinite(zMag) ? q(zMag, 'Ω') : '∞ (전류 0)'}</td>
              </tr>
              <tr>
                <td>위상각 φ (전압 − 전류)</td>
                <td className="mono calc-val">
                  {phiN.toFixed(1)}° · {nature}
                </td>
              </tr>
              {!a.outIsSource && (
                <tr>
                  <td>출력 전압 (오른쪽 소자 양단)</td>
                  <td className="mono calc-val">
                    {q(snap(a.Vout.mag, a.V.mag), 'V')} · 입력의 {ratio.toFixed(3)}배 ({(20 * Math.log10(Math.max(ratio, 1e-9))).toFixed(1)} dB)
                  </td>
                </tr>
              )}
            </>
          )}
        </tbody>
      </table>

      {!dc && (
        <div className="mini-plots">
          <MiniWave V={a.V} I={a.I} />
          <MiniPhasor V={a.V} I={a.I} />
          {a.bode && <MiniBode bode={a.bode} f={a.f} />}
        </div>
      )}

      <div className="row mini-actions">
        <button type="button" className="primary" onClick={openSimulator}>
          ⚡ 시뮬레이터에서 열기
        </button>
        <span className="hint">값을 바꿔 보며 확인할 수 있어요. 시뮬레이터는 전압을 최대값(peak)으로 표시해요.</span>
      </div>
    </div>
  );
}

function MiniWave({ V, I }: { V: Complex; I: Complex }) {
  const w = 220;
  const h = 120;
  return (
    <div className="viz-box">
      <div className="viz-cap">
        파형 <span className="v-legend">■ v</span> <span className="i-legend">■ i</span> (크기는 따로 맞춤)
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="math-svg">
        <line x1="0" y1={h / 2} x2={w} y2={h / 2} className="axis" />
        <path d={wavePath(w, h, h / 2 - 8, V.phase, 2)} className="wave vwave" />
        {I.mag > 1e-15 && <path d={wavePath(w, h, (h / 2 - 8) * 0.65, I.phase, 2)} className="wave iwave" />}
      </svg>
    </div>
  );
}

function MiniPhasor({ V, I }: { V: Complex; I: Complex }) {
  const S = 140;
  const c = S / 2;
  const r = S / 2 - 16;
  const tip = (z: Complex, len: number) => ({ x: c + len * Math.cos(z.phase), y: c - len * Math.sin(z.phase) });
  const pv = tip(V, r);
  const pi = tip(I, r * 0.7);
  return (
    <div className="viz-box">
      <div className="viz-cap">페이저 (각도만 비교)</div>
      <svg viewBox={`0 0 ${S} ${S}`} className="math-svg">
        <line x1="0" y1={c} x2={S} y2={c} className="axis" />
        <line x1={c} y1="0" x2={c} y2={S} className="axis" />
        <line x1={c} y1={c} x2={pv.x} y2={pv.y} className="pfig-vec v" markerEnd="url(#pfig-arrow-v)" />
        {I.mag > 1e-15 && <line x1={c} y1={c} x2={pi.x} y2={pi.y} className="pfig-vec i" markerEnd="url(#pfig-arrow-i)" />}
        <defs>
          {(['v', 'i'] as const).map((t) => (
            <marker key={t} id={`pfig-arrow-${t}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" className={`pfig-head ${t}`} />
            </marker>
          ))}
        </defs>
      </svg>
    </div>
  );
}

function MiniBode({ bode, f }: { bode: BodePoint[]; f: number }) {
  const w = 240;
  const h = 120;
  const pts = bode.filter((p) => Number.isFinite(p.magDb));
  if (pts.length < 2) return null;
  const lmin = Math.log10(pts[0].f);
  const lmax = Math.log10(pts[pts.length - 1].f);
  const dbMax = Math.max(3, ...pts.map((p) => p.magDb));
  const dbMin = Math.max(-60, Math.min(-20, ...pts.map((p) => p.magDb)));
  const X = (fr: number) => ((Math.log10(fr) - lmin) / (lmax - lmin)) * w;
  const Y = (db: number) => 6 + ((dbMax - Math.max(dbMin, db)) / (dbMax - dbMin)) * (h - 12);
  const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${X(p.f).toFixed(1)},${Y(p.magDb).toFixed(1)}`).join(' ');
  return (
    <div className="viz-box">
      <div className="viz-cap">보드 선도 (출력/입력) · 세로선 = 지금 주파수</div>
      <svg viewBox={`0 0 ${w} ${h}`} className="math-svg">
        <line x1="0" y1={Y(0)} x2={w} y2={Y(0)} className="axis" />
        <line x1="0" y1={Y(-3)} x2={w} y2={Y(-3)} className="pfig-3db" />
        <line x1={X(f)} y1="0" x2={X(f)} y2={h} className="sweep-line" />
        <path d={d} className="wave" />
      </svg>
    </div>
  );
}
