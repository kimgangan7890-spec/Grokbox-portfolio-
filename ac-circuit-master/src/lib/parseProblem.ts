import { ladder, type PartSpec } from './circuits';
import { circuitFigure, type Figure } from './figures';
import { formatQty } from './units';

/**
 * 문제 문장 → 회로 정보 (규칙 기반, API 없음).
 * "교류 전원 V_A = 120 V에 저항 R = 30 Ω과 유도 리액턴스 X_L = 40 Ω이 병렬로 연결" 같은
 * 시험형 문장에서 전원(전압·주파수), R·L·C(또는 X_L·X_C), 직렬/병렬, 구하는 것을 찾아낸다.
 * 범위: 전원 1개 + R·L·C 각각 최대 1개가 모두 직렬이거나 모두 병렬인 회로.
 */

export type Topology = 'series' | 'parallel';
export type Ask = 'I' | 'Z' | 'pf' | 'theta' | 'VR' | 'VL' | 'VC' | 'IR' | 'IL' | 'IC';

export interface Found {
  /** 화면 표시용 이름 (예: 'X_L') */
  key: string;
  value: number;
  unit: string;
  /** 문장에서 찾은 원문 조각 */
  src: string;
}

export interface ParsedProblem {
  V?: number;
  vBasis: 'rms' | 'peak';
  f?: number;
  R?: number;
  XL?: number;
  XC?: number;
  L?: number;
  C?: number;
  topology: Topology | null;
  asks: Ask[];
  found: Found[];
}

const PREFIX: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, μ: 1e-6, m: 1e-3, '': 1, k: 1e3, K: 1e3, M: 1e6 };
const NUM = String.raw`(\d+(?:\.\d+)?)`;
const PFX = String.raw`\s*([pnuµμmkKM]?)`;
const OHM = String.raw`\s*(?:Ω|ohm|옴)`;

function num(m: RegExpMatchArray, vi: number, pi: number): number {
  return Number(m[vi]) * (PREFIX[m[pi] ?? ''] ?? 1);
}

/** 문장 정리: 아래첨자·전각 기호·띄어쓰기 변형을 하나로 */
function normalize(text: string): string {
  return text
    .replace(/[ₗʟ]/g, 'L')
    .replace(/[꜀ᴄ]/g, 'C')
    .replace(/ω/g, 'w')
    .replace(/[＝]/g, '=')
    .replace(/ /g, ' ')
    .replace(/X\s*_?\s*\{?\s*L\s*\}?/g, 'X_L')
    .replace(/X\s*_?\s*\{?\s*C\s*\}?/g, 'X_C');
}

