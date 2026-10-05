import { gotoMath } from '../lib/nav';
import { GlossaryTerm } from './GlossaryTerm';

/**
 * 기초 개념 학습 탭.
 * 전기/교류를 처음 접하는 사람을 위한 순서 있는 입문 설명 + 그래프 읽는 법.
 * 각 절 끝에는 관련 탭으로 바로 가는 버튼을 둔다(onGoto).
 * 접이식(details/summary)이라 필요한 부분만 펼쳐 볼 수 있다.
 */
export function Basics({ onGoto }: { onGoto: (view: string) => void }) {
  return (
    <div className="basics">
      <p className="math-intro">
        전기·교류가 처음이어도 괜찮아요. 위에서부터 순서대로 펼쳐 읽으면 됩니다. 각 개념은{' '}
        <b>직접 해보기</b> 버튼으로 관련 화면에서 만져볼 수 있어요.
      </p>

      {/* 1. 전압·전류·저항 */}
      <details className="lesson" open>
        <summary>1. 전기의 기본 — 전압 · 전류 · 저항</summary>
        <div className="lesson-body">
          <p>물이 흐르는 파이프에 비유하면 쉬워요.</p>
          <ul>
            <li><b>전류(I)</b> = 흐르는 전자의 양. <em>물의 흐름</em>. 단위 A(암페어).</li>
            <li><b>전압(V)</b> = 흐르게 미는 힘. <em>물의 높이차(수압)</em>. 단위 V(볼트).</li>
            <li>
              <b><GlossaryTerm t="저항">저항(R)</GlossaryTerm></b> = 흐름을 방해하는 정도.{' '}
              <em>좁은 파이프</em>. 단위 Ω(옴).
            </li>
          </ul>
          <p className="mono">
            <GlossaryTerm t="옴의법칙">옴의 법칙</GlossaryTerm>: V = I × R (미는 힘 = 흐름 × 방해)
          </p>
        </div>
      </details>

      {/* 2. DC vs AC */}
      <details className="lesson">
        <summary>2. 직류(DC) vs 교류(AC) — 이 앱의 주인공</summary>
        <div className="lesson-body">
          <ul>
            <li>
              <b><GlossaryTerm t="직류">직류(DC)</GlossaryTerm></b>: 전류가{' '}
              <b>한 방향</b>으로만 흐름 (건전지). 물이 한쪽으로 쭉.
            </li>
            <li>
              <b>교류(AC)</b>: 미는 힘이 <b>밀었다 당겼다</b>를 반복 → 전류 방향이 계속 뒤집힘
              (벽 콘센트). 전자는 흘러가지 않고 <b>제자리에서 앞뒤로 진동</b>해요.
            </li>
          </ul>
          <p>
            시뮬레이터에서 DC 전원을 놓으면 회로 위 점들이 한 방향으로 꾸준히 흘러가고(컨베이어처럼),
            AC 전원을 놓으면 제자리에서 왔다 갔다 하다가 한 순간 전체가 같은 색이었다가 반대 색으로
            뒤집혀요. 왜 교류를 쓰냐면, 발전소에서 멀리 보낼 때 훨씬 효율적이라서.
          </p>
          <button className="ghost" onClick={() => onGoto('simulator')}>
            → 시뮬레이터에서 색점 보기
          </button>
        </div>
      </details>

      {/* 3. 사인파 읽기 */}
      <details className="lesson">
        <summary>3. 사인파 읽기 — 각도 · 주기 · 실효값 · 위상</summary>
        <div className="lesson-body">
          <p>
            교류는 <b>사인(sin) 곡선</b> 모양으로 오르내려서 "정현파 교류"라고 불러요. 교재의 식{' '}
            <span className="mono">v(t) = Vm · sin(ωt + θ)</span> 하나에 필요한 게 다 들어 있어요.
          </p>
          <ul>
            <li>
              <b>Vm</b> = 꼭대기 높이(최대값). 콘센트 220 V 는{' '}
              <GlossaryTerm t="실효값">실효값</GlossaryTerm>이고 최대값은 220 × √2 ≈ 311 V.
            </li>
            <li>
              <b>ω</b> = <GlossaryTerm t="각속도">각속도</GlossaryTerm>, 1초에 도는 각도.{' '}
              <span className="mono">ω = 2πf</span>, 한국 60 Hz 면 약 377 rad/s. 한 번 반복하는 시간이{' '}
              <GlossaryTerm t="주기">주기</GlossaryTerm> T = 1/f.
            </li>
            <li>
              각도는 도(°) 대신 <GlossaryTerm t="라디안">라디안</GlossaryTerm>으로도 써요. 360° = 2π, 90° = π/2.
            </li>
            <li>
              <b>θ</b> = 위상. <span className="mono">+θ</span> 면 기준보다 먼저 출발(앞섬),{' '}
              <span className="mono">−θ</span> 면 늦게 출발(뒤짐).
            </li>
            <li>
              같은 사인파를 <span className="mono">V∠θ</span>(<GlossaryTerm t="극형식">극형식</GlossaryTerm>),{' '}
              <span className="mono">a + jb</span>(복소수)로도 적어요. 계산이 훨씬 쉬워져서요.
            </li>
          </ul>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button className="ghost" onClick={() => gotoMath('radian')}>
              → 호도법 & 삼각함수
            </button>
            <button className="ghost" onClick={() => gotoMath('period')}>
              → 주기·각속도
            </button>
            <button className="ghost" onClick={() => gotoMath('rms')}>
              → 최대값 & 실효값
            </button>
            <button className="ghost" onClick={() => gotoMath('leadlag')}>
              → 앞섬·뒤짐
            </button>
            <button className="ghost" onClick={() => gotoMath('forms')}>
              → 표시법 변환
            </button>
            <button className="ghost" onClick={() => gotoMath('polarops')}>
              → 극형식 계산
            </button>
          </div>
        </div>
      </details>

      {/* 4. R L C */}
      <details className="lesson">
        <summary>4. 소자 3형제 — 저항 R · 인덕터 L · 커패시터 C</summary>
        <div className="lesson-body">
          <ul>
            <li>
              <b><GlossaryTerm t="저항">저항 R</GlossaryTerm></b>: 에너지를 열로 소모. 주파수와
              무관하게 똑같이 방해.
            </li>
            <li>
              <b><GlossaryTerm t="인덕터">인덕터 L</GlossaryTerm></b>(코일): 전류 <b>변화</b>를 방해.
              주파수가 높을수록(=변화가 빠를수록) 더 막아요.
            </li>
            <li>
              <b><GlossaryTerm t="커패시터">커패시터 C</GlossaryTerm></b>: 전하를 저장하는 그릇.
              주파수가 높을수록 잘 통과시켜요.
            </li>
          </ul>
          <p>
            R은 에너지를 <b>소모</b>하지만, L·C는 소모하지 않고 <b>저장했다 돌려주기</b>만 해요. 이
            차이가 교류에서 “<GlossaryTerm t="위상각">위상차</GlossaryTerm>”를 만듭니다.
          </p>
        </div>
      </details>

      {/* 5. 리액턴스 */}
      <details className="lesson">
        <summary>5. 리액턴스 — 주파수에 따라 변하는 저항</summary>
        <div className="lesson-body">
          <p>
            L과 C가 교류에서 보이는 “저항 비슷한 값”을{' '}
            <GlossaryTerm t="리액턴스">리액턴스</GlossaryTerm>(단위 Ω)라고 해요. 진짜 저항과 달리{' '}
            <b>주파수에 따라 값이 변합니다.</b>
          </p>
          <ul>
            <li className="mono">X_L = 2πfL — 주파수↑ 이면 커짐 (인덕터가 더 막음)</li>
            <li className="mono">X_C = 1/(2πfC) — 주파수↑ 이면 작아짐 (커패시터가 더 통함)</li>
          </ul>
          <button className="ghost" onClick={() => gotoMath('derivative')}>
            → 수학 기초 "미분과 AC"에서 체험
          </button>
        </div>
      </details>

      {/* 6. 임피던스 & 위상 */}
      <details className="lesson">
        <summary>6. 임피던스와 위상각 — 크기 + 시간차</summary>
        <div className="lesson-body">
          <p>
            저항 R과 리액턴스 X를 합친 “총 저항”이{' '}
            <GlossaryTerm t="임피던스">임피던스</GlossaryTerm> Z 예요. 교류에선 크기뿐 아니라{' '}
            <b>전압과 전류의 시간차</b>도 중요해서, 이걸{' '}
            <GlossaryTerm t="위상각">위상각</GlossaryTerm> φ 로 나타냅니다.
          </p>
          <ul>
            <li>
              φ &gt; 0 (<b><GlossaryTerm t="유도성">유도성</GlossaryTerm></b>): 전압이 전류보다 앞섬.{' '}
              <GlossaryTerm t="인덕터">인덕터</GlossaryTerm> 영향 큼.
            </li>
            <li>
              φ &lt; 0 (<b><GlossaryTerm t="용량성">용량성</GlossaryTerm></b>): 전압이 전류보다 뒤짐.{' '}
              <GlossaryTerm t="커패시터">커패시터</GlossaryTerm> 영향 큼.
            </li>
            <li>φ = 0: 순저항 / <GlossaryTerm t="공진">공진</GlossaryTerm>.</li>
          </ul>
          <button className="ghost" onClick={() => gotoMath('complex')}>
            → 수학 기초 "복소수 & 페이저"에서 체험
          </button>
        </div>
      </details>

      {/* 7. 공진 */}
      <details className="lesson">
        <summary>7. 공진 — L과 C가 서로 상쇄되는 순간</summary>
        <div className="lesson-body">
          <p>
            특정 주파수에서 <span className="mono">X_L = X_C</span> 가 되면 둘이 정확히 상쇄돼요. 그럼
            리액턴스가 사라지고 회로가 <b>순저항처럼</b> 동작해서 전류가 최대가 됩니다. 이걸{' '}
            <GlossaryTerm t="공진">공진</GlossaryTerm>이라 하고, 그 주파수는{' '}
            <span className="mono">f₀ = 1/(2π√(LC))</span>.
          </p>
          <button className="ghost" onClick={() => onGoto('problems')}>
            → 문제 연습에서 "공진 주파수" 풀어보기
          </button>
        </div>
      </details>

      {/* 8. 그래프 읽는 법 */}
      <details className="lesson" open>
        <summary>📊 8. 그래프 읽는 법 (제일 궁금해하신 부분)</summary>
        <div className="lesson-body">
          {/* 시간영역 파형 */}
          <h4 className="lesson-h">① 시간영역 파형 v(t)</h4>
          <p>가로축 = 시간, 세로축 = 전압(또는 전류). 물결 모양이 정현파(사인파)예요.</p>
          <svg viewBox="0 0 320 120" className="math-svg lesson-svg">
            <line x1="0" y1="60" x2="320" y2="60" className="axis" />
            <path
              d="M0,60 C20,10 40,10 60,60 C80,110 100,110 120,60 C140,10 160,10 180,60 C200,110 220,110 240,60 C260,10 280,10 300,60"
              className="wave"
            />
            {/* 진폭 표시 */}
            <line x1="50" y1="60" x2="50" y2="22" className="proj" />
            <text x="55" y="30" className="svg-label">진폭 = 세기</text>
            {/* 주기 표시 */}
            <line x1="60" y1="98" x2="180" y2="98" className="proj" />
            <text x="90" y="112" className="svg-label">주기 (1번 반복) = 주파수</text>
          </svg>
          <ul>
            <li><b>위아래 높이</b> = 진폭 (전압·전류의 세기).</li>
            <li><b>한 번 물결치고 반복되는 가로 간격</b> = 주기. 촘촘할수록 주파수가 높음.</li>
            <li>
              <b>두 곡선이 좌우로 밀린 정도</b> ={' '}
              <GlossaryTerm t="위상각">위상차</GlossaryTerm>. 예: 전류가 전압보다 왼쪽(먼저)이면{' '}
              <GlossaryTerm t="용량성">용량성</GlossaryTerm>.
            </li>
          </ul>

          {/* 페이저 */}
          <h4 className="lesson-h">② 페이저 다이어그램</h4>
          <p>정현파 하나를 <b>화살표 하나</b>로 압축한 그림이에요.</p>
          <svg viewBox="0 0 160 120" className="math-svg lesson-svg">
            <line x1="10" y1="60" x2="150" y2="60" className="axis" />
            <line x1="80" y1="10" x2="80" y2="110" className="axis" />
            <line x1="80" y1="60" x2="130" y2="30" className="phasor-anim" />
            <text x="100" y="26" className="svg-label">길이 = 크기</text>
            <path d="M80,60 A22,22 0 0,0 92,44" className="proj" fill="none" />
            <text x="94" y="58" className="svg-label">각도 = 위상</text>
          </svg>
          <ul>
            <li><b>화살표 길이</b> = 전압·전류의 크기.</li>
            <li><b>가로축(오른쪽)에서 기울어진 각도</b> = 위상.</li>
            <li>여러 화살표의 <b>각도 차이</b> = 위상차. (돌아가는 이유는 "수학 기초"에서)</li>
          </ul>

          {/* 보드 */}
          <h4 className="lesson-h">③ 보드 선도 (Bode)</h4>
          <p>주파수를 쭉 바꿔가며 출력이 어떻게 변하는지 보는 그래프. 필터 성격을 알 수 있어요.</p>
          <svg viewBox="0 0 320 120" className="math-svg lesson-svg">
            <line x1="0" y1="100" x2="320" y2="100" className="axis" />
            <path d="M10,30 L150,30 C190,30 200,70 240,90 L310,108" className="wave" />
            <line x1="150" y1="20" x2="150" y2="110" className="sweep-line" />
            <text x="155" y="18" className="svg-label">−3dB = 차단 주파수</text>
          </svg>
          <ul>
            <li><b>가로축</b> = 주파수(로그 눈금), <b>세로축</b> = 출력 크기(dB).</li>
            <li>평평한 구간 = 잘 통과, 뚝 떨어지는 구간 = 막힘.</li>
            <li>
              꺾이는 <b>−3dB 지점</b>이{' '}
              <GlossaryTerm t="차단주파수">차단 주파수 f_c</GlossaryTerm> (통과/차단의 경계).
            </li>
          </ul>

          <button className="ghost" onClick={() => onGoto('simulator')}>
            → 시뮬레이터에서 실제 그래프 3종 보기
          </button>
        </div>
      </details>

      <p className="math-note">
        더 궁금하면 파란 <b>밑줄 용어</b>를 클릭해 보세요(뜻 설명 팝업). 순서: 위 개념 → 수학 기초에서
        슬라이더로 체험 → 문제 연습으로 확인 → 역해석 연습으로 점검, 이 흐름을 추천해요.
      </p>
    </div>
  );
}
