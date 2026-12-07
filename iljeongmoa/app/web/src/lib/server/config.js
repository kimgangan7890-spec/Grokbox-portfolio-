/*
 * 서버(Firebase) 연결 설정. PRD_v3 19.2 P0-1, 13.4.
 * 진짜 프로젝트 값은 여기 한 곳에만 둔다. 지금은 모두 자리표시자(TODO(DQ-35))이고,
 * 개발 모드(vite dev)는 에뮬레이터(프로젝트 ID demo-teum)에만 붙는다.
 * 자리표시자가 남은 채 릴리스 빌드에서 서버를 켜면 isConfigured가 false라서 어댑터가 서버 호출을 거절한다.
 */

export const EMULATOR_PROJECT_ID = "demo-teum";
/** 함수 리전(app/functions/src/index.ts와 같아야 한다). */
export const FUNCTIONS_REGION = "asia-northeast3";
/** 서버에 있는 호출 함수 이름(허용 목록). renameDisplayName은 AUTH-1 규칙 6의 이름 변경 유일 경로. */
export const CALLABLE_NAMES = Object.freeze(["extractFromText", "extractFromImage", "getUsage", "renameDisplayName", "createRoom", "createInvite", "previewInvite", "joinRoom", "leaveRoom", "removeMember", "transferOwnership", "closeRoom", "revokeInvite", "listInvites", "renameRoom", "deleteAccount"]);
/** deleteAccount가 요구하는 "최근 재인증" 범위(ms). 서버 account.ts의 REAUTH_WINDOW_MS와 같은 값(PRD에 수치 없음 [제안]). */
export const REAUTH_WINDOW_MS = 5 * 60_000;
/** users/{uid}.schemaRev (PRD_v3 8.1 예시 값). */
export const USER_SCHEMA_REV = 3;

export const PLACEHOLDER = "TODO(DQ-35)";

/** 진짜 Firebase 웹 앱 설정. TODO(DQ-35): Blaze 전환·프로젝트 생성 뒤 콘솔 값으로 채운다(비밀은 아니지만 저장소 값은 사용자가 정한다). */
export const PRODUCTION_FIREBASE_OPTIONS = Object.freeze({
  apiKey: PLACEHOLDER,
  authDomain: PLACEHOLDER,
  projectId: PLACEHOLDER,
  appId: PLACEHOLDER,
  messagingSenderId: PLACEHOLDER,
});

/**
 * App Check. Android 앱은 @capacitor-firebase/app-check 플러그인의 Play Integrity 제공자를 쓴다(13.4).
 * TODO(DQ-35): 웹(브라우저) 실행용 reCAPTCHA 키와, Play Integrity 연결(콘솔)·실기기 토큰 발급 확인은 실제 프로젝트가 생긴 뒤.
 */
export const APP_CHECK = Object.freeze({ webSiteKey: PLACEHOLDER });

/** 에뮬레이터 주소. 안드로이드 에뮬레이터에서 PC에 붙으려면 VITE_EMULATOR_HOST=10.0.2.2 (실기기는 adb reverse). */
export const EMULATOR_PORTS = Object.freeze({ auth: 9099, firestore: 8085, functions: 5001 });

const portOf = (raw, dflt) => { const n = Number(raw); return raw !== undefined && raw !== "" && Number.isInteger(n) && n >= 1 && n <= 65535 ? n : dflt; };
const isPlaceholder =(v) => typeof v !== "string" || v === "" || v.includes("TODO(");

/**
 * 실행 환경에서 설정을 만든다. env는 import.meta.env 모양({ DEV, VITE_EMULATOR_HOST }).
 * 개발 모드(DEV)면 emulator, 아니면 production.
 */
export function resolveServerConfig({ env = {}, production = PRODUCTION_FIREBASE_OPTIONS, appCheck = APP_CHECK } = {}) {
  const emulator = env.DEV === true;
  if (emulator) {
    const host = env.VITE_EMULATOR_HOST || "127.0.0.1";
    return Object.freeze({
      mode: "emulator",
      firebaseOptions: Object.freeze({ apiKey: "demo-key", projectId: EMULATOR_PROJECT_ID, appId: "demo-teum-app" }),
      // 포트는 기본값(firebase.json과 같다). 다른 작업 폴더와 겹칠 때만 VITE_EMULATOR_*_PORT로 바꾼다(test:sdk의 TEUM_*_PORT).
      emulator: Object.freeze({
        host,
        auth: portOf(env.VITE_EMULATOR_AUTH_PORT, EMULATOR_PORTS.auth),
        firestore: portOf(env.VITE_EMULATOR_FIRESTORE_PORT, EMULATOR_PORTS.firestore),
        functions: portOf(env.VITE_EMULATOR_FUNCTIONS_PORT, EMULATOR_PORTS.functions),
      }),
      region: FUNCTIONS_REGION,
      // 에뮬레이터는 App Check를 검증하지 않는다.
      appCheck: Object.freeze({ enabled: false, webSiteKey: null }),
      configured: true,
    });
  }
  const configured = ["apiKey", "projectId", "appId"].every((k) => !isPlaceholder(production[k]));
  return Object.freeze({
    mode: "production",
    firebaseOptions: production,
    emulator: null,
    region: FUNCTIONS_REGION,
    appCheck: Object.freeze({ enabled: true, webSiteKey: isPlaceholder(appCheck.webSiteKey) ? null : appCheck.webSiteKey }),
    configured,
  });
}