export function parseProblem(raw: string): ParsedProblem {
  const t = normalize(raw);
  const out: ParsedProblem = { vBasis: 'rms', topology: null, asks: [], found: [] };
  const put = (key: keyof ParsedProblem & string, label: string, value: number, unit: string, src: string) => {
    if ((out as unknown as Record<string, unknown>)[key] !== undefined) return; // 처음 나온 값 우선
    (out as unknown as Record<string, number>)[key] = value;
    out.found.push({ key: label, value, unit, src: src.trim() });
  };
  const first = (re: RegExp) => t.match(re);

  // ── 리액턴스 (기호 또는 한글 이름)
  let m =
    first(new RegExp(String.raw`X_L\s*[=:]?\s*${NUM}${PFX}${OHM}`)) ??
    first(new RegExp(String.raw`유도\s*(?:성\s*)?리액턴스\s*(?:X_L)?\s*[=:은는이가]?\s*${NUM}${PFX}${OHM}`)) ??
    first(new RegExp(String.raw`${NUM}${PFX}${OHM}\s*(?:의|인)?\s*유도\s*(?:성\s*)?리액턴스`));
  if (m) put('XL', 'X_L', num(m, 1, 2), 'Ω', m[0]);
  m =
    first(new RegExp(String.raw`X_C\s*[=:]?\s*${NUM}${PFX}${OHM}`)) ??
    first(new RegExp(String.raw`용량\s*(?:성\s*)?리액턴스\s*(?:X_C)?\s*[=:은는이가]?\s*${NUM}${PFX}${OHM}`)) ??
    first(new RegExp(String.raw`${NUM}${PFX}${OHM}\s*(?:의|인)?\s*용량\s*(?:성\s*)?리액턴스`));
  if (m) put('XC', 'X_C', num(m, 1, 2), 'Ω', m[0]);

  // ── 저항: "R = 30 Ω", "저항 30 Ω", "30 Ω의 저항"
  m =
    first(new RegExp(String.raw`(?<![A-Za-z_])R(?:_?[0-9])?\s*[=:]\s*${NUM}${PFX}${OHM}`)) ??
    first(new RegExp(String.raw`저항\s*(?:R)?\s*[=:은는이가]?\s*${NUM}${PFX}${OHM}`)) ??
    first(new RegExp(String.raw`${NUM}${PFX}${OHM}\s*(?:의|인)?\s*저항`));
  if (m) put('R', 'R', num(m, 1, 2), 'Ω', m[0]);

  // ── 인덕턴스·정전용량
  m =
    first(new RegExp(String.raw`(?<![A-Za-z_])L\s*[=:]\s*${NUM}${PFX}\s*H(?![a-z])`)) ??
    first(new RegExp(String.raw`(?:인덕턴스|코일|인덕터)\s*(?:L)?\s*[=:은는이가]?\s*${NUM}${PFX}\s*H(?![a-z])`));
  if (m) put('L', 'L', num(m, 1, 2), 'H', m[0]);
  m =
    first(new RegExp(String.raw`(?<![A-Za-z_])C\s*[=:]\s*${NUM}${PFX}\s*F`)) ??
    first(new RegExp(String.raw`(?:정전\s*용량|커패시턴스|커패시터|콘덴서)\s*(?:C)?\s*[=:은는이가]?\s*${NUM}${PFX}\s*F`));
  if (m) put('C', 'C', num(m, 1, 2), 'F', m[0]);

  // ── 주파수: "60 Hz", "f = 1 kHz", "ω = 377 rad/s"
  m = first(new RegExp(String.raw`${NUM}${PFX}\s*Hz`, 'i'));
  if (m) put('f', 'f', num(m, 1, 2), 'Hz', m[0]);
  else {
    m = first(new RegExp(String.raw`w\s*=\s*${NUM}${PFX}\s*rad`));
    if (m) put('f', 'f', num(m, 1, 2) / (2 * Math.PI), 'Hz', m[0]);
  }

  // ── 전원 전압: "V_A = 120 V", "V = 100 V", "전압 100 V", "120 V 전원". 소자 전압(V_R 등)은 제외
  m =
    first(new RegExp(String.raw`(?<![A-Za-z_])V(?:_?[ASs]|_?in|m)?\s*[=:]\s*${NUM}${PFX}\s*V(?![A-Za-z_])`)) ??
    first(new RegExp(String.raw`(?:전원|전압|교류)\s*(?:전압)?\s*(?:V(?:_?[ASs])?)?\s*[=:은는이가]?\s*${NUM}${PFX}\s*V(?![A-Za-z_])`)) ??
    first(new RegExp(String.raw`${NUM}${PFX}\s*V\s*(?:의\s*)?(?:교류\s*)?(?:전원|전압)`)) ??
    // 단위를 안 쓴 전원 기호 (강의 슬라이드의 "V_A = 120" 등)
    first(new RegExp(String.raw`(?<![A-Za-z_])V(?:_?[ASs]|_?in|m)?\s*[=:]\s*${NUM}()(?![\d.]|\s*[A-Za-zΩ㎐])`));
  if (!m) {
    // 마지막 수단: 소자 전압(V_R = … 등) 이 아닌 첫 "숫자 V" (예: "100 V, 60 Hz 전원")
    const re = new RegExp(String.raw`${NUM}${PFX}\s*V(?![A-Za-z_])`, 'g');
    for (const c of t.matchAll(re)) {
      const before = t.slice(Math.max(0, (c.index ?? 0) - 8), c.index);
      if (/V_?[RLCX]\s*[=:]?\s*$/.test(before)) continue;
      m = c;
      break;
    }
  }
  if (m) {
    put('V', 'V', num(m, 1, 2), 'V', m[0]);
    if (/최대값|최대치|peak|Vm\s*=|V_m/.test(t)) out.vBasis = 'peak';
  }

  // ── 연결 방식: 처음 나온 쪽
  const iPar = t.search(/병렬/);
  const iSer = t.search(/직렬/);
  if (iPar >= 0 && (iSer < 0 || iPar < iSer)) out.topology = 'parallel';
  else if (iSer >= 0) out.topology = 'series';

  // ── 구하는 것: 물음표·"구하라"·"몇" 이 있는 문장에서
  const q = t.split(/(?<=[.?!\n])/).filter((s) => /\?|구하|몇|얼마/.test(s)).join(' ') || t;
  const has = (re: RegExp) => re.test(q);
  if (has(/전체\s*전류|I_?T|전원\s*전류|회로\s*전류|합성\s*전류/) || (has(/전류/) && !has(/I_?[RLC]\b|저항에\s*흐르|코일에\s*흐르|커패시터에\s*흐르/))) out.asks.push('I');
  if (has(/I_?R\b|저항에\s*흐르/)) out.asks.push('IR');
  if (has(/I_?L\b|코일에\s*흐르|인덕터에\s*흐르/)) out.asks.push('IL');
  if (has(/I_?C\b|커패시터에\s*흐르|콘덴서에\s*흐르/)) out.asks.push('IC');
  if (has(/임피던스|\|?Z\|?\s*[=?]/)) out.asks.push('Z');
  if (has(/역률|cos\s*θ/)) out.asks.push('pf');
  if (has(/위상/)) out.asks.push('theta');
  if (has(/V_?R\b|저항\s*(?:양단|에\s*걸리)/)) out.asks.push('VR');
  if (has(/V_?L\b|(?:코일|인덕터)\s*(?:양단|에\s*걸리)/)) out.asks.push('VL');
  if (has(/V_?C\b|(?:커패시터|콘덴서)\s*(?:양단|에\s*걸리)/)) out.asks.push('VC');
  return out;
}

