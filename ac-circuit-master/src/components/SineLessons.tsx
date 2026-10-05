import { useState } from 'react';
import { Complex } from '../lib/complex';
import { approxEqual } from '../lib/formulas';
import { gotoTab } from '../lib/nav';
import { normDeg, piFraction, waveDegPath, wavePath } from '../lib/wave';
import { GlossaryTerm } from './GlossaryTerm';
import { RefCircle } from './RefCircle';

/**
 * 정현파(사인파) 기초 학습 화면 모음 — "수학 기초" 탭의 하위 탭들.
 * 호도법 → 주기·각속도 → 최대값·실효값 → 위상 앞섬·뒤짐 → 표시법 → 극형식 계산 순서.
 * 순시값 식은 국내 회로이론 교재처럼 sin 기준(v = Vm·sin(ωt + θ)).
 */

const rad = (deg: number) => (deg * Math.PI) / 180;

/** 표시용 숫자: 소수 digits 자리까지, 끝의 0 제거 */
function f(x: number, digits = 2): string {
  if (!Number.isFinite(x)) return '—';
  const v = parseFloat(x.toFixed(digits));
  return Object.is(v, -0) ? '0' : String(v);
}

/** 음수면 괄호로 감싸 식 안에서 읽기 쉽게 */
function pn(x: number): string {
  return x < 0 ? `(${f(x)})` : f(x);
}

function polarStr(mag: number, deg: number): string {
  return mag < 1e-9 ? '0' : `${f(mag)} ∠ ${f(deg)}°`;
}

function rectStr(z: Complex): string {
  return `${f(z.re)} ${z.im < 0 ? '−' : '+'} j${f(Math.abs(z.im))}`;
}

