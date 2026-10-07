import type { ReactNode } from 'react';
import { worldTerminal, KIND_UNIT } from '../lib/geometry';
import { bodeMagDb, type Figure } from '../lib/figures';
import { formatQty } from '../lib/units';
import type { Circuit, CircuitComponent } from '../types';
import { CircuitSymbol } from './CircuitSymbol';

/** 문제 그림 하나를 그린다. 그림의 값은 문제 숫자와 같다. */
export function ProblemFigure({ figure }: { figure: Figure }) {
  let body: ReactNode;
  switch (figure.type) {
    case 'circuit':
      body = <CircuitDiagram circuit={figure.circuit} labels={figure.labels} />;
      break;
    case 'wave':
      body = <WaveFigure f={figure} />;
      break;
    case 'pwave':
      body = <PwaveFigure f={figure} />;
      break;
    case 'phasor':
      body = <PhasorFigure f={figure} />;
      break;
    case 'bode':
      body = <BodeFigure f={figure} />;
      break;
    case 'xy':
      body = <XyFigure f={figure} />;
      break;
  }
  return (
    <figure className="pfig">
      {body}
      {figure.caption && <figcaption className="pfig-cap">{figure.caption}</figcaption>}
    </figure>
  );
}

// ─────────────────────────── 회로도
function defaultText(c: CircuitComponent): string {
  if (c.kind === 'acsource') return `${formatQty(c.value, 'V')} · ${formatQty(c.frequencyHz ?? 0, 'Hz')}`;
  return `${c.label} ${formatQty(c.value, KIND_UNIT[c.kind])}`;
}

/** .pfig-label(13px 고정폭) 글자 폭 대략치: 한글 약 13px, 나머지 약 7.9px */
function labelWidth(text: string): number {
  let w = 0;
  for (const ch of text) w += /[가-힣]/.test(ch) ? 13 : 7.9;
  return w;
}

