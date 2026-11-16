import { afterEach, describe, it, expect, vi } from "vitest";
import { connectVisibleMinuteClock } from "./visibleMinuteClock.js";

afterEach(() => vi.useRealTimers());
function setup(visibilityState = "visible") {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-17T13:33:42+09:00"));
  const doc = new EventTarget(), win = new EventTarget(), tick = vi.fn();
  doc.visibilityState = visibilityState;
  const disconnect = connectVisibleMinuteClock(doc, win, tick);
  return { doc, win, tick, disconnect };
}

describe("DEP-5 보이는 동안 분 경계 갱신", () => {
  it("처음 읽은 뒤 정확한 다음 분부터 갱신하고 중복 타이머를 만들지 않는다", () => {
    const { win, tick, disconnect } = setup();
    expect(tick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(17999);
    expect(tick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(tick.mock.lastCall[0].toISOString()).toBe("2026-11-17T04:34:00.000Z");
    for (const name of ["focus", "pageshow", "focus"]) win.dispatchEvent(new Event(name));
    expect(vi.getTimerCount()).toBe(1);
    tick.mockClear();
    vi.advanceTimersByTime(60000);
    expect(tick).toHaveBeenCalledTimes(1);
    disconnect();
  });
  it("숨김 중 중단하고 복귀·날짜 변경 즉시 현재 시각을 다시 읽는다", () => {
    const { doc, win, tick, disconnect } = setup();
    doc.visibilityState = "hidden";
    doc.dispatchEvent(new Event("visibilitychange"));
    for (const name of ["focus", "pageshow"]) win.dispatchEvent(new Event(name));
    vi.advanceTimersByTime(86400000);
    expect(tick).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(+tick.mock.lastCall[0]).toBe(Date.now());
    expect(vi.getTimerCount()).toBe(1);
    win.dispatchEvent(new Event("pagehide"));
    expect(vi.getTimerCount()).toBe(0);
    win.dispatchEvent(new Event("pageshow"));
    expect(vi.getTimerCount()).toBe(1);
    disconnect();
    tick.mockClear();
    for (const name of ["focus", "pageshow"]) win.dispatchEvent(new Event(name));
    doc.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(60000);
    expect(tick).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("숨긴 채 처음 열었을 때도 타이머를 돌리지 않는다", () => {
    const { tick, disconnect } = setup("hidden");
    vi.advanceTimersByTime(60000);
    expect(tick).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    disconnect();
  });
});
