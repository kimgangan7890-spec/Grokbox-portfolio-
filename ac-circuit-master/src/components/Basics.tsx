import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { clearPending, gotoChapter, gotoMath, peekPending } from '../lib/nav';
import { ConceptMap } from './ConceptMap';
import { GlossaryTerm } from './GlossaryTerm';

/**
 * 기초 개념 학습 탭.
 * 전기/교류를 처음 접하는 사람을 위한 입문 설명. "목차별 문제"와 같은 목차(1, 2, 3-1 … 8)로 나눠서
 * 절마다 ① 쉬운 설명 ② 핵심 공식 ③ 시험 함정 ④ 관련 수학 기초 ⑤ 그 장 문제 풀기 로 이어지게 한다.
 * 목차별 문제의 "📖 기초 개념 6-2절" 버튼(gotoBasics)으로 들어오면 그 절을 펼치고 그 위치로 스크롤한다.
 */

interface SecProps {
  /** 목차 번호 ('6-2' 등) — gotoBasics 로 찾아오는 키 */
  no: string;
  title: string;
  /** 연결할 목차별 문제 장 id */
  chapter?: string;
  math?: { sub: string; label: string }[];
  openNo: string | null;
  defaultOpen?: boolean;
  children: ReactNode;
}

function Sec({ no, title, chapter, math, openNo, defaultOpen, children }: SecProps) {
  const ref = useRef<HTMLDetailsElement>(null);
  const target = openNo === no;
  // DOM 에 펼친 상태가 반영된 직후(그리기 전) 바로 스크롤 — 프레임 콜백에 의존하지 않아 숨은 탭에서도 동작
  useLayoutEffect(() => {
    if (target) ref.current?.scrollIntoView({ block: 'start' });
  }, [target]);
  return (
    <details className="lesson" id={`basic-${no}`} ref={ref} open={target || defaultOpen || undefined}>
      <summary>
        <span className="lesson-no">{no}</span> {title}
      </summary>
      <div className="lesson-body">
        {children}
        {(math?.length || chapter) && (
          <div className="lesson-links">
            {math?.map((m) => (
              <button key={m.sub} type="button" className="ghost" onClick={() => gotoMath(m.sub)}>
                📐 {m.label}
              </button>
            ))}
            {chapter && (
              <button type="button" className="ghost" onClick={() => gotoChapter(chapter)}>
                ✏️ {no}장 문제 풀기
              </button>
            )}
          </div>
        )}
      </div>
    </details>
  );
}

