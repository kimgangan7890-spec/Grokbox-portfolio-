import { Fragment, useMemo, useRef, useState, type ReactNode } from 'react';
import { ladder, type PartSpec } from '../lib/circuits';
import { Complex } from '../lib/complex';
import { circuitFigure, type Figure } from '../lib/figures';
import { gotoText2Circuit } from '../lib/nav';
import { circuitFor, parseProblem, phasorFor, solve } from '../lib/parseProblem';
import type { SheetCircuit, SheetPart, SheetProblem } from '../lib/sheetLink';
import { formatQty } from '../lib/units';
import { ExportButtons } from './ExportButtons';
import { MathFormula } from './MathFormula';
import { ProblemFigure } from './ProblemFigure';

/**
 * 깔끔한 문제지: 제목 · 문제 문장 · 앱이 다시 그린 회로도/벡터도 · 수식(조판) · 답 · 앱 검산 → PDF·이미지·노트 앱.
 * 사진에서 뽑은 문제(Gemini)와 로컬 Claude Code 가 보낸 문제지 링크(sheetLink) 둘 다 이 화면을 쓴다.
 */

export const TOPO: Record<string, string> = {
  series: '직렬',
  parallel: '병렬',
  mixed: '직·병렬 혼합',
  none: '회로 없음',
  unknown: '연결 불명',
};

/** "X_L", "V_A", "I_{T}" 같은 표기를 진짜 아래첨자로 */
export function Sub({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(/([A-Za-zθφ])_\{?([A-Za-z0-9]+)\}?/g)) {
    const i = m.index ?? 0;
    out.push(text.slice(last, i), m[1], <sub key={i}>{m[2]}</sub>);
    last = i + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out.map((x, i) => (typeof x === 'string' ? <Fragment key={`t${i}`}>{x}</Fragment> : x))}</>;
}

const KIND: Record<SheetPart['kind'], PartSpec['kind']> = { R: 'resistor', L: 'inductor', C: 'capacitor' };
const UNIT: Record<SheetPart['kind'], string> = { R: 'Ω', L: 'H', C: 'F' };

/** 링크로 받은 회로 구조 → 회로도 그림 */
function sheetCircuitFigure(c: SheetCircuit): Figure {
  const part = (p: SheetPart): PartSpec => ({
    kind: KIND[p.kind],
    value: p.value,
    text: p.label ?? formatQty(p.value, UNIT[p.kind], 3),
  });
  return circuitFigure(
    ladder({
      source: {
        kind: c.source.kind === 'dc' ? 'dcsource' : 'acsource',
        value: 1,
        freqHz: c.source.omega ? c.source.omega / (2 * Math.PI) : undefined,
        text: c.source.label ?? (c.source.kind === 'dc' ? 'V' : 'v(t)'),
      },
      series: c.series.map(part),
      shunt: c.shunt.map(part),
    }),
  );
}

/** 등가 임피던스 = 직렬 소자 합 + (병렬 가지들의 합성). ω 가 있어야 계산 */
function equivalentZ(c: SheetCircuit): Complex | null {
  const w = c.source.omega;
  if (!w) return null;
  const z = (p: SheetPart) =>
    p.kind === 'R' ? Complex.of(p.value) : p.kind === 'L' ? Complex.of(0, w * p.value) : Complex.of(0, -1 / (w * p.value));
  let total = c.series.reduce((acc, p) => acc.add(z(p)), Complex.ZERO);
  if (c.shunt.length) total = total.add(c.shunt.reduce((acc, p) => acc.add(z(p).inv()), Complex.ZERO).inv());
  return total;
}

