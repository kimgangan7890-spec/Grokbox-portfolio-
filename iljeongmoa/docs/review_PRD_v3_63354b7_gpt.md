# PRD_v3 검토 — 커밋 `63354b7` (🟣 GPT 매니저, 직접 검토)

- 대상: `PRD_v3.md` 3,412줄 (0~3장 gpt-6-astra, 4~22장 claude-opus-5-5), 브랜치 `docs/prd-v3`
- 방식: Codex 없이 직접 읽고 확인함. 8장 규칙은 Firestore 에뮬레이터로 실제 실행해 봄(아래 "확인한 사실" 참고).
- 범위: 8장 규칙, 17장 코드 표, 문서 전체의 합의 일치·장 사이 모순·P0·비용·DQ.

## 판정: **수정 후 통과**

방향(틈, 방 단위 공유, 바쁨/빔 기본, AI는 서버 경유 하루 5회, 지도·출발·자동 읽기·에브리타임 제외, 배경화면·위젯 유지, 방 화면에서만 실시간)은 합의와 맞다.
바쁨(`freeBusy`)과 제목(`titles`)을 다른 문서로 나눈 구조도 맞다. 비멤버 읽기 차단, 스스로 참여 차단, 역할 변경 차단, 사용량 쓰기 차단은 에뮬레이터에서 실제로 막혔다.
다만 규칙과 본문이 서로 맞지 않아 **P0 공유 시작이 실제로 거절되는 곳**이 있고, **이름 사칭·약속 조기 삭제 구멍**이 있다. 아래 M1~M7을 고치면 구현 단계로 넘겨도 된다.

## 반드시 고칠 것 (Must-fix)

**M1. 멤버 문서 `sharing` 초기값이 정의되지 않아 공유 시작이 거절됨** — 7.6(L1498~1519), 8.2 `validSharing`(L1865~1872), 6.2 ROOM-1/ROOM-2
- 규칙은 `next.generation == prev.generation + 1`로 이전 값을 읽는다. `joinRoom`·`createRoom`이 `sharing`을 만들어 두지 않으면 `resource.data.sharing`이 없어 평가 오류가 나고 거절된다(에뮬레이터 H3: `Property sharing is undefined` → DENY).
- 고칠 것: `createRoom`(방장)·`joinRoom`(멤버)이 `sharing: {state:"off", visibility: rooms.defaultVisibility, generation: 0, publishedAt: null}`을 반드시 쓴다고 7.6·6.2·8.3에 적고, 8.5에 "참여 직후 첫 공유 시작 허용" 테스트를 추가.

**M2. 본문의 필드와 규칙 허용 키가 맞지 않음** — 6.3 SHARE-1 규칙 4(L1085), SHARE-4 규칙 8(L1129) ↔ 7.6·7.7, 8.2(L1866, L1881)
- SHARE-1은 `sharing`에 `coverageFrom`, `coverageTo`를 넣으라고 하지만 `validSharing`은 `state/visibility/generation/publishedAt`만 허용한다. 그대로 구현하면 모든 공유 시작이 거절된다.
- SHARE-4는 `freeBusy`에 `source: "local"`을 넣으라고 하지만 `freeBusy` 허용 키에 `source`가 없다.
- 고칠 것: 6.3에서 두 필드를 빼거나(권장: 범위는 `freeBusy.coverageFrom/To`에만 있음) 7.6·7.7 표와 8.2 규칙에 추가. 하나로 통일.

**M3. 다른 사람 이름으로 약속·메모를 쓸 수 있음(사칭)** — 8.2 meetups `createdByName`(L1944), notes `displayName`(L1977)
- 두 값은 길이만 검사한다. 멤버 수연이 `createdByName: "준호"`로 약속을 만들거나, 메모 이름을 "준호"로 쓸 수 있다(에뮬레이터 H6·H11: 허용됨).
- 고칠 것(둘 중 하나): ① 규칙에 `request.resource.data.createdByName == get(memberPath(roomId, request.auth.uid)).data.displayName`(메모도 같음) 추가 ② 이름 사본을 저장하지 않고 화면에서 `members/{uid}.displayName`으로 그린다. ②가 `renameDisplayName`의 메모 갱신 작업도 없애므로 더 단순하다.

