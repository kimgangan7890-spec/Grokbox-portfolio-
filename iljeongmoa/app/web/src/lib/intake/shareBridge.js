/*
 * IN-8 방법 1 / IN-1·IN-5 공유 수신 브리지. Android 네이티브 플러그인 "ShareIntake"(ShareIntakePlugin.kt).
 * 네이티브는 받은 공유 글을 메모리에만 들고 있다가 take()로 한 번 넘기고 바로 비운다(파일·URI 보관 없음).
 * 웹(브라우저)은 공유 수신이 없어 take()가 null이다. 개발용 입구는 붙여넣기(ShareIntakePanel).
 * TODO(V73): 카톡 등 앱별 공유 MIME·형태와 공유 시작 → 강제 종료 → 런처 재실행을 실기기에서 확인한다.
 */
import { Capacitor, registerPlugin } from "@capacitor/core";

const native = registerPlugin("ShareIntake");
const isAndroid = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

/** 네이티브 응답 → 세션 입력. 모르는 항목은 type:"unknown"으로 남겨 조용히 버리지 않는다. */
export function toPayload(r) {
  if (!r || r.status !== "ok") return null;
  const items = (Array.isArray(r.items) ? r.items : []).map((x) => (
    x?.type === "text" ? { type: "text", mime: String(x.mime || "text/plain"), text: String(x.text ?? "") }
      : x?.type === "image" ? { type: "image", mime: String(x.mime || "image/*") } : { type: "unknown" }));
  return { origin: "share", inputSessionId: typeof r.inputSessionId === "string" ? r.inputSessionId : null,
    receivedAt: Number.isFinite(r.receivedAt) ? r.receivedAt : Date.now(), items };
}

export function createShareBridge(plugin = native, android = isAndroid) {
  return {
    available: () => android(),
    async take() { return android() ? toPayload(await plugin.take()) : null; },
    async discard(inputSessionId) { if (android() && inputSessionId) await plugin.discard({ inputSessionId }); },
    /** 앱이 떠 있는 동안 새 공유가 오면 알린다. 반환: 해제 함수 */
    listen(fn) {
      if (!android()) return () => {};
      const h = plugin.addListener("shared", () => fn());
      return () => { void Promise.resolve(h).then((x) => x?.remove?.()); };
    },
  };
}
export const shareBridge = createShareBridge();
