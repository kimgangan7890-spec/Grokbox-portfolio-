import { describe, it, expect, afterEach } from "vitest";
import { createFirebaseServer, createServer } from "./index.js";
import { createFirebaseBackends } from "./sdk.js";
import { deleteApp, getApp, getApps } from "firebase/app";
import { EMULATOR_PORTS, resolveServerConfig } from "./config.js";

// createFirebaseBackends는 부를 때마다 connect*Emulator를 다시 부른다(같은 앱·인스턴스면 "host 두 번 설정" 경고).
// 그래서 테스트는 백엔드를 한 번만 만들고 같은 백엔드로 서버 객체를 만든다.
async function serverWithBackends(env) {
  const config = resolveServerConfig({ env });
  const backends = createFirebaseBackends(config);
  return { server: createServer({ config, ...backends }), authBackend: backends.authBackend };
}
// 테스트마다 "teum" 앱을 닫는다. 앞 테스트(기본 포트 8085로 연결)의 Firestore 인스턴스를 다음 테스트가 다른 포트로 다시 연결하면
// "Host has been set in both settings() and connectFirestoreEmulator()" 경고가 난다(test:sdk를 TEUM_*_PORT 대체 포트로 돌릴 때만).
afterEach(async () => {
  for (const a of getApps()) if (a.name === "teum") await deleteApp(a);
});
import { createAccountController } from "../account/accountController.js";
import { createShareEngine } from "../share/shareEngine.js";
import { createMemoryStorage } from "../share/outbox.js";
import { addDays, day0, ymd } from "../time.js";
import { coverageOf, serializeBlocks } from "../share/projection.js";
import { computeFreeTime, normalizeFilters, periodRange } from "../free/freeTime.js";
import { buildMeetupCreate, buildMeetupEdit, buildNote, parseMeetups, visibleNotes } from "../meetups/meetupModel.js";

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