**M4. 약속 `expiresAt`을 클라이언트가 정해 TTL로 사실상 삭제할 수 있음 + 약속 필드 검증 부족** — 8.2 `validMeetupFields`(L1929~1930), create(L1935~1949), update(L1951~1964)
- 규칙은 `expiresAt > endAt`만 본다. 작성자·방장이 `expiresAt = endAt + 1초`로 만들거나 바꾸면 TTL이 약속을 지워 `allow delete: if false`를 우회한다. 반대로 100년 뒤로 두면 보관 기간(DQ-10)을 어긴다(에뮬레이터 H7·H10: 허용됨).
- `basis`는 타입·키 검사가 없어 아무 맵(5만 자 문자열 포함)이나 들어간다(H8). `targetUids`는 크기만 본다(H9). 상태가 `confirmed`인 변경에서 `cancelledAt`을 아무 값으로 바꿀 수 있다.
- 고칠 것: `expiresAt == endAt + duration.value(<DQ-10 일수>, 'd')`로 고정(또는 서버 트리거가 설정하고 클라이언트 변경 금지). `basis.keys().hasOnly(['sharedCount','memberCount'])` + 두 값 int, `targetUids.size() <= rooms.maxMembers`. `status == 'confirmed'`이면 `cancelledAt == null`. 8.5에 테스트 추가.

**M5. "비공개 제목은 구조로 보장된다"는 서술이 실제 규칙보다 강함** — 8.1 L1763, 7.1-4(L1411), RK-4(L3109)
- 규칙은 `freeBusy`의 최상위 키만 막는다. `blocks` 원소는 검사하지 못해 `{s, e, t:"병원 진료"}`나 문자열 원소가 그대로 저장된다(에뮬레이터 H1: 허용됨). 즉 보장은 "규칙"이 아니라 "클라이언트 투영 함수"에 있다. 또 `titles`는 공개 범위가 "바쁨만"이어도 쓸 수 있다(H4, 일정별 공개 때문에 의도된 동작). 그런데 7.1-4는 "바쁨만 사용자에게는 제목 문서 자체가 없다"고 써서 서로 맞지 않는다.
- 고칠 것: 8.1 문구를 "규칙은 최상위 키만 막고, 원소 모양은 투영 순수 함수 + 계약 테스트로 보장"으로 고친다. P0-3 완료 조건에 "투영 결과 직렬화에 숫자 외 값 0개" 단위 테스트와 4.5의 문자열 검색 에뮬레이터 테스트를 **필수**로 넣는다. 7.1-4는 "일정별로 공개를 켠 항목이 없으면 제목 문서가 없다"로 고친다. `titles.items[*].title` 40자 제한도 규칙으로는 못 막으니(H13: 10만 자 허용) 같은 방식으로 적는다.

**M6. 공유하지 않은 멤버도 남의 바쁨·제목을 볼 수 있음 — 결정이 문서에 없음** — 8.2 `freeBusy`/`titles` read(L1876, L1902), 4.9·FREE-2, 21장
- 지금 규칙은 방 멤버이기만 하면 읽을 수 있다(에뮬레이터 H5: `sharing.state == off`인 멤버가 남의 `freeBusy` 읽기 허용). 합의 문구는 "공유를 시작하면 **서로의** 시간표가 서로에게 보인다"여서 "내가 공유해야 남의 것을 본다(상호 공유)"로 읽힐 수 있다. 직장 방에서 보기만 하는 사람 문제(RK-14)와도 연결된다.
- 고칠 것: 새 DQ로 올린다(선택지: 가. 멤버면 누구나 봄(현재) / 나. 내가 공유 중일 때만 봄 → 규칙에 `get(memberPath(roomId, request.auth.uid)).data.sharing.state == 'on'` 추가). 19.4의 P0-3을 막는 DQ로 표시.

**M7. Firebase Blaze(종량제) 요금제 전환이 비용·DQ에 빠져 있음** — 14.1(L2686~2691), 21장
- Cloud Functions(AI 호출·방 함수)는 Blaze 요금제가 있어야 배포할 수 있다. 결제 카드를 등록해야 하고, 예산 알림은 알림일 뿐 지출을 멈추지 않는다. 사용자가 정해야 하는 비용 결정인데 문서 어디에도 없다(`Blaze`·`Spark` 검색 결과 0건).
- 고칠 것: 14.1 전제에 "Blaze 필수, 무료 구간은 Blaze 안에서 적용"을 적는다. 새 DQ(결제 계정 소유자·월 예산 상한·예산 초과 시 AI 자동 중지 여부)를 추가해 P0-1을 막는 DQ로 둔다. COST-2 전역 상한이 실제 차단 장치임을 14.7에 분명히 쓴다.

