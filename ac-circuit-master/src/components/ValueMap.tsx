import { useState, type ReactNode } from 'react';
import { STEPS, TOKENS, type Token } from '../lib/conceptMap';
import { gotoMath } from '../lib/nav';
import { useClock } from '../lib/useClock';
import { piFraction } from '../lib/wave';
import './ValueMap.css';

/**
 * "한 값, 여러 표현" (docs/MVP-한-값-여러-표현.md).
 * 교류 값 하나를 회전벡터·시간파형·식 4종·크기 막대로 동시에 보여 주고,
 * 크기·위상·주파수·실수부·허수부(토큰)를 짚으면 모든 표현에서 같은 부분이 함께 강조된다.
 * 기준은 국내 교재와 같은 sin·실효값: v(t) = Vm·sin(ωt + θ), 극형식 크기 = 실효값.
 * sin 기준이라 회전 화살표의 "높이"(허수축 성분)가 곧 순시값 → 화살표 끝을 가로선으로 파형에 잇는다.
 */

const TAU = 2 * Math.PI;
const rad = (deg: number) => (deg * Math.PI) / 180;

function f(x: number, digits = 2): string {
  if (!Number.isFinite(x)) return '—';
  const v = parseFloat(x.toFixed(digits));
  return Object.is(v, -0) ? '0' : String(v);
}

// ── 그림 좌표 ──────────────────────────────────────────────
const W = 660;
const H = 284;
const PX = 135; // 페이저 원점
const CY = 142;
const R = 110; // 최대값 Vm 의 길이(px)
const RR = R / Math.SQRT2; // 실효값 V 의 길이(px)
const X0 = 300; // 파형 시작 x
const X1 = 645; // 파형 끝 x (= 2T)
const CYCLES = 2;
const ux = (u: number) => X0 + (u / CYCLES) * (X1 - X0); // u = 주기 단위 시간(0..2)

