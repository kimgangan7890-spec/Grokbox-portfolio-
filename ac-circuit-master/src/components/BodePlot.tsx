import { useEffect } from 'react';
import { useCircuitStore } from '../store/circuitStore';
import { formatEng } from '../lib/units';

export function BodePlot() {
  const result = useCircuitStore((s) => s.result);
  const bode = useCircuitStore((s) => s.bode);
  const bodeOutNode = useCircuitStore((s) => s.bodeOutNode);
  const bodeInNode = useCircuitStore((s) => s.bodeInNode);
  const circuit = useCircuitStore((s) => s.circuit);
  const setBodeNodes = useCircuitStore((s) => s.setBodeNodes);
  const runBode = useCircuitStore((s) => s.runBode);
  const sweepMin = useCircuitStore((s) => s.sweepMin);
  const sweepMax = useCircuitStore((s) => s.sweepMax);

  const nodes =
    result?.ok
      ? [...result.nodeVoltages.keys()]
          .filter((n) => n !== result.groundNode)
          .sort((a, b) => a - b)
      : [];

  // 회로/노드 선택이 바뀌면 스윕 재계산
  useEffect(() => {
    if (bodeOutNode !== null) runBode();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circuit, bodeOutNode, bodeInNode, sweepMin, sweepMax]);

  const w = 360;
  const h = 200;
  const padL = 34;
  const padR = 30;
  const padY = 14;

  const valid = (bode ?? []).filter(
    (p) => Number.isFinite(p.magDb) && Number.isFinite(p.phaseDeg),
  );

  let magMin = -60;
  let magMax = 6;
  if (valid.length) {
    magMin = Math.min(...valid.map((p) => p.magDb));
    magMax = Math.max(...valid.map((p) => p.magDb));
    if (magMax - magMin < 6) {
      magMax += 3;
      magMin -= 3;
    }
  }

  const logMin = Math.log10(Math.max(sweepMin, 1e-6));
  const logMax = Math.log10(Math.max(sweepMax, sweepMin * 10));

  const xOf = (f: number) =>
    padL +
    ((Math.log10(f) - logMin) / (logMax - logMin)) * (w - padL - padR);
  const yMag = (db: number) =>
    padY + ((magMax - db) / (magMax - magMin)) * (h - 2 * padY);
  const yPhase = (deg: number) =>
    padY + ((180 - deg) / 360) * (h - 2 * padY);

  const magPath = valid
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.f).toFixed(1)},${yMag(p.magDb).toFixed(1)}`)
    .join(' ');
  const phasePath = valid
    .map(
      (p, i) =>
        `${i === 0 ? 'M' : 'L'}${xOf(p.f).toFixed(1)},${yPhase(p.phaseDeg).toFixed(1)}`,
    )
    .join(' ');

  const decades: number[] = [];
  for (let d = Math.ceil(logMin); d <= Math.floor(logMax); d++) {
    decades.push(Math.pow(10, d));
  }

  return (
    <section>
      <h4>
        <span>보드 선도</span>
        <span style={{ display: 'flex', gap: 4 }}>
          <select
            value={bodeOutNode ?? ''}
            onChange={(e) =>
              setBodeNodes(
                e.target.value === '' ? null : Number(e.target.value),
                bodeInNode,
              )
            }
            style={{ width: 'auto' }}
          >
            <option value="">출력 노드…</option>
            {nodes.map((n) => (
              <option key={n} value={n}>
                n{n}
              </option>
            ))}
          </select>
          <select
            value={bodeInNode ?? ''}
            onChange={(e) =>
              setBodeNodes(
                bodeOutNode,
                e.target.value === '' ? null : Number(e.target.value),
              )
            }
            style={{ width: 'auto' }}
          >
            <option value="">÷ 없음</option>
            {nodes.map((n) => (
              <option key={n} value={n}>
                ÷ n{n}
              </option>
            ))}
          </select>
        </span>
      </h4>
      <div className="plot">
        {!valid.length ? (
          <p className="hint">출력 노드를 선택하면 주파수 응답을 스윕합니다.</p>
        ) : (
          <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="100%">
            {decades.map((f) => (
              <line
                key={f}
                x1={xOf(f)}
                y1={padY}
                x2={xOf(f)}
                y2={h - padY}
                stroke="var(--grid-line)"
              />
            ))}
            {decades.map((f) => (
              <text
                key={`t${f}`}
                x={xOf(f)}
                y={h - 2}
                fill="var(--text-dim)"
                fontSize="8"
                textAnchor="middle"
              >
                {formatEng(f, 'Hz')}
              </text>
            ))}
            {/* 0 dB 기준선 */}
            {magMax > 0 && magMin < 0 && (
              <line
                x1={padL}
                y1={yMag(0)}
                x2={w - padR}
                y2={yMag(0)}
                stroke="var(--border)"
                strokeDasharray="3 3"
              />
            )}
            {/* -3 dB */}
            {magMax > -3 && magMin < -3 && (
              <line
                x1={padL}
                y1={yMag(-3)}
                x2={w - padR}
                y2={yMag(-3)}
                stroke="var(--accent)"
                strokeDasharray="2 4"
                opacity={0.4}
              />
            )}

            <path d={magPath} fill="none" stroke="var(--accent)" strokeWidth={1.8} />
            <path
              d={phasePath}
              fill="none"
              stroke="var(--accent-2)"
              strokeWidth={1.4}
              opacity={0.85}
            />

            <text x={4} y={yMag(magMax) + 8} fill="var(--accent)" fontSize="8">
              {magMax.toFixed(0)}dB
            </text>
            <text x={4} y={yMag(magMin)} fill="var(--accent)" fontSize="8">
              {magMin.toFixed(0)}dB
            </text>
            <text x={w - padR + 2} y={yPhase(180) + 8} fill="var(--accent-2)" fontSize="8">
              180°
            </text>
            <text x={w - padR + 2} y={yPhase(-180)} fill="var(--accent-2)" fontSize="8">
              -180°
            </text>
          </svg>
        )}
      </div>
      <div className="legend">
        <span>
          <span className="dot" style={{ background: 'var(--accent)' }} />
          크기 dB
        </span>
        <span>
          <span className="dot" style={{ background: 'var(--accent-2)' }} />
          위상 °
        </span>
      </div>
    </section>
  );
}
