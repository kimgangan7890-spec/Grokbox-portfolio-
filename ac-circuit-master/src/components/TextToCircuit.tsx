import { useEffect, useMemo, useRef, useState } from 'react';
import type { Figure } from '../lib/figures';
import { circuitFor, parseProblem, phasorFor, solve, type Ask, type Topology } from '../lib/parseProblem';
import { formatQty } from '../lib/units';
import { clearPending, peekPending } from '../lib/nav';
import { ExportButtons } from './ExportButtons';
import { MiniAnalysis } from './MiniAnalysis';
import { ProblemFigure } from './ProblemFigure';
import './TextToCircuit.css';

/**
 * 문제 → 회로도. 문제 문장을 붙여 넣으면 값·연결 방식을 읽어 회로도·풀이·페이저도를 바로 보여 준다.
 * 규칙 기반이라 API·인터넷 없이 동작한다. 범위: 전원 1개 + R·L·C 가 모두 직렬이거나 모두 병렬.
 */

const EXAMPLES: { label: string; text: string }[] = [
  {
    label: '병렬 R–L',
    text: '교류 전원 V = 48 V에 저항 R = 12 Ω과 유도 리액턴스 X_L = 16 Ω이 병렬로 연결되어 있다. 전체 전류 I_T는 몇 A인가?',
  },
  {
    label: '직렬 R–L–C (L·C·주파수)',
    text: 'R = 10 Ω, L = 50 mH, C = 100 µF를 직렬로 연결하고 100 V, 60 Hz 전원을 걸었다. 회로의 임피던스와 전류는?',
  },
  {
    label: '직렬 R–C (최대값)',
    text: '최대값 141.4 V, 60 Hz 전원에 R = 30 Ω, X_C = 40 Ω 이 직렬로 연결되어 있다. 역률은?',
  },
  {
    label: '병렬 R–L–C',
    text: '전압 120 V, R = 20 Ω, X_L = 10 Ω, X_C = 30 Ω 병렬 회로의 전체 전류와 역률을 구하라.',
  },
];

const ASK_LABEL: Record<Ask, string> = {
  I: '전체 전류',
  Z: '임피던스',
  pf: '역률',
  theta: '위상각',
  VR: 'V_R',
  VL: 'V_L',
  VC: 'V_C',
  IR: 'I_R',
  IL: 'I_L',
  IC: 'I_C',
};

const n4 = (x: number) => String(parseFloat(x.toPrecision(4)));

