/*
 * Firestore 어댑터. 지금 범위는 users/{uid} 문서(AUTH-1 규칙 4·6)뿐이다. 방·약속 접근은 P0-2 이후.
 *  - backend: { getDoc(path)→{exists,data}, setDoc(path, data), updateDoc(path, data), serverTimestamp(), onSnapshot(path, cb)→해제 }
 * 규칙(8.2): create는 displayName·createdAt(서버 시각)·schemaRev(+선택 locale)만, update는 locale·schemaRev만.
 * displayName 변경은 서버 함수 renameDisplayName 한 경로뿐이라 여기에는 이름을 바꾸는 함수가 없다.
 */
import { USER_SCHEMA_REV } from "./config.js";
import { checkDisplayName } from "./users.js";
import { toFreeBusyDoc, toTitlesDoc } from "../share/projection.js";

export class UserDocError extends Error {
  constructor(code, message) { super(message); this.name = "UserDocError"; this.code = code; }
}

export const userPath = (uid) => {
  if (typeof uid !== "string" || !uid || uid.includes("/")) throw new UserDocError("INVALID_UID", "uid가 올바르지 않아요.");
  return `users/${uid}`;
};

/** uid가 경로 한 칸으로 안전한지 확인하고 그 값을 돌려준다. */
const uidSeg = (uid) => userPath(uid).slice("users/".length);

export const roomPath = (roomId) => {
  if (typeof roomId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(roomId)) throw new UserDocError("INVALID_ROOM_ID", "방 ID가 올바르지 않아요.");
  return `rooms/${roomId}`;
};

const sortMembers = (list) => list.sort((a, b) => (b.role === "owner") - (a.role === "owner") || String(a.displayName).localeCompare(String(b.displayName), "ko"));
const isDenied = (e) => /permission-denied/.test(String(e?.code ?? ""));

