/* 원형 시계 기하(순수). 아티팩트 dial/arcD 포팅. 한 바퀴 = [r0, r1) 분 구간 */

/** 분 m 을 중심 (c,c) 반지름 r 위의 좌표로. 위(12시 방향)에서 시계 방향 */
export function polar(c, r, m, r0 = 0, spanMin = 1440) {
  const a = ((m - r0) / spanMin) * 2 * Math.PI - Math.PI / 2;
  return [c + r * Math.cos(a), c + r * Math.sin(a)];
}

/** [s0,e0] 분을 [r0,r1) 구간에 맞춰 잘라 호 경로를 만든다. 구간 밖이면 null */
export function arc(c, r, s0, e0, r0 = 0, r1 = 1440) {
  const SPAN = r1 - r0;
  const s = Math.max(s0, r0);
  let e = Math.min(e0, r1);
  if (e <= s) return null;
  if (e - s >= SPAN) e = s + SPAN - 0.5;
  const [x1, y1] = polar(c, r, s, r0, SPAN), [x2, y2] = polar(c, r, e, r0, SPAN);
  return {
    d: `M${x1.toFixed(2)} ${y1.toFixed(2)}A${r} ${r} 0 ${e - s > SPAN / 2 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    len: +((r * (e - s)) / SPAN * 2 * Math.PI).toFixed(1),
  };
}
