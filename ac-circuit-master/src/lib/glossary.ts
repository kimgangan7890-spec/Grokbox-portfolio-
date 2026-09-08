/**
 * 클릭형 용어 설명 데이터 (PRD 3.7 On-demand Concept Clarification).
 * 풀이/설명 중 모르는 용어를 클릭하면 팝업으로 정의·맥락·예시를 보여준다.
 */
export interface GlossaryEntry {
  /** 표시 용어 */
  term: string;
  /** 검색용 별칭(태그, 기호 포함) */
  aliases: string[];
  definition: string;
  /** AC 회로에서의 사용 맥락 */
  usage: string;
  /** 수식/수치 예시 */
  example?: string;
  /** 관련 용어(다른 entry의 term) */
  related?: string[];
}

export const GLOSSARY: GlossaryEntry[] = [
  {
    term: '리액턴스',
    aliases: ['reactance', 'X', 'X_L', 'X_C', 'XL', 'XC'],
    definition: '주파수에 따라 달라지는 “허수” 저항 성분. 에너지를 소모하지 않고 저장/방출한다.',
    usage: '인덕터 X_L = ωL (주파수↑ → 저항↑), 커패시터 X_C = 1/(ωC) (주파수↑ → 저항↓).',
    example: 'f=1kHz, L=10mH → X_L = 2π·1000·0.01 ≈ 62.8 Ω',
    related: ['임피던스', '각속도'],
  },
  {
    term: '임피던스',
    aliases: ['impedance', 'Z', '|Z|'],
    definition: '저항 R과 리액턴스 X를 합친 복소수 형태의 총 저항. Z = R + jX.',
    usage: '크기 |Z| = √(R²+X²), 위상 φ = arctan(X/R). AC 옴의 법칙 V = IZ 에 쓰인다.',
    example: 'R=100Ω, X=62.8Ω → |Z| ≈ 118 Ω, φ ≈ 32°',
    related: ['리액턴스', '위상각', '복소수'],
  },
  {
    term: '위상각',
    aliases: ['phase', 'phi', 'φ', '위상'],
    definition: '전압과 전류 사이의 시간차를 각도로 나타낸 것.',
    usage: 'φ>0(유도성): 전압이 전류보다 앞섬. φ<0(용량성): 전압이 전류보다 뒤짐. φ=0: 순저항/공진.',
    example: 'φ = arctan((X_L−X_C)/R)',
    related: ['임피던스', 'arctan', '공진'],
  },
  {
    term: 'arctan',
    aliases: ['역탄젠트', 'atan', 'tan⁻¹', '역삼각함수'],
    definition: 'tan의 역함수. tan(φ)=x 일 때 φ = arctan(x).',
    usage: 'AC 회로에서 임피던스 성분(허수/실수)의 비로 위상각을 구할 때 사용.',
    example: 'arctan(0.5) = 26.57°  (결과는 라디안 → ×180/π 로 도 변환)',
    related: ['위상각'],
  },
  {
    term: '각속도',
    aliases: ['omega', 'ω', 'angular frequency', '각주파수'],
    definition: '단위 시간당 회전하는 각도 [rad/s]. ω = 2πf.',
    usage: '리액턴스 공식(X_L=ωL, X_C=1/ωC)에 반드시 f 대신 ω를 넣는다.',
    example: 'f=60Hz → ω = 2π·60 ≈ 377 rad/s',
    related: ['리액턴스'],
  },
  {
    term: '공진',
    aliases: ['resonance', 'f0', 'f₀', '공진주파수'],
    definition: 'X_L = X_C 가 되어 리액턴스가 상쇄되고 회로가 순저항처럼 동작하는 상태.',
    usage: '직렬 공진에서 임피던스 최소(=R)·전류 최대. f₀ = 1/(2π√(LC)).',
    example: 'L=10mH, C=100nF → f₀ ≈ 5.03 kHz',
    related: ['임피던스', '품질계수'],
  },
  {
    term: '품질계수',
    aliases: ['Q', 'quality factor', 'Q factor', '선택도'],
    definition: '공진의 “날카로움”을 나타내는 무차원 수. Q = (1/R)√(L/C).',
    usage: 'Q가 클수록 대역폭이 좁아 선택도가 높다. BW = f₀/Q.',
    example: 'R=100Ω, L=10mH, C=100nF → Q ≈ 3.16',
    related: ['공진', '대역폭'],
  },
  {
    term: '대역폭',
    aliases: ['bandwidth', 'BW'],
    definition: '이득이 −3dB 이내로 유지되는 주파수 폭. BW = f₀/Q.',
    usage: '필터/공진 회로가 통과시키는 주파수 범위를 나타낸다.',
    related: ['공진', '품질계수'],
  },
  {
    term: '복소수',
    aliases: ['complex', 'j', '허수', 'phasor', '페이저'],
    definition: '실수부와 허수부(j)로 이루어진 수. AC에서는 크기와 위상을 하나로 표현.',
    usage: 'a+jb 형태로 임피던스·전압·전류를 표현하면 미분방정식 없이 대수 계산으로 풀 수 있다. j²=−1.',
    example: 'V = 10∠30° = 10(cos30° + j·sin30°) ≈ 8.66 + j5',
    related: ['임피던스', '위상각'],
  },
  {
    term: '차단주파수',
    aliases: ['cutoff', 'fc', 'f_c', '-3dB', '코너주파수'],
    definition: '필터 출력이 입력의 1/√2 (−3 dB)로 떨어지는 경계 주파수.',
    usage: 'RC 저역통과 f_c = 1/(2πRC), RL 회로 f_c = R/(2πL).',
    related: ['리액턴스'],
  },
];

/** 용어 또는 별칭으로 항목 찾기 (대소문자 무시) */
export function findTerm(query: string): GlossaryEntry | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  for (const e of GLOSSARY) {
    if (e.term.toLowerCase() === q) return e;
    if (e.aliases.some((a) => a.toLowerCase() === q)) return e;
  }
  // 부분 일치 fallback
  for (const e of GLOSSARY) {
    if (e.term.toLowerCase().includes(q)) return e;
    if (e.aliases.some((a) => a.toLowerCase().includes(q))) return e;
  }
  return null;
}