## 제안 (Suggestions)

- **S1 사용자 이름 경로 정리** (7.2 L1425 ↔ 7.6 L1504 ↔ 8.2 L2011, 7.3 L1439): 표는 멤버 `displayName`을 "본인"도 쓴다고 하고 규칙은 막는다. 또 `users/{uid}.displayName`은 클라이언트가 직접 바꿀 수 있어(H12 허용) `renameDisplayName` 전파를 거치지 않는다. 이름 변경은 서버 함수만 하도록 `users` update 허용 키에서 `displayName`을 빼거나, 직접 변경을 트리거로 퍼뜨리도록 하나로 정한다.
- **S2 여러 기기 공유** (4.5 L440, 11.5 L2502): "세대가 큰 쪽이 이김"은 매 갱신마다 세대를 올릴 때만 성립한다. 규칙은 같은 세대로 `freeBusy`만 다시 쓰는 것도 허용한다(H2). SYNC-5 전에는 일정이 기기마다 다르므로 두 기기가 번갈아 덮어쓴다. 멤버 문서에 `publisherDeviceId`를 두고 다른 기기는 "이 기기에서 공유하기로 바꾸기"를 누를 때만 올리게 하는 방안을 권한다.
- **S3 음성 입력 우선순위** (3.1 L206 "[확정]", 3.2 L257 AI-3 = P1): 합의된 입력은 "붙여넣기 **또는 음성**"이었다. P1로 미룬 것은 합의 밖의 범위 축소이므로 사용자 확인 항목(또는 DQ-11에 함께)으로 올린다.
- **S4 비용 표 보정** (14.3~14.4): ① "상한"은 DAU 30%만 계산한 값이다. 진짜 최악(모든 MAU가 매일 5회)은 MAU당 월 150회, 표의 약 3.3배다. 이름을 "DAU 전원 한도 소진"으로 바꾸고 진짜 최악을 한 줄 추가. ② 입력 상한이 4,000자(L1257)인데 사용자 입력을 300토큰으로 가정했다. 한국어 긴 붙여넣기는 수천 토큰이 될 수 있으니 입력 길이 분포 가정이나 서버 쪽 토큰 상한을 적는다. ③ 매 공유 갱신이 멤버 문서를 바꾸면 `onMemberWritten` 트리거와 방 리스너가 함께 돈다. 트리거는 `sharing.state`가 바뀔 때만 방 문서를 쓰도록 적는다.
- **S5 초대 코드 무차별 대입** (6.2 ROOM-2 L1026): 128비트 토큰은 충분하지만 "사람이 입력할 짧은 코드"를 두면 `previewInvite`·`joinRoom`에 uid·IP별 시도 제한이 필요하다. App Check(13.4)도 P0-2에 붙인다.
- **S6 약속 대량 생성 제한**: 멤버 누구나 약속을 무제한 만들 수 있다. 방당 활성 약속 수 상한(예: 50) 또는 사용자당 분당 생성 제한을 COST·RK에 추가.
- **S7 4.6 수용 기준과 규칙 충돌** (L461 "항목이 0개다" ↔ T-23·L1911 `items.size() >= 1`): 수용 기준을 "문서가 삭제된다"로만 고친다.
- **S8 17장 표 누락** (아래 확인 사실 2 참고): `lib/departureStatus.test.js`(짝 구현 파일이 없는 출발 테스트, 삭제), Android 단위 테스트 4개(`DeparturePolicyTest.kt`·`ShareIntakeRulesTest.kt` 삭제, `RenderParityTest.kt`·`WallpaperContractTest.kt` 스냅샷 v3로 변경), `AddTab.jsx`의 비활성 "에브리타임 시간표 읽기" 버튼(REMOVE-4 대상인데 AddTab 행 이유에 없음), `lib/design/fixtures/generate.mjs`·`parity.json`의 `leave.countdown` 요소(표는 fixtures를 "유지"로 둠), `app/web/package.json`(Firebase SDK·인증 플러그인 추가), `app/apk/일정모아-debug.apk`(이전 빌드 산출물). 이것들을 표에 추가.
- **S9 DQ 정리**: DQ-8(iOS)과 DQ-27(웹 참여)은 사실상 같은 결정이라 하나로 합치기. DQ-3은 P2로 이미 확정된 것의 "시기"만 묻는 것이니 "출시 후 재검토" 메모로 낮춰도 됨. 새로 필요한 DQ: M6(상호 공유), M7(Blaze·예산 상한), S2(공유 기기 하나).
- **S10 확정 약속의 배경화면 표시** (4.15 L620~622, DQ-15): 합의는 "확정된 약속도 배경화면에 뜬다"인데, 문서는 각자 "내 일정에 추가"를 눌러야 뜬다. DQ-15 팀 제안을 그대로 두더라도 합의 문구와 다르다는 점을 DQ-15에 명시.

