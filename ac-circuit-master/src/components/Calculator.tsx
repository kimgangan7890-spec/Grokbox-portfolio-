import { useState } from 'react';
import {
  bandwidth,
  omega,
  qualityFactorSeries,
  reactanceC,
  reactanceL,
  realPower,
  reactivePower,
  resonanceFreq,
  seriesImpedance,
} from '../lib/formulas';
import { formatEng, parseEng } from '../lib/units';
import { seriesRlcCircuit } from '../lib/examples';
import { gotoTab } from '../lib/nav';
import { useCircuitStore } from '../store/circuitStore';
import { GlossaryTerm } from './GlossaryTerm';

/**
 * 공식 계산기 (PRD 3.10).
 * R·L·C·주파수·전압을 넣으면 AC 회로의 주요 값들을 한 번에 계산해 보여준다.
 * 모든 계산은 formulas.ts 의 순수 함수를 그대로 재사용한다(문제풀이 엔진과 동일).
 * 입력은 공학 단위 허용: "4.7k", "100n", "10m" 등.
 */

/**
 * 입력 한 칸 (라벨 + 단위 + 공학표기 파싱).
 * 단위 자동 검증(PRD 3.8): 파싱한 SI 값을 정규화해 보여주고(예: "100n" → "100 nF"),
 * 값이 상식 범위(range)를 벗어나면 단위 실수일 수 있다고 경고한다.
 */
function InputField({
  label,
  unit,
  value,
  onChange,
  range,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (v: string) => void;
  range?: [number, number];
}) {
  const parsed = parseEng(value);
  const empty = value.trim() === '';
  const bad = !empty && Number.isNaN(parsed);
  const outOfRange =
    !empty && !bad && range && (parsed < range[0] || parsed > range[1]);
  return (
    <label className="calc-field">
      <span>
        {label} <em>({unit})</em>
      </span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={bad || outOfRange ? { borderColor: 'var(--pos)' } : undefined}
      />
      {/* 정규화 확인 & 단위 경고 */}
      {!empty && !bad && (
        <small className={outOfRange ? 'calc-unit warn' : 'calc-unit'}>
          {outOfRange ? '⚠️ 단위 확인? ' : '= '}
          {formatEng(parsed, unit)}
        </small>
      )}
      {bad && <small className="calc-unit warn">숫자를 입력하세요</small>}
    </label>
  );
}

/** 결과 한 줄 (이름 + 공식 + 값) */
function ResultRow({
  name,
  formula,
  value,
  term,
}: {
  name: string;
  formula: string;
  value: string;
  term?: string;
}) {
  return (
    <tr>
      <td>{term ? <GlossaryTerm t={term}>{name}</GlossaryTerm> : name}</td>
      <td className="mono calc-formula">{formula}</td>
      <td className="mono calc-val">{value}</td>
    </tr>
  );
}

