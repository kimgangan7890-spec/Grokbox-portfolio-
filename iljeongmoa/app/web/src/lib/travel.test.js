import { describe, it, expect } from "vitest";
// [레거시 · REMOVE-2/3 · L-4 삭제 대상] travel.js는 P0-0에서 화면·번들 진입점에서 분리됐다(17.3).
// 짝 파일 삭제 전까지 회귀 확인용으로 순수 함수만 검사한다. 편집 원본 보존 검사는 eventEdit.test.js로 옮겼다.
import { manualTravelFields, travelQuality, travelQualityLabel } from "./travel.js";

const now = Date.parse("2026-11-17T12:00:00+09:00");
const event = { id: "e", travelMin: 35, travelQuality: "route", travelMode: "transit", travelUpdatedAt: 1 };

describe("DEP-6 직접 입력 (레거시)", () => {
  it.each([0, 40, 600])("%i분은 manual과 입력 시각·수단을 저장", (value) => {
    expect(manualTravelFields(String(value), "walk", now)).toEqual({ travelMin: value, travelQuality: "manual", travelUpdatedAt: now, travelMode: "walk" });
  });
  it.each(["", "  ", null, undefined])("빈 입력 %s는 0분이 아닌 none", (value) => {
    expect(manualTravelFields(value, "", now)).toMatchObject({ travelMin: null, travelQuality: "none", travelUpdatedAt: now });
    expect(manualTravelFields(value, "", now).travelMode).toBeUndefined();
  });
  it.each([-1, 601, "2.5", "bad", Infinity, NaN])("잘못된 입력 %s는 거절", (value) => {
    expect(() => manualTravelFields(value, "car", now)).toThrow("0~600 사이의 정수");
  });
  it("옛 값·0분은 직접 입력, none은 빈 값", () => {
    expect(travelQualityLabel({ travelMin: 0 }, now)).toBe("직접 입력");
    expect(travelQualityLabel({ travelMin: 40, travelQuality: "manual", travelUpdatedAt: 1 }, now)).toBe("직접 입력");
    for (const value of [null, "", undefined]) expect(travelQuality({ travelMin: value })).toBe("none");
  });
  it("기존 approx는 예상, route는 24시간 경계부터 예상", () => {
    expect(travelQualityLabel({ ...event, travelQuality: "approx" }, now)).toBe("예상");
    expect(travelQualityLabel({ ...event, travelUpdatedAt: now - 86400000 + 1 }, now)).toBe("");
    expect(travelQualityLabel({ ...event, travelUpdatedAt: now - 86400000 }, now)).toBe("예상");
  });
});
