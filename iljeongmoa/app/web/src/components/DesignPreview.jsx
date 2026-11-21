import { useEffect, useMemo, useRef, useState } from 'react';
import { connectVisibleMinuteClock } from '../lib/visibleMinuteClock.js';
import { deviceTimeZone, zonedParts } from '../lib/dayTime.js';
import { sampleDesign, dotDesign, sampleSnapshot } from '../lib/design/samples.js';
import { createRenderPlan } from '../lib/design/renderPlan.js';
import { renderCanvas } from '../lib/design/canvasRenderer.js';

export default function DesignPreview({ onClose }) {
  const canvas = useRef(null), [now, setNow] = useState(() => new Date()), [variant, setVariant] = useState('hand');
  const [error, setError] = useState(false);
  useEffect(() => connectVisibleMinuteClock(document, window, setNow), []);
  const plan = useMemo(() => {
    const tz = deviceTimeZone(), date = zonedParts(now, tz).date;
    return createRenderPlan({ design: variant === 'dot' ? dotDesign : sampleDesign,
      snapshot: sampleSnapshot(date, tz, new Date(Math.floor(+now / 60000) * 60000).toISOString()),
      now, tz, width: 360, height: 720, preview: true });
  }, [now, variant]);
  useEffect(() => {
    try { renderCanvas(canvas.current.getContext('2d'), plan); setError(false); }
    catch { setError(true); }
  }, [plan]);
  // TODO(DQ-15): read-only preview does not decide browser editing availability.
  return <section className="design-preview">
    <button onClick={onClose}>설정으로 돌아가기</button>
    <h2>배경화면 미리보기</h2>
    <p>샘플 일정으로 보는 읽기 전용 화면입니다. 배경화면 적용은 Android에서 지원할 예정입니다.</p>
    <label>샘플 표시 <select value={variant} onChange={e => setVariant(e.target.value)}>
      <option value="hand">바늘형</option><option value="dot">점형</option>
    </select></label>
    <p role="status">{plan.clockCheck.ok ? '시계 있음' : '시계 확인 필요 · 기본 시계 표시'}</p>
    {error && <p role="alert">미리보기를 그리지 못했어요. 다시 열어 주세요.</p>}
    <canvas ref={canvas} width="360" height="720" role="img" aria-label="현재 시각과 샘플 일정이 표시된 배경화면" style={{ display: 'block', width: '100%', maxWidth: 360, height: 'auto', margin: '16px auto', borderRadius: 16 }} />
  </section>;
}
