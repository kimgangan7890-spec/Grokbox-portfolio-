# CLAUDE.md — AC Circuit Master

- 한국어로 답한다. 사용자는 회로이론을 배우는 학생이다.
- 문제 사진(시험지·슬라이드·판서)을 받아 "문제지로 만들어 달라"고 하면 `docs/문제지-링크.md` 를 따른다:
  읽은 뒤 **불확실한 부분을 먼저 목록으로 물어보고**, 확정되면 문제지 JSON → `node scripts/sheet-link.mjs` 로 링크를 만들어 준다.
- 기능별 기획·상태는 `docs/MVP-*.md` 에 있다.
- 확인: `npm run build` (타입체크 + 빌드).
