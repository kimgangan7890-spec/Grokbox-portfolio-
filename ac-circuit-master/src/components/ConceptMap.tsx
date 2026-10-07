import { useMemo, useRef, useState } from 'react';
import { CHAPTERS } from '../lib/chapters';
import type { ComponentKind } from '../types';
import {
  GRAPH,
  MATH_NETS,
  ancestors,
  descendants,
  nodeById,
  type GraphNode,
  type PartId,
  validateGraph,
} from '../lib/conceptGraph';
import { gotoChapter, gotoMath } from '../lib/nav';
import { PARTS, partById } from '../lib/parts';
import { loadNotes } from '../lib/wrongNotes';
import { CircuitSymbol } from './CircuitSymbol';
import { PartArt } from './PartArt';

/**
 * 개념 지도 (docs/MVP-개념-지도.md).
 * 목차의 장을 회로도 블록으로, 선행 관계를 배선으로 그린다. 수학 기초는 아래 "넷 라벨"로 이름 연결.
 * 블록을 누르면 먼저 알아야 할 것(보라)·다음에 배울 것(청록)이 전류가 흐르듯 빛난다.
 * 아래 부품 도감은 R·L·C·전원의 회로 기호와 실물 생김새를 나란히 보여 준다.
 */

// ── 배치 상수 (SVG 좌표) ──
const X0 = 80;
const DX = 152;
const Y0 = 70;
const DY = 120;
const W = 128;
const H = 52;
const H_KEY = 92;
const RAIL_Y = 420;
const VIEW_W = X0 * 2 + DX * 6;
const VIEW_H = 462;

type Pt = [number, number];
type Sel = { kind: 'node' | 'math' | 'part'; id: string } | null;

const nodeH = (n: GraphNode) => (n.key ? H_KEY : H);
const cx = (n: GraphNode) => X0 + n.col * DX;
const cy = (row: number) => Y0 + row * DY;

function chapterOf(id: string) {
  return CHAPTERS.find((c) => c.id === id);
}
function chapterNo(id: string): string {
  const c = chapterOf(id);
  return c ? (c.label ?? String(c.no)) : '';
}

/** 선행 장 → 장 배선의 꺾은선 */
function route(src: GraphNode, dst: GraphNode): Pt[] {
  const sx = cx(src);
  const sy = cy(src.row);
  const tx = cx(dst);
  const ty = cy(dst.row);
  if (src.col === dst.col) return [[sx, sy + nodeH(src) / 2], [tx, ty - nodeH(dst) / 2]];
  const out = sx + W / 2;
  const inn = tx - W / 2;
  const mx = inn - (DX - W) / 2;
  const via = dst.via?.[src.id];
  if (via !== undefined) {
    const sx2 = out + (DX - W) / 2;
    const vy = cy(via);
    return [[out, sy], [sx2, sy], [sx2, vy], [mx, vy], [mx, ty], [inn, ty]];
  }
  if (sy === ty) return [[out, sy], [inn, ty]];
  return [[out, sy], [mx, sy], [mx, ty], [inn, ty]];
}

interface Edge {
  from: string;
  to: string;
  pts: Pt[];
}

const EDGES: Edge[] = GRAPH.flatMap((n) =>
  n.prereq.map((p) => ({ from: p, to: n.id, pts: route(nodeById(p)!, n) })),
);