export function Calculator() {
  const loadCircuit = useCircuitStore((s) => s.loadCircuit);
  const [r, setR] = useState('100');
  const [l, setL] = useState('10m');
  const [c, setC] = useState('100n');
  const [f, setF] = useState('1k');
  const [v, setV] = useState('10');
  const [vBasis, setVBasis] = useState<'peak' | 'rms'>('peak');

  const R = parseEng(r);
  const L = parseEng(l);
  const C = parseEng(c);
  const F = parseEng(f);
  // 계산 엔진은 peak 기준이라 실효값 입력은 ×√2 로 바꿔 넣는다
  const V = vBasis === 'rms' ? parseEng(v) * Math.SQRT2 : parseEng(v);

  // 하나라도 잘못되면 계산 불가 표시
  const ok =
    [R, L, C, F, V].every((x) => Number.isFinite(x) && x > 0);

  // ── 계산 (formulas.ts 재사용) ──
  const w = ok ? omega(F) : NaN;
  const XL = ok ? reactanceL(F, L) : NaN;
  const XC = ok ? reactanceC(F, C) : NaN;
  const Z = ok ? seriesImpedance(R, XL, XC) : null;
  const Zmag = Z ? Z.mag : NaN;
  const phi = Z ? Z.phaseDeg : NaN;
  const Ip = ok ? V / Zmag : NaN;
  const f0 = ok ? resonanceFreq(L, C) : NaN;
  const Q = ok ? qualityFactorSeries(R, L, C) : NaN;
  const BW = ok ? bandwidth(f0, Q) : NaN;
  const P = ok ? realPower(V, Ip, phi) : NaN;
  const Qr = ok ? reactivePower(V, Ip, phi) : NaN;

  const fmt = (x: number, unit = '') => (Number.isFinite(x) ? formatEng(x, unit) : '—');
  const deg = (x: number) => (Number.isFinite(x) ? `${x.toFixed(2)} °` : '—');

  /** 지금 입력값 그대로 직렬 V-L-C-R 회로를 만들어 시뮬레이터 탭으로 전환한다. */
  function applyToSimulator() {
    if (!ok) return;
    loadCircuit(
      seriesRlcCircuit({ r: R, l: L, c: C, freqHz: F, vPeak: V }),
      'R1:0',
    );
    gotoTab('simulator');
  }

  return (
    <div className="math-review">
      <p className="math-intro">
        직렬 RLC 회로의 값들을 한 번에 계산합니다. 값은{' '}
        <span className="mono">4.7k</span>, <span className="mono">100n</span> 같은 공학 단위로
        입력해도 돼요. (문제풀이와 똑같은 계산 엔진을 씁니다.)
      </p>

      <div className="calc-inputs">
        <InputField label="저항 R" unit="Ω" value={r} onChange={setR} range={[0.1, 1e7]} />
        <InputField label="인덕턴스 L" unit="H" value={l} onChange={setL} range={[1e-9, 100]} />
        <InputField label="커패시턴스 C" unit="F" value={c} onChange={setC} range={[1e-15, 1]} />
        <InputField label="주파수 f" unit="Hz" value={f} onChange={setF} range={[0.01, 1e9]} />
        <InputField
          label={vBasis === 'rms' ? '전압 V(실효값)' : '전압 V(peak)'}
          unit="V"
          value={v}
          onChange={setV}
          range={[1e-3, 1e5]}
        />
      </div>

      <div className="row calc-basis">
        <span className="hint">전압 입력 기준</span>
        <div className="seg-btns">
          <button type="button" className={vBasis === 'peak' ? 'active' : ''} onClick={() => setVBasis('peak')}>
            최대값(peak)
          </button>
          <button type="button" className={vBasis === 'rms' ? 'active' : ''} onClick={() => setVBasis('rms')}>
            실효값
          </button>
        </div>
        <span className="hint">
          시험 문제의 "100V" 처럼 그냥 주어진 전압은 보통 <GlossaryTerm t="실효값">실효값</GlossaryTerm>이에요.
          {vBasis === 'rms' && Number.isFinite(V) && ` → 최대값 ${formatEng(V, 'V')} 로 바꿔 계산합니다.`}
        </span>
      </div>

      {!ok && (
        <p className="calc-warn">
          ⚠️ 모든 값을 0보다 큰 숫자로 입력하세요.
        </p>
      )}

      <div className="row calc-apply">
        <button className="primary" onClick={applyToSimulator} disabled={!ok}>
          ⚡ 이 값으로 시뮬레이터에 적용
        </button>
        <span className="hint">
          R·L·C 직렬 회로로 그대로 불러와 페이저·파형·보드 선도로 확인합니다.
          (마음에 안 들면 시뮬레이터에서 Ctrl+Z로 되돌리기)
        </span>
      </div>

      <table className="results calc-results">
        <thead>
          <tr>
            <th>값</th>
            <th>공식</th>
            <th>결과</th>
          </tr>
        </thead>
        <tbody>
          <ResultRow name="각속도 ω" term="각속도" formula="2πf" value={fmt(w, 'rad/s')} />
          <ResultRow
            name="유도성 리액턴스 X_L"
            term="리액턴스"
            formula="2πfL"
            value={fmt(XL, 'Ω')}
          />
          <ResultRow
            name="용량성 리액턴스 X_C"
            term="리액턴스"
            formula="1/(2πfC)"
            value={fmt(XC, 'Ω')}
          />
          <ResultRow
            name="임피던스 |Z|"
            term="임피던스"
            formula="√(R² + (X_L−X_C)²)"
            value={fmt(Zmag, 'Ω')}
          />
          <ResultRow
            name="위상각 φ"
            term="위상각"
            formula="arctan((X_L−X_C)/R)"
            value={deg(phi)}
          />
          <ResultRow name="전류 I(peak)" formula="V/|Z|" value={fmt(Ip, 'A')} />
          <ResultRow name="전류 I(실효값)" term="실효값" formula="I(peak)/√2" value={fmt(Ip / Math.SQRT2, 'A')} />
          <ResultRow name="유효전력 P" formula="V_rms·I_rms·cosφ" value={fmt(P, 'W')} />
          <ResultRow name="무효전력 Q" formula="V_rms·I_rms·sinφ" value={fmt(Qr, 'VAR')} />
          <ResultRow
            name="공진 주파수 f₀"
            term="공진"
            formula="1/(2π√(LC))"
            value={fmt(f0, 'Hz')}
          />
          <ResultRow
            name="품질계수 Q"
            term="품질계수"
            formula="(1/R)√(L/C)"
            value={fmt(Q, '')}
          />
          <ResultRow name="대역폭 BW" term="대역폭" formula="f₀/Q" value={fmt(BW, 'Hz')} />
        </tbody>
      </table>

      <p className="math-note">
        💡 {Number.isFinite(phi) ? (
          phi > 1 ? (
            <>위상각이 <b>양수</b> → 유도성(전압이 전류보다 앞섬). X_L &gt; X_C 상태.</>
          ) : phi < -1 ? (
            <>위상각이 <b>음수</b> → 용량성(전압이 전류보다 뒤짐). X_C &gt; X_L 상태.</>
          ) : (
            <>위상각이 <b>거의 0</b> → 공진 근처! 회로가 순저항처럼 동작합니다.</>
          )
        ) : (
          '값을 입력하면 해석이 표시됩니다.'
        )}
      </p>
    </div>
  );
}
