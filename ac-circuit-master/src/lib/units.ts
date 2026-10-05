/**
 * 공학 단위(engineering notation) 파싱/포맷.
 * 예: "4.7k" -> 4700, "10u" -> 1e-5, "1M" -> 1e6
 */
const SI_PREFIX: Record<string, number> = {
  p: 1e-12,
  n: 1e-9,
  u: 1e-6,
  µ: 1e-6,
  m: 1e-3,
  k: 1e3,
  K: 1e3,
  M: 1e6,
  G: 1e9,
};

/** 문자열을 숫자로. 실패 시 NaN. 단위 접두어(p n u m k M G)와 흔한 심볼(Ω, F, H, Hz)을 허용. */
export function parseEng(input: string): number {
  if (input == null) return NaN;
  let s = String(input).trim();
  if (s === '') return NaN;
  // 뒤에 붙는 단위 심볼 제거
  s = s.replace(/(ohm|Ω|Hz|hz|H|F|V|A|s)\s*$/u, '').trim();
  const m = s.match(/^([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)\s*([pnuµmkKMG]?)$/u);
  if (!m) {
    const plain = Number(s);
    return Number.isNaN(plain) ? NaN : plain;
  }
  const value = Number(m[1]);
  const prefix = m[2];
  if (Number.isNaN(value)) return NaN;
  return prefix ? value * SI_PREFIX[prefix] : value;
}

const PREFIXES: Array<[number, string]> = [
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
  [1e-12, 'p'],
];

/** 숫자를 공학 표기 문자열로. 예: 4700 -> "4.7k", 1e-5 -> "10µ" */
export function formatEng(value: number, unit = '', digits = 3): string {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return `0${unit ? ' ' + unit : ''}`;
  const abs = Math.abs(value);
  let chosen: [number, string] = [1, ''];
  for (const p of PREFIXES) {
    if (abs >= p[0]) {
      chosen = p;
      break;
    }
    chosen = p;
  }
  const scaled = value / chosen[0];
  const num = parseFloat(scaled.toPrecision(digits));
  return `${num}${chosen[1]}${unit ? ' ' + unit : ''}`;
}

/** formatEng 와 같지만 접두어를 단위에 붙여 읽기 쉽게: "50 mH", "4.7 kΩ" */
export function formatQty(value: number, unit: string, digits = 3): string {
  return formatEng(value, unit, digits).replace(/^(\S+?)([pnµmkMG]) (\S+)$/u, '$1 $2$3');
}

/** 각도를 항상 -180..180 범위로 정규화 */
export function wrapDeg(deg: number): number {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}
