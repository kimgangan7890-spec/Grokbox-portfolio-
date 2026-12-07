# AC Circuit Master

**An AC circuit simulator and tutor that runs entirely in the browser.** Drag resistors, inductors and capacitors onto a canvas and a complex-number modified-nodal-analysis solver recalculates phasors, current flow, waveforms and Bode plots live — no SPICE, no backend, and no API key needed for the simulator.

| | |
|---|---|
| **Editor** | R / L / C, AC and DC sources, ground and junction nodes. Click to place, drag to move, click two terminals to wire, rotate 90°, type values in engineering notation (`4.7k`, `100n`), pan / zoom / pinch, magnetic terminal snapping, full undo-redo. |
| **Solver** | Complex **modified nodal analysis (MNA)** written from scratch in TypeScript: single-frequency AC steady state plus a frequency sweep for Bode plots. Peak-amplitude phasors; singular circuits and floating nodes are reported with an explanation instead of crashing. |
| **Visualization** | Phasor diagram with rotor animation and real-axis projection; charge particles flowing through components and along wires, reversing with the AC cycle; multi-channel `v(t)` waveforms; Bode magnitude/phase. Built-in examples: RC low-pass, series RLC resonance, RL high-pass. |
| **Practice** | Deterministic problem generation (series RLC / resonance / RC / RL, chosen difficulty, 1–10 problems), step-by-step strategies, instant ±2% grading with engineering-notation parsing, and a side-by-side error analysis of common mistakes. |
| **Learn** | Fundamentals tab with 13 chapters; a **concept map drawn as a circuit schematic** (prerequisite arrows, junction dots, a real-component field guide); formula calculator (reactance, impedance, resonance, Q, bandwidth, power); a math-review tab that ties a rotating phasor to its time-domain waveform; clickable glossary terms. |
| **Optional AI** | Only free-form problems that don't fit the RLC template use an LLM — Gemini with the user's own key, stored in this browser's `localStorage` and called directly from the page. No server is involved, so nothing is sent to the author. |
| **Stack** | React 18 · TypeScript · Vite 5 · Zustand · KaTeX · PWA (manifest + service worker, offline after first load). Static build ≈75 KB gzipped. |

```bash
npm install
npm run dev      # http://localhost:5173  (Node.js 18+)
npm run build    # type-check + production build
```

Status: Phase-1 MVP complete (editor, simulation, visualization, problem practice, math review, concept map). Korean usage guide: [`USAGE.md`](USAGE.md) · deployment: [`DEPLOY.md`](DEPLOY.md) · feature notes: [`docs/`](docs/)

---

<details>
<summary><b>한국어 문서 (Korean README)</b> — 클릭해서 펼치기</summary>

AC 회로 학습 시뮬레이터. PRD `AC_Circuit_Learning_App_PRD_v2.md` 기반.

> **현재 상태: MVP 2차 (에디터 + 시뮬레이션 + 시각화 + 지능형 문제풀이 + 수학복습)**
> PRD 3.1 에디터 / 3.2 시각화에 더해, 3.4 지능형 문제 풀이 · 3.5 수학 복습 ·
> 3.7 용어 설명 · 3.10 공식 엔진을 **외부 AI·백엔드 없이** 브라우저에서 구현했습니다.
> 상단 탭으로 **회로 시뮬레이터 / 문제 연습 / AI 문제풀이 / 수학 기초 / 공식 계산기 / 역해석 연습** 6개 화면을 전환합니다.
> **PRD Phase 1(MVP)에서 API 없이 가능한 항목은 모두 구현 완료** — 결과 해석 가이드(3.9.4),
> 역해석 연습(3.9.2), 단위 자동 검증(3.8), 수학 복습 미분/적분(3.5) 포함.
> 초보자용 사용법은 `USAGE.md`, 배포 방법은 `DEPLOY.md` 참고.
>
> 표준 RLC 문제는 LLM 없이 정확히 계산되므로 API 키·네트워크·비용이 필요 없습니다.
> **자유서술형 문제(3.4.5)**만 `AI 문제풀이` 탭에서 Google Gemini를 씁니다 — 개인용으로
> 무료 API 키를 등록하면 되고(키는 이 브라우저에만 저장), 서버는 필요 없습니다.
> (이미지 문제, 학습자료→Obsidian 분석 등은 이후 Phase에서.)

