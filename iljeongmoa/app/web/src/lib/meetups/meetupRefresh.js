/*
 * 방별 약속 확인(PRD_v3 11.3 ③)과 방 상세 리스너 경로(4.15 1단계)가 같은 roomCache·같은 reconcile을 쓰도록 묶는다.
 *  - refresh(): 앱이 앞으로 올 때 호출. 로그인 상태이고 마지막 확인 뒤 10분이 지났을 때만. 단발 쿼리만 쓴다(리스너 없음, 11.2).
 *    방 목록은 roomCache, 없으면 listRoomIndex 단발. 방마다 listUpcomingMeetups(limit 5), 내가 연결했는데 그 밖에 있는 약속은 getMeetupsByIds.
 *    권한 거부가 온 방은 캐시에서 뺀다. 끝나면 roomCache를 교체하고 스냅샷 room-meetups-refreshed를 부른다.
 *  - onRoomMeetups·onRoomsLoaded·onRoomGone·onSignedOut: 방 상세 리스너·방 목록·나가기·로그아웃에서 같은 캐시를 맞춘다.
 *  - 연결 일정 반영(reconcileLinkedEvents)은 저장이 먼저다(commit). 서버 쓰기는 없다(MEETUP-4 연결 해제는 P1).
 * 서버 모듈은 로그인했던 적이 있거나 캐시가 있을 때만 부른다(AUTH-1: hasAccount가 false면 서버를 건드리지 않는다).
 */
import { parseMeetups, reconcileLinkedEvents } from "./meetupModel.js";
import { zonedParts, deviceTimeZone } from "../dayTime.js";

export const REFRESH_INTERVAL_MS = 10 * 60 * 1000;
const AUTH_WAIT_MS = 8000;
const isDenied = (e) => /permission-denied/.test(String(e?.code ?? ""));

/** 로그인 사용자를 한 번 읽는다. 시간 안에 알 수 없으면 undefined(모름). */
function currentUser(server) {
  return new Promise((resolve) => {
    let off = null, done = false;
    const finish = (v) => { if (done) return; done = true; clearTimeout(timer); try { off?.(); } catch { /* 무시 */ } resolve(v); };
    const timer = setTimeout(() => finish(undefined), AUTH_WAIT_MS);
    off = server.auth.onChange((u) => finish(u ?? null));
    if (done) { try { off?.(); } catch { /* 무시 */ } }
  });
}

/** 앱이 앞으로 올 때의 서버 호출 순서(11.3): ① 대기열 ② 공유 갱신(share.onForeground) → ③ 방별 약속 확인. 어느 단계 오류도 다음 단계를 막지 않는다. */
export function foregroundSequence(share, sync) {
  return Promise.resolve().then(() => share.onForeground()).catch(() => {}).then(() => sync.refresh());
}

