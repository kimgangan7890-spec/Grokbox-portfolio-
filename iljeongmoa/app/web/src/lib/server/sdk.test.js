import { describe, it, expect } from "vitest";
import { createFirebaseServer } from "./index.js";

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
