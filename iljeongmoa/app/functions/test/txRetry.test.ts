import { describe, expect, it } from "vitest";
import { ServerError } from "../src/errors";
import { TX_RETRIES, withContentionRetry } from "../src/txRetry";

/** 에뮬레이터 없이 도는 단위 테스트. */
const aborted = () => Object.assign(new Error("Too much contention"), { code: 10 });
const noSleep = async () => undefined;

describe("withContentionRetry", () => {
  it("ABORTED가 몇 번 나도 이내에 성공하면 결과를 돌려준다", async () => {
    let n = 0;
    const out = await withContentionRetry(async () => { if (++n <= TX_RETRIES) throw aborted(); return "ok"; }, { sleep: noSleep });
    expect(out).toBe("ok");
    expect(n).toBe(TX_RETRIES + 1);
  });
  it("계속 ABORTED면 첫 시도 + 3회 재시도 뒤 ServerError UNAVAILABLE(details.code 포함)", async () => {
    let n = 0;
    const waits: number[] = [];
    const e = await withContentionRetry(async () => { n++; throw aborted(); }, { sleep: async (ms) => { waits.push(ms); } }).catch((x) => x);
    expect(e).toBeInstanceOf(ServerError);
    expect(e.code).toBe("UNAVAILABLE");
    expect(e.details.code).toBe("UNAVAILABLE");
    expect(n).toBe(TX_RETRIES + 1);
    expect(waits).toHaveLength(TX_RETRIES);
    expect(waits[2]).toBeGreaterThan(waits[0]); // 지수 백오프(흔들림 범위 안에서 증가)
  });
  it("ABORTED가 아닌 오류(ServerError 포함)는 재시도 없이 그대로 던진다", async () => {
    let n = 0;
    const se = new ServerError("ROOM_FULL", "가득");
    expect(await withContentionRetry(async () => { n++; throw se; }, { sleep: noSleep }).catch((x) => x)).toBe(se);
    const other = Object.assign(new Error("x"), { code: 13 });
    expect(await withContentionRetry(async () => { n++; throw other; }, { sleep: noSleep }).catch((x) => x)).toBe(other);
    expect(n).toBe(2);
  });
});