/** 배선이 세 방향 이상으로 갈라지는 점 = 회로도의 접점(●) */
function junctions(edges: Edge[]): Pt[] {
  const segs: [Pt, Pt][] = [];
  for (const e of edges) for (let i = 1; i < e.pts.length; i++) segs.push([e.pts[i - 1], e.pts[i]]);
  const key = (p: Pt) => `${p[0]},${p[1]}`;
  const dir = (a: Pt, b: Pt) => `${Math.sign(b[0] - a[0])},${Math.sign(b[1] - a[1])}`;
  const seen = new Set<string>();
  const out: Pt[] = [];
  for (const e of edges)
    for (const p of e.pts) {
      if (seen.has(key(p))) continue;
      seen.add(key(p));
      const dirs = new Set<string>();
      for (const [a, b] of segs) {
        if (a[0] === p[0] && a[1] === p[1]) dirs.add(dir(a, b));
        else if (b[0] === p[0] && b[1] === p[1]) dirs.add(dir(b, a));
        else {
          const onX = a[0] === b[0] && a[0] === p[0] && (p[1] - a[1]) * (p[1] - b[1]) < 0;
          const onY = a[1] === b[1] && a[1] === p[1] && (p[0] - a[0]) * (p[0] - b[0]) < 0;
          if (onX || onY) {
            dirs.add(dir(p, a));
            dirs.add(dir(p, b));
          }
        }
      }
      if (dirs.size >= 3) out.push(p);
    }
  return out;
}

const JUNCTIONS = junctions(EDGES);

if (import.meta.env.DEV) {
  const errs = validateGraph(CHAPTERS.map((c) => c.id));
  if (errs.length) console.error('[개념 지도] 데이터 오류', errs);
}
const PART_SYMBOL: Record<PartId, ComponentKind> = { R: 'resistor', L: 'inductor', C: 'capacitor', AC: 'acsource', DC: 'dcsource' };

/** 넷 라벨 위치 (아래 레일 위에 고르게) */
const NET_X = (i: number) => X0 + 20 + i * ((VIEW_W - 2 * X0 - 40) / (MATH_NETS.length - 1));

function weakCounts(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const n of loadNotes()) if (!n.resolved) out[n.chapterId] = (out[n.chapterId] ?? 0) + 1;
  return out;
}