export function createFirestoreAdapter({ backend }) {
  if (!backend) throw new Error("backend가 필요하다");

  /** path → { off, handlers:Set, last }. 컬렉션 하나에 SDK 리스너는 최대 한 개. */
  const shared = new Map();
  function watchShared(path, map, handler, kind = "collection") {
    const method = kind === "doc" ? "onSnapshot" : "onSnapshotCollection";
    if (typeof backend[method] !== "function") throw new Error(`backend.${method}이 필요하다`);
    const key = `${kind}:${path}`;
    let entry = shared.get(key);
    if (!entry) {
      entry = { off: null, handlers: new Set(), last: null, map };
      shared.set(key, entry);
      const e = entry;
      e.off = backend[method](path, (rows) => {
        e.last = { value: map(rows) };
        for (const h of [...e.handlers]) h.onDocs?.(e.last.value);
      }, (err) => {
        // 오류가 난 리스너는 SDK가 이미 끝냈다. 다음 구독 때 새로 붙도록 치운다.
        if (shared.get(key) === e) shared.delete(key);
        const hs = [...e.handlers]; e.handlers.clear();
        for (const h of hs) h.onError?.(err, { denied: isDenied(err) });
      });
    }
    entry.handlers.add(handler);
    if (entry.last) handler.onDocs?.(entry.last.value); // 이미 받은 값이 있으면 바로 준다
    const e2 = entry;
    return () => {
      if (!e2.handlers.delete(handler)) return;
      if (e2.handlers.size === 0 && shared.get(key) === e2) { shared.delete(key); e2.off?.(); }
    };
  }

  return {
    async getUser(uid) {
      const s = await backend.getDoc(userPath(uid));
      return s.exists ? s.data : null;
    },

    /**
     * 첫 로그인이면 users/{uid}를 만든다. 이미 있으면 아무것도 쓰지 않고 그 문서를 돌려준다(이름을 덮어쓰지 않는다).
     * displayName은 호출한 쪽이 정한 값(S-03 확인 화면)이고 규칙 5로 검사한다.
     */
    async ensureUser(uid, displayName, { locale } = {}) {
      const path = userPath(uid);
      const existing = await backend.getDoc(path);
      if (existing.exists) return { created: false, data: existing.data };
      const name = checkDisplayName(displayName);
      if (!name.ok) throw new UserDocError("INVALID_DISPLAY_NAME", name.problem);
      const data = { displayName: name.value, createdAt: backend.serverTimestamp(), schemaRev: USER_SCHEMA_REV };
      if (typeof locale === "string" && locale.length >= 2 && locale.length <= 20) data.locale = locale;
      await backend.setDoc(path, data);
      return { created: true, data };
    },

    /** locale·schemaRev만 바꿀 수 있다(규칙 8.2). 다른 키는 보내지 않는다. */
    async updateUserPrefs(uid, { locale } = {}) {
      const data = { schemaRev: USER_SCHEMA_REV };
      if (locale !== undefined) data.locale = locale;
      await backend.updateDoc(userPath(uid), data);
    },

    /** 내 방 목록(users/{uid}/roomIndex) 한 번 읽기. [{roomId, name, role, joinedAt}] 이름순. */
    async listRoomIndex(uid) {
      const rows = await backend.getDocs(`${userPath(uid)}/roomIndex`);
      return rows.map((r) => ({ roomId: r.id, name: r.data?.name ?? "", role: r.data?.role ?? "member", joinedAt: r.data?.joinedAt ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name, "ko"));
    },
    /** 방 문서 한 번 읽기(멤버만 읽을 수 있다). 없으면 null. */
    async getRoom(roomId) {
      const s = await backend.getDoc(roomPath(roomId));
      return s.exists ? { roomId, ...s.data } : null;
    },
    /** 멤버 목록 한 번 읽기. 방장 먼저, 그다음 이름순. */
    async listMembers(roomId) {
      const rows = await backend.getDocs(`${roomPath(roomId)}/members`);
      return rows.map((r) => ({ uid: r.id, ...r.data }))
        .sort((a, b) => (b.role === "owner") - (a.role === "owner") || String(a.displayName).localeCompare(String(b.displayName), "ko"));
    },

    // ---- 공유(P0-3, SHARE-1·3·4). 쓰기는 항상 한 배치다(규칙 8.2: freeBusy·titles 단독 쓰기와 sharing 단독 변경은 거절).
    /** 내 멤버 문서 한 번 읽기. 없으면 null. */
    async getMember(roomId, uid) {
      const s = await backend.getDoc(`${roomPath(roomId)}/members/${uidSeg(uid)}`);
      return s.exists ? { uid, ...s.data } : null;
    },
    /** freeBusy 문서 한 번 읽기(응답 유실 뒤 같은 내용인지 확인용, 11.6). 없으면 null. */
    async getFreeBusy(roomId, uid) {
      const s = await backend.getDoc(`${roomPath(roomId)}/freeBusy/${uidSeg(uid)}`);
      return s.exists ? s.data : null;
    },
    /**
     * 공유 시작·갱신 배치: freeBusy set + titles set(공개 항목이 있을 때) 또는 delete + 멤버 sharing 갱신.
     * 문서 내용은 투영 함수(share/projection.js)가 만든 값뿐이다. generation은 호출한 쪽이 서버의 현재 값 + 1로 정한다.
     */
    async publishShare({ roomId, uid, visibility, generation, projection }) {
      const base = roomPath(roomId); const u = uidSeg(uid);
      const publishedAt = backend.serverTimestamp();
      const titles = toTitlesDoc(projection, { uid, generation, publishedAt });
      const ops = [
        { op: "set", path: `${base}/freeBusy/${u}`, data: toFreeBusyDoc(projection, { uid, generation, publishedAt }) },
        titles ? { op: "set", path: `${base}/titles/${u}`, data: titles } : { op: "delete", path: `${base}/titles/${u}` },
        { op: "update", path: `${base}/members/${u}`, data: { sharing: { state: "on", visibility, generation, publishedAt } } },
      ];
      await backend.commitBatch(ops);
      return { generation, hasTitles: !!titles };
    },
    /** 공유 중지 배치(SHARE-3): freeBusy·titles 삭제 + sharing off(visibility 그대로, generation + 1, publishedAt null). */
    async stopShare({ roomId, uid, visibility, generation }) {
      const base = roomPath(roomId); const u = uidSeg(uid);
      await backend.commitBatch([
        { op: "delete", path: `${base}/freeBusy/${u}` },
        { op: "delete", path: `${base}/titles/${u}` },
        { op: "update", path: `${base}/members/${u}`, data: { sharing: { state: "off", visibility, generation, publishedAt: null } } },
      ]);
      return { generation };
    },

    // ---- 방 상세 리스너(SYNC-2, 11.2). 같은 방·같은 컬렉션은 호출이 여러 번이어도 SDK 리스너 한 벌(참조 계수).
    /** freeBusy 컬렉션 구독. onDocs([{uid, ...문서}]) · onError(e, {denied}). 해제 함수를 돌려준다(마지막 해제에서 SDK 리스너도 해제). */
    watchFreeBusy(roomId, { onDocs, onError } = {}) {
      return watchShared(`${roomPath(roomId)}/freeBusy`, (rows) => rows.map((r) => ({ ...r.data, uid: r.id })), { onDocs, onError });
    },
    /** members 컬렉션 구독. 방장 먼저, 그다음 이름순(listMembers와 같다). */
    watchMembers(roomId, { onDocs, onError } = {}) {
      return watchShared(`${roomPath(roomId)}/members`, (rows) => sortMembers(rows.map((r) => ({ uid: r.id, ...r.data }))), { onDocs, onError });
    },
    /** 방 문서 구독(이름 변경·닫힘 반영). onDocs(방 문서 {roomId, ...필드} 또는 문서가 없으면 null) · onError(e, {denied}). 참조 계수는 위와 같다. */
    watchRoom(roomId, { onDocs, onError } = {}) {
      return watchShared(roomPath(roomId), (s) => (s.exists ? { roomId, ...s.data } : null), { onDocs, onError }, "doc");
    },
    /** 지금 붙어 있는 SDK 리스너 수(계측: SYNC-2 수용 기준 "배경 전환 시 리스너 0"). */
    activeListeners: () => shared.size,

    /** users/{uid} 실시간 구독. cb(데이터 또는 null). 해제 함수를 돌려준다. */
    watchUser(uid, cb) {
      return backend.onSnapshot(userPath(uid), (s) => cb(s.exists ? s.data : null));
    },
  };
}
