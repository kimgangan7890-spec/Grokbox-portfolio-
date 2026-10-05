import { useEffect, useState } from 'react';
import { useClock } from '../lib/useClock';
import { clearPending, peekPending } from '../lib/nav';
import { wavePath } from '../lib/wave';
import { GlossaryTerm } from './GlossaryTerm';
import { RefCircle } from './RefCircle';
import {
  FormsSection,
  LeadLagSection,
  PeriodSection,
  PolarOpsSection,
  RadianSection,
  RmsSection,
} from './SineLessons';
import { WaveFactorsSection } from './WaveFactors';
import { ValueMapSection } from './ValueMap';

/**
 * 수학 복습 모듈 (PRD 3.5). 정현파 기초(호도법·주기·실효값·위상·표시법·극형식 계산)와
 * AC 회로에 특화된 미분/복소수·페이저/역삼각함수를 슬라이더로 직접 만져 보며 이해하는 인터랙티브 학습.
 */
type Sub =
  | 'map'
  | 'radian'
  | 'period'
  | 'rms'
  | 'factors'
  | 'leadlag'
  | 'forms'
  | 'polarops'
  | 'phase'
  | 'complex'
  | 'arctan'
  | 'derivative'
  | 'integral';

const SUBS: { id: Sub; label: string }[] = [
  { id: 'map', label: '🔗 한 값 여러 표현' },
  { id: 'radian', label: '호도법 & 삼각함수' },
  { id: 'period', label: '주기·주파수·각속도' },
  { id: 'rms', label: '최대값 & 실효값' },
  { id: 'factors', label: '파형별 평균·실효값' },
  { id: 'leadlag', label: '위상 앞섬·뒤짐' },
  { id: 'forms', label: '정현파 표시법' },
  { id: 'polarops', label: '극형식 사칙연산' },
  { id: 'phase', label: 'R·L·C 위상 관계' },
  { id: 'complex', label: '복소수 & 페이저' },
  { id: 'arctan', label: '역삼각함수 & 위상각' },
  { id: 'derivative', label: '미분과 AC' },
  { id: 'integral', label: '적분과 AC' },
];

function asSub(v: string | null): Sub | null {
  return SUBS.some((s) => s.id === v) ? (v as Sub) : null;
}

/**
 * 곡선 아래 "채워진 면적" path (적분 시각화용).
 * x=0 부터 x=xFrac·w 까지 곡선을 따라간 뒤 기준선으로 내려 닫는다.
 */
function areaPath(
  w: number,
  h: number,
  amp: number,
  phaseRad: number,
  cycles: number,
  xFrac: number,
  fn: (x: number) => number = Math.sin,
): string {
  const mid = h / 2;
  const n = 240;
  const maxI = Math.max(1, Math.round(n * Math.max(0, Math.min(1, xFrac))));
  let d = `M0,${mid} `;
  for (let i = 0; i <= maxI; i++) {
    const x = (i / n) * w;
    const theta = (i / n) * cycles * 2 * Math.PI + phaseRad;
    const y = mid - amp * fn(theta);
    d += `L${x.toFixed(1)},${y.toFixed(1)} `;
  }
  const xEnd = (maxI / n) * w;
  d += `L${xEnd.toFixed(1)},${mid} Z`;
  return d;
}