export function ValueMapSection() {
  const [valStr, setValStr] = useState('100');
  const [basis, setBasis] = useState<'rms' | 'peak'>('rms');
  const [theta, setTheta] = useState(30);
  const [freq, setFreq] = useState<50 | 60>(60);
  const [running, setRunning] = useState(true);
  const [hover, setHover] = useState<Token | null>(null);
  const [pinned, setPinned] = useState<Token | null>(null);
  const [step, setStep] = useState(-1);
  const clock = useClock(running, 1);

  const x = Number(valStr);
  const ok = valStr.trim() !== '' && Number.isFinite(x) && x > 0;
  const Vm = ok ? (basis === 'rms' ? x * Math.SQRT2 : x) : NaN;
  const V = Vm / Math.SQRT2;
  const Vavg = (2 * Vm) / Math.PI;
  const th = rad(theta);
  const a = V * Math.cos(th);
  const b = V * Math.sin(th);
  const omega = TAU * freq;
  const T = 1 / freq;

  // 강조할 토큰: 단계 보기 중이면 그 단계, 아니면 고정(클릭) > 가리킴(hover)
  const cur = step >= 0 ? STEPS[step] : null;
  const active: Token[] = cur ? cur.tokens : pinned ? [pinned] : hover ? [hover] : [];
  const on = (t: Token) => active.includes(t);
  const focus = cur?.panel ?? null;
  const explainToken: Token | null = cur ? null : (pinned ?? hover);

  // 애니메이션: 실제 60 Hz 는 너무 빨라서 한 바퀴 4초로 느리게 보여 준다
  const u = (clock / 4) % CYCLES; // 0..2 주기
  const phi = TAU * u + th; // 회전 화살표 각도
  const tipX = PX + R * Math.cos(phi);
  const tipY = CY - R * Math.sin(phi);
  const curX = ux(u);

  // 파형 path
  const wave = (shift: number) => {
    let d = '';
    for (let i = 0; i <= 400; i++) {
      const uu = (i / 400) * CYCLES;
      d += `${i === 0 ? 'M' : 'L'}${ux(uu).toFixed(1)},${(CY - R * Math.sin(TAU * uu + shift)).toFixed(1)} `;
    }
    return d;
  };

  // 정지 페이저(실효값) 끝
  const sx = PX + RR * Math.cos(th);
  const sy = CY - RR * Math.sin(th);
  // θ 호
  const arcR = 28;
  const arcEnd = { x: PX + arcR * Math.cos(th), y: CY - arcR * Math.sin(th) };
  // 위상 앞당김 구간: 기준파 sin(ωt) 는 u=1 에서 위로 0 을 지나고, 실제 파형은 u = 1 − θ/360 에서 지난다
  const uShift = 1 - theta / 360;

  const tokClick = (t: Token) => {
    setStep(-1);
    setPinned((p) => (p === t ? null : t));
  };
  // 컴포넌트가 아니라 함수로 그린다: 애니메이션으로 매 프레임 다시 그려도 같은 DOM 이 유지돼 hover·포커스가 끊기지 않게
  const tok = (t: Token, children: ReactNode) => (
    <span
      role="button"
      tabIndex={0}
      className={`vm-tok vm-${t}${on(t) ? ' on' : ''}`}
      onMouseEnter={() => setHover(t)}
      onMouseLeave={() => setHover(null)}
      onFocus={() => setHover(t)}
      onBlur={() => setHover(null)}
      onClick={() => tokClick(t)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          tokClick(t);
        }
      }}
      title={TOKENS[t].name}
    >
      {children}
    </span>
  );
  const el = (t: Token | Token[], extra = '') => {
    const ts = Array.isArray(t) ? t : [t];
    return `vm-el ${ts.map((x) => `vm-${x}`).join(' ')}${ts.some(on) ? ' on' : ''}${extra ? ` ${extra}` : ''}`;
  };

  const thPi = theta === 0 ? '0' : piFraction(Math.abs(theta)); // 지수형 표기용(부호는 따로)
  const stepText = cur ? stepExplain(step, { Vm, V, theta, a, b, omega, freq }) : null;

  return (
    <div className="math-body vm">
      <p className="math-intro">
        교류 값 <b>하나</b>를 여러 방법으로 적은 것들을 한 화면에 모았어요. 아래 식의 <b>색칠된 숫자</b>를 가리키거나
        누르면, 그림에서 같은 부분이 함께 밝아져요. <b>단계 보기</b>로 순시값이 극형식·직각좌표형으로 바뀌는 과정도
        따라가 보세요.
      </p>

      <div className="vm-ctrls">
        <label className="calc-field">
          <span>크기 (V)</span>
          <input type="number" value={valStr} onChange={(e) => setValStr(e.target.value)} />
        </label>
        <div className="vm-ctrl">
          <span>이 값은</span>
          <div className="seg-btns">
            <button type="button" className={basis === 'rms' ? 'active' : ''} onClick={() => setBasis('rms')}>
              실효값
            </button>
            <button type="button" className={basis === 'peak' ? 'active' : ''} onClick={() => setBasis('peak')}>
              최대값
            </button>
          </div>
        </div>
        <label className="vm-ctrl vm-slider">
          <span>위상 θ = {theta}°</span>
          <input type="range" min={-180} max={180} step={5} value={theta} onChange={(e) => setTheta(Number(e.target.value))} />
        </label>
        <div className="vm-ctrl">
          <span>주파수</span>
          <div className="seg-btns">
            {[60, 50].map((hz) => (
              <button key={hz} type="button" className={freq === hz ? 'active' : ''} onClick={() => setFreq(hz as 50 | 60)}>
                {hz} Hz
              </button>
            ))}
          </div>
        </div>
        <button type="button" className="vm-play" onClick={() => setRunning((r) => !r)}>
          {running ? '⏸ 정지' : '▶ 재생'}
        </button>
      </div>
      {!ok && <p className="calc-warn">⚠️ 크기에는 0보다 큰 숫자를 넣어 주세요.</p>}

      {ok && (
        <>
          {/* ① 회전벡터 + 시간파형 (한 그림) */}
          <div className={`vm-panel${focus === 'wave' || focus === 'polar' || focus === 'rect' ? ' focus' : ''}`}>
            <div className="vm-cap">
              <span className="vm-sw" style={{ background: 'var(--text)' }} /> 돌아가는 화살표(길이 Vm)의 <b>높이</b>가
              오른쪽 파형이 돼요 · <span className="vm-sw" style={{ background: TOKENS.mag.color }} /> 정지 화살표 = 극형식
              V∠θ (길이 = 실효값)
            </div>
            <svg viewBox={`0 0 ${W} ${H}`} className={`vm-svg${active.length ? ' has-hl' : ''}`} role="img" aria-label="회전벡터와 시간파형">
              {/* 페이저 쪽 축 */}
              <line x1={PX - R - 12} y1={CY} x2={PX + R + 14} y2={CY} className="vm-axis" />
              <line x1={PX} y1={CY - R - 14} x2={PX} y2={CY + R + 14} className="vm-axis" />
              {/* 기준 원: 바깥 = 최대값, 안쪽 = 실효값 */}
              <circle cx={PX} cy={CY} r={R} className={el('mag', 'vm-ring')} />
              <circle cx={PX} cy={CY} r={RR} className={el('mag', 'vm-ring inner')} />
              {/* 실수부 a, 허수부 b (정지 페이저의 그림자) */}
              <line x1={PX} y1={CY} x2={sx} y2={CY} className={el('re', 'vm-proj')} />
              <line x1={sx} y1={CY} x2={sx} y2={sy} className={el('im', 'vm-proj')} />
              {/* θ 호 */}
              {Math.abs(theta) > 0 && (
                <path
                  d={`M${PX + arcR},${CY} A${arcR},${arcR} 0 0 ${theta > 0 ? 0 : 1} ${arcEnd.x.toFixed(1)},${arcEnd.y.toFixed(1)}`}
                  className={el('phase', 'vm-arc')}
                />
              )}
              {/* 정지 페이저 V∠θ */}
              <line x1={PX} y1={CY} x2={sx} y2={sy} className={el(['mag', 'phase'], 'vm-static')} />
              <circle cx={sx} cy={sy} r={3.5} className={el(['mag', 'phase'], 'vm-static-dot')} />

              {/* 파형 쪽 */}
              <line x1={X0} y1={CY} x2={X1} y2={CY} className="vm-axis" />
              <line x1={X0} y1={CY - R - 14} x2={X0} y2={CY + R + 14} className="vm-axis" />
              {/* 최대값·실효값 수평선 */}
              <line x1={X0} y1={CY - R} x2={X1} y2={CY - R} className={el('mag', 'vm-level')} />
              <line x1={X0} y1={CY - RR} x2={X1} y2={CY - RR} className={el('mag', 'vm-level inner')} />
              {/* 위상: 기준파 sin(ωt) 와 앞당겨진 구간 */}
              <path d={wave(0)} className={el('phase', 'vm-ghost vm-opt')} />
              {Math.abs(theta) > 0 && (
                <rect
                  x={Math.min(ux(uShift), ux(1))}
                  y={CY - R}
                  width={Math.abs(ux(1) - ux(uShift))}
                  height={2 * R}
                  className={el('phase', 'vm-band vm-opt')}
                />
              )}
              {/* 주기 T */}
              <g className={el('freq', 'vm-period vm-opt')}>
                <line x1={ux(0)} y1={16} x2={ux(1)} y2={16} />
                <line x1={ux(0)} y1={11} x2={ux(0)} y2={21} />
                <line x1={ux(1)} y1={11} x2={ux(1)} y2={21} />
              </g>
              <text x={(ux(0) + ux(1)) / 2} y={12} textAnchor="middle" className={el('freq', 'vm-lbl vm-tlabel vm-opt')}>
                T = 1/f = {f(T * 1000, 1)} ms
              </text>
              {/* 실제 파형 */}
              <path d={wave(th)} className={el('freq', 'vm-wave')} />
              {/* t = 0 순시값 = √2·b */}
              <circle cx={X0} cy={CY - R * Math.sin(th)} r={4.5} className={el('im', 'vm-v0 vm-opt')} />

              {/* 회전 화살표 + 파형으로 잇는 가로선 */}
              <line x1={curX} y1={CY - R - 8} x2={curX} y2={CY + R + 8} className="vm-cursor" />
              <line x1={tipX} y1={tipY} x2={curX} y2={tipY} className="vm-link" />
              <line x1={PX} y1={CY} x2={tipX} y2={tipY} className={el('mag', 'vm-rot')} />
              <circle cx={tipX} cy={tipY} r={4} className="vm-rot-dot" />
              <circle cx={curX} cy={tipY} r={4} className="vm-rot-dot" />

              {/* 축 이름·눈금은 맨 위에 + 배경색 테두리: 움직이는 가로선이 지나가도 글자가 읽히게 */}
              <g className="vm-labels">
                {/* 바깥 원 밖(원과 파형 눈금 사이 빈 칸)에 둔다 */}
                <text x={PX + R + 6} y={CY - 5} className="vm-lbl">
                  실수
                </text>
                <text x={PX + 5} y={CY - R - 4} className="vm-lbl">
                  허수 j
                </text>
                <text x={X0 - 6} y={CY - R + 4} textAnchor="end" className="vm-lbl">
                  Vm
                </text>
                <text x={X0 - 6} y={CY + 4} textAnchor="end" className="vm-lbl">
                  0
                </text>
                <text x={X0 - 6} y={CY + R + 4} textAnchor="end" className="vm-lbl">
                  −Vm
                </text>
                {[0, 1, 2].map((k) => (
                  <text key={k} x={ux(k)} y={H - 6} textAnchor="middle" className="vm-lbl">
                    {k === 0 ? '0' : k === 1 ? 'T' : '2T'}
                  </text>
                ))}
              </g>
            </svg>
          </div>

          <div className="vm-grid">
            {/* ② 식 4종 */}
            <div className={`vm-panel${focus === 'polar' || focus === 'rect' || focus === 'exp' || focus === 'wave' ? ' focus' : ''}`}>
              <div className="vm-cap">같은 값, 네 가지 식</div>
              <dl className="vm-forms">
                <div className={focus === 'wave' ? 'cur' : ''}>
                  <dt>순시값</dt>
                  <dd className="mono">
                    v(t) = {tok('mag', f(Vm))}·sin({tok('freq', f(omega, 0))}t {tok('phase', `${theta < 0 ? '−' : '+'} ${Math.abs(theta)}°`)})
                  </dd>
                </div>
                <div className={focus === 'polar' ? 'cur' : ''}>
                  <dt>극형식</dt>
                  <dd className="mono">
                    {tok('mag', f(V))} ∠ {tok('phase', `${theta < 0 ? '−' : ''}${Math.abs(theta)}°`)}
                  </dd>
                </div>
                <div className={focus === 'rect' ? 'cur' : ''}>
                  <dt>직각좌표형</dt>
                  <dd className="mono">
                    {tok('re', f(a))} {b < 0 ? '−' : '+'} j{tok('im', f(Math.abs(b)))}
                  </dd>
                </div>
                <div className={focus === 'exp' ? 'cur' : ''}>
                  <dt>지수형</dt>
                  <dd className="mono">
                    {tok('mag', f(V))}·e^({tok('phase', `${theta < 0 ? '−' : ''}j${thPi ?? f(Math.abs(th), 3)}`)})
                  </dd>
                </div>
              </dl>
              <p className="vm-note">순시값의 sin 앞 숫자만 최대값, 나머지 셋의 크기는 실효값이에요.</p>
            </div>

            {/* ③ 크기 막대 */}
            <div className={`vm-panel${focus === 'bars' ? ' focus' : ''}`}>
              <div className="vm-cap">크기 세 가지</div>
              {[
                { name: '최대값 Vm', v: Vm, formula: '꼭대기 높이' },
                { name: '실효값 V', v: V, formula: 'Vm / √2' },
                { name: '평균값', v: Vavg, formula: '2Vm / π' },
              ].map((row) => (
                <div key={row.name} className={`vm-bar${on('mag') ? ' on' : ''}`}>
                  <div className="vm-bar-head">
                    <span>{row.name}</span>
                    <span className="mono">
                      {f(row.v)} V <small>{row.formula}</small>
                    </span>
                  </div>
                  <div className="vm-bar-track">
                    <div className="vm-bar-fill" style={{ width: `${(row.v / Vm) * 100}%` }} />
                  </div>
                </div>
              ))}
              <p className="vm-note">
                실효값은 그림의 <b>안쪽 원</b>, 최대값은 <b>바깥 원</b>이에요.
              </p>
            </div>
          </div>

          {/* ④ 설명 + 더 배우기 */}
          <div className="vm-explain" aria-live="polite">
            {cur && stepText && (
              <>
                <div className="vm-explain-h">
                  단계 {step + 1}/{STEPS.length} · {cur.title}
                </div>
                <p>{stepText}</p>
              </>
            )}
            {!cur && explainToken && (
              <>
                <div className="vm-explain-h">
                  <span className="vm-sw" style={{ background: TOKENS[explainToken].color }} /> {TOKENS[explainToken].name}
                </div>
                <p>{TOKENS[explainToken].what}</p>
                <p className="mono">{tokenNumbers(explainToken, { Vm, V, theta, a, b, omega, freq })}</p>
                <div className="vm-learn">
                  더 배우기:
                  {TOKENS[explainToken].learn.map((l) => (
                    <button key={l.sub} type="button" className="ghost" onClick={() => gotoMath(l.sub)}>
                      → {l.label}
                    </button>
                  ))}
                </div>
              </>
            )}
            {!cur && !explainToken && (
              <p className="vm-hint">
                식의 색칠된 숫자를 가리키거나 눌러 보세요. 누르면 고정되고, 한 번 더 누르면 풀려요.
              </p>
            )}
          </div>

          <div className="vm-steps">
            <button type="button" onClick={() => setStep((s) => (s <= 0 ? -1 : s - 1))} disabled={step < 0}>
              ◀ 이전
            </button>
            <div className="vm-dots" aria-label="변환 단계">
              {STEPS.map((s, i) => (
                <button
                  key={s.title}
                  type="button"
                  className={i === step ? 'on' : ''}
                  title={s.title}
                  aria-label={`단계 ${i + 1}: ${s.title}`}
                  onClick={() => {
                    setPinned(null);
                    setStep(i);
                  }}
                />
              ))}
            </div>
            <button
              type="button"
              className="primary"
              onClick={() => {
                setPinned(null);
                setStep((s) => (s >= STEPS.length - 1 ? -1 : s + 1));
              }}
            >
              {step < 0 ? '단계 보기 ▶' : step >= STEPS.length - 1 ? '처음으로' : '다음 ▶'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

interface Nums {
  Vm: number;
  V: number;
  theta: number;
  a: number;
  b: number;
  omega: number;
  freq: number;
}

function tokenNumbers(t: Token, n: Nums): string {
  switch (t) {
    case 'mag':
      return `최대값 Vm = ${f(n.Vm)} V, 실효값 V = Vm/√2 = ${f(n.V)} V`;
    case 'phase':
      return `θ = ${n.theta}° = ${piFraction(n.theta) ?? f(rad(n.theta), 3)} rad`;
    case 'freq':
      return `f = ${n.freq} Hz → ω = 2πf ≈ ${f(n.omega, 1)} rad/s, T = 1/f ≈ ${f(1000 / n.freq, 1)} ms`;
    case 're':
      return `a = V·cosθ = ${f(n.V)} × cos${n.theta}° = ${f(n.a)}`;
    case 'im':
      return `b = V·sinθ = ${f(n.V)} × sin${n.theta}° = ${f(n.b)} → t = 0 순시값 = √2·b = ${f(Math.SQRT2 * n.b)} V`;
  }
}

function stepExplain(i: number, n: Nums): string {
  switch (i) {
    case 0:
      return `v(t) = ${f(n.Vm)}·sin(${f(n.omega, 0)}t ${n.theta < 0 ? '−' : '+'} ${Math.abs(n.theta)}°). 길이 ${f(n.Vm)}(최대값)인 화살표가 1초에 ${n.freq}바퀴 돌고, 그 높이가 오른쪽 파형이에요. θ 는 t = 0 에서 화살표가 기울어진 각도.`;
    case 1:
      return `실효값 V = Vm/√2 = ${f(n.Vm)}/√2 = ${f(n.V)} V. 그림에서 바깥 원(최대값) → 안쪽 원(실효값). 시험·전기제품의 "몇 V" 는 이 값이에요.`;
    case 2:
      return `극형식 ${f(n.V)} ∠ ${n.theta}°. 시간(ωt)은 빼고 t = 0 의 화살표만 남겨요. 길이 = 실효값, 각도 = θ. 그림의 주황 정지 화살표가 바로 이것.`;
    case 3:
      return `화살표를 가로·세로 그림자로 나눠요: a = V·cosθ = ${f(n.a)}, b = V·sinθ = ${f(n.b)} → ${f(n.a)} ${n.b < 0 ? '−' : '+'} j${f(Math.abs(n.b))}. 더하기·빼기는 이 꼴로 해요.`;
    case 4:
      return `지수형 ${f(n.V)}·e^(jθ). 오일러 공식 e^(jθ) = cosθ + j·sinθ 라서 극형식·직각좌표형과 같은 값이에요. 곱하기·나누기가 쉬워요.`;
    default:
      return '';
  }
}
