# 배포 가이드

이 앱은 **백엔드가 없는 순수 정적 웹앱(SPA)** 이에요. 모든 계산이 브라우저에서 돌기 때문에
서버·데이터베이스·API 키가 필요 없고, **정적 호스팅에 파일만 올리면 끝**입니다. 무료 요금제로 충분해요.

> 아직 실제 배포는 안 한 상태입니다. 형님이 로컬(`npm run dev`)에서 써보고 괜찮으면 아래 중 하나로 올리면 됩니다.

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

## 참고

- **환경변수·비밀키 없음** — 그대로 올려도 노출될 게 없습니다(전부 공개 가능한 프런트엔드 코드).
- 나중에 학습자료→Claude 분석(PRD 3.3)이나 자유서술형 문제(LLM) 기능을 붙이면, 그때는
  API 키를 감추기 위한 **작은 백엔드(서버리스 함수)**가 필요해집니다. 지금 단계에선 불필요.
- 추천: 처음엔 **Netlify 드래그&드롭**으로 5초 만에 확인 → 계속 쓸 거면 **Vercel/Netlify repo 연동**.
