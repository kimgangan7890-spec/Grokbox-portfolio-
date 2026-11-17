# 일정모아 디자인 렌더링 계약 v1 — 축1 P0-A

PRD_v2 WP-3/4/5/9, SNAP-1~3, DEP-1의 구현 규칙이다. 미결정 DQ를 승인한 문서가 아니다. `src/lib/design/document.js`가 웹의 읽기/직렬화 경계이고 Android `DesignDocument.kt`가 같은 허용 목록을 읽는다. 디자인 저장·보관함·공유·적용 UI는 P0-B이다.

## 입력과 데이터 경계

- `schema=ilmoa.design`, `version=1`, `minRenderer=1`, `canvas={frameW:1000,frameH:2000,fit:"contain",bleed}`, `assets`, `layers`.
- 공통 요소 속성은 `id/type/x/y/w/h/rot/opacity/visible/locked/name`. `layers[0]`이 맨 뒤다. 잠금은 편집 선택에만 영향을 준다. 숨김은 그리지 않는다.
- P0 요소: `bg`, `clock.digital`, `clock.analog`, `ring24`, `text`, `bind.text`, `image`, `shape`, `path`. P1 요소·속성은 아래 "축1 P1 추가 규칙"을 따른다. 알려진 구조의 잘못된 값은 문서 전체 실패로 처리한다. 알 수 없는 종류/속성은 버린다. 미래 버전/minRenderer는 경고와 함께 아는 필드를 읽는다. 옛 형식 버전도 그대로 읽고, 저장은 항상 현재 형식 버전(지금 2)으로 정규화한다(PRD WP-5 버전 규칙 4).
- 디자인은 읽을 때도 쓸 때도 허용 필드만 새로 만든다. 계산 결과, 스냅샷, 원본 일정, 계정·기기 정보, 검사 결과, 편집 캐시는 들어갈 자리가 없다. `author.nick`만 허용한다. 고정 글자·이름·사진에 사람이 직접 쓴 개인정보는 자동 제거할 수 없다(S8). P0-B 공유 확인에서 모든 고정 글자와 이미지 목록을 보여 줘야 한다.
- S3 미리보기/비교 자료는 고정 가짜 일정만 사용한다. 미리보기 화면은 내 일정 저장소를 읽지 않는다. 시계는 현재 기기 시각이며 같은 시각 비교 fixture는 시간을 고정한다.
- S4 이미지는 디코드→새 캔버스→WebP로 재인코딩한다. 새 영숫자 파일명만 사용하며 원본 메타데이터/파일명을 복사하지 않는다. 렌더러는 파일을 읽기만 하며 재인코딩/쓰기/네트워크/일정 로그를 하지 않는다.
- 꾸러미 검사 API는 압축 해제 전에 엔트리/크기를 검사한다. ZIP 구현은 P0-B이다. 8MiB 압축, 32MiB 해제, 이미지 12개, 레이어 60개. 경로는 `design.json`, `thumb.webp`, `assets/[A-Za-z0-9]+.webp`만 허용하며 중복·링크·디렉터리를 거절한다. 디코드 크기/형식/바이트 길이/SHA-256을 확인한다. 누락·손상 자산은 해당 꾸밈만 생략한다.
- TODO(결정필요): PRD에 수치가 없는 고정 글자 1000자, 레이어 이름 80자, 자유선 레이어당 20000점/200획, 좌표 ±10000, 안전 여백 40, 기본 스타일은 제한적인 임시값이다. 이미지 긴 변 2048, 입력 디코드 최대 32M 픽셀로 메모리를 제한한다.

## 좌표와 명령 목록

`scale=min(width/1000,height/2000)`, `offset=((width-1000*scale)/2,(height-2000*scale)/2)`.
`x/y`는 중심, 양수 회전은 중심 기준 시계 방향이다. 모든 레이어는 중심으로 이동한 뒤 회전하며 안의 명령은 요소 중심 기준 좌표를 쓴다. `path.points`만 요소 왼쪽 위 기준 좌표로 저장하고 계획 생성 시 반폭/반높이를 뺀다(PRD 예시 path x=0은 중심 규칙보다 우선하지 않는다).

