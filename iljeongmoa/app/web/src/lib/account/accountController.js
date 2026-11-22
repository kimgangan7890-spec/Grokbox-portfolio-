/*
 * 계정(S-22): 로그아웃(AUTH-2)과 계정 전환 안내, 로컬 정리. 순수 로직이라 서버·공유 엔진·저장소는 주입받는다.
 *  - server: createServer 결과 또는 모의({ auth }). engine: 공유 엔진. meetupSync: 방 약속 캐시 연결(onSignedOut).
 *  - storage: localStorage 모양({ getItem, setItem, removeItem, key, length }).
 * 로그아웃 순서(AUTH-2): 대기열 확인 → (모든 방 공유 중지) → signOut → 로컬 방 데이터 정리. 정리를 signOut보다 먼저 하면 signOut이 실패할 때 데이터만 잃는다.
 * 계정 삭제 흐름(S-23)은 5단계에서 이 파일에 더한다.
 */
import { ROOM_CACHE_KEY } from "../meetups/roomCache.js";
import { OUTBOX_KEY } from "../share/outbox.js";
import { META_KEY } from "../share/shareEngine.js";
import { FREE_KEY_PREFIX } from "../rooms/roomsController.js";

export const LAST_ACCOUNT_KEY = "ilmoa.v3.lastAccount"; // 마지막으로 로그인한 uid 하나만 둔다(이름·이메일 없음, 4.17 계정 전환 1)

/**
 * AUTH-2 규칙 2: 로그아웃 때 지우는 기기 데이터. 방 캐시·대기열·공유 기록·방별 필터(멤버 uid 포함).
 * TODO(P0-6): AI 남은 횟수 캐시가 생기면 키를 여기에 더한다.
 */
export const WIPE_KEYS = Object.freeze([ROOM_CACHE_KEY, OUTBOX_KEY, META_KEY]);
export const WIPE_PREFIXES = Object.freeze([FREE_KEY_PREFIX]);
/**
 * 로그아웃해도 남기는 것: ilmoa.v3(일정·할 일·디자인), 배경화면 설정, ilmoa.mode/ring/view, ilmoa.shareRulesSeen(안내 표시), ilmoa.v3.lastAccount(uid만).
 * TODO(DQ-19): 로그아웃 때 남길 로컬 데이터는 PRD [제안] 기본값(위 목록)을 쓴다. 정해지면 이 목록만 바꾼다.
 */

function storageKeys(storage) {
  try {
    if (typeof storage.key === "function" && Number.isFinite(storage.length)) return Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((k) => typeof k === "string");
    if (typeof storage.keys === "function") return [...storage.keys()];
  } catch { /* 저장소 접근 실패는 알려진 키만 지운다 */ }
  return [];
}

export function createAccountController({ server = null, getServer = null, engine, meetupSync = null, storage }) {
  const srv = () => (getServer ? getServer() : Promise.resolve(server));
  const subs = new Set();
  let state = { user: null, switchNotice: false, busy: false, error: null };
  let offAuth = null;
  const set = (patch) => { state = { ...state, ...patch }; subs.forEach((f) => f()); };
  const remove = (k) => { try { storage.removeItem(k); } catch { /* 무시 */ } };
  const read = (k) => { try { return storage.getItem(k); } catch { return null; } };

  /** 대기열과 보내지 못한 기록 수(로그아웃 경고에 쓴다). */
  function pendingCount() {
    const s = engine.getSnapshot();
    return s.queue.length + s.failed.length;
  }

  /** AUTH-2 규칙 2. 두 번 불려도 무해하다(onSignedOut 콜백과 겹칠 수 있다). */
  function wipeRoomData({ resetEngine = true } = {}) {
    try { meetupSync?.onSignedOut(); } catch { /* 방 약속 캐시 정리 실패가 나머지 정리를 막지 않는다 */ }
    if (resetEngine) { try { engine.resetLocal(); } catch { /* 무시 */ } }
    for (const k of WIPE_KEYS) remove(k);
    for (const k of storageKeys(storage)) if (WIPE_PREFIXES.some((p) => k.startsWith(p))) remove(k);
  }

  /**
   * 로그인 알림(auth 변화에서 부른다). 이전 uid와 다르면 계정 전환 안내를 켜고, 이전 계정의 공유 기록·방 데이터를 비운다(4.17 계정 전환 1·2, AUTH-2 규칙 4).
   * 새 계정의 공유는 off에서 시작한다: 자동으로 sharePublish를 만들지 않는다.
   */
  function noteLogin(user) {
    if (!user?.uid) return { switched: false };
    const last = read(LAST_ACCOUNT_KEY);
    const switched = typeof last === "string" && last !== "" && last !== user.uid;
    if (switched) { try { engine.setUser(user); } catch { /* 무시 */ } wipeRoomData({ resetEngine: false }); }
    try { storage.setItem(LAST_ACCOUNT_KEY, user.uid); } catch { /* 저장 실패는 안내만 못 한다 */ }
    set({ user: { uid: user.uid }, ...(switched ? { switchNotice: true } : {}) });
    return { switched };
  }

  /**
   * 로그아웃. mode: "send"(대기열을 먼저 보낸다) | "discard"(버린다). stopAll: 모든 방 공유 중지를 먼저(온라인일 때만, 4.17 계정 전환 2).
   * 돌려주는 값: { status: "done" } | { status: "unsent", count }(보내지 못한 작업이 남아 로그아웃하지 않음) | { status: "offline" } | { status: "failed" }.
   */
  async function logout({ mode = "send", stopAll = false } = {}) {
    set({ busy: true, error: null });
    try {
      if (stopAll) {
        if (!engine.isOnline()) { set({ busy: false }); return { status: "offline" }; }
        await engine.stopAll();
      }
      if (mode === "discard") engine.discardPending();
      else {
        await engine.flush({ all: true });
        const count = pendingCount();
        if (count > 0) { set({ busy: false }); return { status: "unsent", count }; } // 조용히 잃지 않게 다시 묻는다
      }
      await (await srv()).auth.signOut();
      wipeRoomData();
      set({ busy: false, user: null });
      return { status: "done" };
    } catch {
      set({ busy: false, error: "로그아웃하지 못했어요. 잠시 후 다시 시도해 주세요." });
      return { status: "failed" };
    }
  }

  let started = false;
  const api = {
    getState: () => state,
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    /** 로그인 상태 구독을 시작한다(한 번만). 서버 모듈은 이때 처음 부른다: 로그인했던 적이 없으면 App이 부르지 않는다(AUTH-1). */
    async start() {
      if (started) return;
      started = true;
      try { const s = await srv(); offAuth = s.auth.onChange((user) => { if (user) noteLogin(user); else set({ user: null }); }); } catch { started = false; }
    },
    stop() { offAuth?.(); offAuth = null; started = false; subs.clear(); },
    pendingCount, logout, wipeRoomData, noteLogin,
    dismissSwitchNotice() { set({ switchNotice: false }); },
  };
  return api;
}