// ─────────────────────────────────────────────────────────────
// 풀이 (실효값 기준). 직렬은 전류 기준, 병렬은 전압 기준.
// ─────────────────────────────────────────────────────────────

export interface Solution {
  topology: Topology;
  f: number;
  /** 주파수를 문장에서 못 찾아 60 Hz 로 가정했는지 */
  fAssumed: boolean;
  V: number; // 실효값
  R?: number;
  XL?: number;
  XC?: number;
  Zmag: number;
  I: number;
  /** 전압이 전류보다 앞선 각(°). 유도성 +, 용량성 − */
  theta: number;
  pf: number;
  parts: { VR?: number; VL?: number; VC?: number; IR?: number; IL?: number; IC?: number };
  steps: string[];
}

const r3 = (x: number) => String(parseFloat(x.toPrecision(4)));

export function solve(p: ParsedProblem): { ok: true; sol: Solution } | { ok: false; missing: string[] } {
  const fAssumed = p.f === undefined;
  const f = p.f ?? 60;
  const w = 2 * Math.PI * f;
  const XL = p.XL ?? (p.L !== undefined ? w * p.L : undefined);
  const XC = p.XC ?? (p.C !== undefined ? 1 / (w * p.C) : undefined);
  const missing: string[] = [];
  if (p.V === undefined) missing.push('전원 전압 (예: V = 120 V)');
  if (p.R === undefined && XL === undefined && XC === undefined) missing.push('소자 값 (예: R = 30 Ω, X_L = 40 Ω)');
  if (missing.length) return { ok: false, missing };
  const V = p.vBasis === 'peak' ? p.V! / Math.SQRT2 : p.V!;
  const topology: Topology = p.topology ?? 'series';
  const steps: string[] = [];
  if (p.vBasis === 'peak') steps.push(`최대값 ${r3(p.V!)} V → 실효값 V = ${r3(p.V!)}/√2 = ${r3(V)} V`);
  if (p.XL === undefined && XL !== undefined) steps.push(`X_L = ωL = 2π·${r3(f)}·${r3(p.L!)} = ${r3(XL)} Ω`);
  if (p.XC === undefined && XC !== undefined) steps.push(`X_C = 1/(ωC) = 1/(2π·${r3(f)}·${r3(p.C!)}) = ${r3(XC)} Ω`);

  const R = p.R;
  if (topology === 'series') {
    const X = (XL ?? 0) - (XC ?? 0);
    const Rr = R ?? 0;
    const Zmag = Math.hypot(Rr, X);
    const I = V / Zmag;
    const theta = (Math.atan2(X, Rr) * 180) / Math.PI;
    const parts = {
      VR: R !== undefined ? I * R : undefined,
      VL: XL !== undefined ? I * XL : undefined,
      VC: XC !== undefined ? I * XC : undefined,
    };
    steps.push(
      `직렬이라 전류가 같고 전압을 벡터로 더해요. Z = ${r3(Rr)} ${X < 0 ? '−' : '+'} j${r3(Math.abs(X))} Ω${
        XL !== undefined && XC !== undefined ? ` (X = X_L − X_C = ${r3(XL)} − ${r3(XC)})` : ''
      }`,
      `|Z| = √(${r3(Rr)}² + ${r3(Math.abs(X))}²) = ${r3(Zmag)} Ω`,
      `I = V / |Z| = ${r3(V)} / ${r3(Zmag)} = ${r3(I)} A`,
    );
    const vs = [
      parts.VR !== undefined && `V_R = I·R = ${r3(parts.VR)} V`,
      parts.VL !== undefined && `V_L = I·X_L = ${r3(parts.VL)} V`,
      parts.VC !== undefined && `V_C = I·X_C = ${r3(parts.VC)} V`,
    ].filter(Boolean);
    if (vs.length > 1) steps.push(vs.join(', '));
    steps.push(`θ = arctan(X / R) = ${r3(theta)}°, 역률 cosθ = R / |Z| = ${r3(Rr / Zmag)}`);
    return { ok: true, sol: { topology, f, fAssumed, V, R, XL, XC, Zmag, I, theta, pf: Rr / Zmag, parts, steps } };
  }

  const IR = R !== undefined ? V / R : 0;
  const IL = XL !== undefined ? V / XL : 0;
  const IC = XC !== undefined ? V / XC : 0;
  const I = Math.hypot(IR, IC - IL);
  const theta = (Math.atan2(IL - IC, IR) * 180) / Math.PI;
  const parts = {
    IR: R !== undefined ? IR : undefined,
    IL: XL !== undefined ? IL : undefined,
    IC: XC !== undefined ? IC : undefined,
  };
  const is = [
    R !== undefined && `I_R = V / R = ${r3(V)} / ${r3(R)} = ${r3(IR)} A`,
    XL !== undefined && `I_L = V / X_L = ${r3(V)} / ${r3(XL)} = ${r3(IL)} A`,
    XC !== undefined && `I_C = V / X_C = ${r3(V)} / ${r3(XC)} = ${r3(IC)} A`,
  ].filter(Boolean) as string[];
  steps.push('병렬이라 전압이 같고 전류를 벡터로 더해요.', ...is);
  steps.push(
    XL !== undefined && XC !== undefined
      ? `I_T = √(I_R² + (I_C − I_L)²) = √(${r3(IR)}² + ${r3(Math.abs(IC - IL))}²) = ${r3(I)} A`
      : `I_T = √(${[R !== undefined && 'I_R²', XL !== undefined && 'I_L²', XC !== undefined && 'I_C²'].filter(Boolean).join(' + ')}) = √(${r3(IR)}² + ${r3(Math.abs(IC - IL))}²) = ${r3(I)} A`,
  );
  const Zmag = V / I;
  steps.push(`|Z| = V / I_T = ${r3(V)} / ${r3(I)} = ${r3(Zmag)} Ω, 역률 cosθ = I_R / I_T = ${r3(IR / I)}, θ = ${r3(theta)}°`);
  return { ok: true, sol: { topology, f, fAssumed, V, R, XL, XC, Zmag, I, theta, pf: IR / I, parts, steps } };
}

