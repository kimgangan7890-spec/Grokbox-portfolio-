import { describe, it, expect } from "vitest";
import { createFirebaseServer } from "./index.js";
import { createFirebaseBackends } from "./sdk.js";
import { EMULATOR_PORTS } from "./config.js";

// 진짜 SDK 배선이 깨지지 않았는지만 본다(에뮬레이터 모드는 연결 주소만 설정하고 네트워크를 쓰지 않는다).
describe("SDK 배선(네트워크 없음)", () => {
  it("에뮬레이터 모드로 서버 객체를 만든다", async () => {
    const server = await createFirebaseServer({ DEV: true });
    expect(server.config.mode).toBe("emulator");
    for (const k of ["auth", "firestore", "functions", "appCheck", "api", "start"]) expect(server[k]).toBeTruthy();
    expect(await server.start()).toBe("disabled");
    // 로그인 전에는 ID 토큰이 없고, 구독 해제 함수를 돌려준다.
    expect(await server.auth.getIdToken()).toBeNull();
    const off = server.auth.onChange(() => {});
    expect(typeof off).toBe("function");
    off();
  }, 20000);
});

// auth 에뮬레이터가 떠 있을 때만(FIREBASE_AUTH_EMULATOR_HOST가 있을 때, `npm run test:sdk`) 실제 로그인을 해 본다.
// 어댑터는 구글 로그인만 지원하므로 에뮬레이터가 받아들이는 가짜 구글 ID 토큰(JSON)으로 backend.signInWithGoogleIdToken을 부른다.
// 접속 주소는 그 환경 변수(host:port)에서 읽어 config에 넘기고(VITE_EMULATOR_HOST), 포트가 config의 EMULATOR_PORTS와 다르면
// 건너뛰지 않고 실패시킨다(firebase/firebase.json과 config.js가 어긋난 것).
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "";
describe("auth 에뮬레이터 실제 로그인", () => {
  it.skipIf(!AUTH_HOST)("로그인 뒤 getIdToken()이 문자열을 돌려준다", async () => {
    const at = AUTH_HOST.lastIndexOf(":");
    const host = AUTH_HOST.slice(0, at), port = Number(AUTH_HOST.slice(at + 1));
    // test:sdk가 포트를 바꿨으면(TEUM_AUTH_PORT) 그 값, 아니면 config의 기본 포트와 같아야 한다.
    const wantPort = process.env.TEUM_AUTH_PORT ? Number(process.env.TEUM_AUTH_PORT) : EMULATOR_PORTS.auth;
    expect(port).toBe(wantPort);
    const server = await createFirebaseServer({ DEV: true, VITE_EMULATOR_HOST: host, ...(port !== EMULATOR_PORTS.auth ? { VITE_EMULATOR_AUTH_PORT: String(port) } : {}) });
    expect(server.config.emulator.host).toBe(host);
    expect(server.config.emulator.auth).toBe(port);
    const { authBackend } = createFirebaseBackends(server.config); // 같은 앱·auth 인스턴스를 재사용한다.
    const fake = JSON.stringify({ sub: `sdk-test-${Date.now()}`, email: "sdk-test@example.com", email_verified: true });
    await authBackend.signInWithGoogleIdToken(fake);
    const token = await server.auth.getIdToken();
    expect(typeof token).toBe("string");
    expect(token.length).toBeGreaterThan(0);
    await authBackend.signOut();
  }, 20000);
});
