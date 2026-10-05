/**
 * 문제에 붙는 그림 데이터. 문제 숫자로 만들어지므로 그림의 값이 곧 문제의 값이다.
 * JSON 으로 그대로 저장 가능해야 한다(오답노트에 문제째 저장).
 */
import type { Circuit } from '../types';
import type { ProblemCircuit } from './circuits';

export interface WaveTrace {
  amp: number;
  phaseDeg: number;
  label: string;
  tone: 'v' | 'i';
  /** sin: 사인파, abs: 정류된(항상 +) 파형, dc: 일정한 직류 */
  shape?: 'sin' | 'abs' | 'dc';
}

/** 한 주기 안의 한 구간: ramp = 0 에서 amp 까지 직선(톱니), flat = amp 로 일정, zero = 0 */
export interface PwSeg {
  from: number;
  to: number;
  shape: 'ramp' | 'flat' | 'zero';
  amp: number;
}

export interface PhasorVec {
  mag: number;
  deg: number;
  label: string;
  tone: 'v' | 'i' | 'z';
}

export type Figure =
  | {
      type: 'circuit';
      circuit: Circuit;
      outHint: string;
      currentId: string;
      labels: Record<string, string>;
      caption?: string;
    }
  | {
      type: 'wave';
      /** 가로축: 시간(ms) 또는 ωt(도) */
      xUnit: 'ms' | 'deg';
      /** 한 주기의 가로축 길이 (deg 면 360) */
      periodX: number;
      xMax: number;
      xStep: number;
      /** 이 간격마다 가로축 숫자 표시 (없으면 xStep) */
      xLabelStep?: number;
      yMax: number;
      yStep: number;
      yUnit: string;
      traces: WaveTrace[];
      caption?: string;
    }
  | {
      /** 구간별로 이어 붙인 파형(구형 펄스·톱니 조각 등). 한 주기를 xMax 까지 반복해 그린다 */
      type: 'pwave';
      period: number;
      xMax: number;
      xStep: number;
      xUnit: string;
      yMax: number;
      yStep: number;
      yUnit: string;
      segs: PwSeg[];
      caption?: string;
    }
  | {
      type: 'phasor';
      maxMag: number;
      ringStep: number;
      unit: string;
      vecs: PhasorVec[];
      caption?: string;
    }
  | {
      type: 'bode';
      kind: 'lowpass' | 'highpass' | 'bandpass';
      /** 차단(또는 공진) 주파수 */
      f0: number;
      q?: number;
      fMin: number;
      fMax: number;
      caption?: string;
    }
  | {
      type: 'xy';
      xLabel: string;
      yLabel: string;
      xMax: number;
      xStep: number;
      yMax: number;
      yStep: number;
      /** line: y = k·x, inverse: y = k / x */
      curve: 'line' | 'inverse';
      k: number;
      caption?: string;
    };

export function circuitFigure(pc: ProblemCircuit, caption?: string): Figure {
  return { type: 'circuit', ...pc, caption };
}

/** ωt(도) 축 파형 — 0° ~ 720° (두 주기), 30° 격자 */
export function degWave(traces: WaveTrace[], yMax = 100, yStep = 50, caption?: string): Figure {
  return {
    type: 'wave',
    xUnit: 'deg',
    periodX: 360,
    xMax: 720,
    xStep: 30,
    xLabelStep: 90,
    yMax,
    yStep,
    yUnit: '',
    traces,
    caption,
  };
}

/** 보드 선도 크기 [dB] (출력/입력) */
export function bodeMagDb(kind: 'lowpass' | 'highpass' | 'bandpass', f: number, f0: number, q = 2): number {
  const r = f / f0;
  let h: number;
  if (kind === 'lowpass') h = 1 / Math.sqrt(1 + r * r);
  else if (kind === 'highpass') h = r / Math.sqrt(1 + r * r);
  else h = 1 / Math.sqrt(1 + q * q * (r - 1 / r) ** 2);
  return 20 * Math.log10(h);
}
