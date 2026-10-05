import { useState } from 'react';
import { approxEqual } from '../lib/formulas';
import { wavePath } from '../lib/wave';
import { GlossaryTerm } from './GlossaryTerm';

/**
 * 파형별 평균값·실효값·파고율·파형률 — "수학 기초" 탭의 하위 탭.
 * 사인파·반파 사인파·구형파·반파 구형파·삼각파 5종을 비교하고,
 * "한 주기 중 일부만 있는 파형"과 "두 파형을 이어 붙인 파형"의 실효값 요령까지 다룬다.
 * 표의 공식값 옆에 이 앱이 파형을 직접 수치 적분한 값을 같이 보여 줘서 공식을 스스로 검증할 수 있게 한다.
 */

type WaveId = 'sine' | 'halfsine' | 'square' | 'halfsquare' | 'triangle';

const TAU = 2 * Math.PI;
const wrap = (th: number) => ((th % TAU) + TAU) % TAU;

interface WaveInfo {
  id: WaveId;
  label: string;
  /** 진폭 1 기준 파형, 주기 2π */
  fn: (th: number) => number;
  /** 실효값 / Vm */
  rms: number;
  rmsStr: string;
  /** 평균값 / Vm (교재 관례: 대칭 파형은 반주기 평균 = |v| 의 평균) */
  avg: number;
  avgStr: string;
  crestStr: string;
  formStr: string;
}

const WAVES: WaveInfo[] = [
  {
    id: 'sine',
    label: '정현파(사인파)',
    fn: Math.sin,
    rms: 1 / Math.SQRT2,
    rmsStr: 'Vm / √2',
    avg: 2 / Math.PI,
    avgStr: '2Vm / π',
    crestStr: '√2',
    formStr: 'π / 2√2',
  },
  {
    id: 'halfsine',
    label: '반파 정류 사인파',
    fn: (th) => Math.max(0, Math.sin(th)),
    rms: 1 / 2,
    rmsStr: 'Vm / 2',
    avg: 1 / Math.PI,
    avgStr: 'Vm / π',
    crestStr: '2',
    formStr: 'π / 2',
  },
  {
    id: 'square',
    label: '구형파',
    fn: (th) => (wrap(th) < Math.PI ? 1 : -1),
    rms: 1,
    rmsStr: 'Vm',
    avg: 1,
    avgStr: 'Vm',
    crestStr: '1',
    formStr: '1',
  },
  {
    id: 'halfsquare',
    label: '반파 구형파',
    fn: (th) => (wrap(th) < Math.PI ? 1 : 0),
    rms: 1 / Math.SQRT2,
    rmsStr: 'Vm / √2',
    avg: 1 / 2,
    avgStr: 'Vm / 2',
    crestStr: '√2',
    formStr: '√2',
  },
  {
    id: 'triangle',
    label: '삼각파(톱니파)',
    fn: (th) => (2 / Math.PI) * Math.asin(Math.sin(th)),
    rms: 1 / Math.sqrt(3),
    rmsStr: 'Vm / √3',
    avg: 1 / 2,
    avgStr: 'Vm / 2',
    crestStr: '√3',
    formStr: '2 / √3',
  },
];

/** 한 주기를 잘게 쪼개 직접 계산: 평균값 = |v| 평균, 실효값 = √(v² 평균) */
function numeric(fn: (th: number) => number) {
  const n = 20000;
  let sAbs = 0;
  let sSq = 0;
  for (let i = 0; i < n; i++) {
    const v = fn(((i + 0.5) / n) * TAU);
    sAbs += Math.abs(v);
    sSq += v * v;
  }
  const avg = sAbs / n;
  const rms = Math.sqrt(sSq / n);
  return { avg, rms, crest: 1 / rms, form: rms / avg };
}

function f(x: number, digits = 3): string {
  if (!Number.isFinite(x)) return '—';
  return String(parseFloat(x.toFixed(digits)));
}