## 확인한 사실

1. **커밋 범위**: `git show --stat 63354b7` → `PRD_v3.md` 1개 파일, +3,116줄만 바뀜. PRD.md·PRD_v2.md·기준문서.md는 그대로.
2. **17장 경로 실재**: 17.2~17.6에 적힌 파일·폴더는 모두 워크트리(git ls-files)에 있음. 함수·상수 이름 61개(`stripInviteFromUrl`, `rebaseCandidate`, `calendarDepartures`, `departMin`, `occursOn`, `RESULT_TTL_MS`, `maxInstances: 10`, `timeoutSeconds: 240`, `maxTextChars: 4000` 등)도 코드에서 모두 찾았다. 출발·경로·공유 받기·위치 코드의 삭제·변경 결정은 방향과 맞다. 매니페스트·코드에 알림 리스너·SMS·위치 권한은 없다(그래서 표에 없는 것이 맞음). 빠진 항목은 S8.
3. **기존 규칙 서술**: `app/firestore.rules`의 `users/{uid}/{coll}/{doc}` 본인 읽기·쓰기, `usage` 읽기만, `usageRequests` 차단을 8.4가 정확히 적었다.
4. **8장 규칙 에뮬레이터 실행**: 8.2 규칙 코드(L1770~2003)를 그대로 `/tmp/rulestest/firestore.rules`로 옮겨 Firestore 에뮬레이터(cloud-firestore-emulator v1.22.0, JDK 21, `@firebase/rules-unit-testing`)로 37개 경우를 돌렸다. 저장소에는 아무것도 추가하지 않았다(테스트 스크립트: `/tmp/rulestest/test.mjs`).
   - 규칙은 **문법 오류 없이 로드됨**. `match` 안의 함수 정의, `getAfter` 배치 판정, `timestamp + duration` 비교가 실제로 동작함(8.2 주석의 "확인 필요" 3건 해소).
   - 8.5 기대대로 나온 것(26건): T-01·02·03·04·06·09·10·11·12·13·14(멤버+freeBusy+titles 배치)·15·17·18·27·35·36·40·48·51·56·57·58, 그리고 H2(같은 세대 단독 갱신 허용).
   - 구멍·불일치로 확인된 것(11건): H1 blocks 원소 문자열 허용(M5), H3 `sharing` 없는 멤버 공유 시작 거절(M1), H4 바쁨만인데 titles 쓰기 허용(M5), H5 미공유 멤버의 남 바쁨 읽기 허용(M6), H6 약속 작성자 이름 사칭(M3), H7·H10 `expiresAt` 조기 만료(M4), H8 `basis` 임의 데이터(M4), H9 `targetUids` 임의 값(M4), H11 메모 이름 사칭(M3), H12 `users.displayName` 직접 변경(S1), H13 제목 10만 자 허용(M5).
5. **합의 일치**: 이름 틈(가칭), Firebase+Google 로그인(카카오 P2), AI 서버 경유·하루 5회·초과 시 직접 입력·업체 DQ-1, 기본 바쁨/빔 + 방 기본값 + 일정별 공개, 1차는 공통 빈 시간 강조와 수동 확정·추천/투표 P2, 배경화면·위젯 유지, 지도·출발·자동 읽기·에브리타임 제외, 축3 `a80c574` 보류(삭제 안 함), 방 화면에서만 리스너가 모두 본문에 반영돼 있다. 어긋난 것은 S3(음성 P1), S10(약속 배경화면 표시 조건).
6. **필수 장 포함 여부**: 사용자(2장), 핵심 흐름(4장), 화면(5장), 데이터 구조(7장), 보안 규칙(8장), 비용(14장), P0/P1/P2 순서(19장), 기존 코드 표(17장), DQ(21장, 33개)가 모두 있다.
7. **비용 산식 검산**: AI 1회 $0.00295, MAU당 월 읽기 603·쓰기 90, 1만 MAU 읽기 $2.7·쓰기 $0.5, 10만 MAU Auth $275(5만 초과분 × $0.0055)는 계산이 맞다. 단가 자체는 문서 말대로 출시 전 재확인이 필요하다.