function ComplexSection() {
  const [v0, setV0] = useState(6);
  const [phiDeg, setPhiDeg] = useState(30);
  const [running, setRunning] = useState(true);
  const t = useClock(running, 1);

  const phi = (phiDeg * Math.PI) / 180;
  // 애니메이션이 진행시키는 순간 위상각. 총 각 θ = anim + φ.
  // 코사인 규약: v(t) = V₀·cos(ωt+φ) 이고 이 값이 복소평면 벡터의 실수축 투영과 같다.
  const anim = t * 1.6;
  const theta = anim + phi;
  const CYCLES = 2;

  const S = 220; // 복소평면 한 변
  const cx = S / 2;
  const cy = S / 2;
  const scale = (S / 2 - 20) / 10; // v0 최대 10 기준
  // 순간 벡터 끝점
  const ex = cx + Math.cos(theta) * v0 * scale;
  const ey = cy - Math.sin(theta) * v0 * scale;
  // 정지 페이저(위상 φ) 끝점
  const px = cx + Math.cos(phi) * v0 * scale;
  const py = cy - Math.sin(phi) * v0 * scale;

  const gw = 300;
  const gh = 220;
  const amp = (gh / 2 - 14) * (v0 / 10);
  // 시간 그래프의 현재 위치 마커 — 반드시 곡선 위에 위치하도록 같은 θ 사용.
  const frac = ((anim % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); // 0..2π
  const markX = (frac / (2 * Math.PI)) * (gw / CYCLES); // 첫 주기 구간에 매핑
  const markY = gh / 2 - amp * Math.cos(theta);

  return (
    <div className="math-body">
      <p className="math-intro">
        AC 신호 <span className="mono">v(t) = V₀·cos(ωt + φ)</span> 는 크기 V₀ 와 위상 φ 두
        정보를 갖는다. 이를 <GlossaryTerm t="복소수">복소평면</GlossaryTerm>의 벡터{' '}
        <span className="mono">V₀∠φ</span> 하나로 표현하면 계산이 쉬워진다.
      </p>
      <p className="math-note">
        ※ 이 화면은 공학에서 흔한 <b>cos 기준</b>(실수축 투영 = 순시값)이에요. 국내 회로이론 교재는{' '}
        <b>sin 기준</b>(v = Vm·sin(ωt + θ))이라 같은 φ 라도 파형이 90° 밀려 보입니다. 페이저 V₀∠φ 자체와
        위상차는 어느 기준이든 같아요. sin 기준 표기는 "정현파 표시법" 탭에서.
      </p>

      <div className="math-viz">
        <div className="viz-box">
          <div className="viz-cap">시간축 파형 v(t)</div>
          <svg viewBox={`0 0 ${gw} ${gh}`} className="math-svg">
            <line x1="0" y1={gh / 2} x2={gw} y2={gh / 2} className="axis" />
            <path d={wavePath(gw, gh, amp, phi, CYCLES, Math.cos)} className="wave" />
            <circle cx={markX} cy={markY} r="4.5" className="marker" />
          </svg>
        </div>

        <div className="viz-box">
          <div className="viz-cap">복소평면 V₀∠φ (회전 벡터)</div>
          <svg viewBox={`0 0 ${S} ${S}`} className="math-svg">
            <line x1="0" y1={cy} x2={S} y2={cy} className="axis" />
            <line x1={cx} y1="0" x2={cx} y2={S} className="axis" />
            {/* 기준 원: 반지름 = V₀. 회전 벡터 끝은 늘 이 원 위를 돈다 */}
            <RefCircle cx={cx} cy={cy} r={v0 * scale} />
            {/* 정지 페이저 */}
            <line x1={cx} y1={cy} x2={px} y2={py} className="phasor-static" />
            {/* 회전 순간 벡터 */}
            <line x1={cx} y1={cy} x2={ex} y2={ey} className="phasor-anim" />
            {/* 실수축 투영 */}
            <line x1={ex} y1={ey} x2={ex} y2={cy} className="proj" />
            <circle cx={ex} cy={cy} r="4" className="marker" />
            <text x={px + 6} y={py - 4} className="svg-label">
              V₀∠φ
            </text>
          </svg>
        </div>
      </div>

      <div className="math-controls">
        <label>
          V₀ = {v0.toFixed(1)} V
          <input
            type="range"
            min={1}
            max={10}
            step={0.5}
            value={v0}
            onChange={(e) => setV0(Number(e.target.value))}
          />
        </label>
        <label>
          φ = {phiDeg}°
          <input
            type="range"
            min={-180}
            max={180}
            step={5}
            value={phiDeg}
            onChange={(e) => setPhiDeg(Number(e.target.value))}
          />
        </label>
        <button onClick={() => setRunning((v) => !v)}>
          {running ? '⏸ 정지' : '▶ 재생'}
        </button>
      </div>
      <p className="math-note">
        회전 벡터의 <b>실수축 투영</b>(아래로 내린 점)이 곧 왼쪽 파형의 순간값이다.
        이것이 “<GlossaryTerm t="복소수">페이저</GlossaryTerm>가 회전한다”는 말의 의미.
      </p>
    </div>
  );
}

function ArctanSection() {
  const [r, setR] = useState(100);
  const [x, setX] = useState(60);
  const phiDeg = (Math.atan2(x, r) * 180) / Math.PI;
  const z = Math.hypot(r, x);

  // 삼각형을 항상 같은 크기 틀(밑변 ≤ 190px, 높이 ≤ 110px, 빗변 ≤ 120px)에 맞춰 그린다. 가로·세로 같은 배율이라 모양은 실제 비율 그대로.
  const W = 400;
  const H = 300;
  const ox = 150; // 원점 x — 기준 원(반지름 ≤ 120) 전체가 보이도록 왼쪽 여백을 둔다
  const oy = H / 2; // 원점 y — X 가 음수(용량성)면 아래로 그려지므로 가운데에 둔다
  // 기준 원(반지름 |Z|)도 그림 안에 다 들어오도록 반지름 ≤ 120px 로 제한 (위아래 +X/−X 글자와 안 겹치게)
  const k = Math.min(190 / r, 110 / Math.max(Math.abs(x), 1e-9), 120 / z);
  const bx = ox + r * k;
  const ty = oy - x * k;
  const flat = Math.abs(x) < 1e-9;
  const up = x >= 0;

  // |Z| 라벨: 빗변 중점에서 삼각형 바깥쪽(빗변의 법선 방향)으로 띄운다
  const hx = bx - ox;
  const hy = ty - oy;
  const hl = Math.hypot(hx, hy) || 1;
  let nx = hy / hl;
  let ny = -hx / hl;
  // 바깥쪽 = 직각 꼭짓점(bx, oy)에서 멀어지는 방향
  const mx = (ox + bx) / 2;
  const my = (oy + ty) / 2;
  if (nx * (bx - mx) + ny * (oy - my) > 0) {
    nx = -nx;
    ny = -ny;
  }
  const zText = `|Z| = ${z.toFixed(1)}Ω`;
  const zW = zText.length * 6.8;
  let zx = mx + nx * 16;
  let zy = my + ny * 16 + 4;
  let zAnchor: 'start' | 'middle' | 'end' = nx < 0 ? 'end' : 'start';
  if (zAnchor === 'end' && zx - zW < 4) {
    // 빗변이 거의 세로라 바깥쪽(왼쪽)에 자리가 없으면 꼭짓점 바깥에 둔다
    zAnchor = 'start';
    zx = Math.max(4, bx - zW / 2);
    zy = up ? ty - 8 : ty + 16;
  }

  // φ 호: 원점에서 반지름 34, 0° → 빗변 방향
  const ar = Math.min(34, (bx - ox) * 0.6);
  const ang = Math.atan2(-(ty - oy), bx - ox); // 화면 좌표 기준 위쪽 +
  const ax = ox + ar * Math.cos(ang);
  const ay = oy - ar * Math.sin(ang);
  const half = ang / 2;
  let lx = ox + (ar + 8) * Math.cos(half);
  let ly = oy - (ar + 8) * Math.sin(half) + 4;
  let lAnchor: 'start' | 'end' = 'start';
  // 각이 너무 좁거나(글자가 선에 걸림) 삼각형이 너무 홀쭉하면(세로선에 걸림) 원점 왼쪽에 둔다
  if ((ar + 8) * Math.abs(Math.sin(half)) < 10 || lx + 16 > bx) {
    lx = ox - 6;
    ly = up ? oy - 6 : oy + 15;
    lAnchor = 'end';
  }

  return (
    <div className="math-body">
      <p className="math-intro">
        임피던스를 직각삼각형으로 보면 밑변 = R, 높이 = X(=X_L−X_C), 빗변 = |Z|.{' '}
        <GlossaryTerm t="위상각">위상각</GlossaryTerm> φ 는{' '}
        <GlossaryTerm t="arctan">arctan</GlossaryTerm>(X/R) 로 구한다.
      </p>

      <div className="math-viz single">
        <div className="viz-box">
          <div className="viz-cap">
            임피던스 삼각형 — X 가 + 면 위로(유도성), − 면 아래로(용량성) 그려져요
          </div>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="math-svg"
            style={{ display: 'block', maxWidth: 460, margin: '0 auto' }}
          >
            <line x1={ox} y1={oy} x2={W - 8} y2={oy} className="axis" />
            <line x1={ox} y1={10} x2={ox} y2={H - 10} className="axis" />
            {/* 기준 원: 반지름 = |Z|. 빗변 끝이 이 원 위에서 각 φ 만큼 돌아간 위치 */}
            <RefCircle cx={ox} cy={oy} r={z * k} />
            <text x={ox - 6} y={18} textAnchor="end" className="svg-label">
              +X
            </text>
            <text x={ox - 6} y={H - 12} textAnchor="end" className="svg-label">
              −X
            </text>
            {/* 삼각형 */}
            <line x1={ox} y1={oy} x2={bx} y2={oy} className="tri-base" />
            {!flat && <line x1={bx} y1={oy} x2={bx} y2={ty} className="tri-height" />}
            {!flat && <line x1={ox} y1={oy} x2={bx} y2={ty} className="tri-hyp" />}
            {!flat && (
              <>
                <path
                  d={`M${ox + ar},${oy} A${ar},${ar} 0 0 ${up ? 0 : 1} ${ax.toFixed(1)},${ay.toFixed(1)}`}
                  className="arc-hl"
                  fill="none"
                />
                <text x={lx} y={ly} textAnchor={lAnchor} className="svg-label height">
                  φ
                </text>
              </>
            )}
            {/* 밑변 라벨은 삼각형 반대쪽(X+ 면 아래, X− 면 위) */}
            <text x={(ox + bx) / 2} y={up ? oy + 18 : oy - 8} textAnchor="middle" className="svg-label base">
              R = {r}Ω
            </text>
            {!flat && (
              <text x={bx + 8} y={(oy + ty) / 2 + 4} className="svg-label height">
                X = {x}Ω
              </text>
            )}
            {!flat && (
              <text x={zx} y={zy} textAnchor={zAnchor} className="svg-label hyp">
                {zText}
              </text>
            )}
          </svg>
        </div>
      </div>

      <div className="math-controls">
        <label>
          R = {r} Ω
          <input
            type="range"
            min={10}
            max={200}
            step={5}
            value={r}
            onChange={(e) => setR(Number(e.target.value))}
          />
        </label>
        <label>
          X = {x} Ω
          <input
            type="range"
            min={-200}
            max={200}
            step={5}
            value={x}
            onChange={(e) => setX(Number(e.target.value))}
          />
        </label>
      </div>
      <p className="math-note mono">
        φ = arctan({x} / {r}) = {phiDeg.toFixed(2)}°{' '}
        {x > 0 ? '(유도성 · 전압이 앞섬)' : x < 0 ? '(용량성 · 전압이 뒤짐)' : '(순저항 · 공진)'}
      </p>
    </div>
  );
}

function DerivativeSection() {
  const [freq, setFreq] = useState(1);
  const [running, setRunning] = useState(true);
  const t = useClock(running, 1);
  const phase = t * 1.4;

  const gw = 320;
  const gh = 150;
  const amp = gh / 2 - 12;
  // i(t) = sin(ωt), di/dt = ω cos(ωt) → 진폭이 ω(=freq)배
  const cur = wavePath(gw, gh, amp * 0.7, phase, freq, Math.sin);
  const der = wavePath(
    gw,
    gh,
    Math.min(amp, amp * 0.7 * freq),
    phase,
    freq,
    Math.cos,
  );

  return (
    <div className="math-body">
      <p className="math-intro">
        <GlossaryTerm t="인덕터">인덕터</GlossaryTerm>: <span className="mono">v = L·di/dt</span>,{' '}
        <GlossaryTerm t="커패시터">커패시터</GlossaryTerm>:{' '}
        <span className="mono">i = C·dv/dt</span>. 즉 순간 <b>변화율</b>이 소자의 반응을
        결정한다. 주파수를 올리면 변화가 빨라져 <GlossaryTerm t="리액턴스">리액턴스</GlossaryTerm>가
        커진다.
      </p>

      <div className="math-viz single">
        <div className="viz-box">
          <div className="viz-cap">
            전류 <span className="swatch cur" /> i(t) 와 변화율{' '}
            <span className="swatch der" /> di/dt
          </div>
          <svg viewBox={`0 0 ${gw} ${gh}`} className="math-svg">
            <line x1="0" y1={gh / 2} x2={gw} y2={gh / 2} className="axis" />
            <path d={cur} className="wave cur" />
            <path d={der} className="wave der" />
          </svg>
        </div>
      </div>

      <div className="math-controls">
        <label>
          주파수 ω ∝ {freq.toFixed(1)}×
          <input
            type="range"
            min={0.5}
            max={4}
            step={0.5}
            value={freq}
            onChange={(e) => setFreq(Number(e.target.value))}
          />
        </label>
        <button onClick={() => setRunning((v) => !v)}>
          {running ? '⏸ 정지' : '▶ 재생'}
        </button>
      </div>
      <p className="math-note">
        di/dt(초록)는 i(t)(청록)보다 90° 앞서고, 주파수가 오를수록 진폭이 커진다 —
        그래서 인덕터 전압 <span className="mono">v = L·di/dt</span> 이 커지는 것.
      </p>
    </div>
  );
}

function IntegralSection() {
  const [running, setRunning] = useState(true);
  const t = useClock(running, 1);

  const gw = 340;
  const gh = 170;
  const amp = gh / 2 - 14;
  const CYCLES = 2;
  const rate = 1.3;
  // 스윕 진행각 (0..2π·CYCLES 반복)
  const total = 2 * Math.PI * CYCLES;
  const swept = (t * rate) % total;
  const xFrac = swept / total;
  // 누적 적분값 ∫₀^θ sin dθ' = 1 − cos θ (한 주기 지나면 0으로 복귀)
  const accum = 1 - Math.cos(swept);

  return (
    <div className="math-body">
      <p className="math-intro">
        <b>적분 = 누적값</b>. 곡선 아래 넓이를 계속 더해 가는 것. AC에서는 전력을 시간에 대해
        적분하면 <b>에너지</b>, 전류를 적분하면 <b>전하량</b>이 된다.
      </p>

      <div className="math-viz single">
        <div className="viz-box">
          <div className="viz-cap">
            전류 i(t) = sin(ωt) 아래 넓이(=누적 전하)가 쌓이는 모습
          </div>
          <svg viewBox={`0 0 ${gw} ${gh}`} className="math-svg">
            <line x1="0" y1={gh / 2} x2={gw} y2={gh / 2} className="axis" />
            <path
              d={areaPath(gw, gh, amp * 0.8, 0, CYCLES, xFrac)}
              className="area-fill"
            />
            <path d={wavePath(gw, gh, amp * 0.8, 0, CYCLES)} className="wave" />
            <line
              x1={xFrac * gw}
              y1="6"
              x2={xFrac * gw}
              y2={gh - 6}
              className="sweep-line"
            />
          </svg>
        </div>
      </div>

      <div className="math-controls">
        <button onClick={() => setRunning((v) => !v)}>
          {running ? '⏸ 정지' : '▶ 재생'}
        </button>
        <span className="mono" style={{ color: 'var(--text-dim)' }}>
          누적 ∫₀ᶿ sin dθ′ = 1 − cos θ ≈ {accum.toFixed(2)}
        </span>
      </div>
      <p className="math-note">
        위쪽 넓이(양)와 아래쪽 넓이(음)가 <b>서로 상쇄</b>돼서, 한 주기를 다 돌면 누적값이 다시
        0이 된다. → <b>이것이 “AC의 평균 전류는 0”인 이유</b>다. (그래서 크기를 말할 땐 평균 대신
        rms를 쓴다.)
      </p>
    </div>
  );
}

function PhaseSection() {
  const [running, setRunning] = useState(true);
  const [freq, setFreq] = useState(1);
  const t = useClock(running, 1);
  const p = t * 1.4;

  const gw = 240;
  const gh = 120;
  const amp = gh / 2 - 12;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

  // 전류 진폭: 위상이 핵심이지만, 주파수에 따른 크기 변화도 살짝 반영
  // (R: 무관, L: X_L=ωL 이라 f↑→전류↓, C: X_C=1/ωC 이라 f↑→전류↑)
  const base = amp * 0.7;
  const cards = [
    {
      key: 'R',
      title: '저항 R',
      eq: 'i(t) = (Vmax / R)·sin(ωt)',
      note: '전류와 전압이 같은 위상 (0°)',
      shift: 0,
      iAmp: base,
    },
    {
      key: 'L',
      title: '인덕터 L (코일)',
      eq: 'i(t) = (Vmax / ωL)·sin(ωt − 90°)',
      note: '전류가 전압보다 90° 뒤짐 (지연)',
      shift: -Math.PI / 2,
      iAmp: clamp(base / freq, amp * 0.25, amp),
    },
    {
      key: 'C',
      title: '커패시터 C (콘덴서)',
      eq: 'i(t) = ωC·Vmax·sin(ωt + 90°)',
      note: '전류가 전압보다 90° 앞섬 (선행)',
      shift: Math.PI / 2,
      iAmp: clamp(base * freq, amp * 0.25, amp),
    },
  ];

  return (
    <div className="math-body">
      <p className="math-intro">
        교류에서는 소자 종류에 따라 <b>전류와 전압의 위상 관계</b>가 달라져요.{' '}
        <span className="v-legend">■</span> 빨강 = 전압 v(t),{' '}
        <span className="i-legend">■</span> 파랑 = 전류 i(t).
      </p>

      <div className="phase-grid">
        {cards.map((c) => (
          <div className="viz-box" key={c.key}>
            <div className="viz-cap">{c.title}</div>
            <svg viewBox={`0 0 ${gw} ${gh}`} className="math-svg">
              <line x1="0" y1={gh / 2} x2={gw} y2={gh / 2} className="axis" />
              <path d={wavePath(gw, gh, amp, p, freq, Math.sin)} className="wave vwave" />
              <path
                d={wavePath(gw, gh, c.iAmp, p + c.shift, freq, Math.sin)}
                className="wave iwave"
              />
            </svg>
            <div className="mono phase-eq">{c.eq}</div>
            <div className="phase-note">{c.note}</div>
          </div>
        ))}
      </div>

      <div className="math-controls">
        <label>
          주파수 ω ∝ {freq.toFixed(1)}×
          <input
            type="range"
            min={0.5}
            max={3}
            step={0.5}
            value={freq}
            onChange={(e) => setFreq(Number(e.target.value))}
          />
        </label>
        <button onClick={() => setRunning((v) => !v)}>
          {running ? '⏸ 정지' : '▶ 재생'}
        </button>
      </div>
      <p className="math-note">
        주파수를 올리면 <b>L</b>의 전류는 작아지고(X_L = ωL ↑), <b>C</b>의 전류는 커져요(X_C = 1/ωC ↓).
        하지만 <b>위상차(±90°)는 그대로</b>예요. →{' '}
        <GlossaryTerm t="리액턴스">리액턴스</GlossaryTerm> 개념과 연결됩니다.
      </p>
    </div>
  );
}

export function MathReview() {
  const [sub, setSub] = useState<Sub>(() => asSub(peekPending('math')) ?? 'radian');

  // 다른 화면에서 gotoMath(sub)로 들어온 경우: 마운트 때 소비, 이미 열려 있으면 이벤트로 전환
  useEffect(() => {
    clearPending('math');
    function onSub(e: Event) {
      const s = asSub((e as CustomEvent).detail as string);
      if (s) setSub(s);
      clearPending('math');
    }
    window.addEventListener('acm:math-sub', onSub);
    return () => window.removeEventListener('acm:math-sub', onSub);
  }, []);
  return (
    <div className="math-review">
      <div className="math-tabs">
        {SUBS.map((s) => (
          <button
            key={s.id}
            className={sub === s.id ? 'active' : ''}
            onClick={() => setSub(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>
      {sub === 'map' && <ValueMapSection />}
      {sub === 'radian' && <RadianSection />}
      {sub === 'period' && <PeriodSection />}
      {sub === 'rms' && <RmsSection />}
      {sub === 'factors' && <WaveFactorsSection />}
      {sub === 'leadlag' && <LeadLagSection />}
      {sub === 'forms' && <FormsSection />}
      {sub === 'polarops' && <PolarOpsSection />}
      {sub === 'phase' && <PhaseSection />}
      {sub === 'complex' && <ComplexSection />}
      {sub === 'arctan' && <ArctanSection />}
      {sub === 'derivative' && <DerivativeSection />}
      {sub === 'integral' && <IntegralSection />}
    </div>
  );
}