function zText(zc: Complex): string {
  const re = Math.abs(zc.re) < 1e-9 ? 0 : zc.re;
  const im = Math.abs(zc.im) < 1e-9 ? 0 : zc.im;
  const kind = re === 0 ? (im > 0 ? ' (유도성 리액턴스)' : im < 0 ? ' (용량성 리액턴스)' : '') : '';
  if (re === 0) return `Z_eq = ${im < 0 ? '−' : ''}j${formatQty(Math.abs(im), 'Ω', 4)}${kind}`;
  if (im === 0) return `Z_eq = ${formatQty(re, 'Ω', 4)}`;
  return `Z_eq = ${formatQty(re, 'Ω', 4)} ${im > 0 ? '+' : '−'} j${formatQty(Math.abs(im), 'Ω', 4)}`;
}

export function CleanProblem({
  index,
  p,
  hideWork,
  onChange,
  onSolve,
  solveDisabled,
}: {
  index: number;
  p: SheetProblem;
  hideWork: boolean;
  onChange: (p: SheetProblem) => void;
  /** 있으면 "AI로 풀기" 버튼을 보여 준다 */
  onSolve?: () => void;
  solveDisabled?: boolean;
}) {
  const formulas = p.formulas ?? [];
  const answers = p.answers ?? [];
  const unsure = p.unsure ?? [];
  const parsed = useMemo(() => parseProblem(p.text), [p.text]);
  const result = useMemo(() => solve(parsed), [parsed]);

  // 그림: 링크에 회로 구조가 있으면 그대로, 없으면 문장에서 읽어서
  const figs = useMemo(() => {
    if (p.circuit) return { circuit: sheetCircuitFigure(p.circuit), phasor: null as Figure | null };
    if (result.ok) return { circuit: circuitFor(parsed, result.sol), phasor: phasorFor(result.sol) };
    return null;
  }, [p.circuit, parsed, result]);
  const showPhasor = !!figs?.phasor && ((p.figures ?? []).includes('phasor') || formulas.length > 0);

  // 앱 검산
  const checks: string[] = [];
  if (p.circuit) {
    const zc = equivalentZ(p.circuit);
    if (zc) checks.push(zText(zc));
  } else if (result.ok) {
    const s = result.sol;
    const asks = parsed.asks.length ? parsed.asks : ['I'];
    for (const a of asks) {
      if (a === 'I') checks.push(`${s.topology === 'parallel' ? 'I_T' : 'I'} = ${formatQty(s.I, 'A', 4)}`);
      if (a === 'Z') checks.push(`|Z| = ${formatQty(s.Zmag, 'Ω', 4)}`);
      if (a === 'pf') checks.push(`cosθ = ${parseFloat(s.pf.toPrecision(4))}`);
      if (a === 'theta') checks.push(`θ = ${parseFloat(s.theta.toPrecision(4))}°`);
      const part = (s.parts as Record<string, number | undefined>)[a];
      if (part !== undefined) checks.push(`${a[0]}_${a[1]} = ${formatQty(part, a[0] === 'I' ? 'A' : 'V', 4)}`);
    }
  }

  return (
    <article className="photo-problem clean-problem">
      <header>
        <b>{p.number ? `${p.number}` : `문제 ${index + 1}`}</b>
        {p.title && (
          <span className="clean-title">
            <Sub text={p.title} />
          </span>
        )}
        {p.topology && <span className="badge dim no-export">{TOPO[p.topology] ?? p.topology}</span>}
      </header>

      <textarea rows={3} value={p.text} onChange={(e) => onChange({ ...p, text: e.target.value })} aria-label="문제 문장" />
      <p className="export-only photo-problem-text">
        <Sub text={p.text} />
      </p>
      {unsure.length > 0 && (
        <ul className="photo-unsure no-export">
          {unsure.map((u) => (
            <li key={u}>⚠️ {u}</li>
          ))}
        </ul>
      )}

      {figs ? (
        <div className={`clean-figs ${showPhasor && !hideWork ? '' : 'one'}`}>
          <section>
            <div className="clean-h">회로도</div>
            <ProblemFigure figure={figs.circuit} />
          </section>
          {showPhasor && !hideWork && figs.phasor && (
            <section>
              <div className="clean-h">벡터도 — {result.ok && result.sol.topology === 'parallel' ? '전류' : '전압'}</div>
              <ProblemFigure figure={figs.phasor} />
            </section>
          )}
        </div>
      ) : (
        p.topology !== 'none' && (
          <p className="hint no-export">
            {p.topology === 'mixed'
              ? '직·병렬이 섞인 회로는 문장만으로는 아직 다시 그리지 못해요. 문장과 수식만 정리했어요.'
              : `회로도를 그리려면 문장에 값이 더 필요해요: ${result.ok ? '' : result.missing.join(', ')}`}
          </p>
        )
      )}

      {/* answers 가 따로 있으면 formulas 는 '주어진 식' 이라 문제지에도 남긴다. 없으면 사진 속 풀이라 가린다 */}
      {(!hideWork || answers.length > 0) && formulas.some((f) => f.trim()) && (
        <section className="clean-formulas">
          <div className="clean-h">{answers.length ? '주어진 식' : '풀이 (사진 속 수식)'}</div>
          {formulas
            .filter((f) => f.trim())
            .map((f, j) => (
              <MathFormula key={j} tex={f} />
            ))}
          <details className="no-export">
            <summary>수식 고치기 (LaTeX, 한 줄에 하나)</summary>
            <textarea
              rows={Math.max(3, formulas.length + 1)}
              value={formulas.join('\n')}
              onChange={(e) => onChange({ ...p, formulas: e.target.value.split('\n') })}
              aria-label="수식 고치기"
            />
          </details>
        </section>
      )}

      {!hideWork && answers.some((a) => a.trim()) && (
        <section className="clean-formulas">
          <div className="clean-h">답</div>
          {answers
            .filter((a) => a.trim())
            .map((a, j) => (
              <MathFormula key={j} tex={a} />
            ))}
        </section>
      )}

      {!hideWork && checks.length > 0 && (
        <p className="clean-check">
          <span className="clean-h">앱 검산</span> <Sub text={checks.join(' · ')} />
        </p>
      )}

      <div className="photo-problem-actions no-export">
        {onSolve && (
          <button type="button" className="primary" onClick={onSolve} disabled={solveDisabled}>
            🤖 이 문제 AI로 풀기
          </button>
        )}
        {!p.circuit && (
          <button type="button" onClick={() => gotoText2Circuit(p.text)} title="API 없이 앱이 직접 회로도·풀이를 그려요 (직렬 또는 병렬만)">
            ⚡ 문제 → 회로도로
          </button>
        )}
      </div>
    </article>
  );
}