## AI 문제풀이 탭 (자유서술형)

- 표준 RLC 틀에 안 맞는 문제를 한국어로 적으면 Gemini가 초보자용 단계별 풀이를 만듭니다.
- **키 발급**: <https://aistudio.google.com/apikey> 에서 무료 발급 → 탭 안 `🔑 API 키 설정`에 붙여넣기.
- 키는 `localStorage`(이 브라우저)에만 저장되고 서버로 전송되지 않습니다. 개인용이면 요금 없음.
- 모델은 `gemini-3.5-flash`(기본) / `flash-lite` / `3.8-flash` 중 선택. 한도(429)나 미지원(404)이
  나오면 다른 모델로 바꾸면 됩니다.
- AI는 산술 실수를 할 수 있어, 각 카드에 `공식 계산기` 탭 교차검증 안내가 붙습니다.
- 공개 배포 시에는 키를 프런트에 두면 안 되고 작은 서버리스 함수로 옮겨야 합니다(`DEPLOY.md` 참고).

## 실행

Node.js 18+ 필요 (이 PC에는 아직 미설치).

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 타입체크 + 프로덕션 빌드
```

## 지금 되는 것

| PRD 항목 | 구현 |
| --- | --- |
| 3.1.1 소자 | 저항 R / 인덕터 L / 커패시터 C / AC 전원 / 접지 |
| 3.1.2 상호작용 | 클릭 배치, 드래그 이동, 단자 클릭 배선, 90° 회전, 파라미터 편집(공학 단위 `4.7k`, `100n`) |
| 3.1.3 계산 엔진 | **브라우저 내장 솔버** — 복소수 기반 수정 노드 해석법(MNA)으로 단일 주파수 AC 정상상태 계산 |
| 3.2.1 페이저 다이어그램 | 노드 전압을 복소평면 벡터로, 회전자 애니메이션 + 실수축 투영 |
| 3.2.2 전류 흐름 애니메이션 | 소자 **및 연결선** 위 전하 변위를 입자로. AC라 앞뒤로 진동하며, 색은 무게중심 기준 시계/반시계로 통일 → 직렬 루프 전체가 한 몸으로 출렁이고 반주기마다 빨강↔파랑 함께 뒤집힘 |
| 3.2.3 실시간 그래프 | 시간영역 파형 v(t) 멀티채널 + 보드 선도(주파수 스윕, 크기 dB / 위상) |

내장 예제: RC 저역통과, 직렬 RLC 공진, RL 고역통과.

| PRD 항목 | 구현 (문제 연습 탭) |
| --- | --- |
| 3.4.1 예시문제 자동 생성 | 주제(직렬RLC/공진/RC/RL)·난이도·개수(1~10) 선택 → 결정적 생성 |
| 3.4.2 풀이 전략 가이드 | 각 문제에 유형별 단계 전략 표시 |
| 3.4.3 단계별 풀이 | [사용된 수학] 태그 · ⚠️ 흔한 오류 · 💡 개념 설명 |
| 3.4.3 즉시 피드백 | 각 단계 값 입력 → 공학표기(`6.28k`) 파싱 후 ±2% 채점 |
| 3.4.4 오류 분석 | ❌ 틀린 풀이 vs ✅ 맞는 풀이 + [왜 다른가] |
| 3.10 공식 엔진 | `lib/formulas.ts` — 리액턴스/임피던스/공진/Q/대역폭/전력 |
| 3.10 공식 계산기 | `components/Calculator.tsx` — R·L·C·f·V 입력 → 모든 값 즉시 계산(공식+결과) |

| PRD 항목 | 구현 (수학 기초 탭) |
| --- | --- |
| 3.5.2 복소수 & 페이저 | 슬라이더(V₀, φ) + 회전 벡터 애니메이션 ↔ 시간축 파형 연동 |
| 3.5.3 역삼각함수 | 직각삼각형(R·X·\|Z\|) 실시간, φ = arctan(X/R) |
| 3.5.1 미분과 AC | i(t) ↔ di/dt 파형, 주파수 슬라이더로 리액턴스 직관 |
| 3.7 클릭형 용어 설명 | 본문 용어 클릭 → 정의·맥락·예시 팝업 (`lib/glossary.ts`) |

## 아직 안 되는 것 (다음 단계)

- SPICE 넷리스트 변환 / 외부 ngspice·CircuitLab API 연동 (과도 분석)
- 능동소자: 다이오드, 트랜지스터(BJT/FET), OP-AMP
- 회로 저장/불러오기는 JSON 파일 수동 내보내기/가져오기만 지원(클라우드 동기화·여러 회로 목록 관리는 아직)
- 3.3 학습 자료 업로드 → Claude 분석 → Obsidian 내보내기 (LLM/백엔드 필요)
- (완료) 3.4.5 이미지 문제 — `AI 문제풀이` 탭의 "📷 사진으로 문제 넣기" (docs/MVP-사진-문제-뽑기.md)
- 3.9 개인화 학습 경로(약점 진단, 복습 스케줄)
- 직교 배선 라우팅(현재는 직선 연결만)

## 편집기 기능 (2026-09-16 추가)

- **팬/줌**: 빈 캔버스 드래그로 이동, 마우스 휠/두 손가락 핀치로 확대·축소, 우하단 버튼(`−``100%``+``⤢맞춤`)
- **자석 단자 연결**: 소자를 드래그하다 다른 소자 단자와 가까워지면(12 SVG단위 이내) 자동으로 정렬·배선 연결
- **되돌리기/다시하기**: 배치·이동·회전·삭제·배선·값수정 전부 `Ctrl+Z` / `Ctrl+Shift+Z`(또는 툴바 버튼)로 되돌림
- **접점(Junction)**: 배선 여러 개가 한 점에서 만나야 할 때 쓰는 소자. 단자 하나에 배선을 몇 개든 연결 가능
- **DC 전원**: 배터리 기호의 직류 전원 소자. 내부적으로 "주파수 0인 전원"과 수학적으로 동일(인덕터=거의 단락, 커패시터=완전 개방)하게 풀림. **AC 전원과 한 회로에 같이 쓸 수는 없음**(중첩의 원리 미지원, 섞으면 안내 메시지)

## 구조

```
src/
  lib/
    complex.ts     복소수 연산
    linalg.ts      복소 선형연립방정식 (부분 피벗 가우스 소거)
    netlist.ts     스키매틱 → 노드 리스트 (union-find)
    mna.ts         수정 노드 해석법 AC 솔버 + 보드 스윕
    units.ts       공학 단위 파싱/포맷
    geometry.ts    소자 좌표/단자/회전
    examples.ts    내장 예제 회로
    useClock.ts    애니메이션 시계 훅
    formulas.ts    AC 공식 엔진 (리액턴스/임피던스/공진/Q/전력)
    problems.ts    결정적 문제 생성 + 단계별 풀이 + 즉시 피드백 채점
    glossary.ts    클릭형 용어 사전
  store/
    circuitStore.ts  zustand 상태 (편집 시 자동 재계산)
  components/
    Toolbar / Palette / Canvas / CircuitSymbol / Inspector
    ResultsPanel / PhasorDiagram / Waveforms / BodePlot
    ProblemSolver   문제 연습 탭 (3.4)
    MathReview      수학 기초 탭 (3.5)
    Calculator      공식 계산기 탭 (3.10)
    GlossaryTerm    용어 팝업 (3.7)
```

## 솔버 메모

- 전압/전류 페이저는 **peak 진폭** 기준 (`Vrms = Vp/√2` 는 표에서 별도 표기).
- 전류 방향 기준: 각 소자의 단자 0 → 단자 1. 전원은 + 단자에서 나오는 전류가 +.
- 접지(GND) 소자가 없으면 기준 전위가 없어 계산 불가 — 경고 표시.
- 떠 있는 노드/열리지 않은 루프는 특이 행렬 → "회로를 풀 수 없습니다" 경고.

</details>
