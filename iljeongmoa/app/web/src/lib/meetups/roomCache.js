/*
 * ilmoa.v3.roomCache (PRD_v3 7.13, 11.3, 4.15, 9.5). 배경화면 스냅샷에 넣을 "내가 속한 방의 약속" 재료만 기기에 둔다.
 *  { v:1, uid, checkedAt, rooms:[{roomId}], meetups:{[roomId]:[{meetupId,title,placeName,startAt,endAt,status,cancelledAt,version}]}, savedAt }
 * 남의 바쁨·공개 제목·메모·멤버 이름은 넣지 않는다(열린 점 6: 기기 안 타인 정보 최소화). 시각은 ms.
 * 다른 uid면 비우고, 로그아웃이면 지우고, 7일이 지나면 지운다. 방을 나가거나 내보내지면 그 방을 뺀다.
 */
import { createMemoryStorage } from "../share/outbox.js";

export const ROOM_CACHE_KEY = "ilmoa.v3.roomCache";
export const ROOM_CACHE_TTL_MS = 7 * 24 * 3600 * 1000;

const num = (v) => (Number.isFinite(v) ? v : null);

/** 저장할 약속 최소 필드만 남긴다. 모양이 다르면 null. */
export function cacheMeetup(m) {
  if (!m || typeof m.meetupId !== "string" || typeof m.title !== "string") return null;
  const startAt = num(m.startAt), endAt = num(m.endAt);
  if (startAt == null || endAt == null || !(endAt > startAt)) return null;
  if (m.status !== "confirmed" && m.status !== "cancelled") return null;
  return { meetupId: m.meetupId, title: m.title, placeName: typeof m.placeName === "string" ? m.placeName : "", startAt, endAt,
    status: m.status, cancelledAt: num(m.cancelledAt), version: Number.isInteger(m.version) ? m.version : 1 };
}

const fresh = (uid, now) => ({ v: 1, uid, checkedAt: null, rooms: [], meetups: {}, savedAt: now });

export function createRoomCache({ storage = globalThis.localStorage ?? createMemoryStorage(), now = () => Date.now() } = {}) {
  const read = () => {
    try {
      const raw = JSON.parse(storage.getItem(ROOM_CACHE_KEY) ?? "null");
      if (raw && raw.v === 1 && typeof raw.uid === "string" && Array.isArray(raw.rooms) && raw.meetups && typeof raw.meetups === "object") return raw;
    } catch { /* 깨진 값은 없는 것으로 본다 */ }
    return null;
  };
  const write = (state) => { try { storage.setItem(ROOM_CACHE_KEY, JSON.stringify({ ...state, savedAt: now() })); } catch { /* 저장소 오류는 다음 확인 때 다시 채운다 */ } };
  const clear = () => { try { storage.removeItem(ROOM_CACHE_KEY); } catch { /* 무시 */ } };

  /** 7일이 지난 값은 지우고 없는 것으로 돌려준다. */
  function get() {
    const s = read();
    if (!s) return null;
    if (!Number.isFinite(s.savedAt) || now() - s.savedAt >= ROOM_CACHE_TTL_MS) { clear(); return null; }
    return s;
  }
  /** 이 uid의 캐시를 돌려준다. 다른 uid의 것이 남아 있으면 비운다(없으면 새로 만든 빈 값, 저장은 하지 않는다). */
  function mine(uid) {
    const s = get();
    if (s && s.uid === uid) return s;
    if (s) clear();
    return fresh(uid, now());
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  return {
    get, clear,
    uid: () => get()?.uid ?? null,
    checkedAt: () => get()?.checkedAt ?? null,
    roomIds: (uid) => { const s = get(); return s && s.uid === uid ? s.rooms.map((r) => r.roomId) : []; },
    /** 다른 uid의 캐시를 비운다(로그인 사용자가 바뀐 경우). 비웠으면 true. */
    adopt(uid) { const s = get(); if (s && s.uid !== uid) { clear(); return true; } return false; },
    /** 방 목록을 맞춘다. 목록에서 빠진 방의 약속은 지운다. 목록이 비면 캐시를 지운다. 약속이 사라졌으면 true. */
    setRooms(uid, roomIds) {
      const ids = [...new Set(roomIds)];
      const s = mine(uid);
      if (!ids.length) { const had = Object.values(s.meetups).some((l) => l.length); clear(); return had; }
      const meetups = Object.fromEntries(Object.entries(s.meetups).filter(([id]) => ids.includes(id)));
      const dropped = Object.keys(s.meetups).some((id) => !ids.includes(id) && s.meetups[id].length);
      const rooms = ids.map((roomId) => ({ roomId }));
      if (!same(rooms, s.rooms) || !same(meetups, s.meetups) || get()?.uid !== uid) write({ ...s, rooms, meetups });
      return dropped;
    },
    /** 한 방의 약속 목록을 교체한다(7.13). 내용이 같으면 다시 쓰지 않고 false. */
    setMeetups(uid, roomId, list) {
      const s = mine(uid);
      const next = (Array.isArray(list) ? list : []).map(cacheMeetup).filter(Boolean).sort((a, b) => a.startAt - b.startAt || (a.meetupId < b.meetupId ? -1 : 1));
      const rooms = s.rooms.some((r) => r.roomId === roomId) ? s.rooms : [...s.rooms, { roomId }];
      if (get()?.uid === uid && same(s.meetups[roomId] ?? [], next) && rooms === s.rooms) return false;
      write({ ...s, rooms, meetups: { ...s.meetups, [roomId]: next } });
      return true;
    },
    /** 11.3 확인을 마쳤다. */
    markChecked(uid) { write({ ...mine(uid), checkedAt: now() }); },
    /** 나가기·내보내짐·권한 거부: 그 방을 뺀다. 남은 방이 없으면 캐시를 지운다. 뭔가 바뀌었으면 true. */
    removeRoom(roomId) {
      const s = get();
      if (!s || !s.rooms.some((r) => r.roomId === roomId) && !(roomId in s.meetups)) return false;
      const rooms = s.rooms.filter((r) => r.roomId !== roomId);
      const { [roomId]: _gone, ...meetups } = s.meetups;
      if (!rooms.length) clear(); else write({ ...s, rooms, meetups });
      return true;
    },
    /** 스냅샷 재료: 모든 방의 약속을 합친 목록. snapshot.js가 읽는 모양(startAt·endAt은 ISO). */
    snapshotMeetups() {
      const s = get();
      if (!s) return [];
      return Object.values(s.meetups).flat().map((m) => ({ meetupId: m.meetupId, title: m.title, placeName: m.placeName,
        startAt: new Date(m.startAt).toISOString(), endAt: new Date(m.endAt).toISOString(), status: m.status,
        cancelledAt: m.cancelledAt == null ? null : new Date(m.cancelledAt).toISOString(), version: m.version }));
    },
  };
}