export function createMeetupSync({
  cache, getServer, getEvents = () => [], commit = null, trigger = () => {}, hasAccount = () => true,
  onNotice = () => {}, now = () => Date.now(), tz = deviceTimeZone,
}) {
  let running = null;
  const fire = () => { try { void Promise.resolve(trigger("room-meetups-refreshed")).catch(() => {}); } catch { /* 스냅샷 실패가 확인을 막지 않는다 */ } };

  /** 받은 약속(방 ID 붙은 목록)을 연결 일정에 반영한다. 바뀐 것이 있을 때만 commit(로컬 저장이 먼저). */
  function applyToEvents(meetups, uid = null) {
    if (!commit || !meetups.length) return;
    const opts = { tz: tz(), now: now(), uid }; // uid: 다른 계정의 연결 일정은 갱신하지 않는다(AUTH-2 규칙 5)
    if (!reconcileLinkedEvents(getEvents(), meetups, opts).changed) return;
    let notices = [];
    commit((s) => {
      const r = reconcileLinkedEvents(s.events, meetups, opts);
      notices = r.notices;
      return r.changed ? { ...s, events: r.events } : s;
    });
    if (notices.length) onNotice(notices);
  }

  async function doRefresh({ force }) {
    const t = now();
    const checked = cache.checkedAt();
    if (!force && checked != null && t - checked >= 0 && t - checked < REFRESH_INTERVAL_MS) return { status: "skipped", reason: "recent" };
    if (!hasAccount()) return { status: "skipped", reason: "no-account" };
    const server = await getServer();
    const user = await currentUser(server);
    if (user === undefined) return { status: "skipped", reason: "auth-unknown" };
    if (!user) { api.onSignedOut(); return { status: "signed-out" }; }
    const uid = user.uid;
    cache.adopt(uid);
    const fs = server.firestore;
    let roomIds = cache.roomIds(uid);
    if (!roomIds.length) roomIds = (await fs.listRoomIndex(uid)).map((r) => r.roomId);
    const today = zonedParts(t, tz()).date;
    const linkedIds = (roomId, listed) => [...new Set(getEvents()
      .filter((e) => e?.meetupLink?.roomId === roomId && e.meetupLink.cancelled !== true && typeof e.date === "string" && e.date >= today)
      .map((e) => e.meetupLink.meetupId))].filter((id) => !listed.has(id));
    const all = [];
    const gone = [];
    let ok = 0, failed = 0;
    for (const roomId of roomIds) {
      try {
        const upcoming = parseMeetups(await fs.listUpcomingMeetups(roomId, { nowMs: t, limit: 5 }));
        const extra = linkedIds(roomId, new Set(upcoming.map((m) => m.meetupId)));
        const more = extra.length ? parseMeetups(await fs.getMeetupsByIds(roomId, extra)) : [];
        const list = [...upcoming, ...more];
        all.push(...list.map((m) => ({ ...m, roomId })));
        cache.setMeetups(uid, roomId, list);
        ok += 1;
      } catch (e) {
        if (isDenied(e)) gone.push(roomId); else failed += 1; // 권한 거부는 "멤버 아님": 목록과 캐시에서 뺀다
      }
    }
    for (const roomId of gone) cache.removeRoom(roomId);
    if (gone.length && roomIds.every((id) => gone.includes(id))) cache.clear();
    applyToEvents(all, uid);
    // 전부 실패(오프라인 등)했거나 모든 방에서 빠졌으면 확인한 것으로 치지 않는다: 다음에 앞으로 올 때 다시 한다.
    if (!(ok === 0 && failed > 0) && (!roomIds.length || roomIds.length > gone.length)) cache.markChecked(uid);
    fire();
    return { status: "done", rooms: roomIds.length, ok, failed, gone };
  }

  const api = {
    /** 11.3 ③. 이미 실행 중이면 같은 Promise. force면 10분 규칙을 건너뛴다. 오류는 던지지 않는다. */
    refresh({ force = false } = {}) {
      if (running) return running;
      running = doRefresh({ force }).catch(() => ({ status: "failed" })).finally(() => { running = null; });
      return running;
    },
    /** 방 상세 리스너가 받은 그 방의 약속 목록(parseMeetups 결과). 같은 내용이면 캐시·스냅샷을 다시 쓰지 않는다. */
    onRoomMeetups(roomId, list, { uid } = {}) {
      if (!uid) return;
      cache.adopt(uid);
      const changed = cache.setMeetups(uid, roomId, list);
      applyToEvents((list ?? []).map((m) => ({ ...m, roomId })), uid);
      if (changed) fire();
    },
    /** 방 목록을 새로 받았다. 목록에서 빠진 방의 약속은 캐시와 스냅샷에서 뺀다. */
    onRoomsLoaded(rooms, { uid } = {}) {
      if (!uid) return;
      cache.adopt(uid);
      if (cache.get() == null && !rooms.length) return;
      if (cache.setRooms(uid, rooms.map((r) => r.roomId))) fire();
    },
    /** 나가기·내보내짐·권한 거부. */
    onRoomGone(roomId) { if (cache.removeRoom(roomId)) fire(); },
    /** 로그아웃: 캐시를 지우고 방 약속을 스냅샷에서 뺀다(열린 점 12). 로컬 일정은 남긴다(DQ-19). */
    onSignedOut() { const had = cache.get() != null; cache.clear(); if (had) fire(); },
  };
  return api;
}
