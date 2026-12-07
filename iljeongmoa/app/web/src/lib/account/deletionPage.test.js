import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { DELETED_ITEMS, KEPT_ITEMS, OWNER_ROOMS_NOTE, DELETE_WARNING } from "./deletionCopy.js";

// app/web/src/lib/account → 저장소 루트의 firebase/public/delete-account/index.html
const PAGE = new URL("../../../../../firebase/public/delete-account/index.html", import.meta.url);
const html = readFileSync(PAGE, "utf8");

describe("앱 밖 계정 삭제 요청 페이지(AUTH-3 규칙 5)", () => {
  it("스크립트 태그가 없고 DQ-35 자리와 DQ-10 표시가 있다", () => {
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain("TODO(DQ-35)");
    expect(html).toContain("TODO(DQ-10)");
  });

  it("deletionCopy.js의 삭제·남는 항목과 안내 문장이 모두 들어 있다", () => {
    for (const s of [...DELETED_ITEMS, ...KEPT_ITEMS, OWNER_ROOMS_NOTE, DELETE_WARNING]) {
      expect(html, s).toContain(s);
    }
    expect(html).toContain("설정 → 계정·데이터 → 계정 삭제");
  });

  it("요청 화면은 mailto로 열기만 하고 서버 전송·외부 자원이 없다", () => {
    expect(html).toMatch(/<form[^>]+action="mailto:/);
    expect(html).toMatch(/type="email"/);
    expect(html).toMatch(/type="checkbox"[^>]*required/);
    expect(html).not.toMatch(/(src|href|action)="https?:/i);
  });

  it("Firebase 키·프로젝트 값이 없다", () => {
    expect(html).not.toContain("AIza");
    expect(html).not.toMatch(/firebaseapp|appspot|googleapis/i);
  });
});