export function TextToCircuit() {
  // AI 문제풀이의 사진 뽑기에서 넘어오면 그 문장으로 시작
  const [text, setText] = useState(() => peekPending('text2circuit') ?? EXAMPLES[0].text);
  useEffect(() => {
    clearPending('text2circuit');
  }, []);
  const [topoOverride, setTopoOverride] = useState<Topology | null>(null);
  const [basisOverride, setBasisOverride] = useState<'rms' | 'peak' | null>(null);
  const outRef = useRef<HTMLDivElement>(null);

  const parsed = useMemo(() => parseProblem(text), [text]);
  const p = useMemo(
    () => ({
      ...parsed,
      topology: topoOverride ?? parsed.topology,
      vBasis: basisOverride ?? parsed.vBasis,
    }),
    [parsed, topoOverride, basisOverride],
  );
  const result = useMemo(() => solve(p), [p]);
  const figs = useMemo(() => {
    if (!result.ok) return null;
    return { circuit: circuitFor(p, result.sol), phasor: phasorFor(result.sol) };
  }, [p, result]);

  function loadExample(t: string) {
    setText(t);
    setTopoOverride(null);
    setBasisOverride(null);
  }

  // 답 표: 물어본 것을 먼저, 없으면 대표값
  const answers: { key: string; label: string; value: string; asked: boolean }[] = [];
  if (result.ok) {
    const s = result.sol;
    const all: { k: Ask; label: string; value: string | null }[] = [
      { k: 'I', label: s.topology === 'parallel' ? '전체 전류 I_T' : '전류 I', value: formatQty(s.I, 'A', 4) },
      { k: 'Z', label: '임피던스 |Z|', value: formatQty(s.Zmag, 'Ω', 4) },
      { k: 'pf', label: '역률 cosθ', value: n4(s.pf) },
      {
        k: 'theta',
        label: '위상각 θ (전압이 앞서면 +)',
        value: `${n4(s.theta)}° · ${Math.abs(s.theta) < 0.01 ? '순저항' : s.theta > 0 ? '유도성' : '용량성'}`,
      },
      { k: 'IR', label: 'I_R', value: s.parts.IR !== undefined ? formatQty(s.parts.IR, 'A', 4) : null },
      { k: 'IL', label: 'I_L', value: s.parts.IL !== undefined ? formatQty(s.parts.IL, 'A', 4) : null },
      { k: 'IC', label: 'I_C', value: s.parts.IC !== undefined ? formatQty(s.parts.IC, 'A', 4) : null },
      { k: 'VR', label: 'V_R', value: s.parts.VR !== undefined ? formatQty(s.parts.VR, 'V', 4) : null },
      { k: 'VL', label: 'V_L', value: s.parts.VL !== undefined ? formatQty(s.parts.VL, 'V', 4) : null },
      { k: 'VC', label: 'V_C', value: s.parts.VC !== undefined ? formatQty(s.parts.VC, 'V', 4) : null },
    ];
    for (const a of all) {
      if (a.value === null) continue;
      answers.push({ key: a.k, label: a.label, value: a.value, asked: p.asks.includes(a.k) });
    }
    answers.sort((x, y) => Number(y.asked) - Number(x.asked));
  }

  return (
    <div className="t2c">
      <h2 className="t2c-title">문제 → 회로도</h2>
      <p className="math-intro">
        문제 문장을 붙여 넣으면 값과 연결 방식을 읽어 <b>회로도·풀이·벡터도</b>를 바로 그려요. 전원 1개에 R·L·C 가 모두
        직렬이거나 모두 병렬인 회로를 읽을 수 있어요.
      </p>

      <div className="t2c-examples">
        <span className="hint">예시</span>
        {EXAMPLES.map((e) => (
          <button key={e.label} type="button" className={text === e.text ? 'active' : ''} onClick={() => loadExample(e.text)}>
            {e.label}
          </button>
        ))}
      </div>

      <label className="t2c-input">
        <span>문제</span>
        <textarea
          value={text}
          rows={4}
          onChange={(e) => setText(e.target.value)}
          placeholder="예: 교류 전원 V = 100 V에 R = 6 Ω과 X_L = 8 Ω이 직렬로 연결되어 있다. 전류는 몇 A인가?"
        />
      </label>

      {/* 읽은 값 */}
      <section className="t2c-panel">
        <h3 className="t2c-h">읽은 값</h3>
        <div className="t2c-chips">
          {parsed.found.map((f) => (
            <span key={f.key} className="t2c-chip" title={`문장에서: ${f.src}`}>
              <b>{f.key}</b> = {formatQty(f.value, f.unit, 4)}
            </span>
          ))}
          {parsed.found.length === 0 && <span className="hint">아직 읽은 값이 없어요.</span>}
          {p.asks.length > 0 && (
            <span className="t2c-chip ask">구하는 것: {p.asks.map((a) => ASK_LABEL[a]).join(', ')}</span>
          )}
        </div>
        <div className="t2c-ctrls">
          <div>
            <span className="hint">연결</span>
            <div className="seg-btns">
              {(['series', 'parallel'] as const).map((tp) => (
                <button key={tp} type="button" className={p.topology === tp ? 'active' : ''} onClick={() => setTopoOverride(tp)}>
                  {tp === 'series' ? '직렬' : '병렬'}
                </button>
              ))}
            </div>
          </div>
          {parsed.V !== undefined && (
            <div>
              <span className="hint">전원 값은</span>
              <div className="seg-btns">
                {(['rms', 'peak'] as const).map((b) => (
                  <button key={b} type="button" className={p.vBasis === b ? 'active' : ''} onClick={() => setBasisOverride(b)}>
                    {b === 'rms' ? '실효값' : '최대값'}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        {parsed.topology === null && result.ok && (
          <p className="t2c-note">문장에 "직렬"·"병렬"이 없어 직렬로 계산했어요. 다르면 위에서 바꿔 주세요.</p>
        )}
        {result.ok && result.sol.fAssumed && (
          <p className="t2c-note">주파수가 없어 60 Hz 로 그렸어요. {p.L !== undefined || p.C !== undefined ? 'L·C 로 준 문제는 주파수가 있어야 정확해요.' : '리액턴스로 준 문제라 답에는 영향이 없어요.'}</p>
        )}
      </section>

      {!result.ok && (
        <div className="t2c-missing">
          <b>이 값이 더 필요해요:</b>
          <ul>
            {result.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          <p className="hint">"기호 = 숫자 단위" 꼴(R = 30 Ω, X_L = 40 Ω, L = 50 mH, C = 100 µF, V = 120 V, 60 Hz)로 쓰면 잘 읽어요.</p>
        </div>
      )}

      {result.ok && figs && (
        <div ref={outRef}>
          <ExportButtons target={outRef} title={`문제→회로도 ${text.slice(0, 20)}`} />
          <section className="t2c-panel export-only">
            <h3 className="t2c-h">문제</h3>
            <p>{text}</p>
          </section>
          <section className="t2c-panel t2c-answer">
            <h3 className="t2c-h">답</h3>
            <table className="results calc-results t2c-table">
              <tbody>
                {answers.map((a) => (
                  <tr key={a.key} className={a.asked ? 'asked' : ''}>
                    <td>
                      {a.asked && <span className="t2c-badge">물어본 것</span>}
                      {a.label}
                    </td>
                    <td className="mono calc-val">{a.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div className="t2c-grid">
            <section className="t2c-panel">
              <h3 className="t2c-h">회로도</h3>
              <ProblemFigure figure={figs.circuit} />
            </section>
            <section className="t2c-panel">
              <h3 className="t2c-h">
                벡터도 — {result.sol.topology === 'parallel' ? '전류 (전압 기준 가로축)' : '전압 (전류 기준 가로축)'}
              </h3>
              <ProblemFigure figure={figs.phasor} />
            </section>
          </div>

          <section className="t2c-panel">
            <h3 className="t2c-h">풀이</h3>
            <ol className="t2c-steps mono">
              {result.sol.steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </section>

          <section className="t2c-panel no-export">
            <MiniAnalysis fig={figs.circuit as Extract<Figure, { type: 'circuit' }>} />
          </section>
        </div>
      )}
    </div>
  );
}
