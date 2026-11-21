/*
 * Firestore 어댑터. 지금 범위는 users/{uid} 문서(AUTH-1 규칙 4·6)뿐이다. 방·약속 접근은 P0-2 이후.
 *  - backend: { getDoc(path)→{exists,data}, setDoc(path, data), updateDoc(path, data), serverTimestamp(), onSnapshot(path, cb)→해제 }
 * 규칙(8.2): create는 displayName·createdAt(서버 시각)·schemaRev(+선택 locale)만, update는 locale·schemaRev만.
 * displayName 변경은 서버 함수 renameDisplayName 한 경로뿐이라 여기에는 이름을 바꾸는 함수가 없다.
 */
import { USER_SCHEMA_REV } from "./config.js";
import { checkDisplayName } from "./users.js";

export class UserDocError extends Error {
  constructor(code, message) { super(message); this.name = "UserDocError"; this.code = code; }
}

export const userPath = (uid) => {
  if (typeof uid !== "string" || !uid || uid.includes("/")) throw new UserDocError("INVALID_UID", "uid가 올바르지 않아요.");
  return `users/${uid}`;
};

export const roomPath = (roomId) => {
  if (typeof roomId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(roomId)) throw new UserDocError("INVALID_ROOM_ID", "방 ID가 올바르지 않아요.");
  return `rooms/${roomId}`;
};

export function createFirestoreAdapter({ backend }) {
  if (!backend) throw new Error("backend가 필요하다");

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

    /** users/{uid} 실시간 구독. cb(데이터 또는 null). 해제 함수를 돌려준다. */
    watchUser(uid, cb) {
      return backend.onSnapshot(userPath(uid), (s) => cb(s.exists ? s.data : null));
    },
  };
}