export function CircuitDiagram({ circuit, labels = {} }: { circuit: Circuit; labels?: Record<string, string> }) {
  const byId = new Map(circuit.components.map((c) => [c.id, c]));
  const term = (tid: string) => {
    const i = tid.lastIndexOf(':');
    const c = byId.get(tid.slice(0, i));
    return c ? worldTerminal(c, Number(tid.slice(i + 1))) : null;
  };
  const wireCount = new Map<string, number>();
  for (const w of circuit.wires) {
    for (const t of [w.from, w.to]) {
      const id = t.slice(0, t.lastIndexOf(':'));
      wireCount.set(id, (wireCount.get(id) ?? 0) + 1);
    }
  }
  // 소자마다 라벨 글자·위치를 먼저 정해 두고, 그림 범위(viewBox)에 라벨 폭까지 넣는다
  // (전원 라벨 "220 V(실효) · 60 Hz" 처럼 긴 글자가 왼쪽 밖으로 잘리지 않게)
  const items = circuit.components.map((c) => {
    const text = labels[c.id] ?? (c.kind === 'ground' || c.kind === 'junction' ? '' : defaultText(c));
    const vertical = c.rotation === 90 || c.rotation === 270;
    const isSource = c.kind === 'acsource' || c.kind === 'dcsource';
    const tx = vertical ? (isSource ? c.x - 26 : c.x + 26) : c.x;
    const ty = vertical ? c.y + 4 : c.y - 22;
    const anchor: 'start' | 'middle' | 'end' = vertical ? (isSource ? 'end' : 'start') : 'middle';
    const w = labelWidth(text);
    const lx = anchor === 'start' ? tx : anchor === 'middle' ? tx - w / 2 : tx - w;
    return { c, text, tx, ty, anchor, lx, rx: lx + w };
  });
  const xs = circuit.components.map((c) => c.x);
  const ys = circuit.components.map((c) => c.y);
  const labelled = items.filter((it) => it.text);
  const x0 = Math.min(Math.min(...xs) - 110, ...labelled.map((it) => it.lx - 8));
  const x1 = Math.max(Math.max(...xs) + 110, ...labelled.map((it) => it.rx + 8));
  const y0 = Math.min(...ys) - 70;
  const y1 = Math.max(...ys) + 40;

  return (
    <svg viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} className="math-svg pfig-circuit">
      {circuit.wires.map((w) => {
        const a = term(w.from);
        const b = term(w.to);
        if (!a || !b) return null;
        return <line key={w.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="wire" />;
      })}
      {items.map(({ c, text, tx, ty, anchor }) => {
        if (c.kind === 'junction' && (wireCount.get(c.id) ?? 0) < 3) return null;
        return (
          <g key={c.id}>
            <g transform={`translate(${c.x} ${c.y}) rotate(${c.rotation})`}>
              <CircuitSymbol kind={c.kind} />
            </g>
            {text && (
              <text x={tx} y={ty} textAnchor={anchor} className="pfig-label">
                {text}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

// ─────────────────────────── 파형
type WaveF = Extract<Figure, { type: 'wave' }>;

function WaveFigure({ f }: { f: WaveF }) {
  const W = 380;
  const H = 220;
  const L = 44;
  const R = 18; // 오른쪽 여백: 마지막 눈금 숫자(예: 720°)가 밖으로 안 나가게
  const T = 22; // 위 여백: 세로축 단위·가로축 이름을 그림 밖(위)에 두는 자리
  const B = 26;
  const pw = W - L - R;
  const ph = H - T - B;
  const X = (x: number) => L + (x / f.xMax) * pw;
  const Y = (y: number) => T + ph / 2 - (y / f.yMax) * (ph / 2);
  const xs: number[] = [];
  for (let x = 0; x <= f.xMax + 1e-9; x += f.xStep) xs.push(x);
  const ys: number[] = [];
  for (let y = -f.yMax; y <= f.yMax + 1e-9; y += f.yStep) ys.push(y);
  const labelStep = f.xLabelStep ?? f.xStep;
  const isLabel = (x: number) => Math.abs(x / labelStep - Math.round(x / labelStep)) < 1e-6;

  const path = (amp: number, phaseDeg: number, shape: 'sin' | 'abs' | 'dc' = 'sin') => {
    let d = '';
    const N = 360;
    for (let i = 0; i <= N; i++) {
      const x = (i / N) * f.xMax;
      const th = (2 * Math.PI * x) / f.periodX + (phaseDeg * Math.PI) / 180;
      const v = shape === 'dc' ? amp : shape === 'abs' ? amp * Math.abs(Math.sin(th)) : amp * Math.sin(th);
      d += `${i === 0 ? 'M' : 'L'}${X(x).toFixed(1)},${Y(v).toFixed(1)} `;
    }
    return d;
  };

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="math-svg">
      {xs.map((x) => (
        <line key={`gx${x}`} x1={X(x)} y1={T} x2={X(x)} y2={T + ph} className={`pfig-grid${isLabel(x) ? ' major' : ''}`} />
      ))}
      {ys.map((y) => (
        <line key={`gy${y}`} x1={L} y1={Y(y)} x2={L + pw} y2={Y(y)} className={`pfig-grid${y === 0 ? ' zero' : ''}`} />
      ))}
      {xs.filter(isLabel).map((x) => (
        <text key={`lx${x}`} x={X(x)} y={H - 8} textAnchor="middle" className="svg-label">
          {Number(x.toFixed(2))}
          {f.xUnit === 'deg' ? '°' : ''}
        </text>
      ))}
      {ys.map((y) => (
        <text key={`ly${y}`} x={L - 5} y={Y(y) + 4} textAnchor="end" className="svg-label">
          {Number(y.toFixed(2))}
        </text>
      ))}
      {/* 축 이름은 그래프 위 여백에 — 파형·눈금 숫자와 겹치지 않게 */}
      <text x={W - R - 2} y={13} textAnchor="end" className="svg-label pfig-axisname">
        가로축: {f.xUnit === 'ms' ? '시간 t [ms]' : 'ωt [도]'}
      </text>
      {f.yUnit && (
        <text x={4} y={13} className="svg-label">
          세로축 [{f.yUnit}]
        </text>
      )}
      {f.traces.map((t, i) => (
        <path key={i} d={path(t.amp, t.phaseDeg, t.shape)} className={`wave ${t.tone === 'v' ? 'vwave' : 'iwave'}`} />
      ))}
    </svg>
  );
}

// ─────────────────────────── 구간별 파형 (펄스·톱니 조각)
type PwaveF = Extract<Figure, { type: 'pwave' }>;

function PwaveFigure({ f }: { f: PwaveF }) {
  const W = 380;
  const H = 200;
  const L = 40;
  const R = 10;
  const T = 14;
  const B = 26;
  const pw = W - L - R;
  const ph = H - T - B;
  const X = (x: number) => L + (x / f.xMax) * pw;
  const Y = (y: number) => T + ph - (y / f.yMax) * ph;
  const xs: number[] = [];
  for (let x = 0; x <= f.xMax + 1e-9; x += f.xStep) xs.push(x);
  const ys: number[] = [];
  for (let y = 0; y <= f.yMax + 1e-9; y += f.yStep) ys.push(y);
  const pts: [number, number][] = [];
  for (let base = 0; base < f.xMax - 1e-9; base += f.period) {
    for (const s of f.segs) {
      const a = base + s.from;
      const b = Math.min(base + s.to, f.xMax);
      if (a >= f.xMax) break;
      const y0 = s.shape === 'flat' ? s.amp : 0;
      const y1 = s.shape === 'zero' ? 0 : s.amp;
      const yEnd = s.shape === 'ramp' ? y0 + ((y1 - y0) * (b - a)) / (s.to - s.from) : y1;
      pts.push([X(a), Y(y0)], [X(b), Y(yEnd)]);
    }
  }
  const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="math-svg">
      {xs.map((x) => (
        <line key={`gx${x}`} x1={X(x)} y1={T} x2={X(x)} y2={T + ph} className="pfig-grid" />
      ))}
      {ys.map((y) => (
        <line key={`gy${y}`} x1={L} y1={Y(y)} x2={L + pw} y2={Y(y)} className={`pfig-grid${y === 0 ? ' zero' : ''}`} />
      ))}
      {xs.map((x) => (
        <text key={`lx${x}`} x={X(x)} y={H - 8} textAnchor="middle" className="svg-label">
          {Number(x.toFixed(2))}
        </text>
      ))}
      {ys.map((y) => (
        <text key={`ly${y}`} x={L - 5} y={Y(y) + 4} textAnchor="end" className="svg-label">
          {Number(y.toFixed(2))}
        </text>
      ))}
      <text x={W - R - 2} y={T - 2} textAnchor="end" className="svg-label pfig-axisname">
        가로축: 시간 [{f.xUnit}] · 세로축 [{f.yUnit}]
      </text>
      <path d={d} className="wave vwave" />
    </svg>
  );
}

// ─────────────────────────── 페이저
type PhasorF = Extract<Figure, { type: 'phasor' }>;

function PhasorFigure({ f }: { f: PhasorF }) {
  const S = 260;
  const c = S / 2;
  const r = S / 2 - 30;
  const k = r / f.maxMag;
  const rings: number[] = [];
  for (let m = f.ringStep; m <= f.maxMag + 1e-9; m += f.ringStep) rings.push(m);
  const ticks: number[] = [];
  for (let d = 0; d < 360; d += 15) ticks.push(d);
  // 원 눈금 숫자 자리: 기본은 가로축 오른쪽 아래. 오른쪽 아래로 향한 화살표가 있으면 그 숫자들을 가로지르므로
  // 왼쪽으로 향한 화살표가 없을 때 왼쪽 아래(−가로축)로, 그것도 안 되면 오른쪽 위로 옮긴다
  const cosOf = (deg: number) => Math.cos((deg * Math.PI) / 180);
  const sinOf = (deg: number) => Math.sin((deg * Math.PI) / 180);
  const ringPos: 'rb' | 'lb' | 'ra' = !f.vecs.some((v) => cosOf(v.deg) > 1e-9 && sinOf(v.deg) < -1e-9)
    ? 'rb'
    : !f.vecs.some((v) => cosOf(v.deg) < -1e-9)
      ? 'lb'
      : 'ra';
  const pt = (mag: number, deg: number) => ({
    x: c + mag * k * Math.cos((deg * Math.PI) / 180),
    y: c - mag * k * Math.sin((deg * Math.PI) / 180),
  });
  return (
    <svg viewBox={`0 0 ${S} ${S}`} className="math-svg pfig-phasor">
      <defs>
        {(['v', 'i', 'z'] as const).map((t) => (
          <marker key={t} id={`pfig-arrow-${t}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className={`pfig-head ${t}`} />
          </marker>
        ))}
      </defs>
      {rings.map((m) => (
        <circle key={m} cx={c} cy={c} r={m * k} className="pfig-ring" />
      ))}
      <line x1={c - r - 10} y1={c} x2={c + r + 10} y2={c} className="axis" />
      <line x1={c} y1={c - r - 10} x2={c} y2={c + r + 10} className="axis" />
      {ticks.map((d) => {
        const a = pt(f.maxMag, d);
        const b = pt(f.maxMag * (d % 30 === 0 ? 1.07 : 1.04), d);
        return <line key={d} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="pfig-tick" />;
      })}
      {ticks
        .filter((d) => d % 30 === 0)
        .map((d) => {
          const p = pt(f.maxMag * 1.17, d);
          const label = d > 180 ? d - 360 : d;
          return (
            <text key={`t${d}`} x={p.x} y={p.y + 4} textAnchor="middle" className="svg-label pfig-deg">
              {label}°
            </text>
          );
        })}
      {rings.map((m) => (
        <text
          key={`r${m}`}
          x={ringPos === 'lb' ? c - m * k + 2 : c + m * k - 2}
          y={ringPos === 'ra' ? c - 4 : c + 12}
          textAnchor={ringPos === 'lb' ? 'start' : 'end'}
          className="svg-label"
        >
          {m}
        </text>
      ))}
      {f.vecs.map((v, i) => {
        const p = pt(v.mag, v.deg);
        // 글자는 화살표 중간쯤 옆(반시계 쪽 수직 방향)에 둬서 바깥 각도 눈금과 겹치지 않게
        // 양쪽(±90°) 후보 중 다른 화살표에서 더 먼 쪽을 고른다 (화살표끼리 가까우면 글자가 옆 화살표에 걸리므로)
        const mid = pt(v.mag * 0.6, v.deg);
        const cand = [90, -90].map((d) => {
          const a = ((v.deg + d) * Math.PI) / 180;
          return { x: mid.x + 13 * Math.cos(a), y: mid.y - 13 * Math.sin(a) };
        });
        const distTo = (q: { x: number; y: number }) =>
          Math.min(
            Infinity,
            ...f.vecs
              .filter((_, j) => j !== i)
              .map((o) => {
                const e = pt(o.mag, o.deg);
                const dx = e.x - c;
                const dy = e.y - c;
                const t = Math.max(0, Math.min(1, ((q.x - c) * dx + (q.y - c) * dy) / (dx * dx + dy * dy || 1)));
                return Math.hypot(q.x - (c + t * dx), q.y - (c + t * dy));
              }),
          );
        // 원 눈금 숫자가 있는 띠(가로축 바로 아래/위)에 들어가면 장애물로 본다
        const inRingBand = (q: { x: number; y: number }) =>
          (ringPos === 'ra' ? q.y > c - 18 && q.y < c + 2 : q.y > c - 2 && q.y < c + 18) &&
          (ringPos === 'lb' ? q.x < c + 4 : q.x > c - 4);
        const score = (q: { x: number; y: number }) => (inRingBand(q) ? -1 : distTo(q));
        // 기본은 반시계 쪽(+90°). 반대쪽이 확실히(4px 이상) 더 나을 때만 바꾼다
        const lp = score(cand[1]) > score(cand[0]) + 4 ? cand[1] : cand[0];
        return (
          <g key={i}>
            <line x1={c} y1={c} x2={p.x} y2={p.y} className={`pfig-vec ${v.tone}`} markerEnd={`url(#pfig-arrow-${v.tone})`} />
            <text x={lp.x} y={lp.y + 4} textAnchor="middle" className={`pfig-veclabel ${v.tone}`}>
              {v.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// ─────────────────────────── 보드 선도
type BodeF = Extract<Figure, { type: 'bode' }>;

function BodeFigure({ f }: { f: BodeF }) {
  const W = 400;
  const H = 230;
  const L = 40;
  const R = 12;
  const T = 22; // 위 여백: 세로축 단위 자리
  const B = 38; // 아래 여백: 눈금 숫자 줄 + 가로축 이름 줄
  const pw = W - L - R;
  const ph = H - T - B;
  const dbMax = 5;
  const dbMin = -40;
  const lmin = Math.log10(f.fMin);
  const lmax = Math.log10(f.fMax);
  const X = (fr: number) => L + ((Math.log10(fr) - lmin) / (lmax - lmin)) * pw;
  const Y = (db: number) => T + ((dbMax - Math.max(dbMin, Math.min(dbMax, db))) / (dbMax - dbMin)) * ph;
  const grid: { f: number; major: boolean; label: string | null }[] = [];
  for (let d = Math.floor(lmin); d <= Math.ceil(lmax); d++) {
    for (const m of [1, 2, 5]) {
      const fr = m * 10 ** d;
      if (fr < f.fMin * 0.999 || fr > f.fMax * 1.001) continue;
      grid.push({ f: fr, major: m === 1, label: formatQty(fr, '').trim() });
    }
  }
  for (let d = Math.floor(lmin); d <= Math.ceil(lmax); d++) {
    for (const m of [3, 4, 6, 7, 8, 9]) {
      const fr = m * 10 ** d;
      if (fr > f.fMin && fr < f.fMax) grid.push({ f: fr, major: false, label: null });
    }
  }
  let d = '';
  const N = 240;
  const curve: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const fr = 10 ** (lmin + ((lmax - lmin) * i) / N);
    const p: [number, number] = [X(fr), Y(bodeMagDb(f.kind, fr, f.f0, f.q))];
    curve.push(p);
    d += `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)} `;
  }
  // −3 dB 라벨 자리: 곡선이 지나가지 않는 곳 (고역통과는 오른쪽 끝에서 곡선이 −3 dB 선 바로 위라 겹친다)
  const LBL_W = 36;
  const y3 = Y(-3);
  const db3 = (
    [
      { x: L + pw - 2, y: y3 - 4, anchor: 'end' as const },
      { x: L + 2, y: y3 - 4, anchor: 'start' as const },
      { x: L + pw - 2, y: y3 + 13, anchor: 'end' as const },
      { x: L + 2, y: y3 + 13, anchor: 'start' as const },
    ] as const
  ).find((c) => {
    const l = c.anchor === 'end' ? c.x - LBL_W : c.x;
    return !curve.some(([cx, cy]) => cx > l - 2 && cx < l + LBL_W + 2 && cy > c.y - 13 && cy < c.y + 3);
  }) ?? { x: L + pw - 2, y: y3 - 4, anchor: 'end' as const };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="math-svg">
      {grid.map((g) => (
        <line key={g.f} x1={X(g.f)} y1={T} x2={X(g.f)} y2={T + ph} className={`pfig-grid${g.major ? ' major' : ''}`} />
      ))}
      {[0, -10, -20, -30, -40].map((db) => (
        <g key={db}>
          <line x1={L} y1={Y(db)} x2={L + pw} y2={Y(db)} className={`pfig-grid${db === 0 ? ' major' : ''}`} />
          <text x={L - 5} y={Y(db) + 4} textAnchor="end" className="svg-label">
            {db}
          </text>
        </g>
      ))}
      <line x1={L} y1={Y(-3)} x2={L + pw} y2={Y(-3)} className="pfig-3db" />
      <text x={db3.x} y={db3.y} textAnchor={db3.anchor} className="svg-label pfig-3db-label">
        −3 dB
      </text>
      {grid
        .filter((g) => g.label)
        .map((g) => (
          <text key={`l${g.f}`} x={X(g.f)} y={T + ph + 17} textAnchor="middle" className={`svg-label${g.major ? '' : ' pfig-minor'}`}>
            {g.label}
          </text>
        ))}
      <text x={L + pw} y={H - 5} textAnchor="end" className="svg-label">
        f [Hz]
      </text>
      <text x={4} y={13} className="svg-label">
        [dB]
      </text>
      <path d={d} className="wave" />
    </svg>
  );
}

// ─────────────────────────── 일반 그래프
type XyF = Extract<Figure, { type: 'xy' }>;

function XyFigure({ f }: { f: XyF }) {
  const W = 380;
  const H = 230;
  const L = 48;
  const R = 12;
  const T = 24; // 위 여백: 세로축 이름 자리(맨 위 눈금 숫자와 겹치지 않게)
  const B = 38; // 아래 여백: 눈금 숫자 줄 + 가로축 이름 줄
  const pw = W - L - R;
  const ph = H - T - B;
  const X = (x: number) => L + (x / f.xMax) * pw;
  const Y = (y: number) => T + ph - (Math.min(y, f.yMax) / f.yMax) * ph;
  const xs: number[] = [];
  for (let x = 0; x <= f.xMax + 1e-9; x += f.xStep) xs.push(x);
  const ys: number[] = [];
  for (let y = 0; y <= f.yMax + 1e-9; y += f.yStep) ys.push(y);
  let d = '';
  const N = 300;
  let started = false;
  for (let i = 0; i <= N; i++) {
    const x = (i / N) * f.xMax;
    if (f.curve === 'inverse' && (x <= 0 || f.k / x > f.yMax)) continue;
    const y = f.curve === 'line' ? f.k * x : f.k / x;
    if (y > f.yMax + 1e-9) continue;
    d += `${started ? 'L' : 'M'}${X(x).toFixed(1)},${Y(y).toFixed(1)} `;
    started = true;
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="math-svg">
      {xs.map((x) => (
        <line key={`gx${x}`} x1={X(x)} y1={T} x2={X(x)} y2={T + ph} className="pfig-grid" />
      ))}
      {ys.map((y) => (
        <line key={`gy${y}`} x1={L} y1={Y(y)} x2={L + pw} y2={Y(y)} className={`pfig-grid${y === 0 ? ' zero' : ''}`} />
      ))}
      {xs.map((x) => (
        <text key={`lx${x}`} x={X(x)} y={T + ph + 17} textAnchor="middle" className="svg-label">
          {Number(x.toFixed(2))}
        </text>
      ))}
      {ys.map((y) => (
        <text key={`ly${y}`} x={L - 5} y={Y(y) + 4} textAnchor="end" className="svg-label">
          {Number(y.toFixed(2))}
        </text>
      ))}
      <text x={L + pw} y={H - 5} textAnchor="end" className="svg-label">
        {f.xLabel}
      </text>
      <text x={4} y={13} className="svg-label">
        {f.yLabel}
      </text>
      <path d={d} className="wave" />
    </svg>
  );
}