// SYNC-2(PRD 11.2, P0-4 4/4): 멤버가 공유한 freeBusy를 방 상세 리스너로 받아 FREE-1 계산 함수(2/4)가 기대 결과를 내는지, 멤버가 아니면 읽기가 거절되는지(실제 규칙).
// 내 공유는 SDK 배치(엔진), 상대(B)의 문서는 관리자 우회 헤더로 심는다(서버 함수만 만드는 문서 포함).
describe("방 상세 리스너 왕복(firestore 에뮬레이터, 실제 규칙)", () => {
  it.skipIf(!AUTH_HOST || !FS_HOST)("공유한 freeBusy가 구독으로 들어와 빈 시간 계산이 기대 결과를 내고, 멤버가 아닌 사용자는 읽기가 거절된다", async () => {
    const aAt = AUTH_HOST.lastIndexOf(":"), fAt = FS_HOST.lastIndexOf(":");
    const host = AUTH_HOST.slice(0, aAt), authPort = AUTH_HOST.slice(aAt + 1), fsPort = FS_HOST.slice(fAt + 1);
    const { server, authBackend } = await serverWithBackends({ DEV: true, VITE_EMULATOR_HOST: host, VITE_EMULATOR_AUTH_PORT: authPort, VITE_EMULATOR_FIRESTORE_PORT: fsPort });
    const stamp = Date.now();
    const me = await authBackend.signInWithGoogleIdToken(JSON.stringify({ sub: `watch-a-${stamp}`, email: `watch-a-${stamp}@example.com`, email_verified: true }));
    const roomId = `sdkwatch${stamp.toString(36)}`;
    const bUid = `watch-b-${stamp}`;

    const base = `http://${FS_HOST}/v1/projects/demo-teum/databases/(default)/documents`;
    const admin = { "content-type": "application/json", authorization: "Bearer owner" };
    const str = (v) => ({ stringValue: v });
    const int = (n) => ({ integerValue: String(n) });
    const put = async (path, fields) => { expect((await fetch(`${base}/${path}`, { method: "PATCH", headers: admin, body: JSON.stringify({ fields }) })).status).toBe(200); };
    const sharingOf = (state, gen) => ({ mapValue: { fields: { state: str(state), visibility: str("busy"), generation: int(gen), publishedAt: { nullValue: null } } } });
    await put(`rooms/${roomId}`, { name: str("구독 테스트 방"), ownerUid: str(me.uid), status: str("active"), defaultVisibility: str("busy"), memberCount: int(2), sharingCount: int(1), maxMembers: int(30) });
    await put(`rooms/${roomId}/members/${me.uid}`, { uid: str(me.uid), role: str("owner"), displayName: str("나"), sharing: sharingOf("off", 0) });
    await put(`rooms/${roomId}/members/${bUid}`, { uid: str(bUid), role: str("member"), displayName: str("민지"), sharing: sharingOf("on", 1) });

    // 내일 하루: 나 14:00~15:00(엔진으로 공유), 민지 10:00~12:00(심은 문서)
    const tomorrow = addDays(day0(), 1);
    const at = (h) => Math.floor(new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), h).getTime() / 60000);
    const cov = coverageOf(new Date(), 4);
    await put(`rooms/${roomId}/freeBusy/${bUid}`, {
      uid: str(bUid), generation: int(1), coverageFrom: int(cov.coverageFrom), coverageTo: int(cov.coverageTo),
      blocks: str(serializeBlocks([[at(10), at(12)]])), coarsened: { booleanValue: false }, publishedAt: { timestampValue: new Date().toISOString() }, hash: str("abcdef12"),
    });
    const events = [{ id: "e1", title: "비공개 일정", source: "manual", date: ymd(tomorrow), start: "14:00", end: "15:00" }];
    const engine = createShareEngine({ server, getEvents: () => events, storage: createMemoryStorage() });
    engine.setUser({ uid: me.uid });

    // 리스너를 먼저 붙인 채 내가 공유를 시작한다 → 내 문서도 구독으로 들어온다.
    let docs = []; let memberRows = [];
    const waitFor = async (pred, ms = 10000) => { const t0 = Date.now(); while (!pred()) { if (Date.now() - t0 > ms) throw new Error("구독 값이 오지 않았다"); await new Promise((r) => setTimeout(r, 50)); } };
    const offFb = server.firestore.watchFreeBusy(roomId, { onDocs: (d) => { docs = d; }, onError: (e) => { throw e; } });
    const offMem = server.firestore.watchMembers(roomId, { onDocs: (d) => { memberRows = d; } });
    expect(server.firestore.activeListeners()).toBe(2);
    const preview = engine.preview({ roomId, visibility: "busy", otherMemberCount: 1 });
    expect((await engine.start({ roomId, token: preview.token })).status).toBe("done");
    await waitFor(() => docs.length === 2 && memberRows.find((m) => m.uid === me.uid)?.sharing?.state === "on");

    const members = memberRows.map((m) => ({ uid: m.uid, displayName: m.displayName, sharing: m.sharing, freeBusy: docs.find((d) => d.uid === m.uid) ?? null }));
    const iso = ymd(tomorrow);
    const result = computeFreeTime({ members, range: periodRange({ kind: "custom", fromDate: iso, toDate: iso }), filters: normalizeFilters({ minLength: 60 }), nowMs: Date.now(), withCells: false });
    expect(result.ok).toBe(true);
    expect(result.summary.targetCount).toBe(2);
    // 기본 시간대 08:00~23:00 안에서 두 사람이 모두 비는 시간
    expect(result.slots.filter((s) => s.dayKey === iso).map((s) => [s.start, s.end])).toEqual([[at(8), at(10)], [at(12), at(14)], [at(15), at(23)]]);

    offFb(); offMem();
    expect(server.firestore.activeListeners()).toBe(0); // 해제하면 SDK 리스너도 0

    // 멤버가 아닌 사용자는 읽을 수 없다(규칙: 방 멤버만). 오류 콜백이 permission-denied로 온다.
    // 같은 앱·Firestore 인스턴스를 쓰면 앞서 받은 문서가 메모리 캐시에서 먼저(fromCache) 전달되어 서버 거절 전에 onDocs가 불린다.
    // 그래서 앱을 닫고(deleteApp → Firestore 종료) 새 앱·새 인스턴스(빈 캐시)로 다시 만들어, 서버 응답만으로 판정한다.
    await authBackend.signOut();
    await deleteApp(getApp("teum"));
    const fresh = await serverWithBackends({ DEV: true, VITE_EMULATOR_HOST: host, VITE_EMULATOR_AUTH_PORT: authPort, VITE_EMULATOR_FIRESTORE_PORT: fsPort });
    await fresh.authBackend.signInWithGoogleIdToken(JSON.stringify({ sub: `watch-c-${stamp}`, email: `watch-c-${stamp}@example.com`, email_verified: true }));
    const denied = await new Promise((resolve) => {
      const off = fresh.server.firestore.watchFreeBusy(roomId, { onDocs: () => resolve("got-docs"), onError: (e, info) => resolve(info.denied ? "denied" : String(e?.code)) });
      setTimeout(() => { off(); resolve("timeout"); }, 8000);
    });
    expect(denied).toBe("denied"); // 타임아웃·문서 수신은 통과가 아니다
    expect(fresh.server.firestore.activeListeners()).toBe(0); // 오류 난 리스너는 치워진다
    await fresh.authBackend.signOut();
  }, 40000);

  it.skipIf(!AUTH_HOST || !FS_HOST)("방 문서 리스너가 실제 에뮬레이터의 이름 변경을 받는다", async () => {
    const aAt = AUTH_HOST.lastIndexOf(":"), fAt = FS_HOST.lastIndexOf(":");
    const host = AUTH_HOST.slice(0, aAt), authPort = AUTH_HOST.slice(aAt + 1), fsPort = FS_HOST.slice(fAt + 1);
    const { server, authBackend } = await serverWithBackends({ DEV: true, VITE_EMULATOR_HOST: host, VITE_EMULATOR_AUTH_PORT: authPort, VITE_EMULATOR_FIRESTORE_PORT: fsPort });
    const stamp = Date.now();
    const me = await authBackend.signInWithGoogleIdToken(JSON.stringify({ sub: `room-a-${stamp}`, email: `room-a-${stamp}@example.com`, email_verified: true }));
    const roomId = `sdkroom${stamp.toString(36)}`;
    const base = `http://${FS_HOST}/v1/projects/demo-teum/databases/(default)/documents`;
    const admin = { "content-type": "application/json", authorization: "Bearer owner" };
    const str = (v) => ({ stringValue: v });
    const int = (n) => ({ integerValue: String(n) });
    const put = async (path, fields) => { expect((await fetch(`${base}/${path}`, { method: "PATCH", headers: admin, body: JSON.stringify({ fields }) })).status).toBe(200); };
    const roomFields = (name) => ({ name: str(name), ownerUid: str(me.uid), status: str("active"), defaultVisibility: str("busy"), memberCount: int(1), sharingCount: int(0), maxMembers: int(30) });
    await put(`rooms/${roomId}`, roomFields("처음 이름"));
    await put(`rooms/${roomId}/members/${me.uid}`, { uid: str(me.uid), role: str("owner"), displayName: str("나") });

    let room = null;
    const off = server.firestore.watchRoom(roomId, { onDocs: (r) => { room = r; }, onError: (e) => { throw e; } });
    expect(server.firestore.activeListeners()).toBe(1);
    const waitFor = async (pred, ms = 10000) => { const t0 = Date.now(); while (!pred()) { if (Date.now() - t0 > ms) throw new Error("구독 값이 오지 않았다"); await new Promise((r) => setTimeout(r, 50)); } };
    await waitFor(() => room?.name === "처음 이름");
    await put(`rooms/${roomId}`, roomFields("바뀐 이름"));
    await waitFor(() => room?.name === "바뀐 이름");
    expect(room.roomId).toBe(roomId);
    off();
    expect(server.firestore.activeListeners()).toBe(0);
    await authBackend.signOut();
  }, 30000);
});

