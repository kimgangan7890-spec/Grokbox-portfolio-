import { describe, it, expect, vi } from "vitest";
import { createScheduleWidgetBridge } from "./scheduleWidgetBridge.js";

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