계획 JSON은 `version`, `viewport`, `snapshotStatus`, `clockCheck`, `next`, `commands`이다. 명령은 `op=layer`와 그 안의 `items`(rect/ellipse/line/arc/text/image/polyline)로 구성한다. 배경은 화면 전체 좌표로 작성한다. 최상위 안전 시계도 화면 좌표이며 마지막 명령이다. 나머지 레이어는 `x/y/scale/rot/opacity` 변환을 받는다. 기하 수치는 소수점 6자리로 고정한다. JSON 필드/명령 순서 및 수치가 두 구현의 자동 비교 기준이다.

색은 불투명 `#RRGGBB`만 허용하고 레이어 알파를 source-over로 합성한다. 모든 선 끝/모서리는 round, 호는 위가 0분이며 시계 방향이다. 네이티브 arc는 `start=minute/4-90`도, `sweep=duration/4`도. 1440분은 완전한 한 바퀴다. 이동 호는 점선 `[8,8]`, 준비는 `[2,8]`, 나머지는 실선이다. `ring.js` polar와 같은 원 좌표를 쓴다.

TODO(결정필요): 선언된 크기 밖의 자유선·굵은 테두리가 검사 상자를 벗어나 시계를 가리지 않도록 배경 외 레이어는 자기 사각형으로 clip한다. 링의 below 문구만 아래 120만큼 clip/가림 상자를 확장한다. Android는 WindowInsets/화면 cutout의 최대 여백을 안전 여백에 추가하고 크기 변경과 같이 재검사한다.

## 요소별 그리기

| 요소 | 규칙 |
|---|---|
| bg | 단색, 위→아래 2색 gradient, 이미지 cover. contain 여백까지 실제 화면 전체를 덮는다. 레이어 순서/visible/opacity는 그대로 적용한다. |
| clock.digital | 기기 분 시각 HH:mm 또는 오전/오후 h:mm. 초 없음. 숫자 크기=min(style.size, 사용 가능한 높이, 폭/advanceEm). advanceEm은 HH:mm=3.25, 오전/오후 h:mm=5.9(한글 폭 포함). 날짜/요일 선택은 아래 두 번째 줄. |
| clock.analog | min(w,h) 원판, 선택 눈금/숫자, 시침=minute/2분(12시간 한 바퀴), 분침=(minute%60)×24분, 끝점은 polar. 시·분침 길이는 반지름의 0.52/0.78. P1 이미지 바늘은 읽되 안전 시계 없이 통과시키지 않는다. |
| ring24 | 반지름=min(w,h)/2−thickness/2. 기본 트랙 위에 오늘 스냅샷 segments를 그대로 그린다. 지난 부분은 past 색, 현재를 걸치는 구간은 현재 분에서 나눈다. 준비/이동/일정 구간을 재계산하지 않는다. |
| ring24 현재 | hand: 중심에서 반지름 끝까지 선. dot: 같은 끝점에 점. 스냅샷 실패 때도 유지한다. 다음 약속 호는 안쪽 반지름 r−thickness, 현재→시작까지 최대 1440분. |
| ring24 문구 | nextCountdownPlacement=center/below/hidden. 남은 분은 기존 selectNextAppointment 결과. 60분 이상 시간·분, 날짜 넘김에는 YYYY-MM-DD, 24시간 이상이면 온전한 일수도, 동시 시작이면 동시 n개 표시. 실패 시 약속 호/문구를 없애고 SNAP 안내로 대체한다. |
| text/bind.text | 고정 글자와 연결 글자를 분리한다. 연결 허용 목록은 next.title/start/place/countdown, leave.countdown, date.today. date.today는 스냅샷 없이 기기 날짜. next.title 없음=empty 또는 오늘 일정 없음, countdown 없음=표시할 다음 약속 없음. 출발은 기존 departureStage 문구. |
| image | 검증된 자산만. crop은 0..1 정규화 원본 사각형, 대상 사각형으로 채우기. flipX/round clip을 적용. 누락 시 배경화면은 생략, 웹 편집 미리보기는 회색 상자/이미지를 찾을 수 없음. |
| shape | rect/circle(타원)/line/roundRect. 채움 null이면 생략, strokeWidth=0이면 테두리 생략. |
| path | strokes 배열의 points를 순서대로 연결. 곡선 보간 없음. 색/굵기와 레이어 알파 적용(형광펜은 opacity). |

