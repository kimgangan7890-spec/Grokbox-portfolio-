# 배포 가이드

이 앱은 **백엔드가 없는 순수 정적 웹앱(SPA)** 이에요. 모든 계산이 브라우저에서 돌기 때문에
서버·데이터베이스·API 키가 필요 없고, **정적 호스팅에 파일만 올리면 끝**입니다. 무료 요금제로 충분해요.

> 2026-10-07: 호스팅 연결(master push 시 자동 배포)은 했다고 보고 있음 — 사이트 주소에서 최신 버전 반영 확인 필요.

---

## 0. 먼저 빌드 (공통)

```bash
cd ~/Desktop/ac-circuit-master
npm run build
```

- 결과물이 `dist/` 폴더에 생깁니다(HTML+JS+CSS, gzip 약 75KB).
- 로컬에서 빌드 결과 미리보기: `npm run preview` → http://localhost:4173

---

## 방법 A. Vercel (추천 · 가장 쉬움)

**CLI로:**
```bash
npm i -g vercel
vercel
```
질문이 나오면 대부분 Enter. Vite 프로젝트로 자동 인식되고(빌드 `npm run build`, 출력 `dist`), 배포 URL이 나옵니다.

**또는 GitHub 연동:** github.com에 repo를 올린 뒤 vercel.com에서 "Import Project" → 그 repo 선택.
이후엔 push할 때마다 자동 배포돼요.

---

## 방법 B. Netlify (드래그&드롭이 제일 간단)

1. `npm run build` 로 `dist/` 생성.
2. https://app.netlify.com/drop 에 접속.
3. **`dist` 폴더를 통째로 브라우저 창에 끌어다 놓기** → 바로 URL 발급.

repo 연동도 가능(빌드 명령 `npm run build`, 게시 폴더 `dist`).

---

## 방법 C. Cloudflare Pages

- Pages → Create → Connect to Git → repo 선택.
- Build command: `npm run build`, Output directory: `dist`.

---

## 방법 D. GitHub Pages (무료지만 설정 한 가지 필요)

GitHub Pages는 보통 `https://<아이디>.github.io/<레포이름>/` 처럼 **하위 경로**로 서비스돼서,
`vite.config.ts` 에 base 경로를 알려줘야 합니다:

```ts
// vite.config.ts
export default defineConfig({
  plugins: [react()],
  base: '/ac-circuit-master/', // ← 레포 이름
});
```

그 뒤 `npm run build` → `dist/` 내용을 `gh-pages` 브랜치에 올리면 됩니다.
(Vercel/Netlify는 루트 도메인이라 이 설정이 필요 없어서 더 간단해요.)

---

## 설치형 웹앱(PWA) — 홈 화면에 앱으로 설치

배포된 사이트는 **앱처럼 설치**할 수 있어요 (`public/manifest.webmanifest`, `public/sw.js`, `src/lib/pwa.ts`).
- **갤럭시(크롬·삼성 인터넷)**: 사이트를 열면 위쪽 탭 줄에 **📲 앱 설치** 버튼이 생겨요. 없으면 메뉴(⋮) → "홈 화면에 추가 / 앱 설치".
- **아이폰(사파리)**: 공유 버튼 → "홈 화면에 추가".
- **PC(크롬·엣지)**: 주소창 오른쪽 설치 아이콘.
- 설치하면 아이콘으로 **전체 화면** 실행, 한 번 열어 본 뒤에는 **인터넷 없이도** 열려요(AI 기능만 인터넷 필요).
- **업데이트는 자동**: master 에 push → 호스팅이 새로 배포 → 앱을 다음에 열 때 새 버전. 다시 설치할 필요 없음.
- 주의: 서비스 워커는 배포 빌드에서만 켜져요(`npm run dev` 에서는 꺼짐). 사이트가 **https** 여야 설치돼요(Vercel·Netlify·GitHub Pages 는 기본 https).

## 다른 사람이 설치해서 써도 괜찮나? (체크리스트)

| 항목 | 상태 |
|---|---|
| 내 비용 | 호스팅 무료 요금제. AI 는 **각자 자기 Gemini 키** → 다른 사람이 써도 내 요금 0원 |
| 개인 데이터 | 오답노트·AI 풀이·문제지·키 모두 **각자 기기 브라우저에만** 저장. 서로 안 보이고 서버로 안 감 |
| 방문 측정 | GoatCounter(무료·쿠키 없음)가 **방문 횟수만** 센다. 입력값·키·사진·오답노트는 보내지 않음. 대시보드 https://accircuitmaster.goatcounter.com |
| API 키 | 코드·사이트에 키 없음. 사용자가 입력한 키는 그 기기에만. **공용 PC 에서는 다 쓰고 "키 삭제"** |
| 사진 | AI 사진 인식 때 사진이 **사용자 본인 키로 Google(Gemini)** 에 전송됨. 무료 요금제는 구글이 서비스 개선에 쓸 수 있으니 민감한 사진은 넣지 않기 |
| 기기 바꾸면 | 데이터가 안 따라감(로그인 없음). 남길 것은 PDF·삼성노트로 내보내기, 오답노트는 백업 파일 |
| 저작권 | 교재·강의 자료를 옮긴 문제지는 **개인 학습용**. 저장소·사이트에 공개로 올려 배포하지 않기 |
| AI 정확도 | AI 풀이는 틀릴 수 있음 → 앱에 안내 문구 있음, 공식 계산기·앱 검산으로 확인 |

---

## 참고

- **환경변수·비밀키 없음** — 그대로 올려도 노출될 게 없습니다(전부 공개 가능한 프런트엔드 코드).
- 나중에 학습자료→Claude 분석(PRD 3.3)이나 자유서술형 문제(LLM) 기능을 붙이면, 그때는
  API 키를 감추기 위한 **작은 백엔드(서버리스 함수)**가 필요해집니다. 지금 단계에선 불필요.
- 추천: 처음엔 **Netlify 드래그&드롭**으로 5초 만에 확인 → 계속 쓸 거면 **Vercel/Netlify repo 연동**.
