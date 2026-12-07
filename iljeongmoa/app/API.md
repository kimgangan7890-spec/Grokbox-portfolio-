# 서버 API 합의안 (Functions ↔ 프론트) — Claude 매니저 검토 반영본

상태: 사용량 카운터 내부 함수 `consume`, `refund`는 `functions/src/usage.ts`에 구현·테스트 완료(에뮬레이터 27개 통과). 입력 검증(`functions/src/input.ts`)도 구현·테스트 완료. 호출형 함수 본체(AI 호출)는 아직 구현 전이다. 원문(메일·메시지 본문)은 저장하지 않는다. 집 주소는 요청에 넣지 않는다.

## 1. 호출형 함수 (Firebase callable, 로그인 필수)
| 함수 | 입력 | 성공 응답 |
|---|---|---|
| `extractFromText` | `{ requestId, source: "mail"\|"kakao"\|"text", text(≤4000자, 넘으면 잘림), received?: "YYYY-MM-DD" }` | `{ items: Item[], usage: Usage }` |
| `extractFromImage` | `{ requestId, imageBase64(순수 base64 JPEG, 긴 변 ≤2400px, 디코딩 후 ≤3MB) }` | `{ items: Item[], usage: Usage }` |
| `getUsage` | `{}` | `{ usage: { [kind]: Usage } }` (남은 횟수 표시용, 차감 없음) |

- `requestId`: 클라이언트가 요청마다 만드는 8~128자(영문·숫자·`_`·`-`). 같은 값으로 재시도하면 이중 차감되지 않는다.
- 학기 구간(`semesterFrom`/`semesterUntil`)은 입력이 아니다. 서버가 `config`로 계산하며, 클라이언트가 보내면 `INVALID_ARGUMENT`로 거절한다. 알 수 없는 필드는 모두 거절한다.
- 이미지는 디코딩 후 3MB 초과, `data:` 접두사 포함, JPEG가 아닌 경우 `INVALID_ARGUMENT`. 상한은 `config.ts`의 `INPUT_LIMITS` ([사용자 확인 전]).
- `Usage = { used, limit(null이면 무제한), remaining, resetsAt(ISO 8601, 다음 초기화 시각) }`
- `Item`: 아티팩트 `cleanItem` 형태. `{ title, date, start, end, location, note, detail, unsure, travelMin, bring[], received, source, recur? }`

## 2. 오류 코드 (callable의 `HttpsError`, `details.code`)
| 코드 | 의미 | 프론트 동작 |
|---|---|---|
| `UNAUTHENTICATED` | 로그인 안 됨 | 로그인 화면 |
| `INVALID_ARGUMENT` | 입력 형식 오류(requestId, 길이 등) | 입력 확인 안내 |
| `LIMIT_EXCEEDED` | 한도 초과. `details`에 `{ kind, used, limit, resetsAt }` | "이번 달/학기 한도를 다 썼어요. {resetsAt}에 초기화" 안내 |
| `EXTRACTION_FAILED` | 추출 실패(차감은 자동으로 되돌림) | 다시 시도 안내 |
| `ALREADY_IN_PROGRESS` | 같은 requestId 요청이 아직 처리 중(Firebase `aborted`). 추출기는 다시 부르지 않음. 끝난 요청을 같은 requestId로 재시도하면 저장된 결과(24시간 보관, `RESULT_TTL_MS`)를 돌려줌. 결과 없이 5분(`STALE_MS`) 넘게 멈춘 요청이나 보관 기간이 지난 요청은 추가 차감 없이 다시 처리함 | "같은 요청을 처리하고 있어요. 잠시 후 다시 시도해 주세요" |

## 3. 내부 함수 (프론트가 직접 호출하지 않음)
- `consume(db, uid, kind, requestId) → { ok:true, used, limit, remaining, resetsAt, duplicated } | { ok:false, code:"LIMIT_EXCEEDED", used, limit, remaining:0, resetsAt }`
- `refund(db, uid, requestId) → { refunded: boolean }` (추출 실패 시 자동 호출)
- 결과 저장에 실패하면 `refund`로 차감을 되돌리고 `EXTRACTION_FAILED`를 던진다. 함수 timeout은 240초(5분보다 짧게).
- 보관 기간 삭제: Firestore TTL 정책을 컬렉션 그룹 `usageRequests`, 필드 `expiresAt`에 설정한다(배포 시 1회, 예: `gcloud firestore fields ttls update expiresAt --collection-group=usageRequests --enable-ttl`). TTL 삭제는 늦을 수 있어 코드도 `expiresAt`이 지난 결과는 돌려주지 않는다.
- `kind`: `ai_extract`(추출 호출), `ocr`(시간표 이미지), `sonnet_recheck`(무료 월 5건·프리미엄 월 30건 값만 설정, 적용은 1단계, [사용자 확인 전])

## 4. Firestore 읽기·쓰기 권한 (클라이언트)
- 본인의 `users/{uid}`, `events`, `pending`, `todos`는 읽고 쓸 수 있다. `plan`, `trialEndsAt`은 쓰지 못한다.
- `usage`는 읽기만(남은 횟수 표시), `usageRequests`는 읽기·쓰기 모두 불가.

## 5. 확인이 필요한 점 (Claude 매니저)
1. 함수 이름과 입력 필드가 프론트 저장 계층과 맞는지.
2. `Item`의 필드 이름(`travelMin` vs `travel_min`)을 프론트 기준으로 통일할지. 기본은 `travelMin`.
3. `requestId` 생성은 프론트에서 `crypto.randomUUID()`로 하면 되는지.