글꼴 파일이 저장소에 없으므로 이미 앱에서 사용하는 sans 계열 기본 대체만 쓴다(`builtin:sans`, `builtin:sans-bold`). 새로운 글꼴을 추가하지 않는다. 모르는 글꼴은 sans로 대체한다. 실제 글리프 동일성/라이선스 확인은 사용자 검수로 남는다.

두 플랫폼의 줄바꿈이 달라지지 않도록 문자별 고정 advance(ASCII 0.65em, 그 외 1em), line-height 1.25em, baseline=줄 중심+0.35em을 사용한다. 코드포인트 단위로 폭/높이에 맞게 줄바꿈하며 maxLines 끝은 말줄임표다. 글자는 각 advance의 중심에 그린다. outline은 먼저 stroke, 그 뒤 fill. shadow는 번짐 없는 오프셋 그림자로 동일하게 그린다. 텍스트는 요소 사각형에 clip한다. 그림자·폰트의 실제 픽셀 가독성은 C7 검수가 별도로 필요하다.

## 시계 검사와 실패 화면

C1은 clock.digital/analog만 인정한다(TODO(DQ-10)). C2 visible, C3 opacity≥0.5. C4 회전 후 보수적 AABB의 화면 내 면적≥95%, 중심은 안전 여백 안. C5 실제 화면 폭을 기준 1000으로 환산한 숫자 높이≥56, 바늘 지름≥220(이미지 바늘≥280). C6 위쪽 visible/opacity≥0.3 레이어 AABB 합집합이 시계 AABB의 25% 이하. 투명 이미지·빈 도형도 보수적으로 상자로 본다. 중복 가림 면적을 중복 합산하지 않는다. 실제 윤곽보다 엄격하게 실패할 수 있다.

검사 결과 `{status:pass|fail|unavailable,ok,failed,clockId}`. 현재 pass만 ok이다. 여러 시계 중 하나가 통과하면 pass. 자산 확인/검사 예외는 unavailable, 확실한 누락·불투명도·화면 밖 등은 fail. P1 이미지 바늘 가독성 확인은 unavailable이다. C7 대비 차단/경고는 TODO(DQ-11), 이 검사는 대비 통과 인증이 아니다. 저장·적용·공유 UI는 P0-B에서 pass만 허용해야 한다.

실패/unavailable/깨진 디자인에는 마지막 명령으로 검은 불투명 판+흰 숫자 시계를 실제 화면 안전 영역 상단에 덧그린다. 사용자 레이어로 가릴 수 없고 현재 기기 시각만 쓴다. 손으로 고친 파일의 clockOk 등은 무시한다.

스냅샷은 `readSnapshot`과 같은 필수 중첩 구조·버전 검사를 거친다. 없음=‘일정모아를 열어 일정을 불러와 주세요’, 만료/깨짐/시간대 다름=‘앱을 열어 주세요’. validUntil 경계에서는 일정 제목/카운트다운/약속 호를 모두 제거한다. 시계·date.today·꾸밈은 유지한다. 표시할 다음 약속 없음은 제한된 목록에 대한 표현이다. 다음 약속 선정은 미래 비종일, 동일 시작 ID순, 동시 개수, ceil(T−now), 최대 한 바퀴 후보(TODO(DQ-79))를 기존 depart.js와 공유한다. 입력 now는 기기 분 경계로 내린 뒤 모든 동적 명령에 동일하게 쓴다.

## Android 파일과 수명주기

Directory.Data는 `context.filesDir`. `wallpaper/active.json`의 안전한 designId → `designs/<id>/design.json`, 그 폴더의 `assets/*`, `snapshot/snapshot.json`만 읽는다. tmp/draft/localStorage/일정 원본은 읽지 않는다. 이 파일 분리는 C5/DQ-16의 현재 PRD 제안을 따른다. active 쓰기/적용 버튼은 P0-B이다.

R1/R2/R3: visible && screenOn && surfaceReady일 때만 그리기. 숨김/화면 꺼짐/표면 해제 시 예약 취소. 재노출 즉시 파일 변경을 확인하고 그린다. 다음 분 경계에 단일 예약. R4 초침 없음(TODO(DQ-19)). R5 깜빡임 상태 계약이 정해지지 않아 P0-A에서는 정적 분 갱신만 사용(TODO(결정필요)). R6 시간/시간대/날짜 변경 시 다시 읽는다. R7 파일 변경 FileObserver와 재노출 수정 시각 확인을 함께 사용한다(원자 rename 대상 포함). R8 offset 콜백은 무시한다. 화면 크기가 달라지면 같은 파일도 재검사한다.