function SegButtons<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="seg-btns">
      {options.map((o) => (
        <button key={o.id} type="button" className={value === o.id ? 'active' : ''} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 1. 파형 비교 + 공식표
// ─────────────────────────────────────────────────────────────
function WaveCompare() {
  const [id, setId] = useState<WaveId>('sine');
  const [vmStr, setVmStr] = useState('100');
  const w = WAVES.find((x) => x.id === id)!;
  const num = numeric(w.fn);
  const Vm = Number(vmStr);
  const ok = vmStr.trim() !== '' && Number.isFinite(Vm) && Vm > 0;

  const gw = 360;
  const gh = 180;
  const mid = gh / 2;
  const amp = 68;

  return (
    <>
      <div className="math-controls">
        <label>
          파형
          <SegButtons value={id} onChange={setId} options={WAVES.map((x) => ({ id: x.id, label: x.label }))} />
        </label>
        <label className="calc-field">
          <span>최대값 Vm (V)</span>
          <input type="number" value={vmStr} onChange={(e) => setVmStr(e.target.value)} />
        </label>
      </div>

      <div className="math-viz single">
        <div className="viz-box">
          <div className="viz-cap">{w.label} — 두 주기</div>
          <svg viewBox={`0 0 ${gw} ${gh}`} className="math-svg">
            <line x1="0" y1={mid} x2={gw} y2={mid} className="axis" />
            <line x1="0" y1={mid - amp} x2={gw} y2={mid - amp} className="level max" />
            <line x1="0" y1={mid - amp * w.rms} x2={gw} y2={mid - amp * w.rms} className="level rms" />
            <line x1="0" y1={mid - amp * w.avg} x2={gw} y2={mid - amp * w.avg} className="level avg" />
            <path d={wavePath(gw, gh, amp, 0, 2, w.fn)} className="wave" />
            {/* 구형파는 최대값 = 실효값 이라 선이 겹치므로 라벨을 하나로 합친다 */}
            {w.rms < 0.999 ? (
              <>
                <text x={gw - 4} y={mid - amp - 5} textAnchor="end" className="svg-label">
                  최대값 Vm
                </text>
                <text x={gw - 4} y={mid - amp * w.rms - 5} textAnchor="end" className="svg-label lv-rms">
                  실효값 {w.rmsStr}
                </text>
              </>
            ) : (
              <text x={gw - 4} y={mid - amp - 5} textAnchor="end" className="svg-label lv-rms">
                최대값 = 실효값 = Vm
              </text>
            )}
            <text x={4} y={mid - amp * w.avg + 14} className="svg-label lv-avg">
              평균값 {w.avgStr}
            </text>
          </svg>
        </div>
      </div>

      <table className="results calc-results">
        <thead>
          <tr>
            <th></th>
            <th>공식</th>
            <th>앱이 직접 적분한 값</th>
            {ok && <th>Vm = {f(Vm)} V 일 때</th>}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>실효값</td>
            <td className="mono calc-formula">{w.rmsStr}</td>
            <td className="mono">{f(num.rms)} · Vm</td>
            {ok && <td className="mono calc-val">{f(Vm * w.rms, 2)} V</td>}
          </tr>
          <tr>
            <td>평균값</td>
            <td className="mono calc-formula">{w.avgStr}</td>
            <td className="mono">{f(num.avg)} · Vm</td>
            {ok && <td className="mono calc-val">{f(Vm * w.avg, 2)} V</td>}
          </tr>
          <tr>
            <td>
              <GlossaryTerm t="파고율">파고율</GlossaryTerm> = 최대값/실효값
            </td>
            <td className="mono calc-formula">{w.crestStr}</td>
            <td className="mono">{f(num.crest)}</td>
            {ok && <td className="mono calc-val">{f(1 / w.rms)}</td>}
          </tr>
          <tr>
            <td>
              <GlossaryTerm t="파형률">파형률</GlossaryTerm> = 실효값/평균값
            </td>
            <td className="mono calc-formula">{w.formStr}</td>
            <td className="mono">{f(num.form)}</td>
            {ok && <td className="mono calc-val">{f(w.rms / w.avg)}</td>}
          </tr>
        </tbody>
      </table>
      <p className="math-note">
        "앱이 직접 적분한 값"은 한 주기를 2만 조각으로 나눠 |v| 의 평균(평균값)과 v² 평균의 제곱근(실효값)을 계산한
        결과예요. 공식과 같은지 확인해 보세요.
      </p>
    </>
  );
}

// ─────────────────────────────────────────────────────────────
// 2. 한 주기 중 일부만 있는 파형 (√(있는 비율) 요령)
// ─────────────────────────────────────────────────────────────
type DutyShape = 'square' | 'triangle';
type Duty = '1' | '1/2' | '1/4';
const DUTY_VAL: Record<Duty, number> = { '1': 1, '1/2': 0.5, '1/4': 0.25 };

function DutyTrick() {
  const [shape, setShape] = useState<DutyShape>('square');
  const [duty, setDuty] = useState<Duty>('1/2');
  const d = DUTY_VAL[duty];
  // 한 주기 2π 중 앞쪽 d 비율만 파형이 있고 나머지는 0
  const fn = (th: number) => {
    const p = wrap(th) / TAU; // 0..1
    if (p >= d) return 0;
    const q = p / d; // 0..1, 있는 구간 안에서의 위치
    return shape === 'square' ? 1 : q; // 삼각파는 0→Vm 으로 오르는 톱니 모양
  };
  const num = numeric(fn);
  const base = shape === 'square' ? 1 : 1 / Math.sqrt(3);
  const baseStr = shape === 'square' ? 'Vm' : 'Vm/√3';

  const gw = 360;
  const gh = 140;
  const mid = gh - 20;
  const amp = 100;
  return (
    <div className="practice-box">
      <h4 className="lesson-h">📐 요령 ① 한 주기 중 일부만 있는 파형</h4>
      <p>
        실효값은 <b>v² 의 평균</b>에 루트를 씌운 값이라, 한 주기 중 파형이 있는 비율이 <b>1/n</b> 이면{' '}
        <b>원래 실효값 × √(1/n)</b> 이 돼요. (평균값은 루트 없이 그냥 × 1/n)
      </p>
      <div className="math-controls">
        <label>
          모양
          <SegButtons
            value={shape}
            onChange={setShape}
            options={[
              { id: 'square', label: '구형 펄스' },
              { id: 'triangle', label: '삼각(톱니)' },
            ]}
          />
        </label>
        <label>
          있는 비율
          <SegButtons
            value={duty}
            onChange={setDuty}
            options={[
              { id: '1', label: '전부' },
              { id: '1/2', label: '1/2' },
              { id: '1/4', label: '1/4' },
            ]}
          />
        </label>
      </div>
      <div className="math-viz single">
        <div className="viz-box">
          <svg viewBox={`0 0 ${gw} ${gh}`} className="math-svg">
        <line x1="0" y1={mid} x2={gw} y2={mid} className="axis" />
        <path d={wavePath(gw, (mid - 0) * 2, amp, 0, 3, fn)} className="wave" />
      </svg>
        </div>
      </div>
      <p className="mono">
        실효값 = {baseStr} × √({duty}) = {f(base * Math.sqrt(d))} · Vm &nbsp;(앱 적분: {f(num.rms)} · Vm)
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 3. 두 파형을 이어 붙인 파형의 실효값
// ─────────────────────────────────────────────────────────────
function CompositeExample() {
  // 반주기: 0→4 로 오르는 톱니, 나머지 반주기: −4 인 구형파
  const fn = (th: number) => {
    const p = wrap(th) / TAU;
    return p < 0.5 ? (p / 0.5) * 4 : -4;
  };
  const num = numeric(fn);
  const v1 = 4 / Math.sqrt(6);
  const v2 = 4 / Math.SQRT2;
  const total = Math.sqrt(v1 * v1 + v2 * v2);

  const gw = 360;
  const gh = 160;
  return (
    <div className="practice-box">
      <h4 className="lesson-h">📐 요령 ② 두 파형을 이어 붙인 파형</h4>
      <p>
        한 주기 안에서 서로 <b>겹치지 않게</b> 이어 붙은 파형은, 각 부분을 따로 "반파"로 보고 실효값을 구한 뒤{' '}
        <b>제곱해서 더하고 루트</b>를 씌우면 돼요: <span className="mono">V = √(V₁² + V₂²)</span>
      </p>
      <div className="math-viz single">
        <div className="viz-box">
          <svg viewBox={`0 0 ${gw} ${gh}`} className="math-svg">
        <line x1="0" y1={gh / 2} x2={gw} y2={gh / 2} className="axis" />
        <path d={wavePath(gw, gh, 15, 0, 2, fn)} className="wave" />
        <text x={4} y={14} className="svg-label">
          +4
        </text>
        <text x={4} y={gh - 4} className="svg-label">
          −4
        </text>
      </svg>
        </div>
      </div>
      <ol className="ops-steps">
        <li className="mono">앞 반주기 = 반파 삼각파: 4/√3 × √(1/2) = 4/√6 ≈ {f(v1)}</li>
        <li className="mono">뒤 반주기 = 반파 구형파: 4 × √(1/2) = 4/√2 ≈ {f(v2)}</li>
        <li className="mono">
          V = √((4/√6)² + (4/√2)²) = √(16/6 + 48/6) = √(64/6) = 8/√6 ≈ {f(total)} V
        </li>
      </ol>
      <p className="math-note">앱이 직접 적분한 값: {f(num.rms)} V — 위 풀이와 같아요.</p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 4. 연습 문제 (자체 채점)
// ─────────────────────────────────────────────────────────────
type Ask = 'rms' | 'avg' | 'crest' | 'form';
const ASK_LABEL: Record<Ask, string> = { rms: '실효값', avg: '평균값', crest: '파고율', form: '파형률' };

interface Prob {
  wave: WaveId;
  ask: Ask;
  Vm: number;
}

function makeProb(): Prob {
  const wave = WAVES[Math.floor(Math.random() * WAVES.length)].id;
  const asks: Ask[] = ['rms', 'avg', 'crest', 'form'];
  const ask = asks[Math.floor(Math.random() * asks.length)];
  const Vm = [10, 20, 50, 100, 141.4, 200, 311][Math.floor(Math.random() * 7)];
  return { wave, ask, Vm };
}

function answerOf(p: Prob): number {
  const w = WAVES.find((x) => x.id === p.wave)!;
  if (p.ask === 'rms') return p.Vm * w.rms;
  if (p.ask === 'avg') return p.Vm * w.avg;
  if (p.ask === 'crest') return 1 / w.rms;
  return w.rms / w.avg;
}

function Practice() {
  const [prob, setProb] = useState<Prob>(makeProb);
  const [ans, setAns] = useState('');
  const [verdict, setVerdict] = useState<'ok' | 'no' | null>(null);
  const w = WAVES.find((x) => x.id === prob.wave)!;
  const unitless = prob.ask === 'crest' || prob.ask === 'form';
  const correct = answerOf(prob);
  const formula =
    prob.ask === 'rms' ? w.rmsStr : prob.ask === 'avg' ? w.avgStr : prob.ask === 'crest' ? w.crestStr : w.formStr;

  function check() {
    if (ans.trim() === '') return;
    setVerdict(approxEqual(Number(ans), correct, 2) ? 'ok' : 'no');
  }
  function next() {
    setProb(makeProb());
    setAns('');
    setVerdict(null);
  }

  return (
    <div className="practice-box">
      <h4 className="lesson-h">✏️ 연습 문제</h4>
      <p className="mono">
        {unitless
          ? `${w.label}의 ${ASK_LABEL[prob.ask]}은?`
          : `최대값 ${prob.Vm} V 인 ${w.label}의 ${ASK_LABEL[prob.ask]}은? (V)`}
      </p>
      <div className="math-controls">
        <label className="calc-field">
          <span>답</span>
          <input type="number" value={ans} onChange={(e) => setAns(e.target.value)} />
        </label>
        <button type="button" className="primary" onClick={check}>
          채점
        </button>
        <button type="button" onClick={next}>
          다음 문제
        </button>
      </div>
      {verdict === 'ok' && <p className="fb ok">⭕ 정답! ({formula} = {f(correct)})</p>}
      {verdict === 'no' && (
        <p className="fb no">
          ❌ 정답은 {formula} = {f(correct)}
          {unitless ? '' : ' V'} 이에요.
        </p>
      )}
      <p className="math-note">2% 오차까지 정답 처리해요. √2 ≈ 1.414, √3 ≈ 1.732, π ≈ 3.14.</p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
export function WaveFactorsSection() {
  return (
    <div className="math-body">
      <p className="math-intro">
        사인파 말고도 반파 정류파·구형파·삼각파가 시험에 나와요. 파형마다 <b>평균값</b>(면적 ÷ 시간)과{' '}
        <GlossaryTerm t="실효값">실효값</GlossaryTerm>(같은 열을 내는 직류값)이 다르고, 둘의 비율로{' '}
        <b>파고율</b>·<b>파형률</b>을 정의해요.
      </p>

      <ul className="math-list">
        <li>
          <b>평균값 정의:</b> <span className="mono">V_av = (1/T)·∫₀ᵀ v(t) dt</span> — 면적을 시간으로 나눈 값. 사인파처럼
          위아래가 대칭이면 한 주기 면적이 0 이 되므로 <b>반주기</b>만 평균해요(에너지가 없다는 뜻은 아님). 반파 정류파처럼
          위쪽만 있는 파형은 0 인 구간까지 포함한 <b>한 주기 전체</b>로 평균해요 — 그래서 반파의 평균값이 절반이 돼요.
        </li>
        <li>
          <b>실효값 정의:</b> <span className="mono">V = √( (1/T)·∫₀ᵀ v(t)² dt )</span> — 제곱(Square)의 평균(Mean)의
          루트(Root)라서 <b>RMS</b>. 저항에서 한 주기 동안 소비하는 <b>평균 전력</b>이 직류 V²/R 과 같아지는 값이에요.
        </li>
        <li>
          <b>파고율 = 최대값 / 실효값</b> (파형이 얼마나 뾰족한지), <b>파형률 = 실효값 / 평균값</b>.
        </li>
      </ul>

      <WaveCompare />

      <table className="results calc-results">
        <thead>
          <tr>
            <th>파형</th>
            <th>실효값</th>
            <th>평균값</th>
            <th>파고율</th>
            <th>파형률</th>
          </tr>
        </thead>
        <tbody>
          {WAVES.map((w) => (
            <tr key={w.id}>
              <td>{w.label}</td>
              <td className="mono">{w.rmsStr}</td>
              <td className="mono">{w.avgStr}</td>
              <td className="mono">{w.crestStr}</td>
              <td className="mono">
                {w.formStr}
                {w.formStr !== '1' && ` ≈ ${f(w.rms / w.avg, 3)}`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="interp">
        <p>
          🧠 <b>외우는 요령</b>
          <br />· <b>반파</b>는 원래 파형의 절반만 있으니 <b>평균값 × 1/2</b>, <b>실효값 × 1/√2</b> (루트가 붙는 쪽이 실효값).
          <br />· <b>파고율</b> = 실효값 계수를 뒤집기 (Vm/√2 → √2, Vm/2 → 2, Vm/√3 → √3).
          <br />· <b>파형률</b> = 실효값 ÷ 평균값. 사인파 1.11, 반파 사인파 1.57, 구형파 1, 반파 구형파 1.414, 삼각파
          1.155.
        
          <br />· 삼각파(／＼)와 톱니파(／|)는 모양은 다르지만 실효값 Vm/√3, 평균값 Vm/2 로 같아서 표에서 한 줄로 묶어요.
        </p>
      </div>

      <ul className="math-list">
        <li>
          <b>자주 나오는 문제 — "실효값을 구하는 방법이 아닌 것은?"</b> 맞는 방법:{' '}
          <span className="mono">√((1/T)∫v²dt)</span>, <span className="mono">Vm/√2</span>(사인파),{' '}
          <span className="mono">평균값 × 파형률</span>, <span className="mono">평균값 × π/(2√2)</span>(사인파),{' '}
          <span className="mono">평균값 × 1.11</span>(사인파). 파형률 = 실효/평균 이니까 실효값 = 평균값 × 파형률.
        </li>
      </ul>

      <DutyTrick />
      <CompositeExample />
      <Practice />
    </div>
  );
}
