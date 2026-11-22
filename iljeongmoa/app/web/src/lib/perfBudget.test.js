// 출시 점검 P0-9 1-2·1-6 (PRD_v3 13.1): 성능 계측 테스트.
// 기준 100ms는 완화하지 않는다. 워밍업 1회 뒤 여러 번 재서 중앙값으로 판정한다(일시적 GC·부하 흔들림 완화).
// 느린 기기에서만 PERF_STRICT=0 으로 시간 단언을 건너뛸 수 있다(정합성 테스트는 항상 돈다).
import { describe, it, expect } from "vitest";
import { projectShare } from "./share/projection.js";
import { dayList, clashSet, freeTime, ymd } from "./time.js";
import { createAppPersistence, snapshotReason } from "./appPersistence.js";
import { createLocalStore, emptyState } from "./store.js";
import { createAtomicFileStore, createMemoryFileAdapter } from "./largeDataStore.js";

const LIMIT_MS = 100;
const RUNS = 9;
const perfIt = process.env.PERF_STRICT === "0" ? it.skip : it;
const NOW = new Date(2026, 10, 22, 10, 0); // 2026-11-22(일) 10:00, 기기 시간대

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
function measure(fn) {
  fn(); // 워밍업 1회(JIT·캐시)
  const times = [];
  for (let i = 0; i < RUNS; i++) { const t0 = performance.now(); fn(); times.push(performance.now() - t0); }
  return median(times);
}
async function measureAsync(fn) {
  await fn();
  const times = [];
  for (let i = 0; i < RUNS; i++) { const t0 = performance.now(); await fn(); times.push(performance.now() - t0); }
  return median(times);
}

const dayKey = (offset) => ymd(new Date(2026, 10, 22 + offset));
/** n개: 절반은 매주 반복(요일·시간 분산, 일부 skip), 절반은 4주 안의 단발 일정. */
function makeEvents(n = 2000) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const h = 8 + (i % 12);
    const base = { id: `e${i}`, title: `일정${i}`, start: `${String(h).padStart(2, "0")}:${i % 2 ? "30" : "00"}`, end: `${String(h + 1).padStart(2, "0")}:${i % 2 ? "50" : "20"}` };
    if (i % 2 === 0) out.push({ ...base, recur: { dow: i % 7, from: dayKey(-30), until: dayKey(120), skip: i % 4 === 0 ? [dayKey(3)] : [] } });
    else out.push({ ...base, date: dayKey(i % 28) });
  }
  return out;
}

describe("성능(13.1) 1-6: 바쁨 블록 계산 2,000개(반복 포함) 100ms", () => {
  const events = makeEvents();
  it("입력 전제: 2,000개 중 반복 1,000개, 4주 범위에서 정렬·비중첩 블록이 나온다", () => {
    expect(events).toHaveLength(2000);
    expect(events.filter((e) => e.recur)).toHaveLength(1000);
    const r = projectShare({ events, roomId: "r", visibility: "title", now: NOW });
    expect(r.blocks.length).toBeGreaterThan(0);
    for (let i = 1; i < r.blocks.length; i++) expect(r.blocks[i][0]).toBeGreaterThan(r.blocks[i - 1][1]);
  });
  perfIt(`projectShare(반복 전개·병합·상한 정리)가 중앙값 ${LIMIT_MS}ms 이하`, () => {
    const t = measure(() => projectShare({ events, roomId: "r", visibility: "title", now: NOW }));
    console.log(`[perf] 1-6 바쁨 블록 2,000개(반복 1,000): 중앙값 ${t.toFixed(1)}ms`);
    expect(t).toBeLessThan(LIMIT_MS);
  });
});

describe("성능(13.1) 1-2: 일정 저장 → 화면 반영 100ms", () => {
  const todayKey = ymd(NOW);
  // App.commit과 같은 순서: fn(previous)로 다음 상태 → 화면 파생 데이터(dayList·겹침·빈 시간) → 로컬 저장(persistence.save).
  const screenOf = (state) => {
    const list = dayList(state.events, todayKey);
    return { list, clash: clashSet(list), free: freeTime(todayKey, list, { now: NOW }) };
  };
  const setup = () => {
    const values = new Map();
    const store = createLocalStore({ getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v), removeItem: (k) => values.delete(k) });
    const files = createAtomicFileStore(createMemoryFileAdapter());
    return createAppPersistence({ store, files, platform: "android", now: () => NOW, tz: () => "Asia/Seoul" });
  };
  // 일정이 이미 2,000개 있는 사용자가 오늘 일정 하나를 더하는 큰 입력.
  const previous = { ...emptyState(), events: makeEvents() };
  let seq = 0;
  const newEvent = () => ({ id: `new${seq++}`, title: "추가", date: todayKey, start: "15:00", end: "16:00" });

  it("저장 이유가 event-saved이고 화면 파생 데이터에 새 일정이 들어간다(정합성)", () => {
    const next = { ...previous, events: [...previous.events, newEvent()] };
    expect(snapshotReason(previous, next)).toBe("event-saved");
    expect(screenOf(next).list.some((e) => e.title === "추가")).toBe(true);
    expect(screenOf(previous).list.some((e) => e.title === "추가")).toBe(false);
  });
  perfIt(`다음 상태 계산 → 화면 파생 데이터까지 중앙값 ${LIMIT_MS}ms 이하`, () => {
    const t = measure(() => {
      const next = { ...previous, events: [...previous.events, newEvent()] };
      if (!screenOf(next).list.length) throw new Error("화면 반영 실패");
    });
    console.log(`[perf] 1-2 저장→화면 파생(동기 경로): 중앙값 ${t.toFixed(2)}ms`);
    expect(t).toBeLessThan(LIMIT_MS);
  });
  perfIt(`저장 호출 → 화면 반영 → 원본 저장·스냅샷 쓰기(모의)까지 중앙값 ${LIMIT_MS}ms 이하`, async () => {
    const app = setup();
    const t = await measureAsync(async () => {
      const next = { ...previous, events: [...previous.events, newEvent()] };
      const screen = screenOf(next); // 화면은 저장 완료를 기다리지 않고 먼저 바뀐다
      const r = await app.save(previous, next);
      if (!screen.list.length || r.status === "failed") throw new Error("저장·반영 실패");
    });
    console.log(`[perf] 1-2 저장 호출→저장·스냅샷 완료(모의): 중앙값 ${t.toFixed(1)}ms`);
    expect(t).toBeLessThan(LIMIT_MS);
  });
});
