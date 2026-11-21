import { describe, it, expect } from "vitest";
import { resolveServerConfig, EMULATOR_PORTS, EMULATOR_PROJECT_ID, FUNCTIONS_REGION, CALLABLE_NAMES, USER_SCHEMA_REV } from "./config.js";
import { checkDisplayName } from "./users.js";
import { createMockServer, SERVER_TIMESTAMP } from "./mock.js";
import { AuthError } from "./auth.js";
import { ApiClientError } from "../functionsClient.js";

describe("설정", () => {
  it("개발 모드는 에뮬레이터(demo-teum, 9099/8085/5001)에 붙고 App Check는 끈다", () => {
    const c = resolveServerConfig({ env: { DEV: true } });
    expect(c.mode).toBe("emulator");
    expect(c.firebaseOptions.projectId).toBe(EMULATOR_PROJECT_ID);
    expect(c.emulator).toEqual({ host: "127.0.0.1", auth: 9099, firestore: 8085, functions: 5001 });
    expect(EMULATOR_PORTS).toEqual({ auth: 9099, firestore: 8085, functions: 5001 });
    expect(c.appCheck.enabled).toBe(false);
    expect(c.region).toBe(FUNCTIONS_REGION);
    expect(resolveServerConfig({ env: { DEV: true, VITE_EMULATOR_HOST: "10.0.2.2" } }).emulator.host).toBe("10.0.2.2");
  });

  it("릴리스는 자리표시자(TODO(DQ-35))면 configured=false, 값이 채워지면 true", () => {
    const c = resolveServerConfig({ env: {} });
    expect(c.mode).toBe("production");
    expect(c.configured).toBe(false);
    expect(JSON.stringify(c.firebaseOptions)).toContain("TODO(DQ-35)");
    const ok = resolveServerConfig({ env: {}, production: { apiKey: "k", projectId: "p", appId: "a" }, appCheck: { webSiteKey: "site" } });
    expect(ok.configured).toBe(true);
    expect(ok.appCheck.webSiteKey).toBe("site");
  });
});

describe("표시 이름 규칙(서버 displayName.ts와 같은 예시)", () => {
  it.each([
    ["김틈", true], ["  틈  ", true], ["가".repeat(20), true], ["가".repeat(21), false],
    ["", false], ["   ", false], ["줄\n바꿈", false], ["탭\t", false], ["‮뒤집기", false], [" ", false],
  ])("%j → %s", (raw, ok) => { expect(checkDisplayName(raw).ok).toBe(ok); });
  it("앞뒤 공백을 지우고 숫자 아닌 값은 type 문제", () => {
    expect(checkDisplayName("  틈  ").value).toBe("틈");
    expect(checkDisplayName(5)).toEqual({ ok: false, problem: "type" });
  });
});

describe("인증 어댑터", () => {
  it("브라우저: 팝업 로그인, 이메일은 밖으로 나오지 않는다", async () => {
    const { server, backends } = createMockServer();
    const seen = [];
    const off = server.auth.onChange((u) => seen.push(u));
    const user = await server.auth.signInWithGoogle();
    expect(user).toEqual({ uid: "uid-popup", displayName: "구글 이름" });
    expect(JSON.stringify(seen)).not.toContain("secret@example.com");
    expect(backends.log.auth[0]).toEqual(["popup"]);
    expect(seen).toEqual([null, user]);
    off();
    await server.auth.signOut();
    expect(seen).toHaveLength(2); // 해제 뒤에는 안 온다
  });

  it("안드로이드: 플러그인은 skipNativeAuth로 ID 토큰만 받고, 로그인은 JS SDK가 한다", async () => {
    const { server, backends, native } = createMockServer({ native: true });
    const user = await server.auth.signInWithGoogle();
    expect(native.calls[0]).toEqual(["signInWithGoogle", { skipNativeAuth: true }]);
    expect(backends.log.auth[0]).toEqual(["idToken", "native-id-token"]);
    expect(user.uid).toBe("uid-native-id-token");
    await server.auth.signOut();
    expect(native.calls.at(-1)).toEqual(["nativeSignOut"]);
    expect(await server.auth.getIdToken()).toBeNull();
  });

  it("취소·실패·토큰 없음·설정 없음을 구분한다", async () => {
    const a = createMockServer();
    a.backends.failNext("signIn", Object.assign(new Error("closed"), { code: "auth/popup-closed-by-user" }));
    await expect(a.server.auth.signInWithGoogle()).rejects.toMatchObject({ name: "AuthError", code: "CANCELLED" });
    a.backends.failNext("signIn", new Error("boom"));
    await expect(a.server.auth.signInWithGoogle()).rejects.toMatchObject({ code: "UNKNOWN" });

    const b = createMockServer({ native: true });
    b.native.nativeAuth.signInWithGoogle = async () => ({ credential: null });
    await expect(b.server.auth.signInWithGoogle()).rejects.toBeInstanceOf(AuthError);

    const c = createMockServer({ env: {} }); // 릴리스 + 자리표시자
    await expect(c.server.auth.signInWithGoogle()).rejects.toMatchObject({ code: "NOT_CONFIGURED" });
    expect(c.backends.log.auth).toEqual([]);
  });
});

