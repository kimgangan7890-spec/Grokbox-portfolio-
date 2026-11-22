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
  const fail = { signIn: null, callable: null, batch: null, batchAfter: null, set: null, setAfter: null, update: null, updateAfter: null }; // 다음 한 번만 던질 오류

  const notify = () => listeners.forEach((cb) => cb(current));
  const collWatchers = new Set(); // 컬렉션 리스너(SYNC-2 계측: collWatchers.size)
  const listColl = (path) => { const depth = path.split("/").length + 1; return [...docs.entries()].filter(([k]) => k.startsWith(`${path}/`) && k.split("/").length === depth).map(([k, data]) => ({ id: k.split("/").pop(), data })); };
  const emitDoc = (path) => {
    (watchers.get(path) ?? []).forEach((cb) => cb({ exists: docs.has(path), data: docs.get(path) ?? null }));
    const parent = path.split("/").slice(0, -1).join("/");
    for (const w of [...collWatchers]) if (w.path === parent) (w.q ? w.cb(runQuery(parent, w.q), { fromCache: false }) : w.cb(listColl(parent)));
  };
  // 쿼리 흉내(where ==·>=·>·<=·<, orderBy, limit, idIn). Timestamp 모양(toMillis)은 ms로 비교한다. 인덱스·규칙은 흉내 내지 않는다.
  const cmpVal = (x) => (x && typeof x.toMillis === "function" ? x.toMillis() : x);
  const OPS = { "==": (a, b) => a === b, ">=": (a, b) => a >= b, ">": (a, b) => a > b, "<=": (a, b) => a <= b, "<": (a, b) => a < b };
  const runQuery = (path, q = {}) => {
    let rows = listColl(path);
    for (const [f, op, v] of q.where ?? []) rows = rows.filter((r) => OPS[op](cmpVal(r.data?.[f]), cmpVal(v)));
    if (q.idIn) rows = rows.filter((r) => q.idIn.includes(r.id));
    if (q.orderBy) { const [f, dir = "asc"] = q.orderBy; rows.sort((a, b) => (cmpVal(a.data?.[f]) - cmpVal(b.data?.[f])) * (dir === "desc" ? -1 : 1)); }
    if (q.limit != null) rows = rows.slice(0, q.limit);
    return rows;
  };
  const take = (k) => { const e = fail[k]; fail[k] = null; if (e) throw e; };
  const reauth = { fresh: false }; // 최근 재인증 표시(서버 auth_time 검사 흉내)

  const authBackend = {
    onAuthStateChanged(cb) { listeners.add(cb); cb(current); return () => listeners.delete(cb); },
    async signInWithGoogleIdToken(idToken) { log.auth.push(["idToken", idToken]); take("signIn"); current = { uid: `uid-${idToken}`, displayName: "구글 이름", email: "secret@example.com" }; notify(); return current; },
    async signInWithGooglePopup() { log.auth.push(["popup"]); take("signIn"); current = { uid: "uid-popup", displayName: "구글 이름", email: "secret@example.com" }; notify(); return current; },
    async signOut() { log.auth.push(["signOut"]); current = null; notify(); },
    // 재인증(계정 삭제). 성공하면 최근 재인증 표시가 켜진다(expireReauth로 끈다). 실패는 failNext("signIn", 오류).
    async reauthenticateWithGooglePopup() { log.auth.push(["reauthPopup"]); take("signIn"); reauth.fresh = true; },
    async reauthenticateWithGoogleIdToken(idToken) { log.auth.push(["reauthIdToken", idToken]); take("signIn"); reauth.fresh = true; },
    async getIdToken() { return current ? `token-${current.uid}` : null; },
  };

  const firestoreBackend = {
    serverTimestamp: () => SERVER_TIMESTAMP,
    async getDoc(path) { log.firestore.push(["get", path]); return { exists: docs.has(path), data: docs.get(path) ?? null }; },
    // failNext("set"|"update", 오류): 반영하지 않고 던진다(규칙 거절 흉내). "setAfter"|"updateAfter": 반영한 뒤 던진다(응답 유실, 11.6).
    async setDoc(path, data) { log.firestore.push(["set", path, data]); take("set"); docs.set(path, { ...data }); emitDoc(path); take("setAfter"); },
    async updateDoc(path, data) {
      log.firestore.push(["update", path, data]);
      take("update");
      if (!docs.has(path)) throw Object.assign(new Error("not-found"), { code: "firestore/not-found" });
      docs.set(path, { ...docs.get(path), ...data }); emitDoc(path); take("updateAfter");
    },
    /** 한 배치(전부 적용되거나 하나도 안 된다). failNext("batch", 오류)로 실패를 넣는다. 규칙은 흉내 내지 않는다. */
    async commitBatch(ops) {
      log.firestore.push(["batch", ops.map((o) => ({ ...o }))]);
      take("batch");
      for (const o of ops) if (o.op === "update" && !docs.has(o.path)) throw Object.assign(new Error("not-found"), { code: "not-found" });
      for (const o of ops) {
        if (o.op === "set") docs.set(o.path, { ...o.data });
        else if (o.op === "update") docs.set(o.path, { ...docs.get(o.path), ...o.data });
        else docs.delete(o.path);
        emitDoc(o.path);
      }
      take("batchAfter"); // 서버에는 반영됐는데 응답만 잃은 경우(11.6)
    },
    async getDocs(path) {
      log.firestore.push(["list", path]);
      const depth = path.split("/").length + 1;
      return [...docs.entries()].filter(([k]) => k.startsWith(`${path}/`) && k.split("/").length === depth).map(([k, data]) => ({ id: k.split("/").pop(), data }));
    },
    /** Timestamp 모양의 값(toMillis·seconds). 실제 SDK의 Timestamp.fromMillis와 같은 쓰임. */
    timestamp: (ms) => ({ seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1e6, toMillis: () => ms }),
    /** 쿼리 한 번 읽기. */
    async queryDocs(path, q) { log.firestore.push(["query", path, q]); return runQuery(path, q); },
    /** 쿼리 구독(컬렉션 리스너와 같은 집합에 넣어 watchCount에 잡힌다). cb(rows, {fromCache}). */
    onSnapshotQuery(path, q, cb, onError) {
      const entry = { cb, onError, path, q };
      collWatchers.add(entry);
      cb(runQuery(path, q), { fromCache: false });
      return () => { collWatchers.delete(entry); };
    },
    /** 컬렉션 구독. 붙으면 바로 현재 목록을 준다. 해제하면 더는 부르지 않는다. */
    onSnapshotCollection(path, cb, onError) {
      const entry = { cb, onError, path };
      collWatchers.add(entry);
      cb(listColl(path));
      return () => { collWatchers.delete(entry); };
    },
    onSnapshot(path, cb, onError) {
      const list = watchers.get(path) ?? []; list.push(cb); watchers.set(path, list);
      // onError를 넘긴 구독(방 문서 리스너)만 계측·오류 주입 대상에 넣는다(watchUser 등은 기존대로).
      const entry = onError ? { cb, onError, path } : null;
      if (entry) collWatchers.add(entry);
      cb({ exists: docs.has(path), data: docs.get(path) ?? null });
      return () => { watchers.set(path, (watchers.get(path) ?? []).filter((x) => x !== cb)); if (entry) collWatchers.delete(entry); };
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
    currentUser: () => current,
    /** 테스트가 로그인 사용자를 바꾼다(다른 멤버 시점 확인용). */
    setUser: (u) => { current = u; notify(); },
    /** 테스트가 서버 쪽 상태를 만지는 손잡이 */
    docs, results,
    /** 재인증 표시 읽기·끄기(5분이 지난 것을 흉내). */
    reauthFresh: () => reauth.fresh, expireReauth: () => { reauth.fresh = false; },
    /** 지금 붙어 있는 컬렉션 리스너 수와 경로 */
    watchCount: () => collWatchers.size,
    watchPaths: () => [...collWatchers].map((w) => w.path),
    /** 그 경로 컬렉션 리스너에 오류를 낸다(예: {code:"permission-denied"}). 오류가 난 리스너는 끝난다(SDK와 같다). */
    emitWatchError: (path, error) => { for (const w of [...collWatchers]) if (w.path === path) { collWatchers.delete(w); w.onError?.(error); } },
    /** 그 경로의 쿼리 리스너에 캐시 스냅샷({fromCache:true})을 낸다(SDK가 오프라인에서 캐시로 먼저 주는 경우). */
    emitCached: (path) => { for (const w of [...collWatchers]) if (w.path === path && w.q) w.cb(runQuery(path, w.q), { fromCache: true }); },
    failNext: (kind, error) => { fail[kind] = error; },
  };
}

