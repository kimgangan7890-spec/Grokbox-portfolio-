/** y=sin 형태 파형의 SVG path 생성 (x: 0..w, cycles 주기를 240개 점으로) */
export function wavePath(
  w: number,
  h: number,
  amp: number,
  phaseRad: number,
  cycles = 2,
  fn: (x: number) => number = Math.sin,
): string {
  const mid = h / 2;
  const n = 240;
  let d = '';
  for (let i = 0; i <= n; i++) {
    const x = (i / n) * w;
    const theta = (i / n) * cycles * 2 * Math.PI + phaseRad;
    const y = mid - amp * fn(theta);
    d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)} `;
  }
  return d;
}

/**
 * 가로축을 "각도(도)" 구간 [startDeg, startDeg+spanDeg] 로 보는 sin 파형.
 * y = amp·sin(각도 + shiftDeg). 위상 앞섬/뒤짐을 각도 눈금으로 읽을 때 쓴다.
 */
export function waveDegPath(
  w: number,
  h: number,
  amp: number,
  shiftDeg: number,
  startDeg: number,
  spanDeg: number,
): string {
  const mid = h / 2;
  const n = 240;
  let d = '';
  for (let i = 0; i <= n; i++) {
    const deg = startDeg + (i / n) * spanDeg;
    const y = mid - amp * Math.sin(((deg + shiftDeg) * Math.PI) / 180);
    d += `${i === 0 ? 'M' : 'L'}${((i / n) * w).toFixed(1)},${y.toFixed(1)} `;
  }
  return d;
}

/** 각도를 (−180, 180] 범위로 정리 */
export function normDeg(deg: number): number {
  let d = ((deg % 360) + 360) % 360;
  if (d > 180) d -= 360;
  return d;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** 정수 도(°)를 π 분수 라디안 문자열로: 60 → "π/3", 150 → "5π/6", 0 → "0" */
export function piFraction(deg: number): string | null {
  if (!Number.isInteger(deg)) return null;
  if (deg === 0) return '0';
  const sign = deg < 0 ? '−' : '';
  let n = Math.abs(deg);
  let d = 180;
  const g = gcd(n, d);
  n /= g;
  d /= g;
  return `${sign}${n === 1 ? '' : n}π${d === 1 ? '' : `/${d}`}`;
}
