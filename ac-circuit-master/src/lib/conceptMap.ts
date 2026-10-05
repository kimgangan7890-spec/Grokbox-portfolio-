/**
 * "한 값, 여러 표현" 화면의 연결 정보 한곳 모음 (docs/MVP-한-값-여러-표현.md).
 *
 * 교류 값 하나의 구성 요소(크기·위상·주파수·실수부·허수부)를 "토큰"으로 두고,
 * 토큰마다 ① 어떤 색으로 칠할지 ② 무엇인지 ③ 더 배우려면 어느 탭으로 가는지를 적는다.
 * 화면의 모든 패널(그림·식·막대)은 이 토큰으로 서로 이어진다.
 *
 * 새 강의(/watch)를 추가할 때: 새 내용이 어느 토큰과 관련되는지 보고 learn 에 탭을 더하면
 * 이 화면에서 바로 그 탭으로 갈 수 있게 된다. 새 토큰이 필요하면 Token 타입과 아래 목록에 추가.
 */

export type Token = 'mag' | 'phase' | 'freq' | 're' | 'im';

export interface TokenInfo {
  name: string;
  /** CSS 색 (패널 공통) */
  color: string;
  /** 초보자용 한 줄 설명 */
  what: string;
  /** 관련 "수학 기초" 하위 탭 (sub id + 버튼 글자) */
  learn: { sub: string; label: string }[];
}

export const TOKENS: Record<Token, TokenInfo> = {
  mag: {
    name: '크기',
    color: 'var(--accent-2)',
    what: '파형의 높이 = 화살표의 길이. 최대값 Vm 과 실효값 V = Vm/√2 두 가지로 말한다.',
    learn: [
      { sub: 'rms', label: '최대값 & 실효값' },
      { sub: 'factors', label: '파형별 평균·실효값' },
    ],
  },
  phase: {
    name: '위상 θ',
    color: '#a78bfa',
    what: 't = 0 에서 화살표가 기울어진 각도 = 파형이 기준(sin ωt)보다 앞당겨진 정도.',
    learn: [
      { sub: 'radian', label: '호도법 & 삼각함수' },
      { sub: 'leadlag', label: '위상 앞섬·뒤짐' },
    ],
  },
  freq: {
    name: '주파수 f · ω',
    color: 'var(--accent)',
    what: '1초에 몇 바퀴 도는지. 한 바퀴 = 한 주기 T, ω = 2πf 는 1초에 도는 각도(rad).',
    learn: [{ sub: 'period', label: '주기·주파수·각속도' }],
  },
  re: {
    name: '실수부 a',
    color: '#60a5fa',
    what: '실효값 화살표를 실수축(가로)에 비춘 그림자. a = V·cosθ',
    learn: [
      { sub: 'forms', label: '정현파 표시법' },
      { sub: 'polarops', label: '극형식 사칙연산' },
    ],
  },
  im: {
    name: '허수부 b',
    color: '#f472b6',
    what: '실효값 화살표를 허수축(세로)에 비춘 그림자. b = V·sinθ. sin 기준이라 t = 0 순시값 = √2·b',
    learn: [
      { sub: 'forms', label: '정현파 표시법' },
      { sub: 'complex', label: '복소수 & 페이저' },
    ],
  },
};

export interface MapStep {
  title: string;
  /** 이 단계에서 강조할 토큰 */
  tokens: Token[];
  /** 이 단계에서 강조할 패널 */
  panel: 'wave' | 'bars' | 'polar' | 'rect' | 'exp';
}

/** 변환 단계 — 순시값에서 출발해 극형식·직각좌표형·지수형까지 */
export const STEPS: MapStep[] = [
  { title: '순시값: 시간에 따라 변하는 값', tokens: ['mag', 'freq', 'phase'], panel: 'wave' },
  { title: '최대값 → 실효값 (÷√2)', tokens: ['mag'], panel: 'bars' },
  { title: '극형식: 크기(실효값)와 각도만 남긴다', tokens: ['mag', 'phase'], panel: 'polar' },
  { title: '직각좌표형: 가로·세로 그림자로 나눈다', tokens: ['re', 'im'], panel: 'rect' },
  { title: '지수형: 극형식의 다른 표기', tokens: ['mag', 'phase'], panel: 'exp' },
];