// P0-5 2/5: 약속·도착 메모 왕복(실제 규칙). 방·멤버는 관리자 우회 헤더로 심고, 약속·메모 쓰기와 읽기는 전부 로그인한 사용자의 SDK로 한다.
describe("약속·메모 왕복(firestore 에뮬레이터, 실제 규칙)", () => {
  it.skipIf(!AUTH_HOST || !FS_HOST)("만들기→다른 멤버가 구독으로 받음, 같은 version 두 번 변경은 둘째가 충돌, 메모 왕복, limit 5·endAt 순, ID 조회, 해제 후 리스너 0", async () => {
    const aAt = AUTH_HOST.lastIndexOf(":"), fAt = FS_HOST.lastIndexOf(":");
    const host = AUTH_HOST.slice(0, aAt), authPort = AUTH_HOST.slice(aAt + 1), fsPort = FS_HOST.slice(fAt + 1);
    const { server, authBackend } = await serverWithBackends({ DEV: true, VITE_EMULATOR_HOST: host, VITE_EMULATOR_AUTH_PORT: authPort, VITE_EMULATOR_FIRESTORE_PORT: fsPort });
    const fs = server.firestore;
    const stamp = Date.now();
    const login = (name) => authBackend.signInWithGoogleIdToken(JSON.stringify({ sub: `${name}-${stamp}`, email: `${name}-${stamp}@example.com`, email_verified: true }));
    const b = await login("mt-b");
    await authBackend.signOut();
    const a = await login("mt-a");
    const roomId = `sdkmeetup${stamp.toString(36)}`;

    const base = `http://${FS_HOST}/v1/projects/demo-teum/databases/(default)/documents`;
    const admin = { "content-type": "application/json", authorization: "Bearer owner" };
    const str = (v) => ({ stringValue: v });
    const int = (n) => ({ integerValue: String(n) });
    const put = async (path, fields) => { expect((await fetch(`${base}/${path}`, { method: "PATCH", headers: admin, body: JSON.stringify({ fields }) })).status).toBe(200); };
    await put(`rooms/${roomId}`, { name: str("약속 테스트 방"), ownerUid: str(a.uid), status: str("active"), defaultVisibility: str("busy"), memberCount: int(2), sharingCount: int(0), maxMembers: int(30) });
    await put(`rooms/${roomId}/members/${a.uid}`, { uid: str(a.uid), role: str("owner"), displayName: str("에이") });
    await put(`rooms/${roomId}/members/${b.uid}`, { uid: str(b.uid), role: str("member"), displayName: str("비") });

    const waitFor = async (pred, ms = 10000) => { const t0 = Date.now(); while (!pred()) { if (Date.now() - t0 > ms) throw new Error("구독 값이 오지 않았다"); await new Promise((r) => setTimeout(r, 50)); } };
    const nowMin = Math.floor(Date.now() / 60000);
    const make = (uid, id, off, over = {}) => {
      const r = buildMeetupCreate({ input: { title: `모임 ${id}`, placeName: "카페", startMin: nowMin + off, endMin: nowMin + off + 60, ...over }, basis: { sharedCount: 0, memberCount: 2 }, targetUids: [a.uid, b.uid], uid, ts: fs.ts, serverTime: fs.serverTime() });
      expect(r.ok).toBe(true);
      return r.doc;
    };

    // A: 약속 만들기(실제 규칙 통과). 과거 1개 + 미래 6개 + 변경 확인용 m1.
    await fs.createMeetup(roomId, "past", make(a.uid, "past", -600));
    for (const [id, off] of [["f1", 100], ["f2", 200], ["f3", 300], ["f4", 400], ["f5", 500], ["f6", 600]]) await fs.createMeetup(roomId, id, make(a.uid, id, off));
    // 같은 ID 재전송은 규칙이 거절하지만 내가 만든 같은 약속이라 성공으로 처리된다(11.6)
    expect(await fs.createMeetup(roomId, "f1", make(a.uid, "f1", 100))).toEqual({ created: false });
    const sameId = await fs.createMeetup(roomId, "f1", { ...make(a.uid, "f1", 100), title: "다른 제목" }); // 제목만 다른 재전송도 같은 약속(시간·작성자 같음)
    expect(sameId).toEqual({ created: false });

    // 읽기: limit 5 · endAt 순 · 과거 제외, 지난 약속은 따로, ID 조회
    const up = await fs.listUpcomingMeetups(roomId, { nowMs: Date.now(), limit: 5 });
    expect(up.map((m) => m.meetupId)).toEqual(["f1", "f2", "f3", "f4", "f5"]);
    expect((await fs.listPastMeetups(roomId, { nowMs: Date.now() })).map((m) => m.meetupId)).toEqual(["past"]);
    expect((await fs.getMeetupsByIds(roomId, ["f6", "past", "nope"])).map((m) => m.meetupId).sort()).toEqual(["f6", "past"]);
    expect(fs.activeListeners()).toBe(0); // 단발 읽기는 리스너를 남기지 않는다

    // 충돌: 같은 version(1→2)으로 두 번 바꾸면 둘째는 MEETUP_CONFLICT
    const prev = parseMeetups([up[0]])[0];
    const e1 = buildMeetupEdit(prev, { title: "먼저 바꿈" }, a.uid, { ts: fs.ts, serverTime: fs.serverTime() });
    expect(await fs.updateMeetup(roomId, "f1", e1.doc)).toEqual({ updated: true });
    const e2 = buildMeetupEdit(prev, { title: "늦게 바꿈" }, a.uid, { ts: fs.ts, serverTime: fs.serverTime() });
    const err = await fs.updateMeetup(roomId, "f1", e2.doc).catch((e) => e);
    expect(err).toMatchObject({ code: "MEETUP_CONFLICT", message: "다른 사람이 먼저 바꿨어요" });
    expect(err.latest).toMatchObject({ title: "먼저 바꿈", version: 2 });

    // B(다른 멤버): watchMeetups로 약속을 받고(변경 반영 포함), 메모를 쓰고 watchNotes로 읽는다.
    await authBackend.signOut();
    await login("mt-b");
    let rows = []; let notes = [];
    const offM = fs.watchMeetups(roomId, { nowMs: Date.now(), onDocs: (r) => { rows = r; }, onError: (e) => { throw e; } });
    const offN = fs.watchNotes(roomId, "f1", { onDocs: (r) => { notes = r; }, onError: (e) => { throw e; } });
    expect(fs.activeListeners()).toBe(2);
    await waitFor(() => rows.length === 6);
    expect(rows.map((m) => m.meetupId)).toEqual(["f1", "f2", "f3", "f4", "f5", "f6"]); // 과거 약속은 쿼리에서 빠진다
    expect(rows[0]).toMatchObject({ title: "먼저 바꿈", version: 2 });
    const meetup = parseMeetups(rows)[0];
    const note = buildNote({ text: "10분 늦어요", etaText: "10:10", uid: b.uid, meetup, ts: fs.ts, serverTime: fs.serverTime() });
    await fs.writeNote(roomId, "f1", b.uid, note.doc);
    await waitFor(() => notes.length === 1);
    expect(notes[0]).toMatchObject({ uid: b.uid, text: "10분 늦어요", etaText: "10:10" });
    expect(Object.keys(notes[0]).sort()).toEqual(["etaText", "expiresAt", "text", "uid", "updatedAt"]);
    expect(visibleNotes(notes, Date.now())).toHaveLength(1);
    // 카드의 메모 수용 단발 읽기: 멤버는 읽고 리스너를 늘리지 않는다
    expect((await fs.listNotes(roomId, "f1")).map((n) => n.uid)).toEqual([b.uid]);
    expect(fs.activeListeners()).toBe(2);
    await fs.deleteNote(roomId, "f1", b.uid);
    await waitFor(() => notes.length === 0);

    offM(); offN();
    expect(fs.activeListeners()).toBe(0);
    // 멤버가 아니면 읽을 수 없다(규칙)
    await authBackend.signOut();
    await login("mt-c");
    await expect(fs.listNotes(roomId, "f1")).rejects.toMatchObject({ code: "permission-denied" });
    await authBackend.signOut();
  }, 60000);
});

