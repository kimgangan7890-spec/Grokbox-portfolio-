import { useState } from 'react';
import { approxEqual } from '../lib/formulas';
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
    rmsStr: 'Vm/√2',
    avg: 2 / Math.PI,
    avgStr: '2Vm/π',
    crestStr: '√2',
    formStr: 'π/2√2',
  },
  {
    id: 'halfsine',
    label: '반파 정류 사인파',
    fn: (th) => Math.max(0, Math.sin(th)),
    rms: 1 / 2,
    rmsStr: 'Vm/2',
    avg: 1 / Math.PI,
    avgStr: 'Vm/π',
    crestStr: '2',
    formStr: 'π/2',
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
    rmsStr: 'Vm/√2',
    avg: 1 / 2,
    avgStr: 'Vm/2',
    crestStr: '√2',
    formStr: '√2',
  },
  {
    id: 'triangle',
    label: '삼각파(톱니파)',
    fn: (th) => (2 / Math.PI) * Math.asin(Math.sin(th)),
    rms: 1 / Math.sqrt(3),
    rmsStr: 'Vm/√3',
    avg: 1 / 2,
    avgStr: 'Vm/2',
    crestStr: '√3',
    formStr: '2/√3',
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
// 오실로스코프식 그래프: 파형 + 기준선 + 오른쪽 "눈금 레일" 라벨
// 라벨은 선 위가 아니라 오른쪽 전용 칸에 놓고, 서로 겹치지 않게 간격을 벌린다.
// ─────────────────────────────────────────────────────────────
type Tone = 'max' | 'rms' | 'avg';

interface Level {
  v: number;
  name: string;
  value: string;
  tone: Tone;
}

const SW = 480; // viewBox 폭
const SH = 220;
const PAD_L = 40;
const RAIL = 140; // 오른쪽 라벨 칸 폭
const PAD_T = 14;
const PAD_B = 24;
const PLOT_W = SW - PAD_L - RAIL;
const PLOT_H = SH - PAD_T - PAD_B;
const TAG_H = 34; // 라벨 한 개(이름 + 값 두 줄) 높이

function Scope({
  fn,
  cycles,
  yMin,
  yMax,
  yTicks,
  levels,
  label,
}: {
  fn: (th: number) => number;
  cycles: number;
  yMin: number;
  yMax: number;
  yTicks: { v: number; text: string }[];
  levels: Level[];
  label: string;
}) {
  const y = (v: number) => PAD_T + ((yMax - v) / (yMax - yMin)) * PLOT_H;
  const xEnd = PAD_L + PLOT_W;

  // 파형 path
  const n = 600;
  let d = '';
  for (let i = 0; i <= n; i++) {
    const x = PAD_L + (i / n) * PLOT_W;
    const th = (i / n) * cycles * TAU;
    d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y(fn(th)).toFixed(1)} `;
  }

  // 같은 값의 기준선은 라벨 하나로 합친다 (예: 구형파는 최대 = 실효 = 평균)
  const sorted = [...levels].sort((a, b) => b.v - a.v);
  const groups: { v: number; items: Level[] }[] = [];
  for (const lv of sorted) {
    const g = groups[groups.length - 1];
    if (g && Math.abs(g.v - lv.v) < 1e-6 * (yMax - yMin)) g.items.push(lv);
    else groups.push({ v: lv.v, items: [lv] });
  }
  // 라벨 세로 위치: 원래 높이에서 시작해 최소 간격만큼 아래로 밀고, 넘치면 위로 되민다
  const tagY = groups.map((g) => y(g.v));
  for (let i = 1; i < tagY.length; i++) tagY[i] = Math.max(tagY[i], tagY[i - 1] + TAG_H);
  const maxY = SH - TAG_H / 2;
  if (tagY.length && tagY[tagY.length - 1] > maxY) {
    tagY[tagY.length - 1] = maxY;
    for (let i = tagY.length - 2; i >= 0; i--) tagY[i] = Math.min(tagY[i], tagY[i + 1] - TAG_H);
  }
  const tagX = xEnd + 22;

  return (
    <svg viewBox={`0 0 ${SW} ${SH}`} className="wf-scope" role="img" aria-label={label}>
      {/* 눈금 */}
      {yTicks.map((t) => (
        <g key={t.text}>
          <line x1={PAD_L} y1={y(t.v)} x2={xEnd} y2={y(t.v)} className={t.v === 0 ? 'wf-zero' : 'wf-grid'} />
          <text x={PAD_L - 6} y={y(t.v) + 4} textAnchor="end" className="wf-tick">
            {t.text}
          </text>
        </g>
      ))}
      {Array.from({ length: cycles + 1 }, (_, k) => {
        const x = PAD_L + (k / cycles) * PLOT_W;
        return (
          <g key={k}>
            <line x1={x} y1={PAD_T} x2={x} y2={PAD_T + PLOT_H} className="wf-grid" />
            <text x={x} y={SH - 6} textAnchor="middle" className="wf-tick">
              {k === 0 ? '0' : k === 1 ? 'T' : `${k}T`}
            </text>
          </g>
        );
      })}

      {/* 기준선 (파형 아래에 깔림) */}
      {groups.map((g) => (
        <line key={g.v} x1={PAD_L} y1={y(g.v)} x2={xEnd} y2={y(g.v)} className={`wf-level ${g.items[0].tone}`} />
      ))}

      <path d={d} className="wf-wave" />

      {/* 오른쪽 레일: 지시선 + 라벨 */}
      {groups.map((g, i) => {
        const tone = g.items.find((it) => it.tone === 'rms')?.tone ?? g.items[0].tone;
        const y0 = y(g.v);
        const ty = tagY[i];
        return (
          <g key={`tag-${g.v}`} className={`wf-tag ${tone}`}>
            <polyline points={`${xEnd},${y0} ${xEnd + 8},${y0} ${tagX - 4},${ty}`} className="wf-leader" />
            <circle cx={tagX} cy={ty} r={3} />
            <text x={tagX + 8} y={ty - 4} className="wf-tag-name">
              {g.items.length === 1
                ? g.items[0].name
                : g.items.map((it) => it.name.replace(/값$/, '')).join('=') + '값'}
            </text>
            <text x={tagX + 8} y={ty + 12} className="wf-tag-val">
              {g.items[0].value}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** 카드용 작은 파형 */
function MiniWave({ fn }: { fn: (th: number) => number }) {
  const w = 120;
  const h = 40;
  const n = 160;
  let d = '';
  for (let i = 0; i <= n; i++) {
    const v = fn((i / n) * 2 * TAU);
    d += `${i === 0 ? 'M' : 'L'}${((i / n) * w).toFixed(1)},${(h / 2 - v * (h / 2 - 4)).toFixed(1)} `;
  }
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="wf-mini" aria-hidden="true">
      <line x1="0" y1={h / 2} x2={w} y2={h / 2} className="wf-zero" />
      <path d={d} />
    </svg>
  );
}

// ─────────────────────────────────────────────────────────────
// 1. 파형 카드 + 확대 그래프 + 수치
// ─────────────────────────────────────────────────────────────
function WaveExplorer() {
  const [id, setId] = useState<WaveId>('sine');
  const [vmStr, setVmStr] = useState('100');
  const w = WAVES.find((x) => x.id === id)!;
  const num = numeric(w.fn);
  const Vm = Number(vmStr);
  const ok = vmStr.trim() !== '' && Number.isFinite(Vm) && Vm > 0;
  const volts = (k: number) => (ok ? ` = ${f(Vm * k, 1)} V` : '');

  const rows = [
    { name: '실효값', tone: 'rms', formula: w.rmsStr, value: ok ? `${f(Vm * w.rms, 2)} V` : '—', check: `${f(num.rms)}·Vm` },
    { name: '평균값', tone: 'avg', formula: w.avgStr, value: ok ? `${f(Vm * w.avg, 2)} V` : '—', check: `${f(num.avg)}·Vm` },
    { name: '파고율', tone: '', formula: w.crestStr, value: f(1 / w.rms), check: f(num.crest) },
    { name: '파형률', tone: '', formula: w.formStr, value: f(w.rms / w.avg), check: f(num.form) },
  ];

  return (
    <>
      <h4 className="wf-h">파형 고르기 — 카드 한 장이 그 파형의 요약표예요</h4>
      <div className="wf-cards" role="radiogroup" aria-label="파형">
        {WAVES.map((x) => (
          <button
            key={x.id}
            type="button"
            role="radio"
            aria-checked={x.id === id}
            className={`wf-card${x.id === id ? ' on' : ''}`}
            onClick={() => setId(x.id)}
          >
            <MiniWave fn={x.fn} />
            <span className="wf-card-name">{x.label}</span>
            <dl>
              <dt className="rms">실효</dt>
              <dd>{x.rmsStr}</dd>
              <dt className="avg">평균</dt>
              <dd>{x.avgStr}</dd>
              <dt>파고율</dt>
              <dd>{x.crestStr}</dd>
              <dt>파형률</dt>
              <dd>
                {x.formStr}
                {x.formStr !== '1' && <small> ≈{f(x.rms / x.avg, 2)}</small>}
              </dd>
            </dl>
          </button>
        ))}
      </div>

      <div className="wf-split">
        <div className="wf-panel">
          <div className="wf-panel-cap">{w.label} · 두 주기</div>
          <Scope
            fn={w.fn}
            cycles={2}
            yMin={-1.15}
            yMax={1.15}
            yTicks={[
              { v: 1, text: 'Vm' },
              { v: 0, text: '0' },
              { v: -1, text: '−Vm' },
            ]}
            levels={[
              { v: 1, name: '최대값', value: `Vm${volts(1)}`, tone: 'max' },
              { v: w.rms, name: '실효값', value: `${w.rmsStr}${volts(w.rms)}`, tone: 'rms' },
              { v: w.avg, name: '평균값', value: `${w.avgStr}${volts(w.avg)}`, tone: 'avg' },
            ]}
            label={`${w.label} 파형과 최대값·실효값·평균값 기준선`}
          />
        </div>

        <div className="wf-panel">
          <label className="calc-field wf-vm">
            <span>최대값 Vm (V)</span>
            <input type="number" value={vmStr} onChange={(e) => setVmStr(e.target.value)} />
          </label>
          {!ok && <p className="calc-warn">⚠️ Vm 에는 0보다 큰 숫자를 넣어 주세요.</p>}
          <table className="wf-readout">
            <thead>
              <tr>
                <th></th>
                <th>공식</th>
                <th>값</th>
                <th title="한 주기를 2만 조각으로 나눠 앱이 직접 계산한 값">적분 확인</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name}>
                  <th className={r.tone}>
                    {r.name === '파고율' || r.name === '파형률' ? (
                      <GlossaryTerm t={r.name}>{r.name}</GlossaryTerm>
                    ) : (
                      r.name
                    )}
                  </th>
                  <td className="mono">{r.formula}</td>
                  <td className="mono wf-val">{r.value}</td>
                  <td className="mono wf-check">{r.check} ✓</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="wf-foot">
            파고율 = 최대값 ÷ 실효값 · 파형률 = 실효값 ÷ 평균값.
            <br />
            "적분 확인"은 앱이 파형을 직접 잘게 쪼개 계산한 값이라, 공식이 맞는지 눈으로 확인할 수 있어요.
          </p>
        </div>
      </div>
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
    return shape === 'square' ? 1 : p / d; // 삼각은 0→Vm 으로 오르는 톱니 모양
  };
  const num = numeric(fn);
  const baseRms = shape === 'square' ? 1 : 1 / Math.sqrt(3);
  const baseRmsStr = shape === 'square' ? 'Vm' : 'Vm/√3';
  const baseAvg = shape === 'square' ? 1 : 1 / 2;
  const baseAvgStr = shape === 'square' ? 'Vm' : 'Vm/2';
  const rms = baseRms * Math.sqrt(d);
  const avg = baseAvg * d;

  return (
    <section className="wf-trick">
      <h4 className="wf-h">일부 구간만 있는 파형</h4>
      <p className="wf-rule">
        있는 비율이 <b>1/n</b> 이면 → 실효값 <b className="rms">× √(1/n)</b>, 평균값 <b className="avg">× 1/n</b>
      </p>
      <div className="wf-ctrls">
        <div className="wf-ctrl">
          <span>모양</span>
          <SegButtons
            value={shape}
            onChange={setShape}
            options={[
              { id: 'square', label: '구형 펄스' },
              { id: 'triangle', label: '톱니' },
            ]}
          />
        </div>
        <div className="wf-ctrl">
          <span>한 주기 중 있는 부분</span>
          <SegButtons
            value={duty}
            onChange={setDuty}
            options={[
              { id: '1', label: '전부' },
              { id: '1/2', label: '1/2' },
              { id: '1/4', label: '1/4' },
            ]}
          />
        </div>
      </div>
      <Scope
        fn={fn}
        cycles={3}
        yMin={-0.12}
        yMax={1.12}
        yTicks={[
          { v: 1, text: 'Vm' },
          { v: 0, text: '0' },
        ]}
        levels={[
          { v: rms, name: '실효값', value: `${f(rms)}·Vm`, tone: 'rms' },
          { v: avg, name: '평균값', value: `${f(avg)}·Vm`, tone: 'avg' },
        ]}
        label="일부 구간만 있는 파형"
      />
      <p className="wf-calc mono">
        실효값 = {baseRmsStr} × √({duty}) = {f(rms)}·Vm
        <br />
        평균값 = {baseAvgStr} × {duty} = {f(avg)}·Vm
      </p>
      <p className="wf-foot">적분 확인: 실효 {f(num.rms)}·Vm, 평균 {f(num.avg)}·Vm ✓</p>
    </section>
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

  return (
    <section className="wf-trick">
      <h4 className="wf-h">두 파형을 이어 붙인 파형</h4>
      <p className="wf-rule">
        겹치지 않게 이어 붙었으면 → 부분별 실효값을 <b className="rms">제곱해서 더하고 루트</b>:{' '}
        <span className="mono">√(V₁² + V₂²)</span>
      </p>
      <Scope
        fn={fn}
        cycles={2}
        yMin={-5}
        yMax={5}
        yTicks={[
          { v: 4, text: '4' },
          { v: 0, text: '0' },
          { v: -4, text: '−4' },
        ]}
        levels={[{ v: total, name: '실효값', value: `8/√6 ≈ ${f(total, 2)} V`, tone: 'rms' }]}
        label="반주기 톱니파와 반주기 구형파를 이어 붙인 파형"
      />
      <ol className="wf-steps">
        <li>
          앞 반주기 · 반파 톱니
          <span className="wf-eq">4/√3 × √(1/2) = 4/√6 ≈ {f(v1)}</span>
        </li>
        <li>
          뒤 반주기 · 반파 구형
          <span className="wf-eq">4 × √(1/2) = 4/√2 ≈ {f(v2)}</span>
        </li>
        <li>
          합치기
          <span className="wf-eq">
            √(16/6 + 48/6) = √(64/6) = 8/√6 ≈ <b>{f(total)} V</b>
          </span>
        </li>
      </ol>
      <p className="wf-foot">적분 확인: {f(num.rms)} V ✓</p>
    </section>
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
      <div className="wf-q">
        <MiniWave fn={w.fn} />
        <p>
          {unitless ? (
            <>
              <b>{w.label}</b>의 <b>{ASK_LABEL[prob.ask]}</b>은?
            </>
          ) : (
            <>
              최대값 <b className="mono">{prob.Vm} V</b> 인 <b>{w.label}</b>의 <b>{ASK_LABEL[prob.ask]}</b>은? (V)
            </>
          )}
        </p>
      </div>
      <div className="math-controls">
        <label className="calc-field">
          <span>답</span>
          <input
            type="number"
            value={ans}
            onChange={(e) => setAns(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && check()}
          />
        </label>
        <button type="button" className="primary" onClick={check}>
          채점
        </button>
        <button type="button" onClick={next}>
          다음 문제
        </button>
      </div>
      {verdict === 'ok' && (
        <p className="fb ok">
          ⭕ 정답! ({formula} = {f(correct)})
        </p>
      )}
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
    <div className="math-body wf">
      <p className="math-intro">
        사인파 말고도 반파 정류파·구형파·삼각파가 시험에 나와요. 파형마다 <b className="wf-c-avg">평균값</b>과{' '}
        <GlossaryTerm t="실효값">
          <b className="wf-c-rms">실효값</b>
        </GlossaryTerm>
        이 다르고, 둘의 비율로 <b>파고율</b>·<b>파형률</b>을 정해요.
      </p>

      <div className="wf-defs">
        <div className="wf-def avg">
          <div className="wf-def-name">평균값</div>
          <div className="wf-def-eq mono">(1/T)·∫ v dt</div>
          <p>면적 ÷ 시간. 위아래 대칭이면 반주기만, 반파는 0 구간까지 한 주기 전체로 평균.</p>
        </div>
        <div className="wf-def rms">
          <div className="wf-def-name">실효값 (RMS)</div>
          <div className="wf-def-eq mono">√( (1/T)·∫ v² dt )</div>
          <p>제곱 → 평균 → 루트. 저항에서 평균 전력이 같아지는 직류 값.</p>
        </div>
        <div className="wf-def">
          <div className="wf-def-name">파고율 · 파형률</div>
          <div className="wf-def-eq mono">최대/실효 · 실효/평균</div>
          <p>파형 모양을 숫자 하나로. 파고율이 클수록 뾰족한 파형.</p>
        </div>
      </div>

      <WaveExplorer />

      <div className="wf-memo">
        <div>
          <b>외우는 요령</b>
          <ul>
            <li>
              <b>반파</b> = 원래 파형의 절반 → 평균값 <b className="wf-c-avg">× 1/2</b>, 실효값{' '}
              <b className="wf-c-rms">× 1/√2</b>
            </li>
            <li>
              <b>파고율</b> = 실효값 계수 뒤집기 (Vm/√2 → √2, Vm/2 → 2, Vm/√3 → √3)
            </li>
            <li>
              <b>파형률</b> 사인 1.11 · 반파 사인 1.57 · 구형 1 · 반파 구형 1.414 · 삼각 1.155
            </li>
            <li>삼각파(／＼)와 톱니파(／|)는 모양이 달라도 값이 같아서 한 줄로 묶어요.</li>
          </ul>
        </div>
        <div className="wf-trap">
          <b>시험 함정 — "실효값을 구하는 방법이 아닌 것은?"</b>
          <ul>
            <li className="mono">√((1/T)∫v²dt) — 모든 파형</li>
            <li className="mono">평균값 × 파형률 — 모든 파형</li>
            <li className="mono">Vm/√2, 평균값 × π/(2√2), 평균값 × 1.11 — 사인파만</li>
          </ul>
        </div>
      </div>

      <h4 className="wf-h wf-h-lg">실효값 빨리 구하는 요령 (영상 예제)</h4>
      <div className="wf-tricks">
        <DutyTrick />
        <CompositeExample />
      </div>

      <Practice />
    </div>
  );
}