describe("users 문서 어댑터", () => {
  it("첫 로그인이면 displayName·createdAt·schemaRev(+locale)만 쓴다(plan 없음)", async () => {
    const { server, backends } = createMockServer();
    const r = await server.firestore.ensureUser("u1", " 틈이 ", { locale: "ko-KR" });
    expect(r.created).toBe(true);
    expect(backends.docs.get("users/u1")).toEqual({ displayName: "틈이", createdAt: SERVER_TIMESTAMP, schemaRev: USER_SCHEMA_REV, locale: "ko-KR" });
    expect(Object.keys(backends.docs.get("users/u1")).sort()).toEqual(["createdAt", "displayName", "locale", "schemaRev"]);
  });

  it("이미 있으면 덮어쓰지 않는다", async () => {
    const { server, backends } = createMockServer();
    backends.docs.set("users/u1", { displayName: "기존", schemaRev: 3 });
    const r = await server.firestore.ensureUser("u1", "새이름");
    expect(r).toEqual({ created: false, data: { displayName: "기존", schemaRev: 3 } });
    expect(backends.log.firestore.some((l) => l[0] === "set")).toBe(false);
  });

  it("잘못된 이름·uid는 쓰기 전에 거절하고, prefs는 locale·schemaRev만 보낸다", async () => {
    const { server, backends } = createMockServer();
    await expect(server.firestore.ensureUser("u1", "줄\n바꿈")).rejects.toMatchObject({ code: "INVALID_DISPLAY_NAME" });
    await expect(server.firestore.ensureUser("a/b", "x")).rejects.toMatchObject({ code: "INVALID_UID" });
    expect(backends.log.firestore.filter((l) => l[0] === "set")).toEqual([]);
    backends.docs.set("users/u1", { displayName: "x" });
    await server.firestore.updateUserPrefs("u1", { locale: "en-US" });
    expect(backends.log.firestore.at(-1)).toEqual(["update", "users/u1", { schemaRev: USER_SCHEMA_REV, locale: "en-US" }]);
  });

  it("watchUser는 현재 값과 이후 변화를 준다", async () => {
    const { server } = createMockServer();
    const seen = [];
    const off = server.firestore.watchUser("u1", (d) => seen.push(d?.displayName ?? null));
    await server.firestore.ensureUser("u1", "가나");
    off();
    await server.firestore.updateUserPrefs("u1", { locale: "ko-KR" });
    expect(seen).toEqual([null, "가나"]);
  });
});