/** 문제 여러 개 + 가리기 + 내보내기 */
export function CleanSheet({
  title,
  problems,
  onChange,
  onSolve,
  solveDisabled,
}: {
  title?: string;
  problems: SheetProblem[];
  onChange: (ps: SheetProblem[]) => void;
  onSolve?: (p: SheetProblem) => void;
  solveDisabled?: boolean;
}) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const [hideWork, setHideWork] = useState(false);
  const fileTitle = title || `문제지 ${problems.map((p) => p.number).filter(Boolean).join(',')}`;
  return (
    <>
      <ExportButtons target={sheetRef} title={fileTitle} />
      <label className="photo-hide no-export">
        <input type="checkbox" checked={hideWork} onChange={(e) => setHideWork(e.target.checked)} /> 풀이 수식·답 가리기 (문제지로
        쓰기)
      </label>
      <div ref={sheetRef} className="photo-sheet">
        {title && (
          <h2 className="clean-sheet-title">
            <Sub text={title} />
          </h2>
        )}
        {problems.map((p, i) => (
          <CleanProblem
            key={i}
            index={i}
            p={p}
            hideWork={hideWork}
            onChange={(np) => onChange(problems.map((x, j) => (j === i ? np : x)))}
            onSolve={onSolve ? () => onSolve(p) : undefined}
            solveDisabled={solveDisabled}
          />
        ))}
      </div>
    </>
  );
}