// AUTH-2 ②(PRD_v3 4.17·6.1, P0-7 4/6): 계정 A가 공유 중에 로그아웃하고 계정 B로 로그인해도, B의 어떤 방에도 freeBusy/{B}가 자동으로 생기지 않는다.
// 같은 엔진으로 setUser(B) → flush({all:true}) → 앱 열 때 순서(onForeground)를 돌린다. 방은 관리자 우회 헤더로 미리 심는다.
describe("계정 전환 왕복(firestore 에뮬레이터, 실제 규칙)", () => {
  it.skipIf(!AUTH_HOST || !FS_HOST)("A가 공유 중 로그아웃하고 B로 로그인해도 B의 방에 freeBusy/B가 자동으로 생기지 않고 엔진 상태는 off다", async () => {
    const aAt = AUTH_HOST.lastIndexOf(":"), fAt = FS_HOST.lastIndexOf(":");
    const host = AUTH_HOST.slice(0, aAt), authPort = AUTH_HOST.slice(aAt + 1), fsPort = FS_HOST.slice(fAt + 1);
    const { server, authBackend } = await serverWithBackends({ DEV: true, VITE_EMULATOR_HOST: host, VITE_EMULATOR_AUTH_PORT: authPort, VITE_EMULATOR_FIRESTORE_PORT: fsPort });
    const stamp = Date.now();
    const base = `http://${FS_HOST}/v1/projects/demo-teum/databases/(default)/documents`;
    const admin = { "content-type": "application/json", authorization: "Bearer owner" };
    const str = (v) => ({ stringValue: v });
    const int = (n) => ({ integerValue: String(n) });
    const put = async (path, fields) => { expect((await fetch(`${base}/${path}`, { method: "PATCH", headers: admin, body: JSON.stringify({ fields }) })).status).toBe(200); };
    const room = async (roomId, ownerUid) => {
      await put(`rooms/${roomId}`, { name: str("전환 테스트 방"), ownerUid: str(ownerUid), status: str("active"), defaultVisibility: str("busy"), memberCount: int(1), sharingCount: int(0), maxMembers: int(30) });
      await put(`rooms/${roomId}/members/${ownerUid}`, { uid: str(ownerUid), role: str("owner"), displayName: str("나"), sharing: { mapValue: { fields: { state: str("off"), visibility: str("busy"), generation: int(0), publishedAt: { nullValue: null } } } } });
    };
    const a = await authBackend.signInWithGoogleIdToken(JSON.stringify({ sub: `switch-a-${stamp}`, email: `switch-a-${stamp}@example.com`, email_verified: true }));
    const r1 = `sdkswa${stamp.toString(36)}`, r2 = `sdkswb${stamp.toString(36)}`;
    await room(r1, a.uid);
    const events = [{ id: "e1", title: "비공개 일정", source: "manual", date: ymd(addDays(day0(), 1)), start: "14:00", end: "15:00" }];
    const storage = createMemoryStorage();
    const engine = createShareEngine({ server, getEvents: () => events, storage });
    engine.setUser({ uid: a.uid });
    const preview = engine.preview({ roomId: r1, visibility: "busy", otherMemberCount: 0 });
    expect((await engine.start({ roomId: r1, token: preview.token })).status).toBe("done");
    expect(await server.firestore.getFreeBusy(r1, a.uid)).not.toBeNull();

    // A 로그아웃(공유는 서버에 남는다) → B 로그인
    const account = createAccountController({ server, engine, storage });
    expect(account.noteLogin({ uid: a.uid }).switched).toBe(false);
    expect((await account.logout({ mode: "send" })).status).toBe("done");
    const b = await authBackend.signInWithGoogleIdToken(JSON.stringify({ sub: `switch-b-${stamp}`, email: `switch-b-${stamp}@example.com`, email_verified: true }));
    await room(r2, b.uid); // B가 멤버인 방(공유는 off)
    expect(account.noteLogin({ uid: b.uid }).switched).toBe(true);
    engine.setUser({ uid: b.uid });
    await engine.flush({ all: true });
    await engine.onForeground(); // 앱 열 때 순서(11.3 ①②)
    expect(engine.getSnapshot().rooms[r2]?.intent ?? "off").toBe("off");
    expect(engine.getSnapshot().queue).toEqual([]);
    expect((await fetch(`${base}/rooms/${r2}/freeBusy/${b.uid}`, { headers: admin })).status).toBe(404);
    expect(await server.firestore.getFreeBusy(r2, b.uid)).toBeNull();
    await authBackend.signOut();
  }, 30000);
});