/** sin(ωt ± θ) 의 괄호 안 부호 표기 */
function phaseTerm(deg: number): string {
  if (Math.abs(deg) < 1e-9) return 'ωt';
  return `ωt ${deg < 0 ? '−' : '+'} ${f(Math.abs(deg))}°`;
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
        <button
          key={o.id}
          type="button"
          className={value === o.id ? 'active' : ''}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function NumField({
  label,
  value,
  onChange,
  step,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  step?: number;
}) {
  return (
    <label className="calc-field">
      <span>{label}</span>
      <input type="number" value={value} step={step} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

// ─────────────────────────────────────────────────────────────
// 복소평면 그림 (표시법·극형식 계산 공용)
// ─────────────────────────────────────────────────────────────
interface PlaneVec {
  c: Complex;
  cls: 'va' | 'vb' | 'vr';
  label?: string;
  from?: Complex;
  dashed?: boolean;
}

/** svg-label(11px 고정폭) 글자 폭 대략치 — 라벨 자리를 고를 때 쓴다 */
const LABEL_CH = 6.8;
const LABEL_H = 12;

type Seg = [number, number, number, number];
interface Spot {
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  /** 점에서 떨어진 자리 — 고르면 점과 라벨을 가는 지시선으로 잇는다 */
  far?: boolean;
}
interface Box {
  l: number;
  r: number;
  t: number;
  b: number;
}

/** 라벨 폭 대략치: 한글은 글자당 약 11px, 나머지(고정폭 숫자·기호)는 LABEL_CH */
function textW(text: string): number {
  let w = 0;
  for (const ch of text) w += /[가-힣]/.test(ch) ? 11 : LABEL_CH;
  return w;
}

function labelBox(text: string, sp: Spot): Box {
  const w = textW(text);
  const l = sp.anchor === 'start' ? sp.x : sp.anchor === 'middle' ? sp.x - w / 2 : sp.x - w;
  return { l, r: l + w, t: sp.y - LABEL_H + 2, b: sp.y + 2 };
}

function segHitsBox(sg: Seg, bx: Box): boolean {
  const [x1, y1, x2, y2] = sg;
  for (let i = 0; i <= 24; i++) {
    const x = x1 + ((x2 - x1) * i) / 24;
    const y = y1 + ((y2 - y1) * i) / 24;
    if (x > bx.l - 1 && x < bx.r + 1 && y > bx.t - 1 && y < bx.b + 1) return true;
  }
  return false;
}

function boxesHit(a: Box, b: Box): boolean {
  return a.l < b.r + 2 && b.l < a.r + 2 && a.t < b.b + 1 && b.t < a.b + 1;
}

/**
 * 후보 자리 중 "그림 밖으로 안 나가고, 선·다른 라벨과 안 겹치는" 첫 자리를 고른다.
 * 모두 걸리면 벌점이 가장 적은 자리. (후보는 선호 순서대로)
 */
/** 점 pt 에서 라벨 상자의 가장 가까운 점까지 이은 지시선 */
function leaderSeg(pt: [number, number], bx: Box): Seg {
  return [pt[0], pt[1], Math.min(bx.r, Math.max(bx.l, pt[0])), Math.min(bx.b, Math.max(bx.t, pt[1]))];
}

function pickSpot(
  text: string,
  cands: Spot[],
  W: number,
  H: number,
  segs: Seg[],
  axes: Seg[],
  taken: Box[],
  pt?: [number, number],
): Spot {
  let best = cands[0];
  let bestScore = Infinity;
  cands.forEach((sp, i) => {
    const bx = labelBox(text, sp);
    let score = i * 0.01 + (sp.far ? 0.5 : 0);
    // 먼 자리면 지시선도 다른 라벨을 가로지르지 않아야 한다
    if (sp.far && pt) score += taken.filter((t) => segHitsBox(leaderSeg(pt, bx), t)).length * 50;
    if (bx.l < 2 || bx.r > W - 2 || bx.t < 2 || bx.b > H - 2) score += 100;
    score += taken.filter((t) => boxesHit(t, bx)).length * 50;
    score += segs.filter((sg) => segHitsBox(sg, bx)).length * 10;
    score += axes.filter((sg) => segHitsBox(sg, bx)).length * 1;
    if (score < bestScore) {
      bestScore = score;
      best = sp;
    }
  });
  taken.push(labelBox(text, best));
  // 고른 지시선은 이후 라벨이 피해 가도록 선 목록에 넣는다
  if (best.far && pt) segs.push(leaderSeg(pt, labelBox(text, best)));
  return best;
}

/** 점 (x,y) 주위 8방향 후보. 바깥쪽(dirX, dirY) 방향을 먼저 시도 */
function around(x: number, y: number, dirX: number, dirY: number): Spot[] {
  const right = dirX >= 0;
  const up = dirY >= 0;
  const E: Spot = { x: x + 8, y: y + 4, anchor: 'start' };
  const Wst: Spot = { x: x - 8, y: y + 4, anchor: 'end' };
  const NE: Spot = { x: x + 6, y: y - 7, anchor: 'start' };
  const NW: Spot = { x: x - 6, y: y - 7, anchor: 'end' };
  const SE: Spot = { x: x + 6, y: y + 16, anchor: 'start' };
  const SW: Spot = { x: x - 6, y: y + 16, anchor: 'end' };
  const N: Spot = { x, y: y - 9, anchor: 'middle' };
  const S: Spot = { x, y: y + 19, anchor: 'middle' };
  const first = right ? (up ? [NE, E, N, SE] : [SE, E, S, NE]) : up ? [NW, Wst, N, SW] : [SW, Wst, S, NW];
  const rest = [NE, SE, NW, SW, E, Wst, N, S].filter((c) => !first.includes(c));
  // 두 번째 고리: 점 주변이 선으로 꽉 찼을 때(짧은 벡터가 다른 벡터 사이에 낀 경우) 쓰는 먼 자리
  const R2 = 26;
  const far: Spot[] = [
    { x: x - R2, y: y + 4, anchor: 'end', far: true },
    { x: x + R2, y: y + 4, anchor: 'start', far: true },
    { x: x - R2 + 6, y: y + R2, anchor: 'end', far: true },
    { x: x + R2 - 6, y: y + R2, anchor: 'start', far: true },
    { x: x - R2 + 6, y: y - R2 + 4, anchor: 'end', far: true },
    { x: x + R2 - 6, y: y - R2 + 4, anchor: 'start', far: true },
    { x, y: y + R2 + 8, anchor: 'middle', far: true },
    { x, y: y - R2, anchor: 'middle', far: true },
  ];
  return [...first, ...rest, ...far];
}

function ComplexPlane({ vecs, proj, size = 260 }: { vecs: PlaneVec[]; proj?: Complex; size?: number }) {
  const H = size;
  const PADX = 70; // 좌우 여백 — 라벨이 들어갈 자리
  const W = size + PADX * 2;
  const cx = W / 2;
  const cy = H / 2;
  const tips = vecs.map((v) => (v.from ? v.from.add(v.c) : v.c));
  const maxMag = Math.max(1e-9, ...tips.map((z) => z.mag), ...vecs.map((v) => v.c.mag));
  const k = (H / 2 - 26) / maxMag;
  const X = (z: Complex) => cx + z.re * k;
  const Y = (z: Complex) => cy - z.im * k;

  // 겹침 판정용 선분들
  const segs: Seg[] = vecs.map((v, i) => {
    const o = v.from ?? Complex.ZERO;
    return [X(o), Y(o), X(tips[i]), Y(tips[i])];
  });
  const showProj = !!proj && proj.mag > 1e-9;
  if (proj && showProj) {
    segs.push([cx, cy, X(proj), cy], [X(proj), cy, X(proj), Y(proj)]);
  }
  if (!proj) {
    // 기준 직각삼각형(점선)도 라벨이 피하도록
    for (const v of vecs) if (!v.from) segs.push([cx, cy, X(v.c), cy], [X(v.c), cy, X(v.c), Y(v.c)]);
  }
  const axes: Seg[] = [
    [0, cy, W, cy],
    [cx, 0, cx, H],
  ];
  const taken: Box[] = [];
  const pick = (text: string, cands: Spot[], pt?: [number, number]) =>
    pickSpot(text, cands, W, H, segs, axes, taken, pt);

  // 1) a, b (직각좌표 성분) 라벨
  let aSpot: Spot | null = null;
  let bSpot: Spot | null = null;
  const aText = proj ? `a = ${f(proj.re)}` : '';
  const bText = proj ? `b = ${f(proj.im)}` : '';
  if (proj && showProj) {
    const px = X(proj);
    const py = Y(proj);
    const midA = (cx + px) / 2;
    const below = proj.im >= 0; // 삼각형 반대쪽
    aSpot = pick(aText, [
      { x: midA, y: below ? cy + 16 : cy - 7, anchor: 'middle' },
      { x: midA, y: below ? cy - 7 : cy + 16, anchor: 'middle' },
    ]);
    const midB = (cy + py) / 2 + 4;
    const outR = proj.re >= 0;
    bSpot = pick(bText, [
      { x: outR ? px + 7 : px - 7, y: midB, anchor: outR ? 'start' : 'end' },
      { x: outR ? px + 7 : px - 7, y: below ? py - 8 : py + 18, anchor: outR ? 'start' : 'end' },
      { x: outR ? px - 7 : px + 7, y: below ? py - 8 : py + 18, anchor: outR ? 'end' : 'start' },
      { x: px, y: below ? py - 10 : py + 20, anchor: 'middle' },
      { x: outR ? px - 7 : px + 7, y: midB, anchor: outR ? 'end' : 'start' },
    ]);
  }
  // 2) 벡터 끝 라벨
  const vecSpots = vecs.map((v, i) => {
    if (!v.label) return null;
    return pick(v.label, around(X(tips[i]), Y(tips[i]), v.c.re, v.c.im), [X(tips[i]), Y(tips[i])]);
  });
  // 3) 축 이름 — 남는 자리에
  const reSpot = pick('실수축', [
    { x: W - 4, y: cy - 6, anchor: 'end' },
    { x: W - 4, y: cy + 15, anchor: 'end' },
    { x: 4, y: cy - 6, anchor: 'start' },
    { x: 4, y: cy + 15, anchor: 'start' },
  ]);
  const imSpot = pick('허수축 j', [
    { x: cx + 6, y: 14, anchor: 'start' },
    { x: cx - 6, y: 14, anchor: 'end' },
    { x: cx + 6, y: H - 6, anchor: 'start' },
    { x: cx - 6, y: H - 6, anchor: 'end' },
  ]);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="math-svg">
      {/* 기준 원: 원점에서 시작하는 벡터마다 그 크기를 반지름으로 (같은 크기면 한 번만) */}
      {vecs
        .filter((v, i) => !v.from && vecs.findIndex((w) => !w.from && Math.abs(w.c.mag - v.c.mag) < 1e-9) === i)
        .map((v, i) => (
          <RefCircle key={`rc${i}`} cx={cx} cy={cy} r={v.c.mag * k} cls={v.cls} />
        ))}
      {/* 기준 직각삼각형: 원점 벡터마다 가로(cos)·세로(sin) 그림자를 희미한 점선으로 (a·b 표시가 따로 없을 때) */}
      {!proj &&
        vecs
          .filter((v) => !v.from && Math.abs(v.c.im) > 1e-9 && Math.abs(v.c.re) > 1e-9)
          .map((v, i) => (
            <g key={`rt${i}`} className={`vec ${v.cls}`} style={{ strokeWidth: 1.2, strokeDasharray: '3 3', opacity: 0.5 }}>
              <line x1={cx} y1={cy} x2={X(v.c)} y2={cy} />
              <line x1={X(v.c)} y1={cy} x2={X(v.c)} y2={Y(v.c)} />
            </g>
          ))}
      <line x1="0" y1={cy} x2={W} y2={cy} className="axis" />
      <line x1={cx} y1="0" x2={cx} y2={H} className="axis" />
      <text x={reSpot.x} y={reSpot.y} textAnchor={reSpot.anchor} className="svg-label">
        실수축
      </text>
      <text x={imSpot.x} y={imSpot.y} textAnchor={imSpot.anchor} className="svg-label">
        허수축 j
      </text>
      {proj && showProj && (
        <>
          <line x1={cx} y1={cy} x2={X(proj)} y2={cy} className="tri-base" />
          <line x1={X(proj)} y1={cy} x2={X(proj)} y2={Y(proj)} className="tri-height" />
          {aSpot && (
            <text x={aSpot.x} y={aSpot.y} textAnchor={aSpot.anchor} className="svg-label base">
              {aText}
            </text>
          )}
          {bSpot && (
            <text x={bSpot.x} y={bSpot.y} textAnchor={bSpot.anchor} className="svg-label height">
              {bText}
            </text>
          )}
        </>
      )}
      {vecs.map((v, i) => {
        const o = v.from ?? Complex.ZERO;
        const e = o.add(v.c);
        const sp = vecSpots[i];
        return (
          <g key={i}>
            <line
              x1={X(o)}
              y1={Y(o)}
              x2={X(e)}
              y2={Y(e)}
              className={`vec ${v.cls}${v.dashed ? ' dashed' : ''}`}
            />
            <circle cx={X(e)} cy={Y(e)} r="3.5" className={`vec-dot ${v.cls}`} />
            {v.label && sp && sp.far && (() => {
              // 지시선: 점에서 라벨 상자의 가장 가까운 점까지
              const [x1, y1, x2, y2] = leaderSeg([X(e), Y(e)], labelBox(v.label, sp));
              return (
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  className={`vec ${v.cls}`}
                  style={{ strokeWidth: 0.8, opacity: 0.7 }}
                />
              );
            })()}
            {v.label && sp && (
              <text x={sp.x} y={sp.y} textAnchor={sp.anchor} className={`svg-label ${v.cls}`}>
                {v.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

// ─────────────────────────────────────────────────────────────
// 1. 호도법 & 특수각
// ─────────────────────────────────────────────────────────────
const SPECIAL = [
  { deg: 0, sin: '0', cos: '1', tan: '0' },
  { deg: 30, sin: '1/2', cos: '√3/2', tan: '1/√3' },
  { deg: 45, sin: '√2/2', cos: '√2/2', tan: '1' },
  { deg: 60, sin: '√3/2', cos: '1/2', tan: '√3' },
  { deg: 90, sin: '1', cos: '0', tan: '∞' },
];

export function RadianSection() {
  const [deg, setDeg] = useState(60);
  const th = rad(deg);
  const S = 240;
  const cx = S / 2;
  const cy = S / 2;
  const R = 88;
  const ex = cx + R * Math.cos(th);
  const ey = cy - R * Math.sin(th);
  // 360°는 시작점=끝점이라 호가 사라지므로 살짝 덜 그린다
  const arcDeg = Math.min(deg, 359.9);
  const ax = cx + R * Math.cos(rad(arcDeg));
  const ay = cy - R * Math.sin(rad(arcDeg));
  const s = Math.sin(th);
  const c = Math.cos(th);
  const tan = Math.abs(c) < 1e-9 ? '∞' : f(s / c, 3);

  return (
    <div className="math-body">
      <p className="math-intro">
        각도를 재는 방법은 두 가지예요. 익숙한 <b>도(°)</b>와 공학에서 쓰는{' '}
        <b>
          <GlossaryTerm t="라디안">라디안(rad)</GlossaryTerm>
        </b>
        . 라디안은 <b>반지름이 1인 원에서 그 각도만큼의 호(둘레) 길이</b>로 각을 재는 방법이라{' '}
        <b>호도법</b>이라고도 해요. 한 바퀴 둘레가 2π 이므로{' '}
        <span className="mono">360° = 2π rad</span>, <span className="mono">180° = π rad</span>.
      </p>

      <div className="math-viz">
        <div className="viz-box">
          <div className="viz-cap">반지름 1인 원 — 주황 호의 길이가 곧 라디안 값</div>
          <svg viewBox={`0 0 ${S} ${S}`} className="math-svg">
            <line x1="0" y1={cy} x2={S} y2={cy} className="axis" />
            <line x1={cx} y1="0" x2={cx} y2={S} className="axis" />
            <circle cx={cx} cy={cy} r={R} className="unit-circle" />
            {deg > 0 && (
              <path
                d={`M${cx + R},${cy} A${R},${R} 0 ${arcDeg > 180 ? 1 : 0} 0 ${ax.toFixed(1)},${ay.toFixed(1)}`}
                className="arc-hl"
                style={{ strokeWidth: 2, strokeDasharray: '5 4' }}
              />
            )}
            <line x1={cx} y1={cy} x2={ex} y2={cy} className="tri-base" />
            <line x1={ex} y1={cy} x2={ex} y2={ey} className="tri-height" />
            <line x1={cx} y1={cy} x2={ex} y2={ey} className="phasor-anim" />
            <circle cx={ex} cy={ey} r="4" className="marker" />
            <text x={(cx + ex) / 2} y={cy + (s >= 0 ? 15 : -7)} textAnchor="middle" className="svg-label base">
              cos
            </text>
            <text x={ex + (c >= 0 ? 5 : -5)} y={(cy + ey) / 2} textAnchor={c >= 0 ? 'start' : 'end'} className="svg-label height">
              sin
            </text>
          </svg>
        </div>

        <div className="viz-box">
          <div className="viz-cap">자주 쓰는 각 — 각도를 누르면 왼쪽 그림에 표시</div>
          <table className="results special-table">
            <thead>
              <tr>
                <th>도</th>
                <th>라디안</th>
                <th>sin</th>
                <th>cos</th>
                <th>tan</th>
              </tr>
            </thead>
            <tbody>
              {SPECIAL.map((r) => (
                <tr key={r.deg} className={deg === r.deg ? 'active' : ''}>
                  <td>
                    <button type="button" className="ghost cell-btn" onClick={() => setDeg(r.deg)}>
                      {r.deg}°
                    </button>
                  </td>
                  <td className="mono">{piFraction(r.deg)}</td>
                  <td className="mono">{r.sin}</td>
                  <td className="mono">{r.cos}</td>
                  <td className="mono">{r.tan}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="math-note">
            sin 은 0 → 1/2 → √2/2 → √3/2 → 1 로 커지고, cos 은 같은 값이 <b>거꾸로</b> 줄어요.{' '}
            <span className="mono">tan = sin ÷ cos</span> 이라 90°에선 0으로 나눠 ∞.
          </p>
        </div>
      </div>

      <div className="math-controls">
        <label>
          θ = {deg}°
          <input type="range" min={0} max={360} step={5} value={deg} onChange={(e) => setDeg(Number(e.target.value))} />
        </label>
      </div>
      <p className="math-note mono">
        θ = {deg}° = {piFraction(deg)} rad ≈ {f(th, 3)} rad · sin θ = {f(s, 3)} · cos θ = {f(c, 3)} · tan θ ={' '}
        {tan}
      </p>
      <p className="math-note">
        도 → 라디안은 <span className="mono">× π/180</span>, 라디안 → 도는{' '}
        <span className="mono">× 180/π</span>. 계산기·프로그램의 sin·cos·arctan 은 기본이 라디안이라, 결과를
        도로 바꾸는 걸 잊으면 답이 틀려요.
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 2. 주기 · 주파수 · 각속도
// ─────────────────────────────────────────────────────────────
export function PeriodSection() {
  const [freq, setFreq] = useState(60);
  const WINDOW_MS = 50;
  const T = 1000 / freq;
  const w = 2 * Math.PI * freq;

  const gw = 360;
  const waveH = 140;
  const gh = 175;
  const cycles = (freq * WINDOW_MS) / 1000;
  const periodPx = gw / cycles;
  const bracketY = 140;

  return (
    <div className="math-body">
      <p className="math-intro">
        사인파가 <b>한 번 오르내리고 제자리로 오는 데 걸리는 시간</b>이{' '}
        <GlossaryTerm t="주기">주기 T</GlossaryTerm>, <b>1초에 몇 번 반복하는지</b>가 주파수 f 예요. 둘은
        서로 뒤집은 값(<span className="mono">T = 1/f</span>). 파형 한 번 = 원 한 바퀴 = 2π rad 이니까, 1초에 도는
        각도인 <GlossaryTerm t="각속도">각속도 ω</GlossaryTerm>는{' '}
        <span className="mono">ω = 2πf = 2π/T</span> [rad/s].
      </p>

      <div className="math-viz single">
        <div className="viz-box">
          <div className="viz-cap">0 ~ {WINDOW_MS} ms 동안의 파형 (가로축 = 시간)</div>
          <svg viewBox={`0 0 ${gw} ${gh}`} className="math-svg">
            <line x1="0" y1={waveH / 2} x2={gw} y2={waveH / 2} className="axis" />
            <path d={wavePath(gw, waveH, 52, 0, cycles)} className="wave" />
            <line x1="1" y1={bracketY - 6} x2="1" y2={bracketY + 6} className="proj" />
            <line x1={periodPx} y1={bracketY - 6} x2={periodPx} y2={bracketY + 6} className="proj" />
            <line x1="1" y1={bracketY} x2={periodPx} y2={bracketY} className="proj" />
            <text x={Math.min(periodPx + 6, gw - 120)} y={bracketY + 4} className="svg-label">
              T = {f(T)} ms
            </text>
            {[0, 10, 20, 30, 40, 50].map((ms) => (
              <text
                key={ms}
                x={(ms / WINDOW_MS) * gw}
                y={gh - 4}
                textAnchor={ms === 0 ? 'start' : ms === WINDOW_MS ? 'end' : 'middle'}
                className="svg-label"
              >
                {ms}ms
              </text>
            ))}
          </svg>
        </div>
      </div>

      <div className="math-controls">
        <label>
          주파수 f = {freq} Hz
          <input type="range" min={20} max={120} step={5} value={freq} onChange={(e) => setFreq(Number(e.target.value))} />
        </label>
        <button type="button" onClick={() => setFreq(50)}>
          50 Hz
        </button>
        <button type="button" onClick={() => setFreq(60)}>
          60 Hz (한국)
        </button>
      </div>

      <table className="results calc-results">
        <tbody>
          <tr>
            <td>주파수 f</td>
            <td className="mono calc-formula">1초에 반복하는 횟수</td>
            <td className="mono calc-val">{freq} Hz</td>
          </tr>
          <tr>
            <td>주기 T</td>
            <td className="mono calc-formula">1 / f</td>
            <td className="mono calc-val">{f(T)} ms</td>
          </tr>
          <tr>
            <td>각속도 ω</td>
            <td className="mono calc-formula">2πf = 2π / T</td>
            <td className="mono calc-val">{f(w, 1)} rad/s</td>
          </tr>
        </tbody>
      </table>
      <p className="math-note">
        한국 전기는 60 Hz → T ≈ 16.7 ms, <span className="mono">ω = 120π ≈ 377 rad/s</span>. 50 Hz(유럽 등)는{' '}
        <span className="mono">ω = 100π ≈ 314 rad/s</span>. 이 두 숫자는 문제에 자주 나와요.
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 3. 최대값 · 실효값 · 평균값
// ─────────────────────────────────────────────────────────────
export function RmsSection() {
  const [val, setVal] = useState('220');
  const [basis, setBasis] = useState<'rms' | 'peak'>('rms');
  const x = Number(val);
  const ok = val.trim() !== '' && Number.isFinite(x) && x > 0;
  const Vm = ok ? (basis === 'rms' ? x * Math.SQRT2 : x) : NaN;
  const Vrms = Vm / Math.SQRT2;
  const Vavg = (2 * Vm) / Math.PI;

  const gw = 360;
  const gh = 180;
  const mid = gh / 2;
  const amp = 68;
  const yRms = mid - amp / Math.SQRT2;
  const yAvg = mid - (amp * 2) / Math.PI;

  return (
    <div className="math-body">
      <p className="math-intro">
        교류 전압은 계속 변하니까 "크기"를 말하는 방법이 여러 개예요. 가장 중요한 건{' '}
        <b>최대값 Vm</b>(꼭대기 높이)과 <GlossaryTerm t="실효값">실효값 V</GlossaryTerm>(실제 일하는 힘).{' '}
        <span className="mono">Vm = √2 · V</span>, <span className="mono">V = Vm / √2 ≈ 0.707·Vm</span>.
      </p>

      <div className="math-viz single">
        <div className="viz-box">
          <div className="viz-cap">같은 사인파의 세 가지 "크기"</div>
          <svg viewBox={`0 0 ${gw} ${gh}`} className="math-svg">
            <line x1="0" y1={mid} x2={gw} y2={mid} className="axis" />
            <line x1="0" y1={mid - amp} x2={gw} y2={mid - amp} className="level max" />
            <line x1="0" y1={yRms} x2={gw} y2={yRms} className="level rms" />
            <line x1="0" y1={yAvg} x2={gw} y2={yAvg} className="level avg" />
            <path d={wavePath(gw, gh, amp, 0, 2)} className="wave" />
            <text x={gw - 4} y={mid - amp - 5} textAnchor="end" className="svg-label">
              최대값 Vm = {f(Vm, 1)}
            </text>
            <text x={gw - 4} y={yRms - 5} textAnchor="end" className="svg-label lv-rms">
              실효값 V = {f(Vrms, 1)}
            </text>
            {/* 오른쪽 끝은 파형이 축 아래에 있어 비어 있다 — 왼쪽에 두면 상승하는 파형과 겹친다 */}
            <text x={gw - 4} y={yAvg + 14} textAnchor="end" className="svg-label lv-avg">
              평균값 = {f(Vavg, 1)}
            </text>
          </svg>
        </div>
      </div>

      <div className="math-controls">
        <NumField label="주어진 전압 (V)" value={val} onChange={setVal} />
        <label>
          이 값은…
          <SegButtons
            value={basis}
            onChange={setBasis}
            options={[
              { id: 'rms', label: '실효값' },
              { id: 'peak', label: '최대값' },
            ]}
          />
        </label>
        <button type="button" onClick={() => { setVal('220'); setBasis('rms'); }}>
          가정용 220 V
        </button>
      </div>

      {ok && (
        <table className="results calc-results">
          <tbody>
            <tr>
              <td>최대값 Vm</td>
              <td className="mono calc-formula">√2 · V</td>
              <td className="mono calc-val">{f(Vm)} V</td>
            </tr>
            <tr>
              <td>실효값 V</td>
              <td className="mono calc-formula">Vm / √2</td>
              <td className="mono calc-val">{f(Vrms)} V</td>
            </tr>
            <tr>
              <td>평균값 (반주기)</td>
              <td className="mono calc-formula">2·Vm / π</td>
              <td className="mono calc-val">{f(Vavg)} V</td>
            </tr>
            <tr>
              <td>피크-피크</td>
              <td className="mono calc-formula">2 · Vm</td>
              <td className="mono calc-val">{f(2 * Vm)} V</td>
            </tr>
          </tbody>
        </table>
      )}

      <ul className="math-list">
        <li>
          <b>실효값이란?</b> 같은 저항에 연결했을 때 <b>똑같은 열을 내는 직류 전압</b>. 콘센트의 220 V 는
          실효값이라, 실제로는 −311 V ~ +311 V 를 오가지만 전구를 데우는 힘은 직류 220 V 와 같아요.
        </li>
        <li>
          <b>시험 문제 읽는 법:</b> 그냥 "100 V", "V∠θ" 처럼 주어진 크기는 <b>실효값</b>. 순시값 식{' '}
          <span className="mono">v = Vm·sin(ωt + θ)</span> 에서 sin 앞 숫자는 <b>최대값</b>.
        </li>
        <li>평균값은 한 주기 전체로 평균하면 0 이라, 보통 반주기(위쪽 절반)만 평균한 값을 말해요.</li>
      </ul>

      <div className="interp">
        <p>
          ⚠️ <b>이 앱의 기준:</b> 회로 시뮬레이터·문제 연습은 전압을 <b>최대값(peak)</b>으로 입력해요. 실효값으로
          주어진 문제는 <span className="mono">×√2</span> 해서 넣거나, 공식 계산기에서 "실효값"을 고르면 자동으로
          바꿔 줍니다.
        </p>
        <button type="button" className="ghost" onClick={() => gotoTab('calc')}>
          → 공식 계산기로
        </button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 4. 위상 앞섬 · 뒤짐
// ─────────────────────────────────────────────────────────────
function relation(diff: number): string {
  const d = normDeg(diff);
  if (Math.abs(d) < 1e-9) return '같은 위상(동상)';
  if (Math.abs(Math.abs(d) - 180) < 1e-9) return '정반대(역상, 180° 차이)';
  return d > 0 ? `${f(d)}° 앞섬` : `${f(-d)}° 뒤짐`;
}

export function LeadLagSection() {
  const [t1, setT1] = useState(60);
  const [t2, setT2] = useState(-60);

  const gw = 360;
  const gh = 190;
  const waveH = 160;
  const mid = waveH / 2;
  const amp = 62;
  const START = -180;
  const SPAN = 720;
  const xOf = (deg: number) => ((deg - START) / SPAN) * gw;
  /** 위쪽으로 0을 지나는(출발하는) 지점 중 화면 첫 주기 안의 것 */
  const firstRise = (shift: number) => {
    let d = -shift;
    while (d < START) d += 360;
    while (d >= START + 360) d -= 360;
    return d;
  };

  const marks = [
    { shift: 0, cls: 'ref', label: '기준' },
    { shift: t1, cls: 'pos', label: 'v₁' },
    { shift: t2, cls: 'neg', label: 'v₂' },
  ];
  const diff12 = normDeg(t1 - t2);

  return (
    <div className="math-body">
      <p className="math-intro">
        모양과 크기가 같은 사인파라도 <b>출발 시점</b>이 다를 수 있어요. 기준파{' '}
        <span className="mono">Vm·sin ωt</span> 보다 <b>먼저 0을 지나 올라가면 앞섬(+θ)</b>,{' '}
        <b>늦게 올라가면 뒤짐(−θ)</b>. 출발 시점의 차이가{' '}
        <GlossaryTerm t="위상각">위상차</GlossaryTerm>예요.
      </p>

      <div className="math-viz single">
        <div className="viz-box">
          <div className="viz-cap">
            가로축 = ωt (각도) · <span className="lg-ref">┅ 기준파</span> ·{' '}
            <span className="v-legend">■ v₁</span> · <span className="i-legend">■ v₂</span> · 세로 점선 = 0을 지나
            올라가는 출발점
          </div>
          <svg viewBox={`0 0 ${gw} ${gh}`} className="math-svg">
            <line x1="0" y1={mid} x2={gw} y2={mid} className="axis" />
            {[-180, -90, 0, 90, 180, 270, 360, 450, 540].map((d) => (
              <line key={d} x1={xOf(d)} y1={mid - 4} x2={xOf(d)} y2={mid + 4} className="axis" />
            ))}
            <path d={waveDegPath(gw, waveH, amp, 0, START, SPAN)} className="wave ref" />
            <path d={waveDegPath(gw, waveH, amp, t1, START, SPAN)} className="wave vwave" />
            <path d={waveDegPath(gw, waveH, amp, t2, START, SPAN)} className="wave iwave" />
            {marks.map((m) => {
              const x = xOf(firstRise(m.shift));
              return (
                <g key={m.cls}>
                  <line x1={x} y1={8} x2={x} y2={waveH - 4} className={`rise ${m.cls}`} />
                  <circle cx={x} cy={mid} r="3.5" className={`rise-dot ${m.cls}`} />
                </g>
              );
            })}
            {[-180, 0, 180, 360, 540].map((d) => (
              <text
                key={d}
                x={xOf(d)}
                y={gh - 6}
                textAnchor={d === -180 ? 'start' : d === 540 ? 'end' : 'middle'}
                className="svg-label"
              >
                {d}°
              </text>
            ))}
          </svg>
        </div>
      </div>

      <div className="math-controls">
        <label>
          v₁ 의 위상 θ₁ = {t1}°
          <input type="range" min={-180} max={180} step={5} value={t1} onChange={(e) => setT1(Number(e.target.value))} />
        </label>
        <label>
          v₂ 의 위상 θ₂ = {t2}°
          <input type="range" min={-180} max={180} step={5} value={t2} onChange={(e) => setT2(Number(e.target.value))} />
        </label>
      </div>

      <ul className="math-list mono">
        <li>
          v₁ = Vm·sin({phaseTerm(t1)}) → 기준파보다 {relation(t1)}
        </li>
        <li>
          v₂ = Vm·sin({phaseTerm(t2)}) → 기준파보다 {relation(t2)}
        </li>
        <li>
          v₁ 과 v₂ 의 위상차 = {f(Math.abs(diff12))}° → v₁ 이 v₂ 보다 {relation(diff12)}
        </li>
      </ul>
      <p className="math-note">
        헷갈리면 이렇게 기억하세요: 그래프에서 <b>왼쪽에 있는(먼저 올라가는) 파형이 앞선 것</b>. 식에서는 괄호 안이{' '}
        <span className="mono">+θ</span> 면 앞섬, <span className="mono">−θ</span> 면 뒤짐.
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 5. 정현파 표시법 변환기
// ─────────────────────────────────────────────────────────────
export function FormsSection() {
  const [mode, setMode] = useState<'polar' | 'rect'>('polar');
  const [mag, setMag] = useState('100');
  const [basis, setBasis] = useState<'rms' | 'peak'>('rms');
  const [ang, setAng] = useState('30');
  const [aStr, setAStr] = useState('86.6');
  const [bStr, setBStr] = useState('50');

  let V = NaN;
  let th = NaN;
  if (mode === 'polar') {
    const m = Number(mag);
    const a = Number(ang);
    if (mag.trim() !== '' && ang.trim() !== '' && m > 0 && Number.isFinite(a)) {
      V = basis === 'rms' ? m : m / Math.SQRT2;
      th = a;
    }
  } else {
    const a = Number(aStr);
    const b = Number(bStr);
    if (aStr.trim() !== '' && bStr.trim() !== '' && Number.isFinite(a) && Number.isFinite(b) && Math.hypot(a, b) > 0) {
      const z = new Complex(a, b);
      V = z.mag;
      th = z.phaseDeg;
    }
  }
  const ok = Number.isFinite(V) && Number.isFinite(th);
  const phasor = ok ? Complex.polar(V, rad(th)) : null;
  const radFrac = ok ? piFraction(Number(f(th))) : null;

  const rows = phasor
    ? [
        {
          name: '① 순시값',
          form: 'v(t) = √2·V·sin(ωt ± θ)',
          value: `v(t) = ${f(V * Math.SQRT2)}·sin(${phaseTerm(th)})`,
        },
        { name: '② 극형식', form: 'V ∠ θ', value: polarStr(V, th) },
        {
          name: '③ 삼각함수형',
          form: 'V(cosθ + j·sinθ)',
          value: `${f(V)}(cos ${f(th)}° + j·sin ${f(th)}°)`,
        },
        { name: '④ 직각좌표형 (복소수)', form: 'a + jb', value: rectStr(phasor) },
        {
          name: '⑤ 지수형',
          form: 'V·e^(jθ)',
          value: `${f(V)}·e^(j${f(th)}°)${radFrac && radFrac !== '0' ? ` = ${f(V)}·e^(j${radFrac})` : ''}`,
        },
      ]
    : [];

  return (
    <div className="math-body">
      <p className="math-intro">
        사인파 하나를 적는 방법은 다섯 가지지만 <b>담긴 정보는 똑같이 "크기 + 각도"</b>예요. 하나를 넣으면 나머지를
        모두 보여줍니다. ②~⑤의 크기 V 는 <b>실효값</b>이 관례이고, ①의 sin 앞 숫자만 최대값(√2·V)이에요.
      </p>

      <div className="math-controls">
        <label>
          입력 방식
          <SegButtons
            value={mode}
            onChange={setMode}
            options={[
              { id: 'polar', label: '크기 ∠ 각도' },
              { id: 'rect', label: 'a + jb' },
            ]}
          />
        </label>
        {mode === 'polar' ? (
          <>
            <NumField label="크기" value={mag} onChange={setMag} />
            <label>
              크기 기준
              <SegButtons
                value={basis}
                onChange={setBasis}
                options={[
                  { id: 'rms', label: '실효값 V' },
                  { id: 'peak', label: '최대값 Vm' },
                ]}
              />
            </label>
            <NumField label="각도 θ (°)" value={ang} onChange={setAng} step={5} />
          </>
        ) : (
          <>
            <NumField label="실수부 a" value={aStr} onChange={setAStr} />
            <NumField label="허수부 b" value={bStr} onChange={setBStr} />
          </>
        )}
      </div>

      {!ok && <p className="calc-warn">⚠️ 크기는 0보다 큰 숫자로 입력하세요.</p>}

      {phasor && (
        <div className="math-viz">
          <div className="viz-box">
            <div className="viz-cap">복소평면 — 화살표 길이 = 크기, 각도 = θ, 가로·세로 그림자 = a, b</div>
            <ComplexPlane vecs={[{ c: phasor, cls: 'va', label: polarStr(V, th) }]} proj={phasor} />
          </div>
          <div className="viz-box">
            <table className="results forms-table">
              <tbody>
                {rows.map((r) => (
                  <tr key={r.name}>
                    <td>
                      {r.name}
                      <div className="mono calc-formula">{r.form}</div>
                    </td>
                    <td className="mono calc-val">{r.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ul className="math-list">
        <li>
          극형식 → 직각좌표형: <span className="mono">a = V·cosθ</span>, <span className="mono">b = V·sinθ</span>
        </li>
        <li>
          직각좌표형 → 극형식: <span className="mono">V = √(a² + b²)</span>,{' '}
          <span className="mono">θ = arctan(b/a)</span> (a 가 음수면 ±180° 보정)
        </li>
      </ul>
      <p className="math-note">
        참고: 이 화면은 국내 교재처럼 <b>sin 기준</b>(v = Vm·sin(ωt + θ))이에요. "복소수 & 페이저" 탭은 cos
        기준이라 같은 θ 라도 파형이 90° 밀려 보이지만, 페이저(V∠θ) 계산과 위상차는 똑같습니다.
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 6. 극형식 사칙연산 + 연습
// ─────────────────────────────────────────────────────────────
type Op = 'mul' | 'div' | 'add' | 'sub';
const OP_SYMBOL: Record<Op, string> = { mul: '×', div: '÷', add: '+', sub: '−' };

interface OpProblem {
  op: Op;
  am: number;
  aa: number;
  bm: number;
  ba: number;
}

function solveOp({ op, am, aa, bm, ba }: OpProblem): { result: Complex; steps: string[]; answer: string } {
  const A = Complex.polar(am, rad(aa));
  const B = Complex.polar(bm, rad(ba));
  if (op === 'mul' || op === 'div') {
    const m = op === 'mul' ? am * bm : am / bm;
    const raw = op === 'mul' ? aa + ba : aa - ba;
    const angle = normDeg(raw);
    const steps = [
      op === 'mul'
        ? `크기는 곱한다: ${f(am)} × ${f(bm)} = ${f(m)}`
        : `크기는 나눈다: ${f(am)} ÷ ${f(bm)} = ${f(m)}`,
      op === 'mul'
        ? `각도는 더한다: ${f(aa)}° + ${pn(ba)}° = ${f(raw)}°`
        : `각도는 뺀다: ${f(aa)}° − ${pn(ba)}° = ${f(raw)}°`,
    ];
    if (Math.abs(raw - angle) > 1e-9) {
      steps.push(`${f(raw)}° 는 360° 를 더하거나 빼도 같은 방향 → ${f(angle)}°`);
    }
    return { result: Complex.polar(m, rad(angle)), steps, answer: polarStr(m, angle) };
  }
  const sym = OP_SYMBOL[op];
  const R = op === 'add' ? A.add(B) : A.sub(B);
  const steps = [
    '극형식끼리는 크기·각도를 바로 더하거나 뺄 수 없어요 → 직각좌표형(a + jb)으로 바꿉니다.',
    `A = ${polarStr(am, aa)} = ${f(am)}(cos ${f(aa)}° + j·sin ${f(aa)}°) = ${rectStr(A)}`,
    `B = ${polarStr(bm, ba)} = ${f(bm)}(cos ${f(ba)}° + j·sin ${f(ba)}°) = ${rectStr(B)}`,
    `실수부끼리, 허수부끼리: (${f(A.re)} ${sym} ${pn(B.re)}) + j(${f(A.im)} ${sym} ${pn(B.im)}) = ${rectStr(R)}`,
  ];
  if (R.mag < 1e-9) {
    steps.push('결과가 0 이에요 (두 화살표가 정확히 상쇄).');
  } else {
    steps.push(
      `다시 극형식으로: 크기 √(${pn(R.re)}² + ${pn(R.im)}²) = ${f(R.mag)}, 각도 = ${f(R.phaseDeg)}°` +
        (R.re < 0 ? ' (a 가 음수라 arctan 결과에 ±180° 보정)' : ''),
    );
  }
  return { result: R, steps, answer: R.mag < 1e-9 ? '0' : polarStr(R.mag, R.phaseDeg) };
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

const PRACTICE_ANGLES = [-90, -60, -45, -30, 0, 30, 45, 60, 90, 120] as const;

function makeProblem(): OpProblem {
  const op = pick<Op>(['mul', 'div', 'add', 'sub']);
  if (op === 'div') {
    const bm = pick([2, 4, 5]);
    return { op, am: bm * pick([2, 3, 4, 5]), aa: pick(PRACTICE_ANGLES), bm, ba: pick(PRACTICE_ANGLES) };
  }
  if (op === 'mul') {
    return { op, am: pick([2, 3, 4, 5, 10]), aa: pick(PRACTICE_ANGLES), bm: pick([2, 3, 4, 5]), ba: pick(PRACTICE_ANGLES) };
  }
  for (;;) {
    const p: OpProblem = {
      op,
      am: pick([3, 4, 5, 6, 8, 10]),
      aa: pick(PRACTICE_ANGLES),
      bm: pick([3, 4, 5, 6, 8, 10]),
      ba: pick(PRACTICE_ANGLES),
    };
    if (solveOp(p).result.mag > 0.5) return p;
  }
}

function problemText(p: OpProblem): string {
  return `A = ${polarStr(p.am, p.aa)},  B = ${polarStr(p.bm, p.ba)}  일 때  A ${OP_SYMBOL[p.op]} B = ?`;
}

export function PolarOpsSection() {
  const [am, setAm] = useState('10');
  const [aa, setAa] = useState('60');
  const [bm, setBm] = useState('5');
  const [ba, setBa] = useState('30');
  const [op, setOp] = useState<Op>('mul');

  const [prob, setProb] = useState<OpProblem>(() => makeProblem());
  const [ansMag, setAnsMag] = useState('');
  const [ansAng, setAnsAng] = useState('');
  const [verdict, setVerdict] = useState<'ok' | 'no' | null>(null);

  const nums = [am, aa, bm, ba].map(Number);
  const inputOk =
    [am, aa, bm, ba].every((s) => s.trim() !== '') && nums.every(Number.isFinite) && nums[0] > 0 && nums[2] > 0;
  const cur: OpProblem | null = inputOk ? { op, am: nums[0], aa: nums[1], bm: nums[2], ba: nums[3] } : null;
  const sol = cur ? solveOp(cur) : null;

  let vecs: PlaneVec[] = [];
  if (cur && sol) {
    const A = Complex.polar(cur.am, rad(cur.aa));
    const B = Complex.polar(cur.bm, rad(cur.ba));
    vecs = [
      { c: A, cls: 'va', label: 'A' },
      { c: B, cls: 'vb', label: 'B' },
    ];
    if (op === 'add') vecs.push({ c: B, from: A, cls: 'vb', dashed: true });
    if (op === 'sub') vecs.push({ c: B.neg(), from: A, cls: 'vb', dashed: true, label: '−B' });
    vecs.push({ c: sol.result, cls: 'vr', label: `A${OP_SYMBOL[op]}B` });
  }

  function check() {
    if (ansMag.trim() === '' || ansAng.trim() === '') return;
    const r = solveOp(prob).result;
    const magOk = approxEqual(Number(ansMag), r.mag, 2);
    const angOk = r.mag < 1e-9 || Math.abs(normDeg(Number(ansAng) - r.phaseDeg)) <= 1.5;
    setVerdict(magOk && angOk ? 'ok' : 'no');
  }

  function nextProblem() {
    setProb(makeProblem());
    setAnsMag('');
    setAnsAng('');
    setVerdict(null);
  }

  function showInCalculator() {
    setOp(prob.op);
    setAm(String(prob.am));
    setAa(String(prob.aa));
    setBm(String(prob.bm));
    setBa(String(prob.ba));
  }

  return (
    <div className="math-body">
      <p className="math-intro">
        <b>곱셈·나눗셈은 극형식</b>이 편하고(크기는 곱하고/나누고, 각도는 더하고/빼고),{' '}
        <b>덧셈·뺄셈은 직각좌표형(a + jb)</b>으로 바꿔서 실수부끼리·허수부끼리 계산해요. 곱하면 화살표가{' '}
        <b>회전</b>하고, 더하면 화살표를 <b>이어 붙이는</b> 거라서 그래요.
      </p>

      <div className="math-controls">
        <NumField label="A 크기" value={am} onChange={setAm} />
        <NumField label="A 각도 (°)" value={aa} onChange={setAa} step={5} />
        <NumField label="B 크기" value={bm} onChange={setBm} />
        <NumField label="B 각도 (°)" value={ba} onChange={setBa} step={5} />
        <label>
          연산
          <SegButtons
            value={op}
            onChange={setOp}
            options={[
              { id: 'mul', label: 'A × B' },
              { id: 'div', label: 'A ÷ B' },
              { id: 'add', label: 'A + B' },
              { id: 'sub', label: 'A − B' },
            ]}
          />
        </label>
      </div>

      {!cur && <p className="calc-warn">⚠️ 크기는 0보다 큰 숫자, 각도는 숫자로 입력하세요.</p>}

      {cur && sol && (
        <div className="math-viz">
          <div className="viz-box">
            <div className="viz-cap">
              <span className="lg-va">■ A</span> · <span className="lg-vb">■ B</span> · <span className="lg-vr">■ 결과</span>
              {op === 'add' && ' · 점선 = B 를 A 끝에 이어 붙임'}
              {op === 'sub' && ' · 점선 = −B 를 A 끝에 이어 붙임'}
            </div>
            <ComplexPlane vecs={vecs} />
          </div>
          <div className="viz-box">
            <div className="viz-cap">풀이</div>
            <ol className="ops-steps">
              {sol.steps.map((s, i) => (
                <li key={i} className="mono">
                  {s}
                </li>
              ))}
            </ol>
            <p className="final-line mono">
              A {OP_SYMBOL[op]} B = {sol.answer}
              {sol.result.mag > 1e-9 && <span className="calc-formula"> ( = {rectStr(sol.result)} )</span>}
            </p>
          </div>
        </div>
      )}

      <div className="practice-box">
        <h4 className="lesson-h">✏️ 연습 문제</h4>
        <p className="mono">{problemText(prob)}</p>
        <div className="math-controls">
          <NumField label="답 크기" value={ansMag} onChange={setAnsMag} />
          <NumField label="답 각도 (°)" value={ansAng} onChange={setAnsAng} step={5} />
          <button type="button" className="primary" onClick={check}>
            채점
          </button>
          <button type="button" onClick={nextProblem}>
            다음 문제
          </button>
        </div>
        {verdict === 'ok' && <p className="fb ok">⭕ 정답! ({solveOp(prob).answer})</p>}
        {verdict === 'no' && (
          <p className="fb no">
            ❌ 정답은 {solveOp(prob).answer} 이에요.{' '}
            <button type="button" className="ghost" onClick={showInCalculator}>
              위 계산기에 넣어 풀이 보기 ↑
            </button>
          </p>
        )}
        <p className="math-note">크기는 2%, 각도는 ±1.5° 까지 맞으면 정답 처리해요. 각도는 −180° ~ 180° 로 적어도 되고, 360° 를 더해도 돼요.</p>
      </div>
    </div>
  );
}
