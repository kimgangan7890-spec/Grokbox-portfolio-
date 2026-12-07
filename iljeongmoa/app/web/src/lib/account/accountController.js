/*
 * 계정(S-22): 로그아웃(AUTH-2)과 계정 전환 안내, 로컬 정리. 순수 로직이라 서버·공유 엔진·저장소는 주입받는다.
 *  - server: createServer 결과 또는 모의({ auth }). engine: 공유 엔진. meetupSync: 방 약속 캐시 연결(onSignedOut).
 *  - storage: localStorage 모양({ getItem, setItem, removeItem, key, length }).
 * 로그아웃 순서(AUTH-2): 대기열 확인 → (모든 방 공유 중지) → signOut → 로컬 방 데이터 정리. 정리를 signOut보다 먼저 하면 signOut이 실패할 때 데이터만 잃는다.
 * 계정 삭제 흐름(S-23): loadDeletionPlan → setPlan → canDelete → deleteAccount → finishLocal. 서버 호출은 server.rooms.deleteAccount 한 번.
 */
import { ROOM_CACHE_KEY } from "../meetups/roomCache.js";
import { OUTBOX_KEY } from "../share/outbox.js";
import { META_KEY } from "../share/shareEngine.js";
import { FREE_KEY_PREFIX } from "../rooms/roomsController.js";
import { DELETE_RETRY as DELETE_RETRY_MESSAGE } from "./deletionCopy.js";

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

function emptyDeletion() { return { loaded: false, loading: false, rooms: [], plans: {}, error: null, running: false }; }

