/*
 * Firestore 어댑터. 지금 범위는 users/{uid} 문서(AUTH-1 규칙 4·6)뿐이다. 방·약속 접근은 P0-2 이후.
 *  - backend: { getDoc(path)→{exists,data}, setDoc(path, data), updateDoc(path, data), serverTimestamp(), onSnapshot(path, cb)→해제 }
 * 규칙(8.2): create는 displayName·createdAt(서버 시각)·schemaRev(+선택 locale)만, update는 locale·schemaRev만.
 * displayName 변경은 서버 함수 renameDisplayName 한 경로뿐이라 여기에는 이름을 바꾸는 함수가 없다.
 */
import { USER_SCHEMA_REV } from "./config.js";
import { checkDisplayName } from "./users.js";
import { toFreeBusyDoc, toTitlesDoc } from "../share/projection.js";
import { toMillis } from "../free/freeTime.js";
import { MEETUP_CONFLICT_MESSAGE } from "../meetups/meetupModel.js";

export class UserDocError extends Error {
  constructor(code, message) { super(message); this.name = "UserDocError"; this.code = code; }
}

/** 약속 오류. code "MEETUP_CONFLICT": 다른 사람이 먼저 바꿨다(11.5). latest는 읽어 온 최신 문서(없으면 null). */
export class MeetupError extends Error {
  constructor(code, message, { latest = null } = {}) { super(message); this.name = "MeetupError"; this.code = code; this.latest = latest; }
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

const idSeg = (id, what) => {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new UserDocError("INVALID_ID", `${what} ID가 올바르지 않아요.`);
  return id;
};
const IN_LIMIT = 30; // Firestore in 쿼리 한 번에 넣을 수 있는 값 수
const withId = (r) => ({ ...r.data, meetupId: r.id });
/** 거절된 변경이 내가 이미 쓴 같은 내용인지(응답 유실 재시도). version·작성자만 보면 같은 버전의 다른 수정과 구분이 안 된다. 취소 쓰기는 일부 필드만 보낸다. */
const sameTargetUids = (a, b) => JSON.stringify([...(a ?? [])].map(String).sort()) === JSON.stringify([...(b ?? [])].map(String).sort());
const isUnresolvedTs = (v) => v != null && toMillis(v) == null; // serverTimestamp 자리표시자
const sameMeetupWrite = (d, doc) => {
  if (!d || d.version !== doc.version || d.updatedBy !== doc.updatedBy) return false;
  const has = (k) => Object.prototype.hasOwnProperty.call(doc, k);
  for (const k of ["title", "status", "placeName", "description"]) {
    if (has(k) && (d[k] ?? "") !== (doc[k] ?? "")) return false;
  }
  if (has("targetUids") && !sameTargetUids(d.targetUids, doc.targetUids)) return false;
  for (const k of ["startAt", "endAt", "cancelledAt"]) {
    if (!has(k)) continue;
    if (isUnresolvedTs(doc[k])) { if (d[k] == null) return false; continue; } // 이미 쓰인 시각이면 충분
    if (toMillis(d[k]) !== toMillis(doc[k])) return false;
  }
  return true;
};

const sortMembers =(list) => list.sort((a, b) => (b.role === "owner") - (a.role === "owner") || String(a.displayName).localeCompare(String(b.displayName), "ko"));
const isDenied = (e) => /permission-denied/.test(String(e?.code ?? ""));

export function createFirestoreAdapter({ backend }) {
  if (!backend) throw new Error("backend가 필요하다");

  /** path → { off, handlers:Set, last }. 컬렉션 하나에 SDK 리스너는 최대 한 개. */
  const shared = new Map();
  // kind "query"면 q(쿼리 식)로 onSnapshotQuery를 쓰고, key에 쿼리 식을 넣는다(식이 다르면 다른 리스너). 콜백의 두 번째 인자({fromCache})는
  // 그대로 핸들러에 넘긴다 — 캐시 스냅샷도 걸러 내지 않는다.
  function watchShared(path, map, handler, kind = "collection", keyQ = null, q = keyQ) {
    const method = kind === "doc" ? "onSnapshot" : kind === "query" ? "onSnapshotQuery" : "onSnapshotCollection";
    if (typeof backend[method] !== "function") throw new Error(`backend.${method}이 필요하다`);
    const key = kind === "query" ? `query:${path}?${JSON.stringify(keyQ)}` : `${kind}:${path}`;
    let entry = shared.get(key);
    if (!entry) {
      entry = { off: null, handlers: new Set(), last: null, map };
      shared.set(key, entry);
      const e = entry;
      const onNext = (rows, meta) => {
        e.last = { value: map(rows), meta };
        for (const h of [...e.handlers]) h.onDocs?.(e.last.value, e.last.meta);
      };
      const onErr = (err) => {
        // 오류가 난 리스너는 SDK가 이미 끝냈다. 다음 구독 때 새로 붙도록 치운다.
        if (shared.get(key) === e) shared.delete(key);
        const hs = [...e.handlers]; e.handlers.clear();
        for (const h of hs) h.onError?.(err, { denied: isDenied(err) });
      };
      e.off = kind === "query" ? backend[method](path, q, onNext, onErr) : backend[method](path, onNext, onErr);
    }
    entry.handlers.add(handler);
    if (entry.last) handler.onDocs?.(entry.last.value, entry.last.meta); // 이미 받은 값이 있으면 바로 준다
    const e2 = entry;
    return () => {
      if (!e2.handlers.delete(handler)) return;
      if (e2.handlers.size === 0 && shared.get(key) === e2) { shared.delete(key); e2.off?.(); }
    };
  }

  const api = {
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
    /** 내 titles 문서 한 번 읽기("서버에 있는 내 데이터 보기", S-23). 없으면 null. */
    async getTitles(roomId, uid) {
      const s = await backend.getDoc(`${roomPath(roomId)}/titles/${uidSeg(uid)}`);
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
    /** titles 컬렉션 구독(7.8). onDocs([{uid, generation, items}]). 받는 쪽 검사는 parseTitleItems. */
    watchTitles(roomId, { onDocs, onError } = {}) {
      return watchShared(`${roomPath(roomId)}/titles`, (rows) => rows.map((r) => ({ uid: r.id, generation: r.data?.generation ?? 0, items: r.data?.items ?? [] })), { onDocs, onError });
    },
    /**
     * 다가오는 약속 구독(11.2, 확정·취소 모두 받는다. 열린 점 2): endAt >= now, endAt 오름차순, limit(기본 50 = 방 상한).
     * now는 붙일 때 고정한다. onDocs([{meetupId, ...문서}], {fromCache}). fromCache 스냅샷도 그대로 넘긴다.
     */
    watchMeetups(roomId, { nowMs, nowTs, limit = 50, onDocs, onError } = {}) {
      const q = { where: [["endAt", ">=", nowTs ?? backend.timestamp(nowMs)]], orderBy: ["endAt", "asc"], limit };
      const tag = { ...q, where: [["endAt", ">=", nowMs ?? toMillis(nowTs)]] }; // key용(Timestamp 객체는 문자열로 쓰지 않는다)
      return watchShared(`${roomPath(roomId)}/meetups`, (rows) => rows.map(withId), { onDocs, onError }, "query", tag, q);
    },
    /** 약속 상세의 도착 메모 구독(약속 상세가 열려 있을 때만, 11.2). onDocs([{uid, ...메모}]). */
    watchNotes(roomId, meetupId, { onDocs, onError } = {}) {
      return watchShared(`${roomPath(roomId)}/meetups/${idSeg(meetupId, "약속")}/notes`, (rows) => rows.map((r) => ({ ...r.data, uid: r.id })), { onDocs, onError });
    },

    // ---- 약속·도착 메모(P0-5). 문서는 meetups/meetupModel.js가 만든 값뿐이다. version 검사는 규칙이 한다.
    /** Timestamp(ms)·서버 시각 값. 모델이 문서를 만들 때 쓴다. */
    ts: (ms) => backend.timestamp(ms),
    serverTime: () => backend.serverTimestamp(),

    /**
     * 약속 만들기. 응답만 잃고 다시 보내면 규칙이 같은 ID 재생성을 거절하므로(MEETUP-1 규칙 4),
     * 거절되면 그 문서를 읽어 내가 만든 같은 약속(createdBy·version 1·같은 시간)이면 성공으로 본다(11.6).
     */
    async createMeetup(roomId, meetupId, doc) {
      const path = `${roomPath(roomId)}/meetups/${idSeg(meetupId, "약속")}`;
      try { await backend.setDoc(path, doc); return { created: true }; } catch (e) {
        if (!isDenied(e)) throw e;
        let s; try { s = await backend.getDoc(path); } catch { throw e; }
        const d = s.exists ? s.data : null;
        if (d && d.createdBy === doc.createdBy && d.version === 1 && toMillis(d.startAt) === toMillis(doc.startAt) && toMillis(d.endAt) === toMillis(doc.endAt)) return { created: false };
        throw e;
      }
    },
    /** 약속 변경·취소의 공통 쓰기. doc.version = 이전 version + 1. 거절되면 최신 문서를 읽어 충돌을 가려낸다(11.5). */
    async updateMeetup(roomId, meetupId, doc) {
      const path = `${roomPath(roomId)}/meetups/${idSeg(meetupId, "약속")}`;
      try { await backend.updateDoc(path, doc); return { updated: true }; } catch (e) {
        if (!isDenied(e)) throw e;
        let s; try { s = await backend.getDoc(path); } catch { throw e; }
        const d = s.exists ? s.data : null;
        if (sameMeetupWrite(d, doc)) return { updated: false }; // 내 쓰기가 이미 반영됨(응답 유실)
        if (d && d.version >= doc.version) throw new MeetupError("MEETUP_CONFLICT", MEETUP_CONFLICT_MESSAGE, { latest: { ...d, meetupId } });
        throw e;
      }
    },
    /** 취소는 같은 쓰기 경로다(status cancelled 문서). */
    cancelMeetup(roomId, meetupId, doc) { return api.updateMeetup(roomId, meetupId, doc); },
    /** 도착 메모 쓰기(덮어쓰기, 멤버당 약속당 1개). */
    async writeNote(roomId, meetupId, uid, doc) {
      await backend.setDoc(`${roomPath(roomId)}/meetups/${idSeg(meetupId, "약속")}/notes/${uidSeg(uid)}`, doc);
    },
    /** 도착 메모 삭제(본인, 또는 방장이 남의 메모). 없는 문서 삭제는 성공이다. */
    async deleteNote(roomId, meetupId, uid) {
      await backend.commitBatch([{ op: "delete", path: `${roomPath(roomId)}/meetups/${idSeg(meetupId, "약속")}/notes/${uidSeg(uid)}` }]);
    },

    /** 앞으로 올(끝나지 않은) 약속 단발 읽기. endAt >= now, endAt 오름차순, 확정·취소 모두(11.3). [{meetupId, ...문서}] */
    async listUpcomingMeetups(roomId, { nowMs, nowTs, limit = 5 } = {}) {
      const rows = await backend.queryDocs(`${roomPath(roomId)}/meetups`, { where: [["endAt", ">=", nowTs ?? backend.timestamp(nowMs)]], orderBy: ["endAt", "asc"], limit });
      return rows.map(withId);
    },
    /** 약속 ID 여러 개를 30개씩 in 쿼리로 읽는다(내가 연결했는데 상위 5개 밖에 있는 약속, 11.3). */
    async getMeetupsByIds(roomId, ids) {
      const uniq = [...new Set((ids ?? []).map((i) => idSeg(i, "약속")))];
      const out = [];
      for (let i = 0; i < uniq.length; i += IN_LIMIT) {
        const rows = await backend.queryDocs(`${roomPath(roomId)}/meetups`, { idIn: uniq.slice(i, i + IN_LIMIT) });
        out.push(...rows.map(withId));
      }
      return out;
    },
    /** 한 약속의 도착 메모 단발 읽기(리스너 아님, 카드의 메모 수용 5.10). 멤버만 읽을 수 있다. [{uid, ...메모}] */
    async listNotes(roomId, meetupId) {
      const rows = await backend.getDocs(`${roomPath(roomId)}/meetups/${idSeg(meetupId, "약속")}/notes`);
      return rows.map((r) => ({ ...r.data, uid: r.id }));
    },
    /** 지난 약속 단발 읽기("지난 약속 보기"). endAt < now, endAt 내림차순. */
    async listPastMeetups(roomId, { nowMs, nowTs, limit = 10 } = {}) {
      const rows = await backend.queryDocs(`${roomPath(roomId)}/meetups`, { where: [["endAt", "<", nowTs ?? backend.timestamp(nowMs)]], orderBy: ["endAt", "desc"], limit });
      return rows.map(withId);
    },

    /** 지금 붙어 있는 SDK 리스너 수(계측: SYNC-2 수용 기준 "배경 전환 시 리스너 0"). */
    activeListeners: () => shared.size,

    /** users/{uid} 실시간 구독. cb(데이터 또는 null). 해제 함수를 돌려준다. */
    watchUser(uid, cb) {
      return backend.onSnapshot(userPath(uid), (s) => cb(s.exists ? s.data : null));
    },
  };
  return api;
}