const fbErr = (status, code, details = {}) => Object.assign(new Error(code), { code: `functions/${status}`, details: { ...details, code } });
const normCode = (c) => String(c ?? "").replace(/[\s-]/g, "").toUpperCase();

/**
 * 방 서버 함수 모의(app/functions의 rooms.ts·roomAdmin.ts 동작을 화면 개발에 필요한 만큼만 흉내 낸다).
 * 같은 backends.docs 에 rooms/·users/{uid}/roomIndex 를 써서 어댑터의 읽기와 이어진다. 규칙·시도 제한은 흉내 내지 않는다
 * (시도 제한·App Check 같은 오류는 backends.failNext("callable", 오류)로 주입한다).
 * 호출자 uid는 모의 로그인 사용자다. 반환 state.invites 는 코드→초대 기록.
 */
export function installMockRooms(backends, { maxMembers = 30, maxRoomsPerUser = 20, now = () => new Date() } = {}) {
  const { docs, results } = backends;
  const invites = new Map(); // 정규화한 코드 → {inviteId, roomId, expiresAt, revoked, useCount}
  let seq = 0;
  const uidOf = () => { const u = backends.currentUser(); if (!u) throw fbErr("unauthenticated", "UNAUTHENTICATED"); return u.uid; };
  const room = (id) => docs.get(`rooms/${id}`);
  const member = (id, uid) => docs.get(`rooms/${id}/members/${uid}`);
  const memberUids = (id) => [...docs.keys()].filter((k) => k.startsWith(`rooms/${id}/members/`)).map((k) => k.split("/").pop());
  const myRooms = (uid) => [...docs.keys()].filter((k) => k.startsWith(`users/${uid}/roomIndex/`));
  const owned = (id, uid) => { const r = room(id); if (!r || r.ownerUid !== uid || member(id, uid)?.role !== "owner") throw fbErr("permission-denied", "PERMISSION_DENIED"); return r; };
  const active = (r) => { if (r.status !== "active") throw fbErr("failed-precondition", "ROOM_CLOSED"); };
  const sharing = (visibility) => ({ state: "off", visibility, generation: 0, publishedAt: null });
  const drop = (id, uid) => {
    docs.delete(`rooms/${id}/members/${uid}`); docs.delete(`users/${uid}/roomIndex/${id}`);
    room(id).memberCount -= 1;
  };
  const closeIt = (id) => { Object.assign(room(id), { status: "closed", closedAt: now() }); for (const v of invites.values()) if (v.roomId === id) v.revoked = true; };
  const lookup = (code) => {
    const v = invites.get(normCode(code));
    if (!v || v.revoked || v.expiresAt <= now().getTime()) throw fbErr("failed-precondition", "INVITE_INVALID");
    return v;
  };

  results.createRoom = (d) => {
    const uid = uidOf(); const id = `r_${uid}_${d.requestId}`;
    if (room(id)) return { roomId: id, name: room(id).name, defaultVisibility: room(id).defaultVisibility, maxMembers, created: false };
    if (myRooms(uid).length >= maxRoomsPerUser) throw fbErr("resource-exhausted", "RESOURCE_EXHAUSTED", { reason: "ROOM_LIMIT", limit: maxRoomsPerUser });
    const name = String(d.name).trim(); const vis = d.defaultVisibility ?? "busy";
    docs.set(`rooms/${id}`, { name, ownerUid: uid, status: "active", defaultVisibility: vis, memberCount: 1, sharingCount: 0, maxMembers, closedAt: null });
    docs.set(`rooms/${id}/members/${uid}`, { uid, role: "owner", displayName: docs.get(`users/${uid}`)?.displayName ?? "", sharing: sharing(vis) });
    docs.set(`users/${uid}/roomIndex/${id}`, { roomId: id, name, role: "owner" });
    return { roomId: id, name, defaultVisibility: vis, maxMembers, created: true };
  };
  results.createInvite = (d) => {
    owned(d.roomId, uidOf()); active(room(d.roomId));
    seq += 1;
    const code = "TEUMA" + String(seq).padStart(5, "0").replace(/[01]/g, (c) => (c === "0" ? "2" : "3"));
    const ttlDays = d.ttlDays ?? 7; const expiresAt = now().getTime() + ttlDays * 86400e3;
    const inviteId = seq.toString(16).padStart(32, "0");
    invites.set(code, { inviteId, roomId: d.roomId, createdAt: now().getTime(), expiresAt, revoked: false, useCount: 0, maxUses: null });
    return { inviteId, code, codeDisplay: `${code.slice(0, 5)}-${code.slice(5)}`, expiresAt: new Date(expiresAt).toISOString(), ttlDays };
  };
  results.previewInvite = (d) => {
    const uid = uidOf(); const v = lookup(d.code); const r = room(v.roomId);
    active(r);
    return { roomName: r.name, ownerName: member(v.roomId, r.ownerUid)?.displayName ?? "", memberCount: r.memberCount, maxMembers: r.maxMembers, defaultVisibility: r.defaultVisibility, expiresAt: new Date(v.expiresAt).toISOString(), alreadyMember: !!member(v.roomId, uid) };
  };
  results.joinRoom = (d) => {
    const uid = uidOf(); const v = lookup(d.code); const r = room(v.roomId); const id = v.roomId;
    active(r);
    if (member(id, uid)) return { roomId: id, alreadyMember: true };
    if (docs.has(`rooms/${id}/bans/${uid}`)) throw fbErr("permission-denied", "BANNED");
    if (myRooms(uid).length >= maxRoomsPerUser) throw fbErr("resource-exhausted", "RESOURCE_EXHAUSTED", { reason: "ROOM_LIMIT", limit: maxRoomsPerUser });
    if (r.memberCount >= r.maxMembers) throw fbErr("failed-precondition", "ROOM_FULL", { maxMembers: r.maxMembers });
    docs.set(`rooms/${id}/members/${uid}`, { uid, role: "member", displayName: docs.get(`users/${uid}`)?.displayName ?? "", sharing: sharing(r.defaultVisibility) });
    docs.set(`users/${uid}/roomIndex/${id}`, { roomId: id, name: r.name, role: "member" });
    r.memberCount += 1; v.useCount += 1;
    return { roomId: id, alreadyMember: false };
  };
  results.leaveRoom = (d) => {
    const uid = uidOf(); const r = room(d.roomId);
    if (!r || !member(d.roomId, uid)) return { roomId: d.roomId, left: false, closed: false };
    if (r.status === "active" && r.ownerUid === uid && r.memberCount > 1) throw fbErr("failed-precondition", "OWNER_MUST_TRANSFER");
    drop(d.roomId, uid);
    const closed = r.status === "active" && r.ownerUid === uid;
    if (closed) closeIt(d.roomId);
    return { roomId: d.roomId, left: true, closed: closed || r.status === "closed" };
  };
  results.removeMember = (d) => {
    const uid = uidOf(); const r = owned(d.roomId, uid); active(r);
    if (d.uid === uid) throw fbErr("invalid-argument", "INVALID_ARGUMENT");
    if (!member(d.roomId, d.uid)) throw fbErr("failed-precondition", "FAILED_PRECONDITION");
    drop(d.roomId, d.uid); docs.set(`rooms/${d.roomId}/bans/${d.uid}`, { uid: d.uid, bannedBy: uid });
    return { roomId: d.roomId, uid: d.uid, removed: true };
  };
  results.transferOwnership = (d) => {
    const uid = uidOf(); const r = owned(d.roomId, uid); active(r);
    if (d.toUid === uid) throw fbErr("invalid-argument", "INVALID_ARGUMENT");
    if (!member(d.roomId, d.toUid)) throw fbErr("failed-precondition", "FAILED_PRECONDITION");
    r.ownerUid = d.toUid; member(d.roomId, uid).role = "member"; member(d.roomId, d.toUid).role = "owner";
    docs.get(`users/${uid}/roomIndex/${d.roomId}`).role = "member"; docs.get(`users/${d.toUid}/roomIndex/${d.roomId}`).role = "owner";
    return { roomId: d.roomId, ownerUid: d.toUid };
  };
  results.closeRoom = (d) => {
    const r = owned(d.roomId, uidOf());
    if (String(d.confirmName).normalize("NFC").trim() !== r.name) throw fbErr("invalid-argument", "INVALID_ARGUMENT", { reason: "CONFIRM_NAME_MISMATCH" });
    const already = r.status === "closed"; closeIt(d.roomId);
    return { roomId: d.roomId, closed: true, alreadyClosed: already };
  };
  // 계정 삭제(서버 account.ts 흉내): 재인증 → 방장 방 계획 검사 → 이전·닫기 → 모든 방에서 나가기 → 약속 익명화 → users 삭제 → Auth 삭제(로그아웃 알림).
  // 아무것도 바꾸기 전에 검사를 모두 끝낸다(서버와 같다).
  results.deleteAccount = (d) => {
    const uid = uidOf();
    if (!backends.reauthFresh()) throw fbErr("failed-precondition", "REAUTH_REQUIRED");
    const plans = new Map((d?.ownerPlans ?? []).map((p) => [p.roomId, p]));
    const ownedRooms = myRooms(uid).map((k) => k.split("/").pop()).filter((id) => room(id)?.status === "active" && room(id).ownerUid === uid);
    const needing = ownedRooms.filter((id) => memberUids(id).length > 1);
    const missing = needing.filter((id) => !plans.has(id));
    if (missing.length) throw fbErr("failed-precondition", "OWNER_PLAN_REQUIRED", { roomIds: missing });
    for (const id of needing) { const p = plans.get(id); if (p.action === "transfer" && (p.toUid === uid || !member(id, p.toUid))) throw fbErr("failed-precondition", "FAILED_PRECONDITION"); }
    for (const id of ownedRooms) {
      const p = plans.get(id);
      if (p?.action === "transfer") results.transferOwnership({ roomId: id, toUid: p.toUid }); else closeIt(id);
    }
    for (const k of [...docs.keys()]) {
      const m = k.match(/^rooms\/([^/]+)\/members\/([^/]+)$/);
      if (m && m[2] === uid) { drop(m[1], uid); if (room(m[1]).ownerUid === uid) room(m[1]).ownerUid = "deleted"; }
    }
    for (const [k, v] of docs) if (/^rooms\/[^/]+\/meetups\/[^/]+$/.test(k)) {
      if (v.createdBy === uid) v.createdBy = "deleted";
      if (v.updatedBy === uid) v.updatedBy = "deleted";
      if (Array.isArray(v.targetUids)) v.targetUids = v.targetUids.filter((u) => u !== uid);
    }
    for (const k of [...docs.keys()]) if (k === `users/${uid}` || k.startsWith(`users/${uid}/`)) docs.delete(k);
    backends.setUser(null);
    return { deleted: true };
  };
  results.revokeInvite = (d) => {
    owned(d.roomId, uidOf());
    const v = [...invites.values()].find((x) => x.inviteId === d.inviteId && x.roomId === d.roomId);
    if (!v) throw fbErr("failed-precondition", "INVITE_INVALID");
    const already = v.revoked; v.revoked = true;
    return { inviteId: v.inviteId, revoked: true, alreadyRevoked: already };
  };
  // 방장 전용 활성 초대 목록. 코드는 담지 않는다(서버와 같다).
  results.listInvites = (d) => {
    owned(d.roomId, uidOf());
    const list = [...invites.values()]
      .filter((v) => v.roomId === d.roomId && !v.revoked && v.expiresAt > now().getTime() && !(v.maxUses != null && v.useCount >= v.maxUses))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((v) => ({ inviteId: v.inviteId, createdAt: new Date(v.createdAt).toISOString(), expiresAt: new Date(v.expiresAt).toISOString(), maxUses: v.maxUses, useCount: v.useCount, revoked: false }));
    return { roomId: d.roomId, invites: list };
  };
  results.renameRoom = (d) => {
    const r = owned(d.roomId, uidOf()); active(r);
    const name = String(d.name).trim();
    if (r.name === name) return { roomId: d.roomId, name, changed: false };
    r.name = name;
    for (const uid of memberUids(d.roomId)) { const ix = docs.get(`users/${uid}/roomIndex/${d.roomId}`); if (ix) ix.name = name; }
    return { roomId: d.roomId, name, changed: true };
  };
  return { invites, memberUids };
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
export function createMockServer({ user = null, native = false, env = { DEV: true }, resolveOptions = {}, rooms = false } = {}) {
  const backends = createMockBackends({ user });
  const roomsMock = rooms ? installMockRooms(backends, rooms === true ? {} : rooms) : null;
  const nat = native ? createMockNative() : null;
  const initWebCalls = [];
  const config = resolveServerConfig({ env, ...resolveOptions });
  const server = createServer({
    config, ...backends, nativeAuth: nat?.nativeAuth ?? null, nativeAppCheck: nat?.nativeAppCheck ?? null,
    initWeb: async (o) => { initWebCalls.push(o); },
  });
  return { server, backends, native: nat, initWebCalls, roomsMock };
}