describe("함수 호출 어댑터", () => {
  it("허용 목록 밖 이름은 보내지 않고, 오류는 functionsClient가 한국어 코드로 바꾼다", async () => {
    const { server, backends } = createMockServer();
    await expect(server.functions.call("deleteEverything", {})).rejects.toMatchObject({ code: "functions/not-found" });
    expect(backends.log.functions).toEqual([]);
    expect(CALLABLE_NAMES).toContain("renameDisplayName");
    for (const n of ["listInvites", "renameRoom"]) expect(CALLABLE_NAMES).toContain(n);

    backends.failNext("callable", Object.assign(new Error("x"), { code: "functions/resource-exhausted", details: { resetsAt: "2026-12-01T00:00:00Z" } }));
    const err = await server.api.getUsage().catch((e) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect(err.code).toBe("LIMIT_EXCEEDED");
  });

  it("renameDisplayName은 이름만 보낸다", async () => {
    const { server, backends } = createMockServer();
    backends.results.renameDisplayName = (d) => ({ displayName: d.displayName, changed: true, updatedMembers: 0 });
    expect(await server.functions.renameDisplayName("새 이름")).toMatchObject({ displayName: "새 이름" });
    expect(backends.log.functions).toEqual([["renameDisplayName", { displayName: "새 이름" }]]);
  });

  it("설정이 없으면(릴리스+자리표시자) 네트워크로 나가기 전에 거절한다", async () => {
    const { server, backends } = createMockServer({ env: {} });
    await expect(server.functions.call("getUsage", {})).rejects.toMatchObject({ code: "functions/unavailable" });
    expect(backends.log.functions).toEqual([]);
  });
});

describe("App Check 어댑터", () => {
  it("에뮬레이터 모드는 켜지 않는다", async () => {
    const { server, native, initWebCalls } = createMockServer({ native: true });
    expect(await server.start()).toBe("disabled");
    expect(native.calls).toEqual([]);
    expect(initWebCalls).toEqual([]);
  });

  it("설정이 비어 있으면(자리표시자) 릴리스여도 켜지 않는다", async () => {
    const { server, native, initWebCalls } = createMockServer({ native: true, env: {} });
    expect(await server.start()).toBe("disabled");
    expect(initWebCalls).toEqual([]);
    expect(native.calls).toEqual([]);
  });

  const filled = { production: { apiKey: "k", projectId: "p", appId: "a" }, appCheck: { webSiteKey: "site" } };

  it("안드로이드 릴리스: 플러그인을 초기화하고 JS SDK에 토큰 공급자를 넘긴다", async () => {
    const { server, native, initWebCalls } = createMockServer({ native: true, env: {}, resolveOptions: filled });
    expect(await server.start()).toBe("native");
    expect(native.calls[0]).toEqual(["appCheckInit", { isTokenAutoRefreshEnabled: true }]);
    expect(initWebCalls).toHaveLength(1);
    const t = await initWebCalls[0].provider.getToken();
    expect(t).toEqual({ token: "app-check-token", expireTimeMillis: 4_102_444_800_000 });
    expect(await server.appCheck.hasToken()).toBe(true);
  });

  it("브라우저 릴리스: 사이트 키가 있으면 웹 제공자, 없으면 켜지 않는다", async () => {
    const a = createMockServer({ env: {}, resolveOptions: filled });
    expect(await a.server.start()).toBe("web");
    expect(a.initWebCalls).toEqual([{ siteKey: "site" }]);
    const b = createMockServer({ env: {}, resolveOptions: { production: filled.production } });
    expect(await b.server.start()).toBe("disabled");
  });

  it("플러그인이 토큰을 못 주면 공급자가 오류를 던지고 hasToken은 false", async () => {
    const { server, native, initWebCalls } = createMockServer({ native: true, env: {}, resolveOptions: filled });
    await server.start();
    native.nativeAppCheck.getToken = async () => ({});
    await expect(initWebCalls[0].provider.getToken()).rejects.toThrow();
    expect(await server.appCheck.hasToken()).toBe(false);
  });
});

describe("에뮬레이터 포트 환경 변수(test:sdk)", () => {
  it("기본값은 firebase.json과 같고, VITE_EMULATOR_*_PORT로만 바뀐다(잘못된 값은 기본값)", () => {
    const base = resolveServerConfig({ env: { DEV: true } }).emulator;
    expect(base).toMatchObject({ host: "127.0.0.1", auth: 9099, firestore: 8085, functions: 5001 });
    const o = resolveServerConfig({ env: { DEV: true, VITE_EMULATOR_AUTH_PORT: "19099", VITE_EMULATOR_FIRESTORE_PORT: "18085" } }).emulator;
    expect(o).toMatchObject({ auth: 19099, firestore: 18085, functions: 5001 });
    const bad = resolveServerConfig({ env: { DEV: true, VITE_EMULATOR_AUTH_PORT: "abc", VITE_EMULATOR_FIRESTORE_PORT: "0", VITE_EMULATOR_FUNCTIONS_PORT: "70000" } }).emulator;
    expect(bad).toMatchObject({ auth: 9099, firestore: 8085, functions: 5001 });
  });
});
