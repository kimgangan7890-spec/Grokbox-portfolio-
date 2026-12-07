import { describe, it, expect } from "vitest";
import { buildFreeGrid } from "./freeView.js";
import { computeFreeTime } from "./freeTime.js";
import { serializeBlocks } from "../share/projection.js";

const mn = (mo, d, h = 0, mi = 0) => Math.floor(new Date(2026, mo - 1, d, h, mi).getTime() / 60000);
const doc = (uid, blocks, cf = mn(11, 23), ct = mn(12, 21)) => ({ uid, coverageFrom: cf, coverageTo: ct, blocks: serializeBlocks(blocks), publishedAt: Date.UTC(2026, 10, 23) });
const member = (uid, name, freeBusy) => ({ uid, displayName: name, sharing: { state: "on" }, freeBusy });

describe("공개 제목 반영(7.8, 5.10)", () => {
  const range = { from: mn(11, 23), to: mn(11, 30) };
  const members = [
    member("a", "가", doc("a", [[mn(11, 24, 9), mn(11, 24, 11)]])),
    member("b", "나", doc("b", [[mn(11, 24, 9), mn(11, 24, 11)]])),
  ];
  const result = computeFreeTime({ members, range, filters: { minLength: 30 }, nowMs: Date.UTC(2026, 10, 23), withCells: true });
  const titles = new Map([["a", [{ s: mn(11, 24, 9), e: mn(11, 24, 11), title: "치과" }]]]);

  it("제목을 공개한 멤버의 바쁨 칸에만 글자가 붙고, 바쁨만 공개한 멤버에는 title 키가 없다", () => {
    const grid = buildFreeGrid(result, { titles });
    const tue = grid.days.find((d) => d.dayKey === "2026-11-24");
    const rowA = tue.rows.find((r) => r.uid === "a"); const rowB = tue.rows.find((r) => r.uid === "b");
    const at = (row, h) => row.cells.find((c) => c.start === mn(11, 24, h));
    expect(at(rowA, 9).title).toBe("치과");
    expect(at(rowA, 9).label).toContain("치과");
    expect(rowA.titles).toEqual([{ s: mn(11, 24, 9), e: mn(11, 24, 11), title: "치과" }]);
    expect(Object.keys(at(rowB, 9))).not.toContain("title");
    expect(Object.keys(rowB)).not.toContain("titles");
    expect(JSON.stringify(rowB)).not.toContain("치과");
    expect(Object.keys(at(rowA, 12))).not.toContain("title"); // 바쁨 블록 밖
  });

  it("titles를 주지 않으면 기존 모양 그대로다", () => {
    expect(JSON.stringify(buildFreeGrid(result))).not.toContain("title");
  });
});
