/**
 * AC 회로 기본 공식 엔진 (PRD 3.10 공식 계산기 기반).
 *
 * 외부 API 없이 브라우저에서 정확히 계산 가능한 표준 RLC 공식들.
 * 문제 생성/풀이(problems.ts)와 공식 계산기 UI가 공유한다.
 * 페이저는 다른 모듈과 동일하게 **peak 진폭** 기준. rms는 필요할 때 /√2.
 */
import { Complex } from './complex';

export const TWO_PI = 2 * Math.PI;

/** 각속도 ω = 2πf [rad/s] */
export function omega(freqHz: number): number {
  return TWO_PI * freqHz;
}

/** 유도성 리액턴스 X_L = ωL = 2πfL [Ω] */
export function reactanceL(freqHz: number, henry: number): number {
  return omega(freqHz) * henry;
}

/** 용량성 리액턴스 X_C = 1/(ωC) = 1/(2πfC) [Ω] */
export function reactanceC(freqHz: number, farad: number): number {
  return 1 / (omega(freqHz) * farad);
}

/** 직렬 RLC 임피던스 Z = R + j(X_L − X_C) */
export function seriesImpedance(r: number, xl: number, xc: number): Complex {
  return new Complex(r, xl - xc);
}

/** RC 저역통과 차단 주파수 f_c = 1/(2πRC) [Hz] */
export function cutoffRC(r: number, farad: number): number {
  return 1 / (TWO_PI * r * farad);
}

/** RL 회로 코너 주파수 f_c = R/(2πL) [Hz] */
export function cutoffRL(r: number, henry: number): number {
  return r / (TWO_PI * henry);
}

/** 직렬 공진 주파수 f_0 = 1/(2π√(LC)) [Hz] */
export function resonanceFreq(henry: number, farad: number): number {
  return 1 / (TWO_PI * Math.sqrt(henry * farad));
}

/** 직렬 공진 각속도 ω_0 = 1/√(LC) [rad/s] */
export function resonanceOmega(henry: number, farad: number): number {
  return 1 / Math.sqrt(henry * farad);
}

/** 직렬 회로 품질계수 Q = ω_0 L / R = (1/R)·√(L/C) */
export function qualityFactorSeries(
  r: number,
  henry: number,
  farad: number,
): number {
  return (1 / r) * Math.sqrt(henry / farad);
}

/** 대역폭 BW = f_0 / Q [Hz] */
export function bandwidth(f0: number, q: number): number {
  return f0 / q;
}

/** 유효전력 P = V_rms · I_rms · cos φ [W] (전압/전류는 peak 입력) */
export function realPower(
  vPeak: number,
  iPeak: number,
  phaseDeg: number,
): number {
  return (vPeak / Math.SQRT2) * (iPeak / Math.SQRT2) * Math.cos(deg2rad(phaseDeg));
}

/** 무효전력 Q = V_rms · I_rms · sin φ [VAR] */
export function reactivePower(
  vPeak: number,
  iPeak: number,
  phaseDeg: number,
): number {
  return (vPeak / Math.SQRT2) * (iPeak / Math.SQRT2) * Math.sin(deg2rad(phaseDeg));
}

export function deg2rad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function rad2deg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** 두 값이 상대오차 tolPct(%) 이내로 같은지. 0 근처는 절대오차로 비교. */
export function approxEqual(a: number, b: number, tolPct = 2): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  const scale = Math.max(Math.abs(a), Math.abs(b));
  if (scale < 1e-12) return Math.abs(a - b) < 1e-9;
  return Math.abs(a - b) / scale <= tolPct / 100;
}
