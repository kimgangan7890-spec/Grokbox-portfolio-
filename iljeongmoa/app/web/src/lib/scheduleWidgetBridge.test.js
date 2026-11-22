import { describe, it, expect, vi } from "vitest";
import { createScheduleWidgetBridge, calendarTargetFor } from "./scheduleWidgetBridge.js";

describe("WIDGET-1 위젯에서 날짜로 열기", () => {
  it("android에서 유효 날짜를 돌려준다", async () => {
    const plugin = { openDate: vi.fn(async () => ({ date: "2026-12-06" })) };
    expect(await createScheduleWidgetBridge({ plugin, platform: "android" }).openDate()).toBe("2026-12-06");
  });
  it.each([{ date: "2026/12/06" }, { date: "../../x" }, { date: null }, {}, null])("잘못된 값 %j은 null", async (res) => {
    const plugin = { openDate: vi.fn(async () => res) };
    expect(await createScheduleWidgetBridge({ plugin, platform: "android" }).openDate()).toBeNull();
  });
  it("web·플러그인 오류는 null", async () => {
    const plugin = { openDate: vi.fn(async () => ({ date: "2026-12-06" })) };
    expect(await createScheduleWidgetBridge({ plugin, platform: "web" }).openDate()).toBeNull();
    expect(plugin.openDate).not.toHaveBeenCalled();
    const bad = { openDate: vi.fn(async () => { throw new Error("native"); }) };
    expect(await createScheduleWidgetBridge({ plugin: bad, platform: "android" }).openDate()).toBeNull();
  });
  it("onDateOpened가 등록되고 해제된다", async () => {
    const remove = vi.fn();
    let listener;
    const plugin = { addListener: vi.fn(async (name, fn) => { listener = fn; return { remove }; }) };
    const cb = vi.fn();
    const off = createScheduleWidgetBridge({ plugin, platform: "android" }).onDateOpened(cb);
    await Promise.resolve(); await Promise.resolve();
    expect(plugin.addListener).toHaveBeenCalledWith("dateOpened", expect.any(Function));
    listener({ date: "2026-12-06" }); listener({ date: "bad" });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith("2026-12-06");
    off();
    expect(remove).toHaveBeenCalledTimes(1);
  });
  it("web에서는 리스너를 등록하지 않는다", () => {
    const plugin = { addListener: vi.fn() };
    createScheduleWidgetBridge({ plugin, platform: "web" }).onDateOpened(() => {})();
    expect(plugin.addListener).not.toHaveBeenCalled();
  });
  it("calendarTargetFor가 달력 상태를 만든다", () => {
    expect(calendarTargetFor("2026-12-06")).toEqual({ tab: "cal", selKey: "2026-12-06", viewMonth: new Date(2026, 11, 1) });
    expect(calendarTargetFor("2026-13-06")).toBeNull();
    expect(calendarTargetFor("x")).toBeNull();
  });
});

describe("WIDGET-1 일정 위젯 갱신 요청 다리", () => {
  it("android면 plugin.refresh를 1회 부른다", async () => {
    const plugin = { refresh: vi.fn(async () => ({})) };
    expect(await createScheduleWidgetBridge({ plugin, platform: "android" }).refresh()).toBe(true);
    expect(plugin.refresh).toHaveBeenCalledTimes(1);
  });
  it.each(["web", "ios"])("%s에서는 아무것도 하지 않는다", async (platform) => {
    const plugin = { refresh: vi.fn() };
    expect(await createScheduleWidgetBridge({ plugin, platform }).refresh()).toBe(false);
    expect(plugin.refresh).not.toHaveBeenCalled();
  });
  it("plugin.refresh가 reject·throw해도 던지지 않는다", async () => {
    const rejecting = { refresh: vi.fn(async () => { throw new Error("native"); }) };
    await expect(createScheduleWidgetBridge({ plugin: rejecting, platform: () => "android" }).refresh()).resolves.toBe(false);
    const throwing = { refresh: () => { throw new Error("sync"); } };
    await expect(createScheduleWidgetBridge({ plugin: throwing, platform: "android" }).refresh()).resolves.toBe(false);
  });
});