/** 공식 표: [이름, 식, 메모] */
function Formulas({ rows }: { rows: [ReactNode, string, ReactNode?][] }) {
  return (
    <table className="results calc-results lesson-table">
      <tbody>
        {rows.map(([name, eq, memo], i) => (
          <tr key={i}>
            <td>{name}</td>
            <td className="mono">{eq}</td>
            {memo !== undefined && <td className="lesson-memo">{memo}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Trap({ children }: { children: ReactNode }) {
  return <p className="lesson-trap">⚠️ {children}</p>;
}

export function Basics({ onGoto }: { onGoto: (view: string) => void }) {
  const openNo = useRef(peekPending('basics')).current;
  useEffect(() => {
    clearPending('basics');
  }, []);

  return (
    <div className="basics">
      <p className="math-intro">
        전기·교류가 처음이어도 괜찮아요. 위에서부터 순서대로 펼쳐 읽으면 됩니다. 번호는 <b>목차별 문제</b>와
        같아서, 절 끝의 <b>✏️ 문제 풀기</b>로 바로 확인할 수 있어요. 파란 밑줄 용어는 누르면 뜻이 나와요.
      </p>

      <ConceptMap />

      {/* 1 */}
      <Sec no="1" title="전기의 기본 — 전압 · 전류 · 저항" chapter="basic" openNo={openNo} defaultOpen>
        <p>물이 흐르는 파이프에 비유하면 쉬워요.</p>
        <ul>
          <li>
            <b>전류(I)</b> = 흐르는 전자의 양. <em>물의 흐름</em>. 단위 A(암페어).
          </li>
          <li>
            <b>전압(V)</b> = 흐르게 미는 힘. <em>물의 높이차(수압)</em>. 단위 V(볼트).
          </li>
          <li>
            <b>
              <GlossaryTerm t="저항">저항(R)</GlossaryTerm>
            </b>{' '}
            = 흐름을 방해하는 정도. <em>좁은 파이프</em>. 단위 Ω(옴).
          </li>
        </ul>
        <Formulas
          rows={[
            [<GlossaryTerm t="옴의법칙">옴의 법칙</GlossaryTerm>, 'V = I × R', '미는 힘 = 흐름 × 방해'],
            ['예', '12 V ÷ 4 Ω = 3 A', '저항이 같으면 전압 2배 → 전류 2배'],
          ]}
        />
      </Sec>

      {/* 2 */}
      <Sec no="2" title="직류(DC) vs 교류(AC) — 이 앱의 주인공" chapter="dcac" openNo={openNo}>
        <ul>
          <li>
            <b>
              <GlossaryTerm t="직류">직류(DC)</GlossaryTerm>
            </b>
            : 전류가 <b>한 방향</b>으로만 흐름 (건전지). 물이 한쪽으로 쭉.
          </li>
          <li>
            <b>교류(AC)</b>: 미는 힘이 <b>밀었다 당겼다</b>를 반복 → 전류 방향이 계속 뒤집힘 (벽 콘센트, 한국은 1초에
            60번 = 60 Hz). 전자는 흘러가지 않고 <b>제자리에서 앞뒤로 진동</b>해요.
          </li>
        </ul>
        <p>
          시뮬레이터에서 DC 전원을 놓으면 회로 위 점들이 한 방향으로 꾸준히 흘러가고(컨베이어처럼), AC 전원을 놓으면
          제자리에서 왔다 갔다 해요. 교류를 쓰는 이유는 변압기로 전압을 쉽게 바꿔, 멀리 보낼 때 손실을 줄일 수 있어서예요.
        </p>
        <button className="ghost" onClick={() => onGoto('simulator')}>
          → 시뮬레이터에서 색점 보기
        </button>
      </Sec>

      {/* 3-1 */}
      <Sec
        no="3-1"
        title="사인파 읽기 — 각도 · 주기 · 위상"
        chapter="sine"
        openNo={openNo}
        math={[
          { sub: 'map', label: '한 값 여러 표현' },
          { sub: 'radian', label: '호도법' },
          { sub: 'period', label: '주기·각속도' },
          { sub: 'leadlag', label: '앞섬·뒤짐' },
        ]}
      >
        <p>
          교류는 <b>사인(sin) 곡선</b> 모양으로 오르내려서 "정현파 교류"라고 불러요. 교재의 식{' '}
          <span className="mono">v(t) = Vm · sin(ωt + θ)</span> 하나에 필요한 게 다 들어 있어요.
        </p>
        <Formulas
          rows={[
            ['Vm', '최대값(꼭대기 높이)', 'sin 앞의 숫자'],
            [<GlossaryTerm t="각속도">ω 각속도</GlossaryTerm>, 'ω = 2πf', '60 Hz → 약 377 rad/s'],
            [<GlossaryTerm t="주기">주기 T</GlossaryTerm>, 'T = 1/f', '60 Hz → 약 16.7 ms'],
            [<GlossaryTerm t="라디안">라디안</GlossaryTerm>, '360° = 2π, 180° = π, 90° = π/2', ''],
            ['θ 위상', '+θ 앞섬 / −θ 뒤짐', '기준보다 먼저·늦게 출발'],
          ]}
        />
        <p>
          돌아가는 화살표(회전벡터)를 옆에서 보면 그 높이가 사인파예요. <b>📐 한 값 여러 표현</b>에서 화살표와 파형이
          이어지는 모습을 볼 수 있어요.
        </p>
      </Sec>

      {/* 3-2 */}
      <Sec
        no="3-2"
        title="평균값 · 실효값 · 파고율 · 파형률"
        chapter="sine-factor"
        openNo={openNo}
        math={[
          { sub: 'rms', label: '최대값 & 실효값' },
          { sub: 'factors', label: '파형별 평균·실효값' },
        ]}
      >
        <ul>
          <li>
            <b>평균값</b> = 면적 ÷ 시간. 사인파처럼 위아래가 같으면 한 주기 평균이 0이라 <b>반주기</b>로 평균해요.
          </li>
          <li>
            <b>
              <GlossaryTerm t="실효값">실효값</GlossaryTerm>
            </b>{' '}
            = 같은 저항에서 같은 열을 내는 직류 값. 콘센트 220 V 는 실효값(최대값은 약 311 V).
          </li>
          <li>
            <GlossaryTerm t="파고율">파고율</GlossaryTerm> = 최대값 ÷ 실효값,{' '}
            <GlossaryTerm t="파형률">파형률</GlossaryTerm> = 실효값 ÷ 평균값.
          </li>
        </ul>
        <table className="results calc-results lesson-table">
          <thead>
            <tr>
              <th>파형</th>
              <th>실효값</th>
              <th>평균값</th>
              <th>파고율</th>
              <th>파형률</th>
            </tr>
          </thead>
          <tbody className="mono">
            <tr><td>사인파</td><td>Vm/√2</td><td>2Vm/π</td><td>√2</td><td>1.11</td></tr>
            <tr><td>반파 사인파</td><td>Vm/2</td><td>Vm/π</td><td>2</td><td>1.57</td></tr>
            <tr><td>구형파</td><td>Vm</td><td>Vm</td><td>1</td><td>1</td></tr>
            <tr><td>반파 구형파</td><td>Vm/√2</td><td>Vm/2</td><td>√2</td><td>1.414</td></tr>
            <tr><td>삼각파</td><td>Vm/√3</td><td>Vm/2</td><td>√3</td><td>1.155</td></tr>
          </tbody>
        </table>
        <Trap>
          반파는 평균값 × 1/2, 실효값 × 1/√2. 한 주기 중 1/n 만 있는 파형은 실효값 × √(1/n). "평균값 × 1.11 = 실효값"은
          사인파에서만 맞아요.
        </Trap>
      </Sec>

      {/* 3-3 */}
      <Sec
        no="3-3"
        title="페이저와 복소수 계산"
        chapter="sine-complex"
        openNo={openNo}
        math={[
          { sub: 'forms', label: '정현파 표시법' },
          { sub: 'polarops', label: '극형식 사칙연산' },
          { sub: 'complex', label: '복소수 & 페이저' },
        ]}
      >
        <p>
          같은 사인파를 화살표 하나(페이저)로 적으면 계산이 쉬워져요. 크기(보통 실효값)와 각도만 남기는 거예요.
        </p>
        <Formulas
          rows={[
            [<GlossaryTerm t="극형식">극형식</GlossaryTerm>, 'V∠θ', '크기와 각도'],
            [<GlossaryTerm t="복소수">직각좌표형</GlossaryTerm>, 'a + jb', 'a = V·cosθ, b = V·sinθ'],
            ['되돌리기', 'V = √(a² + b²), θ = arctan(b/a)', 'a 가 음수면 θ 에 180° 보정'],
            ['지수형', 'V·e^(jθ)', 'e^(jθ) = cosθ + j·sinθ'],
            ['j', 'j² = −1, 1/j = −j', 'j 를 곱하면 90° 회전'],
          ]}
        />
        <Trap>
          곱셈·나눗셈은 극형식(크기 곱하고 각도 더하기), 덧셈·뺄셈은 직각좌표형(실수부끼리, 허수부끼리)으로 해야 쉬워요.
          극형식끼리 크기를 그냥 더하면 틀려요.
        </Trap>
      </Sec>

      {/* 4-1 */}
      <Sec
        no="4-1"
        title="소자 3형제 — 성질 · 단위 · 에너지"
        chapter="rlc"
        openNo={openNo}
        math={[{ sub: 'derivative', label: '미분과 AC' }]}
      >
        <ul>
          <li>
            <b>
              <GlossaryTerm t="저항">저항 R</GlossaryTerm>
            </b>
            : 에너지를 <b>열로 소모</b>. 주파수와 무관.
          </li>
          <li>
            <b>
              <GlossaryTerm t="인덕터">인덕터 L</GlossaryTerm>
            </b>
            (코일): 전류의 <b>변화</b>를 방해. 에너지를 자기장에 저장.
          </li>
          <li>
            <b>
              <GlossaryTerm t="커패시터">커패시터 C</GlossaryTerm>
            </b>
            : 전하를 저장하는 그릇. 에너지를 전기장에 저장.
          </li>
        </ul>
        <Formulas
          rows={[
            ['R 전압·전류', 'v = R·i', '컨덕턴스 G = 1/R [S]'],
            ['L 전압', 'v = L·di/dt', '자속 Φ = L·I'],
            ['C 전류', 'i = C·dv/dt', '전하 Q = C·V'],
            ['R 이 쓰는 열', 'W = I²·R·t = V²·t/R', '소모'],
            ['L 저장 에너지', 'W = ½·L·I²', '저장했다 돌려줌'],
            ['C 저장 에너지', 'W = ½·C·V²', '저장했다 돌려줌'],
          ]}
        />
        <Trap>
          직류에서 오래 지나면 L 은 <b>전선(단락)</b>, C 는 <b>끊긴 것(개방)</b>처럼 돼요. 전류 2배 → L 에너지는 4배(제곱).
        </Trap>
      </Sec>

      {/* 4-2 */}
      <Sec
        no="4-2"
        title="소자의 응답 — 전압과 전류의 위상"
        chapter="rlc-response"
        openNo={openNo}
        math={[{ sub: 'phase', label: 'R·L·C 위상 관계' }]}
      >
        <p>
          교류를 걸면 R·L·C 는 전류가 흐르는 "타이밍"이 서로 달라요. 이 차이가 교류 회로의 핵심인{' '}
          <GlossaryTerm t="위상각">위상차</GlossaryTerm>를 만들어요.
        </p>
        <Formulas
          rows={[
            ['R 만', '전류 = 전압과 같은 위상(동상)', 'I = V/R'],
            ['L 만', '전류가 90° 뒤짐(지상)', 'I = V/X_L'],
            ['C 만', '전류가 90° 앞섬(진상)', 'I = V/X_C = ωC·V'],
          ]}
        />
        <p>
          이유: L 의 전압은 전류의 <b>미분</b>(sin 을 미분하면 cos = 90° 앞선 모양)이라 전압이 먼저 나오고, C 의 전류는
          전압의 미분이라 전류가 먼저 나와요. 외우는 법: <b>"ELI the ICE man"</b> — L 에선 E(전압)가 I 보다 먼저, C 에선
          I 가 E 보다 먼저.
        </p>
      </Sec>

      {/* 5 */}
      <Sec
        no="5"
        title="리액턴스 — 주파수에 따라 변하는 저항"
        chapter="reactance"
        openNo={openNo}
        math={[{ sub: 'derivative', label: '미분과 AC' }]}
      >
        <p>
          L 과 C 가 교류에서 보이는 "저항 비슷한 값"이 <GlossaryTerm t="리액턴스">리액턴스</GlossaryTerm>(단위 Ω)예요.
          진짜 저항과 달리 <b>주파수에 따라 변합니다.</b>
        </p>
        <Formulas
          rows={[
            ['유도 리액턴스', 'X_L = ωL = 2πfL', '주파수 ↑ → 커짐'],
            ['용량 리액턴스', 'X_C = 1/(ωC) = 1/(2πfC)', '주파수 ↑ → 작아짐'],
            ['복소수로', '인덕터 +jX_L, 커패시터 −jX_C', '1/(jωC) = −j/(ωC) (1/j = −j)'],
          ]}
        />
        <Trap>
          주파수 2배 → X_L 2배, X_C 절반. 직류(f = 0)면 X_L = 0(단락), X_C = ∞(개방).
        </Trap>
      </Sec>

      {/* 6-1 */}
      <Sec
        no="6-1"
        title="직렬 회로 — 임피던스와 위상각"
        chapter="impedance"
        openNo={openNo}
        math={[
          { sub: 'arctan', label: '역삼각함수 & 위상각' },
          { sub: 'complex', label: '복소수 & 페이저' },
        ]}
      >
        <p>
          직렬은 <b>전류가 같고</b>, 소자 전압을 <b>벡터로 더해요</b>. R·L·C 를 합친 "총 저항"이{' '}
          <GlossaryTerm t="임피던스">임피던스</GlossaryTerm> Z 예요.
        </p>
        <Formulas
          rows={[
            ['임피던스', 'Z = R + j(X_L − X_C)', 'L 은 +j, C 는 −j 라 서로 상쇄'],
            ['크기', '|Z| = √(R² + (X_L − X_C)²)', '예: 3 + j4 → 5 Ω'],
            ['전압 벡터합', 'V = √(V_R² + (V_L − V_C)²)', '6 V, 8 V → 10 V (14 V 아님)'],
            [<GlossaryTerm t="위상각">위상각</GlossaryTerm>, 'θ = arctan(X/R) = arctan((V_L − V_C)/V_R)', ''],
            [<GlossaryTerm t="역률">역률</GlossaryTerm>, 'cosθ = R/|Z| = V_R/V', ''],
          ]}
        />
        <ul>
          <li>
            X_L 이 크면 <GlossaryTerm t="유도성">유도성</GlossaryTerm>: 전압이 앞서고 전류가 뒤짐.
          </li>
          <li>
            X_C 가 크면 <GlossaryTerm t="용량성">용량성</GlossaryTerm>: 전류가 앞섬.
          </li>
        </ul>
        <Trap>소자 전압을 숫자 그대로 더하면 틀려요. 위상이 달라서 벡터(피타고라스)로 더해야 해요.</Trap>
      </Sec>

      {/* 6-2 */}
      <Sec
        no="6-2"
        title="병렬 회로 — 어드미턴스 · 전류 벡터합"
        chapter="parallel"
        openNo={openNo}
        math={[{ sub: 'arctan', label: '역삼각함수 & 위상각' }]}
      >
        <p>
          병렬은 반대로 <b>전압이 같고</b>, 소자 전류를 <b>벡터로 더해요</b>. 그래서 임피던스 대신 그 역수인{' '}
          <GlossaryTerm t="어드미턴스">어드미턴스</GlossaryTerm> Y = 1/Z 를 쓰면 그냥 더하면 돼서 편해요.
        </p>
        <Formulas
          rows={[
            ['어드미턴스', 'Y = 1/Z = G + jB', 'G 컨덕턴스, B 서셉턴스, 단위 S'],
            ['R·L·C 병렬', 'Y = 1/R + j(1/X_C − 1/X_L)', '부호가 임피던스와 반대'],
            ['전류 벡터합', 'I = √(I_R² + (I_C − I_L)²)', '4 A, 3 A → 5 A'],
            ['위상각', 'θ = arctan(R/X) = arctan(I_X/I_R)', '직렬과 반대'],
            ['역률', 'cosθ = I_R/I = G/Y = X/√(R² + X²)', '직렬과 반대'],
          ]}
        />
        <table className="results calc-results lesson-table">
          <thead>
            <tr>
              <th></th>
              <th>직렬</th>
              <th>병렬</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>같은 것</td><td>전류</td><td>전압</td></tr>
            <tr><td>더하는 것</td><td>전압 (벡터)</td><td>전류 (벡터)</td></tr>
            <tr><td>위상각</td><td className="mono">arctan(X/R)</td><td className="mono">arctan(R/X)</td></tr>
            <tr><td>역률</td><td className="mono">R/√(R²+X²)</td><td className="mono">X/√(R²+X²)</td></tr>
          </tbody>
        </table>
        <Trap>병렬에선 리액턴스가 <b>작은</b> 소자 쪽 전류가 커요. I_L &gt; I_C 이면 유도성(전류 뒤짐).</Trap>
      </Sec>

      {/* 7-1 */}
      <Sec no="7-1" title="직렬 공진 — L 과 C 가 서로 상쇄되는 순간" chapter="resonance" openNo={openNo}>
        <p>
          특정 주파수에서 <span className="mono">X_L = X_C</span> 가 되면 둘이 정확히 상쇄돼 회로가 <b>순저항처럼</b>{' '}
          동작해요. 이게 <GlossaryTerm t="공진">공진</GlossaryTerm>.
        </p>
        <Formulas
          rows={[
            ['조건', '허수부 = 0 (X_L = X_C)', ''],
            ['공진 주파수', 'f₀ = 1/(2π√(LC))', 'ω₀ = 1/√(LC)'],
            ['임피던스', 'Z = R (최소)', ''],
            ['전류', 'I = V/R (최대)', ''],
            [
              <GlossaryTerm t="품질계수">전압 확대율 Q</GlossaryTerm>,
              'Q = V_L/V = ωL/R = 1/(ωCR) = (1/R)√(L/C)',
              'L·C 전압이 전원의 Q 배',
            ],
          ]}
        />
        <Trap>
          공진보다 낮은 주파수에선 X_C 가 커서 용량성, 높은 주파수에선 X_L 이 커서 유도성. 공진이 아닐 때 X_L/R 을
          "전압 확대율"이라 부르면 안 돼요.
        </Trap>
        <button className="ghost" onClick={() => onGoto('problems')}>
          → 문제 연습에서 "공진" 단계별 풀이 보기
        </button>
      </Sec>

      {/* 7-2 */}
      <Sec no="7-2" title="병렬 공진 — 전류 확대와 임피던스 최대" chapter="resonance-par" openNo={openNo}>
        <p>
          병렬도 허수부(서셉턴스)가 0 이 되면 공진이고, 주파수는 직렬과 같아요. 하지만 결과는 <b>반대</b>예요.
        </p>
        <table className="results calc-results lesson-table">
          <thead>
            <tr>
              <th></th>
              <th>직렬 공진</th>
              <th>병렬 공진</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>공진 주파수</td><td className="mono">1/(2π√(LC))</td><td className="mono">1/(2π√(LC)) (같음)</td></tr>
            <tr><td>임피던스</td><td>최소 (= R)</td><td>최대 (= R)</td></tr>
            <tr><td>전원 전류</td><td>최대</td><td>최소</td></tr>
            <tr><td>확대되는 것</td><td>L·C 전압</td><td>L·C 전류</td></tr>
            <tr><td>Q</td><td className="mono">(1/R)√(L/C)</td><td className="mono">R√(C/L)</td></tr>
          </tbody>
        </table>
        <Trap>병렬 공진에서 전원 전류는 최소지만, L 과 C 사이에선 전원 전류의 Q 배 전류가 오가요.</Trap>
      </Sec>

      {/* 8 */}
      <Sec no="8" title="📊 그래프 읽는 법 — 파형 · 페이저 · 보드 선도" chapter="filter" openNo={openNo}>
        <h4 className="lesson-h">① 시간영역 파형 v(t)</h4>
        <p>가로축 = 시간, 세로축 = 전압(또는 전류). 물결 모양이 정현파(사인파)예요.</p>
        <svg viewBox="0 0 320 120" className="math-svg lesson-svg">
          <line x1="0" y1="60" x2="320" y2="60" className="axis" />
          <path
            d="M0,60 C20,10 40,10 60,60 C80,110 100,110 120,60 C140,10 160,10 180,60 C200,110 220,110 240,60 C260,10 280,10 300,60"
            className="wave"
          />
          <line x1="50" y1="60" x2="50" y2="22" className="proj" />
          <text x="55" y="30" className="svg-label">
            진폭 = 세기
          </text>
          <line x1="60" y1="98" x2="180" y2="98" className="proj" />
          <text x="90" y="112" className="svg-label">
            주기 (1번 반복) = 주파수
          </text>
        </svg>
        <ul>
          <li>
            <b>위아래 높이</b> = 진폭 (전압·전류의 세기).
          </li>
          <li>
            <b>한 번 물결치고 반복되는 가로 간격</b> = 주기. 촘촘할수록 주파수가 높음.
          </li>
          <li>
            <b>두 곡선이 좌우로 밀린 정도</b> = <GlossaryTerm t="위상각">위상차</GlossaryTerm>. 예: 전류가 전압보다
            왼쪽(먼저)이면 <GlossaryTerm t="용량성">용량성</GlossaryTerm>.
          </li>
        </ul>

        <h4 className="lesson-h">② 페이저 다이어그램</h4>
        <p>
          정현파 하나를 <b>화살표 하나</b>로 압축한 그림이에요.
        </p>
        <svg viewBox="0 0 160 120" className="math-svg lesson-svg">
          <line x1="10" y1="60" x2="150" y2="60" className="axis" />
          <line x1="80" y1="10" x2="80" y2="110" className="axis" />
          <line x1="80" y1="60" x2="130" y2="30" className="phasor-anim" />
          <text x="100" y="26" className="svg-label">
            길이 = 크기
          </text>
          <path d="M80,60 A22,22 0 0,0 92,44" className="proj" fill="none" />
          <text x="94" y="58" className="svg-label">
            각도 = 위상
          </text>
        </svg>
        <ul>
          <li>
            <b>화살표 길이</b> = 전압·전류의 크기. 문제에선 원 눈금으로 길이를 읽어요.
          </li>
          <li>
            <b>가로축(오른쪽)에서 기울어진 각도</b> = 위상. 여러 화살표의 각도 차이 = 위상차.
          </li>
        </ul>

        <h4 className="lesson-h">③ 보드 선도 (Bode)</h4>
        <p>주파수를 쭉 바꿔가며 출력이 어떻게 변하는지 보는 그래프. 필터 성격을 알 수 있어요.</p>
        <svg viewBox="0 0 320 120" className="math-svg lesson-svg">
          <line x1="0" y1="100" x2="320" y2="100" className="axis" />
          <path d="M10,30 L150,30 C190,30 200,70 240,90 L310,108" className="wave" />
          <line x1="150" y1="20" x2="150" y2="110" className="sweep-line" />
          <text x="155" y="18" className="svg-label">
            −3dB = 차단 주파수
          </text>
        </svg>
        <ul>
          <li>
            <b>가로축</b> = 주파수(로그 눈금), <b>세로축</b> = 출력 크기(dB).
          </li>
          <li>평평한 구간 = 잘 통과, 뚝 떨어지는 구간 = 막힘.</li>
          <li>
            꺾이는 <b>−3 dB 지점</b>이 <GlossaryTerm t="차단주파수">차단 주파수 f_c</GlossaryTerm> (통과/차단의 경계).
            RC 필터는 f_c = 1/(2πRC).
          </li>
        </ul>
        <button className="ghost" onClick={() => onGoto('simulator')}>
          → 시뮬레이터에서 실제 그래프 3종 보기
        </button>
      </Sec>

      <p className="math-note">
        추천 순서: 위 개념 → 📐 수학 기초에서 슬라이더로 체험 → ✏️ 목차별 문제로 확인 → 📒 오답노트로 복습.
      </p>
    </div>
  );
}