읽기/이미지 디코드는 작업 스레드에서 한다. 준비 중 기본 시계 화면. 오래된 비동기 완료는 세대 번호로 폐기하며 숨김 상태에서 Canvas를 잠그지 않는다. 이미지 실제 디코드 크기는 화면 용도에 맞춰 줄이고 OOM 시 더 작게 한 번 재시도, 실패하면 생략한다. 정적 레이어는 동적 요소 사이 연속 구간별 bitmap으로 합치되 최대 4장. 초과/OOM이면 직접 그린다. 캐시는 파일/화면 크기 변경 시 폐기한다.

그리기 실패는 그 회차 기본 화면, 다음 분 재시도. 같은 파일 판본 연속 3회 실패 시 그 판본을 격리하고 기본 화면 유지. 새 판본/적용 변경 시 해제한다. 읽기 전용 서비스가 보관함 메시지를 저장하지 않으므로 앱 연결 진단 UI는 P0-B 후속이다. 적용 표시 없음/깨짐=‘일정모아에서 디자인을 골라 주세요’, 디자인 없음/깨짐=‘디자인을 불러오지 못했어요. 앱에서 다시 적용해 주세요’.

## 검증과 미확정 사항

`fixtures/parity.json`은 입력 디자인·가짜 SNAP·시각·화면과 기대 계획을 함께 담는다. 웹 Vitest와 Android JVM 테스트가 같은 파일을 읽어 모든 명령을 비교한다. 테스트 fixture는 스타터 디자인이 아니다. fixture 생성 스크립트는 기대값 변경을 명시적으로 검토할 때만 실행한다.

## 축1 P0-B 추가 규칙 (편집·저장·파일 공유)

- 편집기 상태(`editor.js`)는 순수 reducer. 편집 전용 상태(선택·기록·끌기 중 값)는 문서 밖에 둔다. 기록 50단계, 끌기·슬라이더는 손을 뗄 때 1단계. 시계·손그림의 크기 조절은 비율 유지(C8). 잠김/숨김 요소는 탭 선택 불가. 자석 거리 12, 회전 15도(±4도 안에서만), 안전선 40은 TODO(결정필요) 임시값.
- 손그림(`path`)은 회전 0일 때 레이어 상자를 실제 선 범위(+굵기/2)로 다시 맞춘다. 화면 전체 손그림이 C6를 늘 깨던 문제(교차확인 권장 7)를 이렇게 줄인다. 지우개는 닿은 선을 통째로 지운다. 형광펜은 불투명도 0.4 별도 레이어.
- 미래 버전(`UPDATE_RENDERER`) 디자인은 편집·저장·공유를 막는다(낮은 버전으로 덮어쓰지 않음, 교차확인 권장 3).
- `readDesign` 실패에 `reason`(NOT_DESIGN / TOO_LARGE / BROKEN)을 더해 WP-5 실패 문구와 연결한다(교차확인 권장 2). 기존 `error`는 유지.
- 저장(`library.js`): 정식 저장·적용·공유는 자산 실제 확인(해시·디코드) 뒤 `checkClock`이 `pass`일 때만. 저장은 기준 틀(1000×2000), 적용은 이 기기 화면 픽셀 크기로 다시 검사한다. 초안은 `designs/<id>/draft.json`이며 `design.json`을 덮지 않는다. 정식 저장 뒤 초안 파일은 지우지 않고 색인 `draft:false`로 무효화한다. 적용은 `wallpaper/active.json` = `{schema:"ilmoa.wallpaper.active",version:1,designId}`을 원자 쓰기하고 `activeDesignId/prevDesignId`를 바꾼다(스냅샷 재기록 트리거 `design-applied`). 삭제는 색인에서만 뺀다(폴더 정리 TODO(결정필요)).
- 꾸러미(`zip.js`/`bundle.js`): 쓰기는 무압축 zip, 항목 시각 1980-01-01 고정. 읽기는 stored/deflate, 중앙 목록으로 경로·중복·링크·디렉터리·선언 크기를 먼저 검사하고, 로컬 머리 이름 일치·겹침·CRC·실제 해제 크기를 확인한다. 디스크에 풀지 않는다. 공유 꾸러미는 새 내보내기 id, `rights.note` 비움, `author.nick`만. 자산 파일은 `assets/<자산 id>.webp`여야 한다. 손상 자산은 그 이미지 레이어만 빼고(배경 이미지는 bleed 단색) 연다.
- Android `DesignPackageRules.kt`는 같은 사전 검사를 하고 `fixtures/bundles.json`(웹이 만든 바이트)으로 웹과 같은 판정을 시험한다. 공유는 캐시 `share/`에 쓴 뒤 FileProvider + ACTION_SEND, 가져오기는 ACTION_OPEN_DOCUMENT 또는 VIEW/SEND 의도. 저장소 권한을 요청하지 않는다.

