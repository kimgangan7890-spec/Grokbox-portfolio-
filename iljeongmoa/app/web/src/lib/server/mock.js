/*
 * 테스트·화면 개발용 모의 서버. 네트워크도 Firebase SDK도 쓰지 않는다. createServer에 넣는 backend와 같은 모양이다.
 * 규칙은 흉내 내지 않는다(규칙 검증은 firebase/tests의 에뮬레이터 테스트). 호출 기록(calls)과 실패 주입만 제공한다.
 */
import { resolveServerConfig } from "./config.js";
import { createServer } from "./index.js";

export const SERVER_TIMESTAMP = Object.freeze({ __serverTimestamp: true });

export function createMockBackends({ user = null } = {}) {
  let current = user;
  const listeners = new Set();
  const docs = new Map();
  const watchers = new Map();
  const log = { auth: [], firestore: [], functions: [], appCheck: [] };
  const fail = { signIn: null, callable: null }; // 다음 한 번만 던질 오류

  const notify = () => listeners.forEach((cb) => cb(current));
  const emitDoc = (path) => (watchers.get(path) ?? []).forEach((cb) => cb({ exists: docs.has(path), data: docs.get(path) ?? null }));
  const take = (k) => { const e = fail[k]; fail[k] = null; if (e) throw e; };

  const authBackend = {
    onAuthStateChanged(cb) { listeners.add(cb); cb(current); return () => listeners.delete(cb); },
    async signInWithGoogleIdToken(idToken) { log.auth.push(["idToken", idToken]); take("signIn"); current = { uid: `uid-${idToken}`, displayName: "구글 이름", email: "secret@example.com" }; notify(); return current; },
    async signInWithGooglePopup() { log.auth.push(["popup"]); take("signIn"); current = { uid: "uid-popup", displayName: "구글 이름", email: "secret@example.com" }; notify(); return current; },
    async signOut() { log.auth.push(["signOut"]); current = null; notify(); },
    async getIdToken() { return current ? `token-${current.uid}` : null; },
  };

  const firestoreBackend = {
    serverTimestamp: () => SERVER_TIMESTAMP,
    async getDoc(path) { log.firestore.push(["get", path]); return { exists: docs.has(path), data: docs.get(path) ?? null }; },
    async setDoc(path, data) { log.firestore.push(["set", path, data]); docs.set(path, { ...data }); emitDoc(path); },
    async updateDoc(path, data) {
      log.firestore.push(["update", path, data]);
      if (!docs.has(path)) throw Object.assign(new Error("not-found"), { code: "firestore/not-found" });
      docs.set(path, { ...docs.get(path), ...data }); emitDoc(path);
    },
    onSnapshot(path, cb) {
      const list = watchers.get(path) ?? []; list.push(cb); watchers.set(path, list);
      cb({ exists: docs.has(path), data: docs.get(path) ?? null });
      return () => watchers.set(path, (watchers.get(path) ?? []).filter((x) => x !== cb));
    },
  };

  /** results: { 함수이름: 결과 또는 (data)=>결과 }. 없으면 {} */
  const results = {};
  const functionsBackend = {
    async callable(name, data) {
      log.functions.push([name, data]); take("callable");
      const r = results[name];
      return typeof r === "function" ? r(data) : r ?? {};
    },
  };

  return {
    authBackend, firestoreBackend, functionsBackend,
    log,
    /** 테스트가 서버 쪽 상태를 만지는 손잡이 */
    docs, results,
    failNext: (kind, error) => { fail[kind] = error; },
  };
}

/** 네이티브 플러그인 모의. 로그인은 idToken을 돌려준다. */
export function createMockNative({ idToken = "native-id-token", appCheckToken = "app-check-token" } = {}) {
  const calls = [];
  return {
    calls,
    nativeAuth: {
      async signInWithGoogle(opts) { calls.push(["signInWithGoogle", opts]); return { credential: { idToken } }; },
      async signOut() { calls.push(["nativeSignOut"]); },
    },
    nativeAppCheck: {
      async initialize(opts) { calls.push(["appCheckInit", opts]); },
      async getToken(opts) { calls.push(["appCheckToken", opts]); return { token: appCheckToken, expireTimeMillis: 4_102_444_800_000 }; },
    },
  };
}

/** 모의 서버 한 벌. production을 주면 자리표시자 설정 상태를 만든다. */
export function createMockServer({ user = null, native = false, env = { DEV: true }, resolveOptions = {} } = {}) {
  const backends = createMockBackends({ user });
  const nat = native ? createMockNative() : null;
  const initWebCalls = [];
  const config = resolveServerConfig({ env, ...resolveOptions });
  const server = createServer({
    config, ...backends, nativeAuth: nat?.nativeAuth ?? null, nativeAppCheck: nat?.nativeAppCheck ?? null,
    initWeb: async (o) => { initWebCalls.push(o); },
  });
  return { server, backends, native: nat, initWebCalls };
}
