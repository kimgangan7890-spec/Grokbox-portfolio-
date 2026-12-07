// PRD 13.3 접근성 회귀 방지: 색 대비(WCAG 2.1 AA)와 터치 영역(48dp). styles.css 텍스트만 읽는다.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");

// 라이트 = 첫 :root 블록, 다크 = prefers-color-scheme: dark 안의 :root 블록(라이트 위에 덮어씀)
function vars(block) {
  const out = {};
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g)) out[m[1]] = m[2];
  return out;
}
const lightBlock = css.match(/:root\s*\{([^}]*)\}/)[1];
const darkBlock = css.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}/)[1];
const light = vars(lightBlock);
const dark = { ...light, ...vars(darkBlock) };

function lum(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) {
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe("색 대비 (WCAG 2.1 AA)", () => {
  const themes = { 라이트: light, 다크: dark };
  for (const [name, t] of Object.entries(themes)) {
    it(`${name}: --faint 글자는 bg·card 위에서 4.5:1 이상`, () => {
      expect(ratio(t["--faint"], t["--bg"])).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t["--faint"], t["--card"])).toBeGreaterThanOrEqual(4.5);
    });
    it(`${name}: --muted 글자는 bg·card 위에서 4.5:1 이상`, () => {
      expect(ratio(t["--muted"], t["--bg"])).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t["--muted"], t["--card"])).toBeGreaterThanOrEqual(4.5);
    });
    it(`${name}: accent 위 --accent-ink 글자 4.5:1 이상`, () => {
      expect(ratio(t["--accent-ink"], t["--accent"])).toBeGreaterThanOrEqual(4.5);
    });
    it(`${name}: warn 위 --warn-ink(.badge) 글자 4.5:1 이상`, () => {
      expect(ratio(t["--warn-ink"], t["--warn"])).toBeGreaterThanOrEqual(4.5);
    });
    it(`${name}: accent·warn 큰 글자(오늘 표시·출발 시각)는 accent-soft/warn-soft 위 3:1 이상`, () => {
      expect(ratio(t["--accent"], t["--accent-soft"])).toBeGreaterThanOrEqual(3);
      expect(ratio(t["--warn"], t["--warn-soft"])).toBeGreaterThanOrEqual(3);
    });
  }
  it(".badge 글자색이 --warn-ink 변수를 쓴다(하드코딩 흰색 금지)", () => {
    expect(rule(".badge")).toMatch(/color:\s*var\(--warn-ink\)/);
  });
});

// 선택자 한 줄 규칙의 본문. 선택자 목록(쉼표) 안에 있어도 찾는다.
function rule(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?:^|[},\\n])\\s*(?:[^{}]*,\\s*)?${esc}\\s*(?:,[^{}]*)?\\{([^}]*)\\}`, "gm");
  return [...css.matchAll(re)].map((m) => m[1]).join(" ");
}
const px = (body, prop) => {
  const m = body.match(new RegExp(`(?:^|[;\\s])${prop}:\\s*(-?[\\d.]+)px`));
  return m ? Number(m[1]) : null;
};

describe("터치 영역 48px 이상 (13.3)", () => {
  it("기본 button/.btn 은 min-height 48px", () => {
    expect(px(rule("button"), "min-height")).toBeGreaterThanOrEqual(48);
    expect(px(rule(".btn"), "min-height")).toBeGreaterThanOrEqual(48);
  });
  it("달력 날짜 칸 .cell, 시간표 머리 .hd, 하단 탭은 min-height 48px 이상", () => {
    expect(px(rule(".cell"), "min-height")).toBeGreaterThanOrEqual(48);
    expect(px(rule(".tg-head .hd"), "min-height")).toBeGreaterThanOrEqual(48);
    expect(px(rule("nav.tabs button"), "min-height")).toBeGreaterThanOrEqual(48);
  });
  it("이전/다음 화살표는 min-width 48px 이상(min-height 는 기본 button 에서)", () => {
    expect(px(rule(".nav-head .arrow"), "min-width")).toBeGreaterThanOrEqual(48);
  });
  // 보이는 크기를 유지하는 요소: min-height 0 + position:relative + ::after 의 음수 inset 으로 넓힌다.
  // 보이는 높이(추정 px) + 위아래 확장(inset) 이 48 이상이어야 한다.
  const expanded = [
    { sel: "button.small", base: "button.small", visible: 31, after: "button.small::after" }, // 6+6+13*1.4
    { sel: ".seg button", base: ".seg button", visible: 29, after: ".seg button::after" },
    { sel: ".seg-sm button", base: ".seg-sm button", visible: 25, after: ".seg-sm button::after" },
    { sel: ".today-btn", base: ".today-btn", visible: 25, after: ".today-btn::after" },
    { sel: "button.link", base: "button.link", visible: 20, after: "button.link::after" },
  ];
  for (const e of expanded) {
    it(`${e.sel}: ::after 로 세로 48px 이상 확보`, () => {
      const base = rule(e.base);
      // .seg-sm 은 .seg 규칙(position:relative)을 함께 받는다
      const baseAll = e.sel === ".seg-sm button" ? base + rule(".seg button") : base;
      expect(baseAll).toMatch(/position:\s*relative/);
      const after = rule(e.after);
      // .seg-sm button::after 는 .seg button::after 의 position:absolute 를 함께 받는다
      const afterAll = e.sel === ".seg-sm button" ? after + rule(".seg button::after") : after;
      expect(afterAll).toMatch(/position:\s*absolute/);
      const m = after.match(/inset:\s*(-[\d.]+)px/);
      expect(m, `${e.after} inset`).toBeTruthy();
      expect(e.visible + 2 * Math.abs(Number(m[1]))).toBeGreaterThanOrEqual(48);
    });
  }
  it("빈 시간 칸은 기존 48px 영역(inset -9px) 유지", () => {
    expect(rule("button.free-cell::after")).toMatch(/inset:\s*-9px/);
  });
});