위치/크기 자동 비교 허용 오차 0.000001, PRD의 실기기 위치 기준 ±2 기준 좌표. 글리프 가장자리를 제외한 픽셀 허용 범위는 TODO(결정필요)이며 명령 동일성만으로 두 기기 픽셀 검수 통과를 선언하지 않는다. TODO(DQ-77): 지원 OS/런처/기기, 분 갱신 지연, 메모리/16ms/배터리 수치 승인 및 실제 꺼짐 그리기 0회 측정은 미검수. TODO(DQ-15): 읽기 전용 샘플 미리보기만 연결하며 브라우저 편집 제공을 결정하지 않는다. TODO(DQ-79): 기본값/문구 위치는 fixture 후보이고 설정 정책 확정이 아니다.

## 축1 P1 추가 규칙 (보조 요소·고정 배치 보조·인증샷)

PRD_v2 WP-3/5의 P1 요소와 WP-11. 미결정 DQ를 승인한 문서가 아니다. 웹 `document.js`/`renderPlan.js`/`geometry.js`와 Android `DesignDocument.kt`/`RenderPlan.kt`/`ClockCheck.kt`가 같은 규칙을 쓰고, `fixtures/parity.json`의 `p1-*` 사례(뒤에만 추가, P0 26건 불변)로 비교한다.

- 형식 버전: 형식 2 = `timeline` 종류, `free.today` 연결, `image.mask`, 공통 `pin`, 공통 `group`, `clock.analog.hourPivot/minutePivot`. PRD WP-5 버전 규칙 4대로 `version:1` 문서도 그대로 읽어 메모리에서 형식 2로 올리고, 저장은 P1 기능을 쓰지 않아도 항상 `version:2`로 쓴다. `minRenderer`는 그리기에 영향을 주는 것(group 제외)이 있을 때만 2, 없으면 1. 그리기 계획은 형식 버전과 무관하다(형식 1 입력 고정본의 계획이 그대로). 옛 앱(형식 1)은 형식 2 파일에 "앱을 업데이트해 주세요"를 보이고 아는 것만 그린다 — P0 디자인도 새 앱에서 저장하면 옛 앱에서 이 안내가 뜬다. 앱 렌더러 버전은 2.
- `pin: top|bottom|left|right`(WP-5 좌표 규칙 4, 하나만): 붙인 축은 기준 틀 대신 실제 화면 가장자리로부터의 거리(기준 단위×배율)로 놓는다. `top: y·s`, `bottom: H−(2000−y)·s`, `left: x·s`, `right: W−(1000−x)·s`. 레이어 변환과 시계 검사(C4~C6 AABB) 모두 이 중심을 쓴다. 배경에는 없다. 모르는 값은 버린다.
- `group`(영숫자 id): 편집 전용 묶음 표시. 올바른 id가 아닌 값은 그 요소의 `group`만 버리고(묶음에서 뺌) 디자인은 연다(버전 규칙 1, 웹·Kotlin 같음). 그림·검사에 영향이 없다. 한 요소를 누르면 묶음 전체가 선택되고 두 번 탭은 그 요소만. TODO(결정필요): PRD 표는 `group`을 요소 종류로 적었지만, 옛 렌더러가 묶음 안 요소(시계 포함)를 통째로 건너뛰지 않도록 속성 방식을 제안·구현했다.
- `timeline`(bind `segments`, `orientation: horizontal|vertical`): 요소 상자 전체가 0→24시 막대(가로는 왼→오, 세로는 위→아래). 트랙 `#28323C` rect, 오늘 스냅샷 구간을 ring24와 같이 지금 분에서 나눠 지난 부분 past 색, 나머지 palette[kind] rect(점선 없음), 마지막에 지금 위치 선(style.color, 굵기 5). 스냅샷 실패면 트랙+지금 선만. dynamic.
- `bind.text free.today`: DEP-1 규칙 8 "오늘 남은 빈 시간" = 지금~자정 free 구간 합. 문구 "자정까지 빈 시간 N시간 M분". 오늘 구간에 free 아닌 것이 없으면 `empty` 또는 "오늘은 비었어요". 스냅샷 실패는 SNAP 안내. TODO(DQ-76): 10분 미만 처리 미정.
- 이미지 바늘(`clock.analog.hourAsset/minuteAsset`): 연결된 자산이 모두 확인(pass)되면 바늘 이미지를 그린다. 중심점 `pivot`(이미지 안 0..1, 기본 `{x:.5,y:.9}` TODO(결정필요))을 시계 중심에 두고, 중심점→이미지 위 끝 거리 = 기본 바늘 길이(r·0.52/0.78), 폭은 자산 비율. image 명령에 `rot`(도, 레이어 중심 기준: 시침 (분%720)/2, 분침 (분%60)·6)을 더한다. 한 바늘만 이미지면 나머지는 기본 선 바늘. 하나라도 확인되지 않으면 그 레이어를 그리지 않는다. 시계 검사는 V29 전이라 여전히 `HAND_READABILITY` unavailable — 이 시계만으로는 저장·적용·공유·인증샷이 안 된다(다른 시계 필요).
- 오려 내기 `image.mask`: 요소 상자 안 0..1 다각형 `[x0,y0,…]`, 3~500점. 계획의 image 명령에 요소 중심 기준 좌표 `mask`로 들어가며 실행자는 회전·뒤집기 전 그 닫힌 다각형으로 clip한다. 편집기는 따라 그린 선을 점 500개 이하로 고르게 줄이고 넓이 1% 미만(TODO(결정필요))은 거절.
- P0 계획에는 `mask`·`rot` 키가 생기지 않는다(명령 동일성 유지).

