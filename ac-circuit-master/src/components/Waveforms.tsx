import { useMemo } from 'react';
import { useCircuitStore } from '../store/circuitStore';
import { useClock } from '../lib/useClock';
import { Complex } from '../lib/complex';

/**
 * 시간영역 파형: v(t) = |V|·cos(ωt + φ).
 * x축은 "주기(cycle)" 단위(주파수 무관하게 항상 같은 모양으로 보이도록).
 * 애니메이션 시 시간 커서가 움직인다.
 */
export function Waveforms() {
  const result = useCircuitStore((s) => s.result);
  const animRunning = useCircuitStore((s) => s.animRunning);
  const animSpeed = useCircuitStore((s) => s.animSpeed);
  const clock = useClock(animRunning, 1);

  const w = 360;
  const h = 200;
  const cycles = 3;
  const N = 240;

  const series = useMemo(() => {
    if (!result?.ok) return [];
    const palette = ['#4fd1c5', '#f6ad55', '#a78bfa', '#f472b6', '#60a5fa'];
    const out: Array<{ label: string; color: string; v: Complex }> = [];
    let i = 0;
    for (const [node, v] of result.nodeVoltages) {
      if (node === result.groundNode) continue;
      if (v.mag < 1e-9) continue;
      out.push({ label: `n${node}`, color: palette[i % palette.length], v });
      i++;
    }
    return out;
  }, [result]);

  const maxMag = Math.max(1e-9, ...series.map((s) => s.v.mag));
  const midY = h / 2;
  const ampY = h / 2 - 12;

  const cursor =
    animRunning && animSpeed > 0
      ? ((animSpeed * clock) % cycles) / cycles
      : null;

  return (
    <section>
      <h4>시간영역 파형 v(t)</h4>
      <div className="plot">
        {series.length === 0 ? (
          <p className="hint">해석 결과가 필요합니다.</p>
        ) : (
          <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="100%">
            <line x1={0} y1={midY} x2={w} y2={midY} stroke="var(--border)" />
            {Array.from({ length: cycles + 1 }).map((_, k) => (
              <line
                key={k}
                x1={(k / cycles) * w}
                y1={0}
                x2={(k / cycles) * w}
                y2={h}
                stroke="var(--grid-line)"
              />
            ))}

            {series.map((s) => {
              let d = '';
              for (let i = 0; i <= N; i++) {
                const frac = i / N;
                const wt = frac * cycles * 2 * Math.PI;
                const val = s.v.mag * Math.cos(wt + s.v.phase);
                const x = frac * w;
                const y = midY - (val / maxMag) * ampY;
                d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)} `;
              }
              return (
                <path
                  key={s.label}
                  d={d}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={1.8}
                />
              );
            })}

            {cursor !== null && (
              <line
                x1={cursor * w}
                y1={0}
                x2={cursor * w}
                y2={h}
                stroke="#fff"
                strokeWidth={1}
                opacity={0.5}
              />
            )}
          </svg>
        )}
      </div>
      <div className="legend">
        {series.map((s) => (
          <span key={s.label}>
            <span className="dot" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
        <span>x축: {cycles} 주기</span>
      </div>
    </section>
  );
}
