/**
 * 클릭형 용어 설명 데이터 (PRD 3.7 On-demand Concept Clarification).
 * 풀이/설명 중 모르는 용어를 클릭하면 팝업으로 정의·맥락·예시를 보여준다.
 *
 * links: 이 개념이 어떤 개념과 이어지는지 + **왜 그렇게 영향을 주는지**(why)를 담는다.
 *        팝업에서 개념끼리 타고 이동하며 학습할 수 있게 한다(옵시디언 링크식).
 *        역방향 연결(나를 가리키는 다른 개념)은 linksFor()가 자동으로 합쳐 준다.
 * demo:  "관련 화면에서 해보기" 딥링크 (탭 id).
 */
export interface ConceptLink {
  /** 이어지는 개념 (다른 entry의 term 또는 alias) */
  term: string;
  /** 이 개념이 상대 개념에 "왜" 그렇게 영향을 주는지 — 초보자 눈높이 인과 설명 */
  why: string;
}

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
  /** 연결된 개념 + 이유 */
  links?: ConceptLink[];
  /** 관련 화면 딥링크 (view='math' 면 sub 로 하위 탭 지정) */
  demo?: { view: string; sub?: string; label: string };
}

export const GLOSSARY: GlossaryEntry[] = [
  {
    term: '저항',
    aliases: ['resistor', 'R', '저항 R', 'resistance'],
    definition: '전류를 방해하며 그 에너지를 열로 소모하는 소자. 단위 Ω(옴).',
    usage:
      '주파수와 무관하게 방해량이 일정하다. 전압과 전류의 위상이 같아(위상차 0) 임피던스의 “실수부”가 된다.',
    example: 'V = I·R — 100 Ω에 0.1 A 를 흘리면 10 V.',
    links: [
      {
        term: '옴의법칙',
        why: '저항은 전압을 걸면 지연 없이 곧바로 비례하는 전류가 흐른다. 이 “즉시 비례” 관계가 곧 V = I·R.',
      },
      {
        term: '임피던스',
        why: '저항은 에너지를 태워 없앨 뿐 위상을 안 틀어서, Z = R + jX 에서 방향이 안 꺾인 실수부 R 로 들어간다.',
      },
      {
        term: '위상각',
        why: '저항은 전하를 저장했다 돌려주지 않으므로 전류가 전압을 따라가는 데 시간차가 없다 → 위상차 0.',
      },
      {
        term: '리액턴스',
        why: '리액턴스는 에너지를 저장·반환하는 “허수” 방해인 반면, 저항은 실제로 소모하는 방해라 주파수가 변해도 그대로다.',
      },
    ],
    demo: { view: 'simulator', label: '시뮬레이터에서 R 놓아보기' },
  },
  {
    term: '인덕터',
    aliases: ['inductor', 'L', '코일', '인덕터 L', 'inductance', '인덕턴스'],
    definition:
      '전류의 “변화”에 저항하는 코일. 자기장에 에너지를 저장했다가 돌려준다. 단위 H(헨리).',
    usage:
      '리액턴스 X_L = ωL — 주파수가 높을수록 더 막는다. 전류가 전압보다 90° 뒤진다(유도성).',
    example: 'f = 1 kHz, L = 10 mH → X_L = 2π·1000·0.01 ≈ 62.8 Ω',
    links: [
      {
        term: '리액턴스',
        why: '인덕터는 전류가 바뀌려 하면 반대 방향 전압(역기전력)을 만들어 막는다. 주파수가 높아 변화가 빠를수록 이 반발이 세져 X_L = ωL 로 커진다.',
      },
      {
        term: '위상각',
        why: '전압이 먼저 걸려도 전류는 자기장을 세우며 천천히 늘어난다. 그래서 전류가 전압보다 90° 늦게 따라온다.',
      },
      {
        term: '유도성',
        why: '인덕터의 리액턴스가 커패시터보다 우세하면 회로 전체가 “전류가 전압보다 뒤지는” 유도성이 된다.',
      },
      {
        term: '공진',
        why: '인덕터는 전류를 뒤로, 커패시터는 앞으로 민다. 두 리액턴스 크기가 같아지는 주파수에서 서로 정확히 상쇄되어 공진이 일어난다.',
      },
      {
        term: '각속도',
        why: '인덕터가 반응하는 대상은 “전류가 얼마나 빨리 변하나”이고, 그 빠르기가 곧 ω라서 X_L 에 ω가 직접 곱해진다.',
      },
    ],
    demo: { view: 'math', sub: 'derivative', label: '수학 기초 “미분과 AC”에서 체험' },
  },
  {
    term: '커패시터',
    aliases: [
      'capacitor',
      'C',
      '커패시터 C',
      '캐패시터',
      '축전기',
      'capacitance',
      '커패시턴스',
      '정전용량',
    ],
    definition:
      '두 판 사이에 전하를 모아 두는 소자. 전기장에 에너지를 저장했다가 돌려준다. 단위 F(패럿).',
    usage:
      '리액턴스 X_C = 1/(ωC) — 주파수가 높을수록 잘 통과시킨다. 전류가 전압보다 90° 앞선다(용량성).',
    example: 'f = 1 kHz, C = 100 nF → X_C = 1/(2π·1000·100n) ≈ 1.59 kΩ',
    links: [
      {
        term: '리액턴스',
        why: '커패시터는 판의 전압이 “변할 때만” 전하가 드나든다. 주파수가 높으면 드나듦이 잦아 전류가 잘 흘러 방해(X_C)가 작아 보인다.',
      },
      {
        term: '위상각',
        why: '전류(전하 이동)가 먼저 흘러 판에 쌓여야 그 결과로 전압이 생긴다. 원인이 먼저이므로 전류가 전압보다 90° 앞선다.',
      },
      {
        term: '용량성',
        why: '커패시터의 리액턴스가 인덕터보다 우세하면 회로 전체가 “전류가 전압보다 앞서는” 용량성이 된다.',
      },
      {
        term: '공진',
        why: '커패시터는 전류를 앞으로, 인덕터는 뒤로 민다. 두 리액턴스가 같아지는 주파수에서 상쇄되어 공진이 된다.',
      },
      {
        term: '차단주파수',
        why: 'RC 저역통과에서 주파수가 오르며 X_C 가 줄다 R 과 같아지는 지점이 출력이 −3 dB 로 꺾이는 f_c = 1/(2πRC).',
      },
    ],
    demo: { view: 'math', sub: 'derivative', label: '수학 기초 “미분과 AC”에서 체험' },
  },
  {
    term: '리액턴스',
    aliases: ['reactance', 'X', 'X_L', 'X_C', 'XL', 'XC'],
    definition:
      '주파수에 따라 달라지는 “허수” 저항 성분. 에너지를 소모하지 않고 저장/방출한다.',
    usage:
      '인덕터 X_L = ωL (주파수↑ → 저항↑), 커패시터 X_C = 1/(ωC) (주파수↑ → 저항↓).',
    example: 'f=1kHz, L=10mH → X_L = 2π·1000·0.01 ≈ 62.8 Ω',
    links: [
      {
        term: '임피던스',
        why: '리액턴스는 전류를 90° 밀거나 당기는 방해라, 저항과 같은 축에 못 더하고 직각(벡터)으로 합쳐 임피던스가 된다.',
      },
      {
        term: '각속도',
        why: '리액턴스는 “변화의 빠르기”에 반응하는데 그 빠르기가 ω다. 그래서 X_L·X_C 공식에 ω가 직접 들어간다.',
      },
      {
        term: '위상각',
        why: '리액턴스가 R 보다 클수록 전류가 전압에서 더 많이 밀려나므로 위상각 φ = arctan(X/R) 이 커진다.',
      },
    ],
    demo: { view: 'math', sub: 'derivative', label: '수학 기초 “미분과 AC”에서 체험' },
  },
  {
    term: '임피던스',
    aliases: ['impedance', 'Z', '|Z|'],
    definition: '저항 R과 리액턴스 X를 합친 복소수 형태의 총 저항. Z = R + jX.',
    usage:
      '크기 |Z| = √(R²+X²), 위상 φ = arctan(X/R). AC 옴의 법칙 V = IZ 에 쓰인다.',
    example: 'R=100Ω, X=62.8Ω → |Z| ≈ 118 Ω, φ ≈ 32°',
    links: [
      {
        term: '복소수',
        why: '크기(방해량)와 위상(시간차) 두 정보를 한 수에 담아야 계산이 편해서, 실수부 R + 허수부 X 로 묶은 게 임피던스.',
      },
      {
        term: '위상각',
        why: '임피던스를 직각삼각형(밑변 R, 높이 X)으로 그리면 그 기울기 각도가 곧 전압·전류의 위상차다.',
      },
      {
        term: '옴의법칙',
        why: '임피던스는 “AC판 저항”이라, 저항 자리에 Z 를 넣은 V = I·Z 로 전류 크기·위상이 한 번에 나온다.',
      },
      {
        term: '공진',
        why: 'X_L 과 X_C 가 상쇄되면 허수부가 0 이 되어 임피던스가 실수 R 만 남고 최소가 된다 → 전류 최대.',
      },
    ],
    demo: { view: 'math', sub: 'complex', label: '수학 기초 “복소수 & 페이저”에서 체험' },
  },
  {
    term: '위상각',
    aliases: ['phase', 'phi', 'φ', '위상', '위상차'],
    definition: '전압과 전류 사이의 시간차를 각도로 나타낸 것.',
    usage:
      'φ>0(유도성): 전압이 전류보다 앞섬. φ<0(용량성): 전압이 전류보다 뒤짐. φ=0: 순저항/공진.',
    example: 'φ = arctan((X_L−X_C)/R)',
    links: [
      {
        term: 'arctan',
        why: '위상차는 임피던스 삼각형에서 “높이 X ÷ 밑변 R”의 각도라, 그 비를 각도로 되돌리는 arctan 으로 구한다.',
      },
      {
        term: '삼각함수',
        why: '전압·전류를 페이저(회전 화살표)로 보면 두 화살표 사이 각이 위상차이고, 그 성분 계산이 sin·cos.',
      },
      {
        term: '유도성',
        why: '인덕터가 전류를 늦춰 전류가 전압보다 뒤처지면 φ 가 양수 → 이 상태를 유도성이라 부른다.',
      },
      {
        term: '용량성',
        why: '커패시터가 전류를 앞세워 전류가 전압보다 앞서면 φ 가 음수 → 이 상태를 용량성이라 부른다.',
      },
    ],
    demo: { view: 'math', sub: 'complex', label: '수학 기초 “복소수 & 페이저”에서 체험' },
  },
  {
    term: '역률',
    aliases: ['power factor', 'PF', 'cosθ', 'cos θ', '역률각'],
    definition: '전압과 전류의 위상차 θ 의 코사인 값. 직렬 회로에서 cosθ = R/|Z| = V_R/V.',
    usage: '0 ~ 1 사이. 1 이면 순저항(위상차 0), 리액턴스가 클수록 작아진다. 전류가 뒤지면 지상(유도성), 앞서면 진상(용량성) 역률.',
    example: 'R = 3 Ω, X_L = 4 Ω → |Z| = 5 Ω, cosθ = 3/5 = 0.6 (지상)',
    links: [
      {
        term: '위상각',
        why: '역률은 위상각 θ 를 코사인으로 바꾼 값이다. θ 가 클수록(리액턴스↑) 역률은 작아진다.',
      },
      {
        term: '임피던스',
        why: '임피던스 삼각형(R, X, |Z|)에서 밑변 ÷ 빗변 = R/|Z| 가 바로 cosθ.',
      },
    ],
  },
  {
    term: 'arctan',
    aliases: ['역탄젠트', 'atan', 'tan⁻¹', '역삼각함수'],
    definition: 'tan의 역함수. tan(φ)=x 일 때 φ = arctan(x).',
    usage: 'AC 회로에서 임피던스 성분(허수/실수)의 비로 위상각을 구할 때 사용.',
    example: 'arctan(0.5) = 26.57°  (결과는 라디안 → ×180/π 로 도 변환)',
    links: [
      {
        term: '위상각',
        why: '우리가 아는 건 방해 성분의 비 X/R 이고 알고 싶은 건 각도라서, “비 → 각도” 변환기인 arctan 이 필요하다.',
      },
      {
        term: '삼각함수',
        why: 'arctan 은 tan 을 거꾸로 돌린 계산이라, 삼각함수를 이해하면 그대로 딸려온다.',
      },
    ],
  },
  {
    term: '각속도',
    aliases: ['omega', 'ω', 'angular frequency', '각주파수'],
    definition: '단위 시간당 회전하는 각도 [rad/s]. ω = 2πf.',
    usage: '리액턴스 공식(X_L=ωL, X_C=1/ωC)에 반드시 f 대신 ω를 넣는다.',
    example: 'f=60Hz → ω = 2π·60 ≈ 377 rad/s',
    links: [
      {
        term: '리액턴스',
        why: '리액턴스는 전류·전압이 “얼마나 빨리” 흔들리는지에 반응한다. 그 빠르기를 rad/s 로 잰 값이 ω라서 공식에 직접 들어간다.',
      },
      {
        term: '공진',
        why: '인덕터와 커패시터가 정확히 상쇄되는 “회전 속도”가 딱 하나 있는데 그게 공진 각속도 ω₀ = 1/√(LC).',
      },
    ],
  },
  {
    term: '공진',
    aliases: ['resonance', 'f0', 'f₀', '공진주파수'],
    definition:
      'X_L = X_C 가 되어 리액턴스가 상쇄되고 회로가 순저항처럼 동작하는 상태.',
    usage: '직렬 공진에서 임피던스 최소(=R)·전류 최대. f₀ = 1/(2π√(LC)).',
    example: 'L=10mH, C=100nF → f₀ ≈ 5.03 kHz',
    links: [
      {
        term: '임피던스',
        why: '인덕터는 전류를 +90°, 커패시터는 −90° 로 민다. 크기가 같아지면 완전히 상쇄돼 임피던스에 R 만 남아 최소가 된다.',
      },
      {
        term: '품질계수',
        why: '상쇄가 “얼마나 날카롭게” 일어나는지는 저장 에너지 대 손실(R) 비율에 달렸고, 그 비율이 Q다.',
      },
      {
        term: '대역폭',
        why: '공진 봉우리의 폭은 Q 에 반비례한다: BW = f₀/Q. 손실이 작을수록 좁고 뾰족.',
      },
      {
        term: '위상각',
        why: '리액턴스가 상쇄되면 전류를 밀고 당기는 힘이 사라져 전압·전류가 나란해진다 → φ = 0.',
      },
    ],
    demo: { view: 'problems', label: '문제 연습에서 “공진 주파수” 풀어보기' },
  },
  {
    term: '품질계수',
    aliases: ['Q', 'quality factor', 'Q factor', '선택도', '전압 확대율', '전압확대율'],
    definition: '공진의 “날카로움”을 나타내는 무차원 수. Q = (1/R)√(L/C).',
    usage: 'Q가 클수록 대역폭이 좁아 선택도가 높다. BW = f₀/Q. 직렬 공진에서는 Q = V_L/V = V_C/V — L·C 에 전원의 Q 배 전압이 걸려 “전압 확대율”이라고도 한다.',
    example: 'R=100Ω, L=10mH, C=100nF → Q ≈ 3.16',
    links: [
      {
        term: '공진',
        why: 'Q 는 공진 때 L·C 사이를 오가는 에너지가 R 로 새는 에너지의 몇 배인지를 뜻한다. 클수록 공진이 잘 유지된다.',
      },
      {
        term: '대역폭',
        why: 'R 로 새는 손실이 작을수록(Q↑) 공진 봉우리가 좁아진다. 그래서 BW = f₀/Q 로 반비례.',
      },
      {
        term: '리액턴스',
        why: 'Q = ω₀L/R — 공진점의 리액턴스(ω₀L)가 저항 R 에 비해 얼마나 큰가로도 볼 수 있다.',
      },
    ],
  },
  {
    term: '대역폭',
    aliases: ['bandwidth', 'BW'],
    definition: '이득이 −3dB 이내로 유지되는 주파수 폭. BW = f₀/Q.',
    usage: '필터/공진 회로가 통과시키는 주파수 범위를 나타낸다.',
    links: [
      {
        term: '품질계수',
        why: 'Q 가 손실 대비 저장 에너지 비율이라, 손실이 적으면 봉우리가 좁아져 BW = f₀/Q 로 줄어든다.',
      },
      {
        term: '공진',
        why: '대역폭은 공진 봉우리를 “허리 높이(−3 dB)”에서 가로로 잰 폭이다.',
      },
      {
        term: '차단주파수',
        why: '대역 양 끝이 바로 출력이 1/√2(−3 dB)로 떨어지는 차단주파수 두 개다.',
      },
    ],
  },
  {
    term: '복소수',
    aliases: ['complex', 'j', '허수', 'phasor', '페이저'],
    definition:
      '실수부와 허수부(j)로 이루어진 수. AC에서는 크기와 위상을 하나로 표현.',
    usage:
      'a+jb 형태로 임피던스·전압·전류를 표현하면 미분방정식 없이 대수 계산으로 풀 수 있다. j²=−1.',
    example: 'V = 10∠30° = 10(cos30° + j·sin30°) ≈ 8.66 + j5',
    links: [
      {
        term: '임피던스',
        why: '“방해의 크기”와 “틀어지는 시간차”를 한 수에 담아야 계산이 편해서, 실수부 R + 허수부 X 로 묶은 게 임피던스.',
      },
      {
        term: '위상각',
        why: '복소수를 평면에 찍으면 가로축과 이루는 각(편각)이 그대로 위상각이다.',
      },
      {
        term: '삼각함수',
        why: 'a+jb 를 크기·각도로 바꾸는 다리가 a = r·cosθ, b = r·sinθ.',
      },
    ],
    demo: { view: 'math', sub: 'complex', label: '수학 기초 “복소수 & 페이저”에서 체험' },
  },
  {
    term: '라디안',
    aliases: ['rad', 'radian', '호도법'],
    definition: '반지름 1인 원에서 그 각도만큼의 호(둘레) 길이로 잰 각도. 한 바퀴 360° = 2π rad.',
    usage:
      'ω = 2πf 의 2π 가 바로 “한 바퀴 = 2π rad”. 계산기·프로그램의 sin/cos/arctan 은 라디안을 쓰니 도(°)와 바꿀 때 주의.',
    example: '60° = π/3 ≈ 1.047 rad · 도→라디안 ×π/180 · 라디안→도 ×180/π',
    links: [
      {
        term: '각속도',
        why: '각속도는 1초에 도는 각도를 라디안으로 잰 값이라, 한 바퀴(2π rad) × 1초에 도는 바퀴 수(f) = 2πf 가 된다.',
      },
      {
        term: '삼각함수',
        why: 'sin·cos 에 넣는 각도를 라디안으로 쓰면 미분·적분 공식이 깔끔해져서 공학 계산은 라디안이 기본이다.',
      },
    ],
    demo: { view: 'math', sub: 'radian', label: '수학 기초 “호도법 & 삼각함수”에서 체험' },
  },
  {
    term: '주기',
    aliases: ['T', 'period', '주파수', 'f', 'Hz', '헤르츠'],
    definition:
      '파형이 한 번 반복되는 데 걸리는 시간 T [s]. 1초에 반복하는 횟수가 주파수 f [Hz] 이고 T = 1/f.',
    usage: 'ω = 2πf = 2π/T 로 각속도와 이어진다. 한국 전기는 60 Hz → T ≈ 16.7 ms.',
    example: 'f = 60 Hz → T = 1/60 ≈ 16.7 ms, ω = 120π ≈ 377 rad/s',
    links: [
      {
        term: '각속도',
        why: '한 주기 동안 정확히 한 바퀴(2π rad)를 돌기 때문에 ω = 2π/T 가 된다.',
      },
      {
        term: '리액턴스',
        why: '주파수가 높을수록(주기가 짧을수록) 전류가 빨리 바뀌어 인덕터는 더 막고(X_L↑) 커패시터는 더 잘 통과시킨다(X_C↓).',
      },
    ],
    demo: { view: 'math', sub: 'period', label: '수학 기초 “주기·주파수·각속도”에서 체험' },
  },
  {
    term: '실효값',
    aliases: ['rms', 'RMS', 'Vrms', 'V_rms', '최대값', 'peak', 'Vm', '평균값'],
    definition:
      '같은 저항에 연결했을 때 똑같은 열을 내는 직류 값. 사인파는 실효값 = 최대값/√2 ≈ 0.707 × 최대값.',
    usage:
      '시험 문제에서 그냥 주어진 전압·전류(예: 100 V, V∠θ)는 실효값. 순시값 식 Vm·sin(ωt+θ) 의 Vm 만 최대값. 이 앱의 시뮬레이터·문제 연습 입력은 최대값(peak) 기준.',
    example: '가정용 220 V(실효값) → 최대값 = 220 × √2 ≈ 311 V',
    links: [
      {
        term: '극형식',
        why: '국내 교재는 극형식 V∠θ 의 크기를 실효값으로 적어서, 순시값 식으로 바꿀 때 √2 를 곱한다.',
      },
      {
        term: '옴의법칙',
        why: 'V = I·Z 는 양쪽을 같은 기준(둘 다 실효값 또는 둘 다 최대값)으로 맞추면 그대로 성립한다. 섞으면 √2 배 틀린다.',
      },
    ],
    demo: { view: 'math', sub: 'rms', label: '수학 기초 “최대값 & 실효값”에서 체험' },
  },
  {
    term: '파고율',
    aliases: ['crest factor', '파고률'],
    definition: '최대값 ÷ 실효값. 파형이 평소 크기(실효값)에 비해 얼마나 뾰족하게 솟는지를 나타낸다.',
    usage:
      '사인파 √2, 반파 정류 사인파 2, 구형파 1, 반파 구형파 √2, 삼각파 √3. 실효값 계수(Vm/√2 등)를 뒤집으면 바로 나온다.',
    example: '사인파: Vm ÷ (Vm/√2) = √2 ≈ 1.414',
    links: [
      { term: '실효값', why: '파고율의 분모가 실효값이라, 실효값이 작은(뾰족한) 파형일수록 파고율이 커진다.' },
      { term: '파형률', why: '둘 다 파형의 "모양"을 숫자 하나로 나타내는 비율. 파고율은 최대/실효, 파형률은 실효/평균.' },
    ],
    demo: { view: 'math', sub: 'factors', label: '수학 기초 “파형별 평균·실효값”에서 체험' },
  },
  {
    term: '파형률',
    aliases: ['form factor', '파형율'],
    definition: '실효값 ÷ 평균값. 그래서 실효값 = 평균값 × 파형률 로도 구할 수 있다.',
    usage:
      '사인파 π/(2√2) ≈ 1.11, 반파 정류 사인파 π/2 ≈ 1.57, 구형파 1, 반파 구형파 √2 ≈ 1.414, 삼각파 2/√3 ≈ 1.155.',
    example: '평균값 90 V 인 사인파의 실효값 = 90 × 1.11 ≈ 100 V',
    links: [
      { term: '실효값', why: '파형률의 분자. 평균값을 알면 파형률을 곱해 실효값을 구할 수 있다.' },
      { term: '파고율', why: '같이 외우는 짝. 표 한 장(실효·평균·파고율·파형률)으로 묶어 외우면 편하다.' },
    ],
    demo: { view: 'math', sub: 'factors', label: '수학 기초 “파형별 평균·실효값”에서 체험' },
  },
  {
    term: '극형식',
    aliases: ['polar', 'V∠θ', '직각좌표형', '지수형', '삼각함수형', '정현파 표시법', '순시값'],
    definition:
      '크기와 각도로 적는 복소수 표기 V∠θ. 같은 값을 직각좌표형 a+jb, 삼각함수형 V(cosθ+j·sinθ), 지수형 V·e^(jθ) 로도 쓴다.',
    usage: '곱셈·나눗셈은 극형식(크기는 곱/나눔, 각도는 합/차), 덧셈·뺄셈은 직각좌표형으로 바꿔 계산한다.',
    example: '10∠60° × 5∠30° = 50∠90° · 10∠60° ÷ 5∠30° = 2∠30°',
    links: [
      {
        term: '복소수',
        why: '극형식은 복소평면의 화살표를 “길이 + 방향”으로, a+jb 는 같은 화살표를 “가로 + 세로”로 읽은 것이다.',
      },
      {
        term: '삼각함수',
        why: '두 표기를 오가는 다리가 a = V·cosθ, b = V·sinθ.',
      },
    ],
    demo: { view: 'math', sub: 'forms', label: '수학 기초 “정현파 표시법”에서 체험' },
  },
  {
    term: '차단주파수',
    aliases: ['cutoff', 'fc', 'f_c', '-3dB', '코너주파수'],
    definition: '필터 출력이 입력의 1/√2 (−3 dB)로 떨어지는 경계 주파수.',
    usage: 'RC 저역통과 f_c = 1/(2πRC), RL 회로 f_c = R/(2πL).',
    links: [
      {
        term: '리액턴스',
        why: '주파수가 변하며 리액턴스가 커지거나 작아지다 저항 R 과 “같아지는” 지점이 딱 −3 dB 가 되는 곳이다.',
      },
      {
        term: '전압분배',
        why: '출력은 전압분배비로 정해지는데, 그 비가 1/√2 로 떨어지는 주파수를 차단주파수로 정의한다.',
      },
      {
        term: '대역폭',
        why: '통과대역의 “끝”을 어디로 볼지의 기준점이라, 대역폭을 재는 양쪽 말뚝 역할을 한다.',
      },
    ],
    demo: { view: 'simulator', label: '시뮬레이터 보드 선도에서 −3dB 지점 보기' },
  },
  {
    term: '옴의법칙',
    aliases: ['ohm', "ohm's law", '옴의 법칙', 'V=IR', 'V=IZ'],
    definition: '전압 = 전류 × 저항. AC에서는 저항 자리에 임피던스가 들어가 V = I·Z.',
    usage:
      'DC는 V=IR, AC는 크기와 위상을 함께 다루는 복소수식 V=IZ 로 쓴다. 전류 크기 = 전압 크기 / |Z|.',
    example: 'V=10 V(peak), |Z|=118 Ω → I ≈ 84.7 mA(peak)',
    links: [
      {
        term: '임피던스',
        why: 'AC 에선 방해가 주파수·위상에 따라 달라져서, 고정된 R 대신 그 모든 걸 담은 Z 를 저항 자리에 넣어야 식이 맞는다.',
      },
      {
        term: '전압분배',
        why: '직렬 소자마다 같은 전류가 흐르니, 각 소자에 옴의 법칙을 쓰면 전압이 임피던스 비율대로 나뉜다.',
      },
      {
        term: '복소수',
        why: 'V, I, Z 를 복소수로 두면 곱셈·나눗셈만으로 크기와 위상차가 한꺼번에 계산된다.',
      },
    ],
  },
  {
    term: '전압분배',
    aliases: ['voltage divider', '분압', '전압 분배', '분압법칙'],
    definition: '직렬로 연결된 소자들에 전체 전압이 임피던스 비율대로 나뉘는 것.',
    usage:
      'RC/RL 필터 출력 = Vin × (출력 소자 임피던스 ÷ 전체 임피던스). 크기는 복소수 크기로 계산한다.',
    example: 'RC 저역통과에서 C 양단 출력: |H| = X_C / √(R² + X_C²)',
    links: [
      {
        term: '옴의법칙',
        why: '직렬이라 전류가 하나로 같고, 각 소자 전압 = 그 전류 × 그 소자 임피던스라서 비율이 임피던스 비가 된다.',
      },
      {
        term: '임피던스',
        why: '나눠지는 몫이 “저항 비”가 아니라 “임피던스 비”라서, 주파수가 바뀌면 분배 결과도 바뀐다(=필터가 된다).',
      },
      {
        term: '차단주파수',
        why: '주파수를 올리며 분배비를 따라가다 출력이 1/√2 로 주는 지점이 차단주파수다.',
      },
    ],
    demo: { view: 'calc', label: '공식 계산기에서 값 넣어보기' },
  },
  {
    term: '삼각함수',
    aliases: ['trigonometry', 'sin', 'cos', 'tan', '사인', '코사인', '탄젠트'],
    definition: '직각삼각형의 변 비율(sin·cos·tan)로 각과 길이를 잇는 함수.',
    usage:
      '임피던스 삼각형(R, X, |Z|)에서 |Z|=√(R²+X²), tan φ = X/R. 페이저를 시간파형 v(t)=V·cos(ωt+φ) 로 풀 때도 쓴다.',
    example: 'cos 60° = 0.5,  sin 30° = 0.5,  tan 45° = 1',
    links: [
      {
        term: 'arctan',
        why: '삼각비로 “각 → 변의 비”를 구하는 것의 정반대, 즉 “변의 비 → 각”이 arctan.',
      },
      {
        term: '위상각',
        why: '전압·전류 페이저가 이루는 각을 다룰 때 그 성분을 sin·cos 로 분해한다.',
      },
      {
        term: '복소수',
        why: '복소수 a+jb 와 크기·각도 표현을 잇는 게 a = r·cosθ, b = r·sinθ.',
      },
    ],
  },
  {
    term: '유도성',
    aliases: ['inductive'],
    definition: '회로에서 인덕터의 영향이 커패시터보다 커서 위상각 φ > 0 인 상태.',
    usage:
      '전압이 전류보다 앞선다. X_L > X_C 이며, 주파수를 낮추면 용량성 쪽으로, 그 사이 어딘가가 공진.',
    links: [
      {
        term: '인덕터',
        why: '인덕터가 전류 상승을 늦추는 효과가 커패시터의 반대 효과를 이겨서 회로 성격이 인덕터 쪽으로 기운 상태다.',
      },
      {
        term: '위상각',
        why: '전류가 전압보다 뒤처지므로 그 시간차를 각도로 재면 φ 가 양수가 된다 — 그게 “유도성”의 정의.',
      },
      {
        term: '리액턴스',
        why: '주파수가 높아 X_L = ωL 이 X_C = 1/(ωC) 보다 커진 결과다.',
      },
    ],
  },
  {
    term: '용량성',
    aliases: ['capacitive'],
    definition: '회로에서 커패시터의 영향이 인덕터보다 커서 위상각 φ < 0 인 상태.',
    usage:
      '전압이 전류보다 뒤진다. X_C > X_L 이며, 주파수를 높이면 유도성 쪽으로, 그 사이 어딘가가 공진.',
    links: [
      {
        term: '커패시터',
        why: '커패시터가 전류를 앞세우는 효과가 인덕터의 반대 효과를 이겨서 회로 성격이 커패시터 쪽으로 기운 상태다.',
      },
      {
        term: '위상각',
        why: '전류가 전압보다 앞서므로 그 시간차를 각도로 재면 φ 가 음수가 된다 — 그게 “용량성”의 정의.',
      },
      {
        term: '리액턴스',
        why: '주파수가 낮아 X_C = 1/(ωC) 가 X_L = ωL 보다 커진 결과다.',
      },
    ],
  },
  {
    term: '직류',
    aliases: ['DC', 'direct current', '직류전원', 'DC전원', 'DC전압'],
    definition:
      '시간이 지나도 크기와 방향이 변하지 않는 전류·전압. 건전지가 대표적인 예.',
    usage:
      '이 시뮬레이터에서 DC 전원은 "주파수가 0인 전원"과 수학적으로 같다. 그래서 인덕터는 거의 단락(0Ω)처럼, 커패시터는 완전 개방(∞Ω)처럼 동작한다.',
    example: '9V 배터리 + 100Ω 저항 직렬 → 전류 = 9/100 = 90 mA, 시간이 지나도 그대로.',
    links: [
      {
        term: '저항',
        why: 'DC 정상상태에서 L은 단락, C는 개방이 되어 버리므로, 결국 저항만 전류의 크기를 결정한다 — DC 회로는 옴의 법칙 하나로 다 풀린다.',
      },
      {
        term: '인덕터',
        why: '인덕터는 "전류 변화"에만 저항한다. DC는 변화가 없으니(주파수 0) 결국 저항 0인 전선과 다를 게 없어진다.',
      },
      {
        term: '커패시터',
        why: '커패시터는 다 충전되고 나면 더 이상 전하가 안 흐른다. DC를 오래 걸어 두면 결국 전류가 0이 되어 완전히 막힌 것과 같아진다.',
      },
      {
        term: '위상각',
        why: 'DC는 전압·전류가 흔들리지 않으니 "시간차"라는 개념 자체가 없다 — 위상각이 φ=0 으로 퇴화한다.',
      },
    ],
    demo: { view: 'simulator', label: '시뮬레이터에서 DC 전원 놓아보기' },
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

export interface ResolvedLink {
  /** 이어지는 개념 */
  entry: GlossaryEntry;
  /** 왜 그렇게 연결/영향되는지 */
  why: string;
}

/**
 * 한 개념과 이어지는 다른 개념들.
 * 정방향(entry.links) + 역방향(나를 links 에 포함한 다른 entry)을 합쳐 중복 없이 돌려준다.
 * → A↔B 를 양쪽에서 다 볼 수 있어 옵시디언 백링크처럼 동작.
 */
export function linksFor(query: string): ResolvedLink[] {
  const self = findTerm(query);
  if (!self) return [];
  const seen = new Set<string>([self.term]);
  const out: ResolvedLink[] = [];

  for (const l of self.links ?? []) {
    const e = findTerm(l.term);
    if (!e || seen.has(e.term)) continue;
    seen.add(e.term);
    out.push({ entry: e, why: l.why });
  }
  for (const e of GLOSSARY) {
    if (seen.has(e.term)) continue;
    const back = (e.links ?? []).find(
      (l) => findTerm(l.term)?.term === self.term,
    );
    if (back) {
      seen.add(e.term);
      out.push({ entry: e, why: back.why });
    }
  }
  return out;
}