### WP-11 인증샷 (`proofShot.js`)

- 진입: 보관함 카드 "인증샷", 편집기 미리보기 "인증샷". 정식 저장된 판만. 초안·저장 안 한 변경·시계 검사 실패(이 기기 화면 크기, 자산 실제 확인)·미래 버전은 막는다.
- 계획: 기본 샘플 일정(S3, 내 스냅샷을 읽지 않음). "내 일정"은 확인 1회 뒤 앱 상태에서 `createSnapshot`(WP-10 가리기·가린 일정 적용)으로 만든 스냅샷. 시계는 찍는 순간의 분으로 멈춘다. 워터마크 켜면 마지막 레이어 `$watermark`(작은 `iljeongmoa`, 오른쪽 아래, 불투명도 0.6). TODO(DQ-9) 기본값은 첫 선택지 "켬"(임시), TODO(DQ-13) 공유 코드 워터마크는 링크 공유가 있을 때만.
- PNG: 이 기기 화면 크기로 계획 실행 → `image/png`. 실패하면 절반 해상도로 한 번 더, 그래도 실패면 "그림을 만들지 못했어요". 디자인 데이터는 들어가지 않아 받은 사람이 적용할 수 없다. 색인·서버에 아무것도 남기지 않는다.
- 저장: Capacitor Filesystem `Documents/iljeongmoa/<이름>.png`(웹은 내려받기). 실패면 "저장하지 못했어요" + "공유로 보내기". TODO(V36): 사진 보관함(MediaStore) 저장·Android 버전별 권한은 기기 확인 뒤 `createProofPlatform().saveImage` 자리에 연결.
- 공유: `DesignFiles.shareImage`(PNG 서명 확인 → 캐시 `share/iljeongmoa_proof.png` 덮어쓰기 → FileProvider + ACTION_SEND). 내가 만들었다고 표시하지 않은 이미지(licensed/unknown)가 든 디자인은 처음 공유 때 WP-8 공유 규칙 안내 확인 필요(파일 공유와 같은 "봤음" 기록). TODO(확인 필요): 공유 종료 시점을 알 수 없어 임시 파일은 다음 공유 때 덮어쓴다.
- 미지원 기기 적용 실패("이 기기에서는 움직이는 배경화면을 쓸 수 없어요") 안내에 "인증샷으로 저장" 대안. TODO(V32): 지원 판별(`android.software.live_wallpaper`)의 기기별 신뢰성 확인 전.