// ─────────────────────────────────────────────────────────────
// 그림: 회로도(시뮬레이터와 같은 계산 엔진으로 미니 해석 가능) + 페이저도
// ─────────────────────────────────────────────────────────────

/** 회로도. 병렬은 소자를 모두 나란히, 직렬은 L·C 를 위쪽 줄에 두고 R 을 출력 쪽 세로 가지로 */
export function circuitFor(p: ParsedProblem, sol: Solution): Figure {
  const f = sol.f;
  const parts: PartSpec[] = [];
  if (sol.R !== undefined) parts.push({ kind: 'resistor', value: sol.R, text: `R = ${formatQty(sol.R, 'Ω')}` });
  if (sol.XL !== undefined)
    parts.push({
      kind: 'inductor',
      value: sol.XL / (2 * Math.PI * f),
      text: p.XL !== undefined ? `X_L = ${formatQty(sol.XL, 'Ω')}` : `L = ${formatQty(p.L!, 'H')}`,
    });
  if (sol.XC !== undefined)
    parts.push({
      kind: 'capacitor',
      value: 1 / (2 * Math.PI * f * sol.XC),
      text: p.XC !== undefined ? `X_C = ${formatQty(sol.XC, 'Ω')}` : `C = ${formatQty(p.C!, 'F')}`,
    });
  const source = {
    kind: 'acsource' as const,
    value: sol.V * Math.SQRT2, // 엔진은 최대값 기준
    freqHz: f,
    text: `${formatQty(sol.V, 'V')}(실효) · ${formatQty(f, 'Hz')}`,
  };
  if (sol.topology === 'parallel' || parts.length === 1) {
    return circuitFigure(ladder({ source, series: [], shunt: parts }));
  }
  const r = parts.find((x) => x.kind === 'resistor');
  const rest = parts.filter((x) => x !== r);
  return circuitFigure(
    ladder(r ? { source, series: rest, shunt: [r] } : { source, series: rest.slice(0, -1), shunt: rest.slice(-1) }),
  );
}