export function ConceptMap() {
  const [sel, setSel] = useState<Sel>(null);
  const weak = useMemo(weakCounts, []);
  const mapRef = useRef<HTMLDivElement>(null);
  const partsRef = useRef<HTMLDivElement>(null);

  const selNode = sel?.kind === 'node' ? sel.id : null;
  const anc = useMemo(() => (selNode ? ancestors(selNode) : new Set<string>()), [selNode]);
  const desc = useMemo(() => (selNode ? descendants(selNode) : new Set<string>()), [selNode]);

  const toggle = (s: NonNullable<Sel>) =>
    setSel((cur) => (cur && cur.kind === s.kind && cur.id === s.id ? null : s));

  function nodeState(n: GraphNode): string {
    if (!sel) return '';
    if (sel.kind === 'node') {
      if (n.id === sel.id) return 'is-sel';
      if (anc.has(n.id)) return 'is-up';
      if (desc.has(n.id)) return 'is-down';
      return 'is-dim';
    }
    if (sel.kind === 'math') return n.math.includes(sel.id) ? 'is-hit' : 'is-dim';
    return n.parts.includes(sel.id as PartId) ? 'is-hit' : 'is-dim';
  }

  function edgeState(e: Edge): string {
    if (!sel) return '';
    if (sel.kind !== 'node') return 'is-dim';
    const target = (id: string) => id === sel.id || anc.has(id);
    if (anc.has(e.from) && target(e.to)) return 'is-up';
    if ((e.from === sel.id || desc.has(e.from)) && desc.has(e.to)) return 'is-down';
    return 'is-dim';
  }

  function openSection(no: string) {
    const el = document.getElementById(`basic-${no}`) as HTMLDetailsElement | null;
    if (!el) return;
    el.open = true;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function showPart(id: PartId) {
    setSel({ kind: 'part', id });
    partsRef.current?.querySelector(`#part-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  return (
    <section className="cmap" aria-label="개념 지도">
      <div className="cmap-head">
        <h2>🗺 개념 지도 — 회로도로 보는 목차</h2>
        <p>
          배선은 <b>먼저 알아야 할 순서</b>예요(왼쪽 → 오른쪽). 블록을 누르면 앞에 필요한 것이 <span className="c-up">보라</span>,
          뒤에 이어지는 것이 <span className="c-down">청록</span>으로 흘러요. <b>★ 핵심 개념</b>은 회로 기호와 함께 크게 보여요.
        </p>
      </div>

      <div className="cmap-scroll" ref={mapRef}>
        <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="cmap-svg" role="group" aria-label="목차 연결 회로도">
          <defs>
            <pattern id="cmap-grid" width={20} height={20} patternUnits="userSpaceOnUse">
              <circle cx={10} cy={10} r={0.9} className="cmap-grid-dot" />
            </pattern>
            <marker id="cmap-arrow" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
              <path d="M0 0 L8 4 L0 8 z" className="cmap-arrow" />
            </marker>
          </defs>
          <rect x={0} y={0} width={VIEW_W} height={VIEW_H} fill="url(#cmap-grid)" />

          {/* 배선 */}
          {EDGES.map((e) => {
            const st = edgeState(e);
            const d = e.pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ');
            return (
              <g key={`${e.from}-${e.to}`} className={`cmap-wire ${st}`}>
                <path d={d} className="cmap-wire-base" markerEnd="url(#cmap-arrow)" />
                {(st === 'is-up' || st === 'is-down') && <path d={d} className="cmap-wire-flow" />}
              </g>
            );
          })}
          {JUNCTIONS.map(([x, y]) => (
            <circle key={`${x},${y}`} cx={x} cy={y} r={3.6} className={`cmap-junction ${sel ? 'is-dim' : ''}`} />
          ))}

          {/* 수학 기초 선택 시: 블록 ↔ 넷 라벨 에어와이어(점선) */}
          {sel &&
            GRAPH.flatMap((n) =>
              n.math
                .filter((m) => (sel.kind === 'math' ? m === sel.id : sel.kind === 'node' && n.id === sel.id))
                .map((m) => {
                  const i = MATH_NETS.findIndex((x) => x.id === m);
                  return (
                    <line
                      key={`${n.id}-${m}`}
                      x1={cx(n)}
                      y1={cy(n.row) + nodeH(n) / 2}
                      x2={NET_X(i)}
                      y2={RAIL_Y - 12}
                      className="cmap-airwire"
                    />
                  );
                }),
            )}

          {/* 블록 */}
          {GRAPH.map((n) => {
            const h = nodeH(n);
            const x = cx(n) - W / 2;
            const y = cy(n.row) - h / 2;
            const w = weak[n.id] ?? 0;
            return (
              <g
                key={n.id}
                className={`cmap-node ${n.key ? 'is-key' : ''} ${w ? 'is-weak' : ''} ${nodeState(n)}`}
                role="button"
                tabIndex={0}
                aria-label={`${chapterNo(n.id)} ${n.short}${n.key ? ' (핵심 개념)' : ''}`}
                onClick={() => toggle({ kind: 'node', id: n.id })}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    toggle({ kind: 'node', id: n.id });
                  }
                }}
              >
                <rect x={x} y={y} width={W} height={h} rx={6} className="cmap-box" />
                {/* 핀: 블록 좌우의 짧은 단자 */}
                <line x1={x - 5} y1={y + h / 2} x2={x} y2={y + h / 2} className="cmap-pin" />
                <line x1={x + W} y1={y + h / 2} x2={x + W + 5} y2={y + h / 2} className="cmap-pin" />
                <text x={x + 6} y={y + 14} className="cmap-no">
                  {chapterNo(n.id)}
                </text>
                {n.key && (
                  <text x={x + W - 6} y={y + 14} className="cmap-star">
                    ★ 핵심
                  </text>
                )}
                <text x={cx(n)} y={y + (n.key ? 32 : 31)} className="cmap-title">
                  {n.short}
                </text>
                {n.key && (
                  <g transform={`translate(${cx(n)} ${y + 56})`} className="cmap-symbols">
                    {n.parts.map((p, i) => {
                      const off = (i - (n.parts.length - 1) / 2) * 36;
                      return (
                        <g key={p} transform={`translate(${off} 0) scale(0.44)`}>
                          <CircuitSymbol kind={PART_SYMBOL[p]} />
                        </g>
                      );
                    })}
                  </g>
                )}
                <text x={cx(n)} y={y + h - 7} className="cmap-formula">
                  {n.formula}
                </text>
                {w > 0 && (
                  <g transform={`translate(${x + W} ${y})`}>
                    <circle r={10} className="cmap-weak-badge" />
                    <text y={4} className="cmap-weak-text">
                      {w}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* 수학 기초 레일 + 넷 라벨 */}
          <line x1={24} y1={RAIL_Y} x2={VIEW_W - 24} y2={RAIL_Y} className="cmap-rail" />
          <text x={24} y={RAIL_Y + 26} className="cmap-rail-label">
            📐 수학 기초 — 이름이 같으면 이어진 것(넷 라벨)
          </text>
          {MATH_NETS.map((m, i) => {
            const x = NET_X(i);
            const st = !sel
              ? ''
              : sel.kind === 'math'
                ? sel.id === m.id
                  ? 'is-sel'
                  : 'is-dim'
                : sel.kind === 'node' && nodeById(sel.id)?.math.includes(m.id)
                  ? 'is-hit'
                  : 'is-dim';
            return (
              <g
                key={m.id}
                className={`cmap-net ${st}`}
                role="button"
                tabIndex={0}
                aria-label={`수학 기초: ${m.label}`}
                onClick={() => toggle({ kind: 'math', id: m.id })}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    toggle({ kind: 'math', id: m.id });
                  }
                }}
              >
                <line x1={x} y1={RAIL_Y - 12} x2={x} y2={RAIL_Y} className="cmap-net-stub" />
                <path
                  d={`M${x - 52} ${RAIL_Y - 24} H${x + 44} L${x + 52} ${RAIL_Y - 18} L${x + 44} ${RAIL_Y - 12} H${x - 52} Z`}
                  className="cmap-net-flag"
                />
                <text x={x - 4} y={RAIL_Y - 14} className="cmap-net-text">
                  {m.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="cmap-swipe">← 지도를 옆으로 밀어서 보세요 →</p>
      <p className="cmap-legend">
        ━ 배선 = 선행 순서 · ● 접점 = 갈라지는 곳 · ▷ 넷 라벨 = 수학 기초 · <span className="c-weak">●</span> 숫자 = 오답노트에
        남은 문제 수
      </p>

      <InfoCard sel={sel} weak={weak} onSelect={setSel} onOpenSection={openSection} onShowPart={showPart} />

      <div className="parts" ref={partsRef}>
        <h3>🔩 부품 도감 — 회로 기호와 실물</h3>
        <div className="parts-grid">
          {PARTS.map((p) => (
            <article
              key={p.id}
              id={`part-${p.id}`}
              className={`part-card ${sel?.kind === 'part' && sel.id === p.id ? 'is-sel' : ''}`}
            >
              <header>
                <b>{p.name}</b>
                <span className="part-unit">{p.unit}</span>
              </header>
              <div className="part-figs">
                <figure>
                  <svg viewBox="-50 -28 100 56" className="part-symbol" role="img" aria-label={`${p.name} 회로 기호`}>
                    <CircuitSymbol kind={p.symbol} />
                  </svg>
                  <figcaption>회로 기호</figcaption>
                </figure>
                <figure>
                  <PartArt part={p.id} />
                  <figcaption>실물 생김새</figcaption>
                </figure>
              </div>
              <p className="part-formula mono">{p.formula}</p>
              <p className="part-what">{p.what}</p>
              <ul className="part-real">
                {p.real.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  setSel({ kind: 'part', id: p.id });
                  mapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }}
              >
                🗺 지도에서 이 부품이 나오는 장 보기
              </button>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function InfoCard({
  sel,
  weak,
  onSelect,
  onOpenSection,
  onShowPart,
}: {
  sel: Sel;
  weak: Record<string, number>;
  onSelect: (s: Sel) => void;
  onOpenSection: (no: string) => void;
  onShowPart: (id: PartId) => void;
}) {
  if (!sel) {
    return <div className="cmap-card is-empty">블록이나 아래 넷 라벨을 눌러 보세요. 어디서 왔고 어디로 이어지는지 보여 줘요.</div>;
  }

  const chip = (id: string) => (
    <button key={id} type="button" className="cmap-chip" onClick={() => onSelect({ kind: 'node', id })}>
      {chapterNo(id)} {nodeById(id)?.short}
      {weak[id] ? <span className="c-weak"> ●{weak[id]}</span> : null}
    </button>
  );

  if (sel.kind === 'math') {
    const m = MATH_NETS.find((x) => x.id === sel.id)!;
    const users = GRAPH.filter((n) => n.math.includes(m.id));
    return (
      <div className="cmap-card">
        <h3>📐 {m.label}</h3>
        <p>이 수학을 쓰는 장: {users.map((u) => chip(u.id))}</p>
        <button type="button" className="ghost" onClick={() => gotoMath(m.sub)}>
          📐 수학 기초에서 {m.label} 열기
        </button>
      </div>
    );
  }

  if (sel.kind === 'part') {
    const p = partById(sel.id as PartId);
    const users = GRAPH.filter((n) => n.parts.includes(p.id));
    return (
      <div className="cmap-card">
        <h3>🔩 {p.name}</h3>
        <p>이 부품이 나오는 장: {users.map((u) => chip(u.id))}</p>
      </div>
    );
  }

  const n = nodeById(sel.id)!;
  const ch = chapterOf(n.id);
  const no = chapterNo(n.id);
  const next = GRAPH.filter((x) => x.prereq.includes(n.id));
  const weakAnc = [...ancestors(n.id)].filter((a) => weak[a]);
  return (
    <div className={`cmap-card ${n.key ? 'is-key' : ''}`}>
      <h3>
        <span className="lesson-no">{no}</span> {ch?.title ?? n.short} {n.key && <span className="cmap-keytag">★ 핵심 개념</span>}
      </h3>
      <p className="cmap-card-formula mono">{n.formula}</p>
      {ch && <p>{ch.summary}</p>}
      {weak[n.id] ? (
        <p className="cmap-weak-note">
          ⚠️ 오답노트에 이 장 문제가 <b>{weak[n.id]}개</b> 남아 있어요.
          {weakAnc.length > 0 && <> 먼저 볼 것: {weakAnc.map(chip)}</>}
        </p>
      ) : null}
      <dl className="cmap-rel">
        <dt className="c-up">먼저 알아야 할 것</dt>
        <dd>{n.prereq.length ? n.prereq.map(chip) : '없음 — 여기서 시작해요'}</dd>
        <dt className="c-down">다음에 배울 것</dt>
        <dd>{next.length ? next.map((x) => chip(x.id)) : '마지막 장이에요'}</dd>
        {n.math.length > 0 && (
          <>
            <dt>수학 기초</dt>
            <dd>
              {n.math.map((m) => {
                const net = MATH_NETS.find((x) => x.id === m)!;
                return (
                  <button key={m} type="button" className="cmap-chip" onClick={() => gotoMath(net.sub)}>
                    📐 {net.label}
                  </button>
                );
              })}
            </dd>
          </>
        )}
        {n.parts.length > 0 && (
          <>
            <dt>부품</dt>
            <dd>
              {n.parts.map((p) => (
                <button key={p} type="button" className="cmap-chip" onClick={() => onShowPart(p)}>
                  🔩 {partById(p).name}
                </button>
              ))}
            </dd>
          </>
        )}
      </dl>
      <div className="lesson-links">
        <button type="button" className="ghost" onClick={() => onOpenSection(no)}>
          📖 기초 개념 {no}절 읽기
        </button>
        <button type="button" className="ghost" onClick={() => gotoChapter(n.id)}>
          ✏️ {no}장 문제 풀기
        </button>
      </div>
    </div>
  );
}
