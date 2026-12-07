/*
 * 서버 연결부 진입점. 화면(P0-2~)은 이 파일만 본다.
 *  createServer({config, backends...}) — 주입형(테스트·모의용).
 *  createFirebaseServer()               — 진짜 SDK(sdk.js를 그때 로드). 개발 모드면 에뮬레이터.
 * 로그인하지 않은 일정 저장은 이 모듈을 부르지 않는다(AUTH-1: 로그인 없이 Firestore·Functions 요청 0건).
 */
import { resolveServerConfig } from "./config.js";
import { createAuthAdapter } from "./auth.js";
import { createFirestoreAdapter } from "./firestore.js";
import { createFunctionsAdapter } from "./functions.js";
import { createAppCheckAdapter } from "./appCheck.js";
import { createRoomsClient } from "./rooms.js";
import { createRenameClient } from "./rename.js";
import { createFunctionsClient } from "../functionsClient.js";

/** 로그인이 아직 유효한가(토큰 갱신 가능). 네트워크 오류는 "모름"이라 true로 둔다: 로그인 만료로 단정하지 않는다. */
async function stillSignedIn(auth) {
  try { return !!(await auth.getIdToken(true)); } catch (e) { return !/^auth\/(?!network-request-failed)/.test(String(e?.code ?? "")); }
}

export function createServer({ config, authBackend, firestoreBackend, functionsBackend, nativeAuth = null, nativeAppCheck = null, initWeb = null }) {
  const auth = createAuthAdapter({ backend: authBackend, native: nativeAuth, configured: config.configured });
  const firestore = createFirestoreAdapter({ backend: firestoreBackend });
  const functions = createFunctionsAdapter({ backend: functionsBackend, configured: config.configured });
  const appCheck = createAppCheckAdapter({ config, native: nativeAppCheck, initWeb });
  return {
    config, auth, firestore, functions, appCheck,
    /** API.md 호출 클라이언트(extractFromText 등)에 서버 연결을 꽂은 것. */
    api: createFunctionsClient({ call: functions.call }),
    /** 방·초대 함수(P0-2). 오류는 RoomError(한국어 문구 포함). */
    rooms: createRoomsClient({ call: functions.call, isSignedIn: () => stillSignedIn(auth) }),
    /** 표시 이름 변경. 오류는 RenameError(이름 변경 전용 문구). */
    rename: createRenameClient({ call: functions.call }),
    /** 서버를 쓰기 직전에 한 번: App Check 초기화. */
    start: () => appCheck.init(),
  };
}

export async function createFirebaseServer(env = import.meta.env) {
  const config = resolveServerConfig({ env });
  const { createFirebaseBackends } = await import("./sdk.js");
  return createServer({ config, ...createFirebaseBackends(config) });
}
