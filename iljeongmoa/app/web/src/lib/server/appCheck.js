/*
 * App Check 어댑터(13.4). 서버 함수(createInvite·previewInvite·joinRoom 등)는 App Check 토큰을 강제한다(P0-2).
 *  - Android 앱: @capacitor-firebase/app-check 플러그인이 Play Integrity 토큰을 만들고, JS SDK에는 CustomProvider로 넘긴다.
 *    (그래야 httpsCallable·Firestore 요청에 같은 토큰이 자동으로 실린다.)
 *  - 브라우저: reCAPTCHA 키가 있을 때만(TODO(DQ-35)). 에뮬레이터 모드에서는 켜지 않는다.
 * native: { initialize(opts), getToken({forceRefresh})→{token, expireTimeMillis} }
 * TODO(DQ-35): Play Integrity 콘솔 연결 + 실기기 토큰 발급 확인(P0-1 완료 조건). 이 저장소에서는 확인할 수 없다.
 */

export const APP_CHECK_REFRESH_MARGIN_MS = 60_000;

/** JS SDK CustomProvider에 넘길 getToken. 플러그인 결과를 { token, expireTimeMillis }로 맞춘다. */
export function nativeTokenProvider(native) {
  return {
    async getToken() {
      const r = await native.getToken({ forceRefresh: false });
      if (!r?.token) throw new Error("App Check 토큰을 받지 못했어요.");
      return { token: r.token, expireTimeMillis: r.expireTimeMillis ?? Date.now() + 30 * 60_000 };
    },
  };
}

/**
 * 어댑터. status()로 현재 상태를 본다: "disabled"(에뮬레이터·설정 없음) | "native" | "web".
 * initWeb(provider?)는 JS SDK의 initializeAppCheck 호출(sdk.js가 넘긴다).
 */
export function createAppCheckAdapter({ config, native = null, initWeb = null }) {
  let state = "disabled";
  return {
    status: () => state,
    /** 한 번만 부른다. 서버를 쓰는 첫 순간(로그인 등)에 호출한다. */
    async init() {
      if (!config.appCheck.enabled || !config.configured) return state;
      if (native) {
        // 디버그 토큰은 네이티브 환경 변수로만 준다(저장소에 넣지 않는다). 릴리스는 Play Integrity.
        await native.initialize({ isTokenAutoRefreshEnabled: true });
        await initWeb?.({ provider: nativeTokenProvider(native) });
        state = "native";
      } else if (config.appCheck.webSiteKey && initWeb) {
        await initWeb({ siteKey: config.appCheck.webSiteKey });
        state = "web";
      }
      return state;
    },
    /** 진단용. 토큰 글자는 돌려주지 않고 발급 여부만 본다(실기기 확인에 쓴다). */
    async hasToken() {
      if (!native || state !== "native") return false;
      try { return !!(await native.getToken({ forceRefresh: false }))?.token; } catch { return false; }
    },
  };
}
