import { useMemo } from 'react';
import { useCircuitStore } from '../store/circuitStore';
import { useClock } from '../lib/useClock';
import { Complex } from '../lib/complex';

/**
 * 페이저 다이어그램: 복소평면에 노드 전압을 벡터로 표시.
 * 애니메이션 시 전체가 ωt 만큼 회전(회전자 표현) — 실수축 투영이 순시값.
 */
export function PhasorDiagram() {
  const result = useCircuitStore((s) => s.result);
  const animRunning = useCircuitStore((s) => s.animRunning);
  const animSpeed = useCircuitStore((s) => s.animSpeed);
  const clock = useClock(animRunning, 1);

  const size = 240;
  const cx = size / 2;
  const cy = size / 2;
  const pad = 16;
  const R = size / 2 - pad;

  const phasors = useMemo(() => {
    if (!result?.ok) return [];
    const list: Array<{ label: string; c: Complex; color: string }> = [];
    const palette = ['#4fd1c5', '#f6ad55', '#a78bfa', '#f472b6', '#60a5fa'];
    let i = 0;
    for (const [node, v] of result.nodeVoltages) {
      if (node === result.groundNode) continue;
      if (v.mag < 1e-9) continue;
      list.push({ label: `n${node}`, c: v, color: palette[i % palette.length] });
      i++;
    }
    return list;
  }, [result]);

  const maxMag = Math.max(1e-9, ...phasors.map((p) => p.c.mag));
  const rot = animRunning ? 2 * Math.PI * animSpeed * clock : 0;

  return (
    <section>
      <h4>페이저 다이어그램 (전압)</h4>
      <div className="plot">
        {phasors.length === 0 ? (
          <p className="hint">해석 결과가 필요합니다.</p>
        ) : (
          <svg
            viewBox={`0 0 ${size} ${size}`}
            width="100%"
            height="100%"
            preserveAspectRatio="xMidYMid meet"
          >
            <circle
              cx={cx}
              cy={cy}
              r={R}
              fill="none"
              stroke="var(--border)"
            />
            <line x1={cx - R} y1={cy} x2={cx + R} y2={cy} stroke="var(--border)" />
            <line x1={cx} y1={cy - R} x2={cx} y2={cy + R} stroke="var(--border)" />
            <text x={cx + R - 8} y={cy - 4} fill="var(--text-dim)" fontSize="9">
              Re
            </text>
            <text x={cx + 4} y={cy - R + 10} fill="var(--text-dim)" fontSize="9">
              Im
            </text>

            {phasors.map((p) => {
              const mag = (p.c.mag / maxMag) * R;
              const ang = p.c.phase + rot;
              const ex = cx + mag * Math.cos(ang);
              const ey = cy - mag * Math.sin(ang);
              return (
                <g key={p.label}>
                  <line
                    x1={cx}
                    y1={cy}
                    x2={ex}
                    y2={ey}
                    stroke={p.color}
                    strokeWidth={2}
                  />
                  <circle cx={ex} cy={ey} r={3} fill={p.color} />
                  {/* 실수축 투영(순시값) */}
                  <line
                    x1={ex}
                    y1={ey}
                    x2={ex}
                    y2={cy}
                    stroke={p.color}
                    strokeWidth={1}
                    strokeDasharray="2 2"
                    opacity={0.5}
                  />
                  <text x={ex + 4} y={ey - 4} fill={p.color} fontSize="9">
                    {p.label}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <div className="legend">
        <span>실수축 투영(점선) = 순시 전압</span>
      </div>
    </section>
  );
}
