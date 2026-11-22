/* WIDGET-1 (12.6): 스냅샷 쓰기 직후 네이티브 일정 위젯에 다시 그리기를 요청한다.
 * 위젯은 snapshot/snapshot.json만 읽는다. 여기서는 위젯 전용 계산·파일을 만들지 않는다.
 * 웹·iOS에서는 아무것도 하지 않고, 실패는 삼킨다(스냅샷 쓰기 결과를 바꾸지 않는다).
 */
import { Capacitor, registerPlugin } from "@capacitor/core";

const currentPlatform = () => (Capacitor.isNativePlatform() ? Capacitor.getPlatform() : "web");

export function createScheduleWidgetBridge({ plugin, platform = currentPlatform } = {}) {
  const platformOf = () => (typeof platform === "function" ? platform() : platform);
  return {
    async refresh() {
      if (platformOf() !== "android") return false;
      try { await (plugin ?? registerPlugin("ScheduleWidget")).refresh(); return true; } catch { return false; }
    },
  };
}

export const scheduleWidgetBridge = createScheduleWidgetBridge({ plugin: registerPlugin("ScheduleWidget") });
export default scheduleWidgetBridge;