/** 보기 좋은 원 눈금 간격 (1·2·2.5·5 × 10ⁿ) */
function niceStep(x: number): number {
  const e = 10 ** Math.floor(Math.log10(x));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * e >= x) return k * e;
  return 10 * e;
}

/** 페이저도: 병렬은 전류(전압 기준), 직렬은 전압(전류 기준) */
export function phasorFor(sol: Solution): Figure {
  const vecs: { mag: number; deg: number; label: string; tone: 'v' | 'i' }[] = [];
  if (sol.topology === 'parallel') {
    const { IR, IL, IC } = sol.parts;
    if (IR) vecs.push({ mag: IR, deg: 0, label: 'I_R', tone: 'i' });
    if (IL) vecs.push({ mag: IL, deg: -90, label: 'I_L', tone: 'i' });
    if (IC) vecs.push({ mag: IC, deg: 90, label: 'I_C', tone: 'i' });
    // 소자가 하나면 전체 = 그 소자라 화살표가 겹치므로 생략
    if (vecs.length > 1) vecs.push({ mag: sol.I, deg: -sol.theta, label: 'I_T', tone: 'i' });
  } else {
    const { VR, VL, VC } = sol.parts;
    if (VR) vecs.push({ mag: VR, deg: 0, label: 'V_R', tone: 'v' });
    if (VL) vecs.push({ mag: VL, deg: 90, label: 'V_L', tone: 'v' });
    if (VC) vecs.push({ mag: VC, deg: -90, label: 'V_C', tone: 'v' });
    if (vecs.length > 1) vecs.push({ mag: sol.V, deg: sol.theta, label: 'V', tone: 'v' });
  }
  const max = Math.max(...vecs.map((v) => v.mag));
  const ringStep = niceStep(max / 4);
  return {
    type: 'phasor',
    maxMag: Math.ceil(max / ringStep - 1e-9) * ringStep,
    ringStep,
    unit: sol.topology === 'parallel' ? 'A' : 'V',
    vecs,
  };
}
