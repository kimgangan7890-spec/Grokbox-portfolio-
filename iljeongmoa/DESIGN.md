# 일정모아 MVP 설계

## 1. 목적 · 핵심기능 · 제외범위
- **목적**: 로그인 없이 여러 사람의 가능한 날짜를 모아 겹치는 날짜를 순위로 보여주는 일정 조율 웹앱 (When2meet류).
- **핵심기능**
  1. 이벤트 생성: 제목 + 후보 날짜 여러 개 → 공유 링크 발급
  2. 참여: 링크 접속 → 이름 입력 → 가능한 날짜 체크 → 제출
  3. 결과: 날짜별 가능 인원 수 기준 순위 표시
- **제외**: 로그인, 알림, 캘린더 연동, 배포
- **스택**: Node.js + Express + SQLite(better-sqlite3), 프론트는 정적 HTML/JS (프레임워크 없음)

## 2. 데이터 모델
- `events(id TEXT PK, title TEXT NOT NULL, created_at TEXT, admin_key TEXT NULL)` — id는 추측 어려운 랜덤 문자열(예: 10자 nanoid). `admin_key`는 1단계에서는 빈 컬럼(값 발급·관리 화면 없음), 2단계에서 사용
- `event_dates(event_id FK, date TEXT 'YYYY-MM-DD', PK(event_id, date))`
- `responses(id INTEGER PK, event_id FK, name TEXT NOT NULL, created_at TEXT, UNIQUE(event_id, name))`
- `response_dates(response_id FK, date TEXT, PK(response_id, date))` — date는 해당 이벤트의 후보 날짜여야 함
- `metric_events(id INTEGER PK, type TEXT CHECK in ('view','submit','result_view'), event_id TEXT, created_at TEXT)` — 지표용 최소 기록. **이름·IP 등 개인 식별 정보는 저장 금지.**
- 담당: `metric_events` 스키마 정의는 `backend/db.js`(Claude), 기록 로직은 GPT 매니저(기능2·3 완성 후).
- 같은 이름으로 재제출하면 기존 응답을 덮어쓴다.
- **1단계 범위 추가**: 요청 횟수 제한 — 구현 담당 GPT 매니저(기능2·3 완성 후).

### 작업 순서
1. 기능1~3 구현
2. 기능2·3 완성 + `npm test` 통과 → `metric_events` 기록과 요청 횟수 제한

## 3. REST API 계약 (JSON, 오류: `{"error":"메시지"}` + 400/404)
**POST /api/events** — 제목 1~100자, 날짜 1~31개(중복 제거, 형식 검증)
```json
요청: {"title":"팀 회식","dates":["2026-11-20","2026-11-21","2026-11-22"]}
응답 201: {"id":"k3f9a1xz2q","title":"팀 회식","dates":["2026-11-20","2026-11-21","2026-11-22"],"shareUrl":"/e/k3f9a1xz2q"}
```
**GET /api/events/:id** — 이벤트 정보 (없으면 404)
```json
응답 200: {"id":"k3f9a1xz2q","title":"팀 회식","dates":["2026-11-20","2026-11-21","2026-11-22"],"createdAt":"2026-11-05T09:00:00Z"}
```
**POST /api/events/:id/responses** — 이름 1~30자, dates는 후보 날짜의 부분집합(빈 배열 허용)
```json
요청: {"name":"민수","dates":["2026-11-20","2026-11-22"]}
응답 201: {"id":1,"name":"민수","dates":["2026-11-20","2026-11-22"]}
```
**GET /api/events/:id/results** — count 내림차순, 동률이면 날짜 오름차순, rank는 동률 동순위
```json
응답 200: {
  "eventId":"k3f9a1xz2q","title":"팀 회식","totalParticipants":2,
  "participants":["민수","지은"],
  "ranking":[
    {"date":"2026-11-20","count":2,"rank":1,"names":["민수","지은"]},
    {"date":"2026-11-22","count":1,"rank":2,"names":["민수"]},
    {"date":"2026-11-21","count":0,"rank":3,"names":[]}
  ]
}
```
**페이지 라우트**: `/`(생성), `/e/:id`(참여), `/e/:id/results`(결과) — 모두 `frontend/public` 정적 파일 서빙.

## 4. 역할 분담
기능 단위로 나누며, 각 기능의 백엔드·프론트·테스트는 한 담당자가 맡는다.

| 기능 | 담당 | 파일 |
|---|---|---|
| 기능1: 이벤트 생성·공유 링크 | Claude 매니저 | `backend/routes/events.js`, `frontend/public/index.html` |
| 기능2: 이름 입력·가능 날짜 체크 | GPT 매니저 | `backend/routes/responses.js`, `frontend/public/event.html`, 테스트 `backend/test/responses.test.js` |
| 기능3: 결과·1위 추천 | GPT 매니저 | `backend/routes/results.js`, `frontend/public/results.html`, 테스트 `backend/test/results.test.js` |
| 공통 뼈대 | Claude | `package.json`, `backend/server.js`, `backend/db.js`, `frontend/public/app.js`, `frontend/public/style.css`, `backend/test/events.test.js` |

- **추천**: 가장 많은 날(rank 1)을 결과 화면에 강조 표시한다 (동률이면 rank 1이 여러 개 — 모두 강조).
- **규칙**: 서로 상대 담당 파일은 수정 금지. 변경이 필요하면 이 DESIGN.md를 먼저 수정·합의한 뒤 반영한다. 계약(3장) 변경도 동일.
- 라우터는 `req.app.locals.db`(better-sqlite3 인스턴스)를 사용하고 모두 `/api/events`에 마운트된다.

### 폴더 구조
```
일정모아/
├─ DESIGN.md
├─ package.json
├─ .gitignore
├─ backend/
│  ├─ server.js          # createApp(), 직접 실행 시 listen (PORT||3000)
│  ├─ db.js              # 스키마, DB_PATH (기본 backend/data.sqlite)
│  ├─ routes/
│  │  ├─ events.js       # 기능1
│  │  ├─ responses.js    # 기능2
│  │  └─ results.js      # 기능3
│  └─ test/
│     ├─ events.test.js
│     ├─ responses.test.js
│     └─ results.test.js
└─ frontend/public/
   ├─ index.html         # 기능1
   ├─ event.html         # 기능2
   ├─ results.html       # 기능3
   ├─ app.js
   └─ style.css
```

## 5. 완료 기준
- [ ] 백엔드 테스트가 모두 통과 (`npm test`)
- [ ] 루트에서 `npm start` 한 번으로 서버 실행, 브라우저에서 `/` 접속 가능
- [ ] 시나리오 동작: 이벤트 생성 → 링크 접속 → 2명 이상 응답 → 결과 순위 정확히 표시
- [ ] 4개 API가 위 JSON 계약과 일치 (Claude 매니저 리뷰 통과)
- [ ] 제외 범위 기능이 포함되지 않음
