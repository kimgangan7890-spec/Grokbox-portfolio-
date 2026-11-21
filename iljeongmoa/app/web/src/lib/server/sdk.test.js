import { describe, it, expect } from "vitest";
import { createFirebaseServer, createServer } from "./index.js";
import { createFirebaseBackends } from "./sdk.js";
import { EMULATOR_PORTS, resolveServerConfig } from "./config.js";

// createFirebaseBackends는 부를 때마다 connect*Emulator를 다시 부른다(같은 앱·인스턴스면 "host 두 번 설정" 경고).
// 그래서 테스트는 백엔드를 한 번만 만들고 같은 백엔드로 서버 객체를 만든다.
async function serverWithBackends(env) {
  const config = resolveServerConfig({ env });
  const backends = createFirebaseBackends(config);
  return { server: createServer({ config, ...backends }), authBackend: backends.authBackend };
}
import { createShareEngine } from "../share/shareEngine.js";
import { createMemoryStorage } from "../share/outbox.js";
import { addDays, day0, ymd } from "../time.js";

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
    const { server, authBackend } = await serverWithBackends({ DEV: true, VITE_EMULATOR_HOST: host, ...(port !== EMULATOR_PORTS.auth ? { VITE_EMULATOR_AUTH_PORT: String(port) } : {}) });
    expect(server.config.emulator.host).toBe(host);
    expect(server.config.emulator.auth).toBe(port);
    const fake = JSON.stringify({ sub: `sdk-test-${Date.now()}`, email: "sdk-test@example.com", email_verified: true });
    await authBackend.signInWithGoogleIdToken(fake);
    const token = await server.auth.getIdToken();
    expect(typeof token).toBe("string");
    expect(token.length).toBeGreaterThan(0);
    await authBackend.signOut();
  }, 20000);
});

// firestore 에뮬레이터(실제 규칙 firebase/firestore.rules)에서 공유 시작·중지 왕복(PRD_v3 4.5·4.8, P0-3 4/4).
// 방·멤버 문서는 서버 함수만 만들 수 있어서(규칙 8.2) 에뮬레이터 REST의 관리자 우회 헤더(Bearer owner)로 미리 심고,
// 그 뒤의 공유 쓰기는 전부 로그인한 사용자의 SDK 배치로 규칙을 통과해야 한다. 접속 주소는 FIRESTORE_EMULATOR_HOST(test:sdk가 설정)에서 읽는다.
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST ?? "";
describe("공유 시작·중지 왕복(firestore 에뮬레이터, 실제 규칙)", () => {
  it.skipIf(!AUTH_HOST || !FS_HOST)("시작하면 세 문서가 같은 세대로 올라가고 비공개 제목이 없으며, 중지하면 두 문서가 사라지고 off가 된다", async () => {
    const aAt = AUTH_HOST.lastIndexOf(":"), fAt = FS_HOST.lastIndexOf(":");
    const host = AUTH_HOST.slice(0, aAt), authPort = AUTH_HOST.slice(aAt + 1), fsPort = FS_HOST.slice(fAt + 1);
    const { server, authBackend } = await serverWithBackends({ DEV: true, VITE_EMULATOR_HOST: host, VITE_EMULATOR_AUTH_PORT: authPort, VITE_EMULATOR_FIRESTORE_PORT: fsPort });
    const fake = JSON.stringify({ sub: `share-rt-${Date.now()}`, email: "share-rt@example.com", email_verified: true });
    const user = await authBackend.signInWithGoogleIdToken(fake);
    const uid = user.uid;
    const roomId = `sdkshare${Date.now().toString(36)}`;

    const base = `http://${FS_HOST}/v1/projects/demo-teum/databases/(default)/documents`;
    const admin = { "content-type": "application/json", authorization: "Bearer owner" };
    const str = (v) => ({ stringValue: v });
    const int = (n) => ({ integerValue: String(n) });
    const put = async (path, fields) => {
      const r = await fetch(`${base}/${path}`, { method: "PATCH", headers: admin, body: JSON.stringify({ fields }) });
      expect(r.status).toBe(200);
    };
    await put(`rooms/${roomId}`, { name: str("왕복 테스트 방"), ownerUid: str(uid), status: str("active"), defaultVisibility: str("busy"), memberCount: int(1), sharingCount: int(0), maxMembers: int(30) });
    await put(`rooms/${roomId}/members/${uid}`, {
      uid: str(uid), role: str("owner"), displayName: str("나"),
      sharing: { mapValue: { fields: { state: str("off"), visibility: str("busy"), generation: int(0), publishedAt: { nullValue: null } } } },
    });
    const dump = async () => {
      const parts = [];
      for (const p of [`rooms/${roomId}`, `rooms/${roomId}/members`, `rooms/${roomId}/freeBusy`, `rooms/${roomId}/titles`]) parts.push(await (await fetch(`${base}/${p}`, { headers: admin })).text());
      return parts.join("\n");
    };

    const SECRET = "고객사 A 미팅";
    const events = [{ id: "e1", title: SECRET, source: "manual", date: ymd(addDays(day0(), 1)), start: "14:00", end: "15:00" }];
    const engine = createShareEngine({ server, getEvents: () => events, storage: createMemoryStorage() });
    engine.setUser({ uid });

    const preview = engine.preview({ roomId, visibility: "busy", otherMemberCount: 0 });
    expect((await engine.start({ roomId, token: preview.token })).status).toBe("done");

    const member = await server.firestore.getMember(roomId, uid);
    expect(member.sharing).toMatchObject({ state: "on", visibility: "busy", generation: 1 });
    const fb = await server.firestore.getFreeBusy(roomId, uid);
    expect(fb.generation).toBe(1);
    expect(fb.blocks).toMatch(/^[0-9]{8}-[0-9]{8}$/); // 14:00~15:00 한 블록, 숫자만
    expect(await dump()).not.toContain("고객사");
    expect((await fetch(`${base}/rooms/${roomId}/titles/${uid}`, { headers: admin })).status).toBe(404); // 제목 공개 대상이 없으면 titles 문서가 없다

    // 갱신: 일정이 바뀌면 세대 +1(규칙은 세대가 오르는 배치만 받는다)
    events.push({ id: "e2", title: "스터디", source: "manual", date: ymd(addDays(day0(), 2)), start: "09:00", end: "10:00" });
    expect((await engine.refresh(roomId)).status).toBe("done");
    expect((await server.firestore.getMember(roomId, uid)).sharing.generation).toBe(2);
    expect((await server.firestore.getFreeBusy(roomId, uid)).generation).toBe(2);

    // 중지: 두 문서 삭제 + off, 세대 +1, publishedAt null
    expect((await engine.stop(roomId)).status).toBe("done");
    expect(await server.firestore.getFreeBusy(roomId, uid)).toBeNull();
    expect((await fetch(`${base}/rooms/${roomId}/titles/${uid}`, { headers: admin })).status).toBe(404);
    const off = await server.firestore.getMember(roomId, uid);
    expect(off.sharing).toMatchObject({ state: "off", visibility: "busy", generation: 3, publishedAt: null });
    expect(engine.badge(roomId).key).toBe("off");
    await authBackend.signOut();
  }, 30000);
});
