/* WIDGET-1 (12.6): 스냅샷 쓰기 직후 네이티브 일정 위젯에 다시 그리기를 요청한다.
 * 위젯은 snapshot/snapshot.json만 읽는다. 여기서는 위젯 전용 계산·파일을 만들지 않는다.
 * 웹·iOS에서는 아무것도 하지 않고, 실패는 삼킨다(스냅샷 쓰기 결과를 바꾸지 않는다).
 */
import { Capacitor, registerPlugin } from "@capacitor/core";

const currentPlatform = () => (Capacitor.isNativePlatform() ? Capacitor.getPlatform() : "web");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (v) => (typeof v === "string" && DATE_RE.test(v) ? v : null);

/** 위젯에서 날짜로 열렸을 때 달력 상태(S-29 "누르면 달력의 그 날짜로"). 잘못된 날짜면 null. */
export function calendarTargetFor(date) {
  const key = validDate(date);
  if (!key) return null;
  const [y, m] = key.split("-").map(Number);
  if (m < 1 || m > 12) return null;
  return { tab: "cal", selKey: key, viewMonth: new Date(y, m - 1, 1) };
}

export function createScheduleWidgetBridge({ plugin, platform = currentPlatform } = {}) {
  const platformOf = () => (typeof platform === "function" ? platform() : platform);
  return {
    async refresh() {
      if (platformOf() !== "android") return false;
      try { await (plugin ?? registerPlugin("ScheduleWidget")).refresh(); return true; } catch { return false; }
    },
    /** 처음 시작 인텐트의 날짜(한 번만). 웹·iOS·오류·잘못된 형식은 null. */
    async openDate() {
      if (platformOf() !== "android") return null;
      try { return validDate((await (plugin ?? registerPlugin("ScheduleWidget")).openDate())?.date); } catch { return null; }
    },
    /** 앱이 떠 있을 때 위젯으로 들어온 날짜를 받는다. 해제 함수를 돌려준다. */
    onDateOpened(cb) {
      if (platformOf() !== "android") return () => {};
      let handle = null;
      let removed = false;
      const p = plugin ?? registerPlugin("ScheduleWidget");
      try {
        Promise.resolve(p.addListener("dateOpened", (e) => { const d = validDate(e?.date); if (d) cb(d); }))
          .then((h) => { if (removed) h?.remove?.(); else handle = h; }, () => {});
      } catch { /* 리스너 등록 실패는 앱을 막지 않는다 */ }
      return () => { removed = true; try { handle?.remove?.(); } catch { /* ignore */ } };
    },
  };
}

export const scheduleWidgetBridge = createScheduleWidgetBridge({ plugin: registerPlugin("ScheduleWidget") });
export default scheduleWidgetBridge;