/** commit: App의 commit(fn) — 삭제 뒤 "기기의 내 일정도 지우기"에 쓴다. now: 현재 시각(Date). */
export function createAccountController({ server = null, getServer = null, engine, meetupSync = null, storage, commit = null, now = () => new Date() }) {
  const srv = () => (getServer ? getServer() : Promise.resolve(server));
  const subs = new Set();
  // deletion: 계정 삭제 화면 상태(S-23). deleted/askLocal: 서버 삭제를 마쳤고 기기 일정을 지울지 묻는 중(로그인 사용자는 이미 없다).
  let state = { user: null, switchNotice: false, busy: false, error: null, deletion: emptyDeletion(), deleted: false, askLocal: false };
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

  /* ---------- 계정 삭제(S-23, 4.17 계정 삭제 1~5, AUTH-3) ---------- */
  // 클라이언트는 문서를 지우지 않는다(AUTH-3 규칙 1): 서버 deleteAccount 한 번 호출과 로컬 정리만 한다. 이름·이메일은 로그·저장소에 남기지 않는다.
  const myUid = () => state.user?.uid ?? engine.getSnapshot?.().uid ?? null;
  const setDeletion = (patch) => set({ deletion: { ...state.deletion, ...patch } });

  /**
   * 내가 방장인 활성 방과 멤버를 읽는다(roomIndex + 방 문서 + 멤버 목록, 단발 읽기). 혼자인 방은 alone이고 삭제 때 자동으로 닫힌다(계획 불필요).
   * 이미 고른 계획은 아직 유효하면(방이 그대로이고 대상이 멤버) 유지한다.
   */
  async function loadDeletionPlan() {
    const uid = myUid();
    if (!uid) { setDeletion({ ...emptyDeletion(), error: "로그인이 필요해요." }); return []; }
    setDeletion({ loading: true, error: null });
    try {
      const fs = (await srv()).firestore;
      const rooms = [];
      for (const ix of await fs.listRoomIndex(uid)) {
        if (ix.role !== "owner") continue;
        const room = await fs.getRoom(ix.roomId);
        if (!room || room.status !== "active" || room.ownerUid !== uid) continue;
        const others = (await fs.listMembers(ix.roomId)).filter((m) => m.uid !== uid).map((m) => ({ uid: m.uid, displayName: String(m.displayName ?? "") || "이름 없음" }));
        rooms.push({ roomId: ix.roomId, name: room.name ?? ix.name, memberCount: others.length + 1, others, alone: others.length === 0 });
      }
      const plans = {};
      for (const r of rooms) {
        const p = state.deletion.plans[r.roomId];
        if (!r.alone && p && (p.action === "close" || r.others.some((o) => o.uid === p.toUid))) plans[r.roomId] = p;
      }
      setDeletion({ loaded: true, loading: false, rooms, plans });
      return rooms;
    } catch {
      setDeletion({ loading: false, loaded: false, error: "방 정보를 불러오지 못했어요. 연결을 확인하고 다시 시도해 주세요." });
      return [];
    }
  }

  /** 방장 방 하나의 처리 방법을 고른다. plan: { action:"transfer", toUid } | { action:"close" } | null(고른 것 취소). */
  function setPlan(roomId, plan) {
    const r = state.deletion.rooms.find((x) => x.roomId === roomId);
    if (!r || r.alone) return false;
    const plans = { ...state.deletion.plans };
    if (plan == null) delete plans[roomId];
    else if (plan.action === "close") plans[roomId] = { action: "close" };
    else if (plan.action === "transfer" && r.others.some((o) => o.uid === plan.toUid)) plans[roomId] = { action: "transfer", toUid: plan.toUid };
    else return false;
    setDeletion({ plans });
    return true;
  }

  /** 다른 멤버가 있는 방장 방이 모두 정해졌고 온라인일 때만 참(4.17 흐름 수용 기준). */
  function canDelete() {
    const d = state.deletion;
    if (!d.loaded || d.running || state.deleted || !state.user) return false;
    if (!engine.isOnline()) return false;
    return d.rooms.every((r) => r.alone || d.plans[r.roomId]);
  }
  const ownerPlans = () => state.deletion.rooms.filter((r) => !r.alone).map((r) => ({ roomId: r.roomId, ...state.deletion.plans[r.roomId] }));

  const reauth = async (s) => { await s.auth.reauthenticate(); };

  /**
   * 계정 삭제: 재인증 → 서버 deleteAccount(방장 방 계획 포함; REAUTH_REQUIRED면 한 번 다시 묻는다) → 로그아웃 정리(+lastAccount 삭제) → 화면이 기기 일정 삭제를 묻는다.
   * 돌려주는 값: { status: "deleted" | "blocked" | "cancelled" | "reauth" | "plan" | "failed" }. 실패 뒤 다시 부르면 서버가 이어서 처리한다(멱등).
   */
  async function deleteAccount() {
    if (!canDelete()) return { status: "blocked" };
    setDeletion({ running: true, error: null });
    const fail = (status, message) => { setDeletion({ running: false, error: message }); return { status }; };
    try {
      const s = await srv();
      try { await reauth(s); } catch (e) { return e?.code === "CANCELLED" ? fail("cancelled", "본인 확인을 취소했어요. 다시 시도해 주세요.") : fail("reauth", "본인 확인을 하지 못했어요. 다시 시도해 주세요."); }
      let retried = false;
      for (;;) {
        try { await s.rooms.deleteAccount(ownerPlans()); break; } catch (e) {
          if (e?.code === "REAUTH_REQUIRED" && !retried) {
            retried = true;
            try { await reauth(s); } catch { return fail("reauth", "본인 확인을 하지 못했어요. 다시 시도해 주세요."); }
            continue;
          }
          if (e?.code === "OWNER_PLAN_REQUIRED") { await loadDeletionPlan(); return fail("plan", "방장인 방이 바뀌었어요. 방마다 처리 방법을 다시 확인해 주세요."); }
          return fail("failed", e?.code === "NETWORK" ? "연결되면 다시 시도해 주세요." : DELETE_RETRY_MESSAGE);
        }
      }
      // 서버가 Auth 사용자를 지웠다. onChange(null)과 겹쳐도 무해하다(로그아웃 정리는 두 번 돌아도 된다).
      try { await s.auth.signOut(); } catch { /* 이미 로그인 사용자가 없다 */ }
      wipeRoomData();
      remove(LAST_ACCOUNT_KEY);
      set({ user: null, deleted: true, askLocal: true, deletion: emptyDeletion() });
      return { status: "deleted" };
    } catch {
      return fail("failed", DELETE_RETRY_MESSAGE);
    }
  }

  /** 삭제 뒤 "기기의 내 일정도 지울까요?" 답(4.17 계정 삭제 5). 예면 events·todos를 비우고 commit이 스냅샷을 다시 쓴다. 디자인·배경화면 설정은 남긴다. */
  function finishLocal({ clearLocal }) {
    if (clearLocal && typeof commit === "function") commit((s) => ({ ...s, events: [], todos: [] }));
    set({ askLocal: false });
  }

  /**
   * "서버에 있는 내 데이터 보기"(S-23). 방별 공유 상태·범위, 공개한 제목 항목 수, 내가 만든 다가오는 약속 수, 내 도착 메모 수를 단발 읽기로 센다(리스너 없음).
   * 메모는 다가오는 약속 최대 5개의 notes/{나}만 센다(지난 메모는 12시간 TTL로 곧 사라진다, 계획 열린 점 13).
   */
  async function serverDataSummary() {
    const uid = myUid();
    if (!uid) return [];
    const fs = (await srv()).firestore;
    const nowMs = now().getTime();
    const out = [];
    for (const ix of await fs.listRoomIndex(uid)) {
      const [member, titles, upcoming] = await Promise.all([fs.getMember(ix.roomId, uid), fs.getTitles(ix.roomId, uid), fs.listUpcomingMeetups(ix.roomId, { nowMs, limit: 5 })]);
      let myNotes = 0;
      for (const m of upcoming) myNotes += (await fs.listNotes(ix.roomId, m.meetupId)).filter((n) => n.uid === uid).length;
      out.push({
        roomId: ix.roomId, name: ix.name,
        sharing: { state: member?.sharing?.state ?? "off", visibility: member?.sharing?.visibility ?? "busy" },
        titleCount: Array.isArray(titles?.items) ? titles.items.length : 0,
        myUpcomingMeetups: upcoming.filter((m) => m.createdBy === uid).length,
        myNotes,
      });
    }
    return out;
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
    loadDeletionPlan, setPlan, canDelete, deleteAccount, finishLocal, serverDataSummary,
    dismissDeleted() { set({ deleted: false, askLocal: false }); },
    dismissSwitchNotice() { set({ switchNotice: false }); },
  };
  return api;
}
