/*
 * 방 화면(S-10~S-21)의 상태와 동작. 화면(RoomsTab.jsx)은 이 컨트롤러의 상태를 그리고 동작을 부르기만 한다.
 * 서버는 주입받는다(createServer 결과 또는 모의). 로그인 전에는 서버를 부르지 않는다(AUTH-1).
 *
 * state.phase: "loading" | "signedOut" | "needName" | "ready"
 * state.screen: "list"(S-10) | "create"(S-11) | "detail"(S-12) | "invite"(S-18) | "join"(S-19) | "settings"(S-20·S-21)
 * 방 목록은 한 번 읽는다(리스너 없음, 4.4). 방 상세는 한 번 읽은 뒤 freeBusy·members 리스너(SYNC-2, 11.2)를 붙인다. 화면이 보일 때만, 떠나거나 배경이면 해제.
 */
import { describeRoomError, RoomError } from "../server/rooms.js";
import { UserDocError } from "../server/firestore.js";
import { newRequestId } from "../functionsClient.js";
import { createShareEngine } from "../share/shareEngine.js";
import { listShareableEvents, withTitleShare } from "../share/preview.js";
import { titleShared, projectShare } from "../share/projection.js";
import { computeFreeTime, normalizeFilters, periodRange, basisText, DEFAULT_STALE_DAYS, QUICK_WINDOWS } from "../free/freeTime.js";
import { buildFreeGrid, buildFreeList, buildUnknownList, pickedRange } from "../free/freeView.js";

const NAME_MESSAGE = "이름은 줄바꿈 없이 1~20자로 입력해 주세요.";
export const FREE_KEY_PREFIX = "ilmoa.v3.roomFilter."; // FREE-3 (PRD 이름 ilmoa.v3.roomFilter.<roomId>): 필터 값은 방별로 로컬 저장(서버 저장 안 함)
const MIN_LENGTH_STEPS = Object.freeze([15, 30, 60, 90, 120, 180, 240, 360, 480]);
const HALF_HOUR_MS = 1800000;

/** 저장소 접근 실패(사생활 모드 등)는 메모리 값으로 버틴다. */
function defaultFreeStorage() {
  try { const ls = globalThis.localStorage; if (ls && typeof ls.getItem === "function") return ls; } catch { /* 접근 불가 */ }
  const mem = new Map();
  return { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => { mem.set(k, String(v)); } };
}

/** 저장된 대상 uid 중 지금 대상이 될 수 있는(방 멤버이고 공유 중인) 것만 남긴다. 남은 게 없거나 공유 중 전원이면 기본값(null). */
export function restorableTargets(uids, members) {
  if (!Array.isArray(uids)) return null;
  const sharing = members.filter((m) => m.sharing?.state === "on").map((m) => m.uid);
  const next = sharing.filter((u) => uids.includes(u));
  return next.length === 0 || next.length === sharing.length ? null : next;
}

/** 빈 시간 보기 상태(방 하나). saved가 있으면 저장된 필터를 이어받는다. docs는 컨트롤러가 받는 freeBusy 문서 배열(구독은 4/4). */
function freshFree(roomId = null, saved = null, screenReader = false) {
  const kinds = ["thisWeek", "nextWeek", "custom"];
  const p = saved?.period;
  return {
    roomId, docs: [], docsAtMs: null, connected: true,
    period: { kind: kinds.includes(p?.kind) ? p.kind : "thisWeek", fromDate: typeof p?.fromDate === "string" ? p.fromDate : "", toDate: typeof p?.toDate === "string" ? p.toDate : "" },
    filters: normalizeFilters(saved?.filters),
    targetUids: Array.isArray(saved?.targetUids) ? saved.targetUids.filter((u) => typeof u === "string") : null, // 방 정보를 받으면 loadDetail이 대상이 될 수 없는 uid를 버린다
    excludeStale: saved?.excludeStale === true,
    view: saved?.view === "grid" || saved?.view === "list" ? saved.view : (screenReader ? "list" : "grid"), // FREE-4 [제안]: 화면 읽기 중이면 목록 먼저
    targetsOpen: false, picked: null,
  };
}

/**
 * share: 공유 엔진(앱 전체가 하나를 같이 쓴다). 없으면 이 서버로 새로 만든다(테스트).
 * getEvents: 내 로컬 일정 목록. applyTitleShare(eventId, roomId, value): 일정의 방별 제목 공개 덮어쓰기를 로컬 저장소에 반영(true·false·null).
 * state.screen에 "sharePreview"(S-13)가 추가된다. state.sharePreview = { roomId, mode: "start"|"widen"|"toggle", visibility, preview, titleAck, toggle? }.
 */
/** 앱 화면이 보이는지(배경·화면 꺼짐이면 hidden). 테스트는 같은 모양의 가짜를 넣는다. */
export function documentVisibility(doc = globalThis.document) {
  return {
    visible: () => !doc || doc.visibilityState !== "hidden",
    subscribe(cb) {
      if (!doc?.addEventListener) return () => {};
      doc.addEventListener("visibilitychange", cb);
      return () => doc.removeEventListener("visibilitychange", cb);
    },
  };
}

export function createRoomsController({ server, initialJoinCode = "", share = null, getEvents = () => [], applyTitleShare = null, freeStorage = null, screenReader = false, visibility = null }) {
  const vis = visibility ?? documentVisibility();
  const engine = share ?? createShareEngine({ server, getEvents });
  const fstore = freeStorage ?? defaultFreeStorage();
  const loadFreeSaved = (roomId) => { try { return JSON.parse(fstore.getItem(FREE_KEY_PREFIX + roomId) ?? "null"); } catch { return null; } };
  let state = {
    free: freshFree(null, null, screenReader),   // 공통 빈 시간 보기(S-12 가운데 구역, 4.9)
    share: engine.getSnapshot(), sharePreview: null, shareNote: null,
    phase: "loading", user: null, rooms: [], listError: null, screen: "list", busy: false, error: null,
    detail: null,            // { roomId, room, members, me }
    invites: [],             // 방장의 활성 초대. 서버 목록(listInvites)이 기준이고, 이 화면에서 방금 만든 것만 원문 코드(code·codeDisplay)가 붙어 있다(서버는 코드를 다시 주지 않는다)
    join: { code: initialJoinCode, preview: null },
    confirm: null,           // { kind: "leave"|"kick"|"transfer"|"close", uid?, name? }
  };
  const subs = new Set();
  let createReq = null;      // 같은 입력의 재시도는 같은 requestId(SYNC-3)
  let joinReq = null;
  let started = false;
  let offAuth = null;
  let loadSeq = 0;           // 사용자가 바뀐 뒤 늦게 도착한 응답을 버린다
  let offShare = null;
  let offVis = null;

  const set = (patch) => { state = { ...state, ...patch }; syncListeners(); subs.forEach((f) => f()); };

  // ---- 방 상세 리스너(SYNC-2, 11.2). 방 상세가 열려 있고 앱 화면이 보일 때만 freeBusy·members를 구독한다.
  // 목록·로그아웃·배경·화면 꺼짐이면 해제한다. 같은 방은 한 벌(어댑터가 참조 계수). 상태가 바뀔 때마다 "붙어야 하는 방"을 다시 계산한다.
  let watchedRoom = null;
  let blockedRoom = null;
  let offWatch = [];
  const wantedRoom = () => (state.phase === "ready" && state.detail && state.screen !== "list" && state.detail.roomId !== blockedRoom && vis.visible() ? state.detail.roomId : null);
  let watchSeq = 0;
  function detachWatch() { const offs = offWatch; offWatch = []; watchedRoom = null; watchSeq++; offs.forEach((f) => f()); }
  function syncListeners() {
    const want = wantedRoom();
    if (want === watchedRoom) return;
    detachWatch();
    if (want) attachWatch(want);
  }
  function attachWatch(roomId) {
    watchedRoom = roomId;
    const token = ++watchSeq; // 해제된 구독의 늦은 콜백(같은 방을 다시 열었어도)은 이 구독 것이 아니므로 버린다
    const live = () => watchSeq === token && watchedRoom === roomId && state.detail?.roomId === roomId;
    const onError = (e, { denied } = {}) => {
      if (!live()) return;
      blockedRoom = roomId; // 오류 직후 바로 다시 붙는 반복을 막는다. 앞으로 올 때·방을 다시 열 때 풀린다.
      detachWatch(); // 오류 난 쪽은 어댑터가 이미 치웠고, 남은 쪽도 함께 해제
      if (denied) { // "멤버 아님"으로 해석: 방 정보를 지우고 목록으로 돌아간다(11.2)
        set({ detail: null, screen: "list", confirm: null, sharePreview: null, shareNote: null, invites: [], free: freshFree(null, null, screenReader), error: { code: "PERMISSION_DENIED", message: "이 방에 더 이상 접근할 수 없어요." } });
        void loadRooms();
      } else setFree({ connected: false }); // 끊김: 마지막 값은 그대로 보이고 안내만 붙는다(4.9). 앞으로 올 때 다시 붙는다.
    };
    const fs = server.firestore;
    offWatch = [
      fs.watchFreeBusy(roomId, { onDocs: (docs) => { if (live()) api.setFreeBusyDocs(docs); }, onError }),
      fs.watchRoom(roomId, { onDocs: (room) => { // 이름 변경·닫힘이 상세 화면에 바로 반영된다. 문서가 없으면(null) 무시: 멤버십 상실은 권한 거부 오류로 온다
        if (!live() || !room) return;
        const d = state.detail;
        const merged = { ...d.room, ...room };
        if (JSON.stringify(merged) !== JSON.stringify(d.room)) set({ detail: { ...d, room: merged } });
      }, onError }),
      fs.watchMembers(roomId, { onDocs: (members) => {
        if (!live() || !members.length) return;
        const d = state.detail;
        const me = members.find((m) => m.uid === uid()) ?? null;
        if (!me) return; // 내가 없는 목록은 낡은 값이다(내보내졌으면 곧 권한 거부 오류가 온다)
        engine.reconcile(roomId, me.sharing);
        if (JSON.stringify(members) !== JSON.stringify(d.members)) set({ detail: { ...d, members, me } });
      }, onError }),
    ];
  }
  const shareError = (code) => ({ code, message: engine.describe(code) });
  const errMsg = (e, fn) => (e instanceof RoomError ? e.message : describeRoomError(e, { fn }).message);
  const fail = (e, fn) => { set({ busy: false, error: { code: e instanceof RoomError ? e.code : describeRoomError(e, { fn }).code, message: errMsg(e, fn) } }); };
  const uid = () => state.user?.uid;

  async function run(fn, work) {
    set({ busy: true, error: null });
    try { const r = await work(); set({ busy: false }); return r; } catch (e) { fail(e, fn); return undefined; }
  }

  async function startSession(user) {
    const seq = ++loadSeq;
    engine.setUser(user);
    set({ user, phase: "loading", error: null });
    try { await server.start(); } catch { /* App Check가 꺼져 있거나 실패해도 화면은 연다. 호출이 거절되면 안내가 나온다. */ }
    let profile;
    try { profile = await server.firestore.getUser(user.uid); } catch (e) { if (seq === loadSeq) set({ phase: "ready", listError: "목록을 새로 받지 못했어요" }); return; }
    if (seq !== loadSeq) return;
    if (!profile) { set({ phase: "needName" }); return; }
    set({ phase: "ready" });
    void engine.flush({ all: true }).catch(() => {}); // 대기열 비우기(11.3 순서 ①). 실패는 대기열에 남는다
    await loadRooms();
    if (seq === loadSeq && state.join.code) { set({ screen: "join" }); await api.preview(); }
  }

  async function loadRooms() {
    const seq = loadSeq;
    try {
      const rooms = await server.firestore.listRoomIndex(uid());
      if (seq === loadSeq) set({ rooms, listError: null });
    } catch { if (seq === loadSeq) set({ listError: "목록을 새로 받지 못했어요" }); } // 마지막 목록은 그대로 둔다(5.9)
  }

  async function loadDetail(roomId) {
    const [room, members] = await Promise.all([server.firestore.getRoom(roomId), server.firestore.listMembers(roomId)]);
    if (!room) throw new RoomError("PERMISSION_DENIED", "이 방을 볼 수 없어요.");
    const me = members.find((m) => m.uid === uid()) ?? null;
    if (me) engine.reconcile(roomId, me.sharing); // 다른 기기에서 바뀐 공유 상태를 로컬 기록에 맞춘다
    set({ detail: { roomId, room, members, me } });
    if (state.free.roomId === roomId) setFree({ targetUids: restorableTargets(state.free.targetUids, members) });
  }

  /** 지금 이 방에서 내가 쓰는 공개 범위: 로컬 기록 > 서버 멤버 문서 > 방 기본값. */
  const myVisibility = () => {
    const d = state.detail;
    return state.share.rooms[d.roomId]?.visibility ?? d.me?.sharing?.visibility ?? d.room.defaultVisibility ?? "busy";
  };
  const otherCount = () => Math.max(0, (state.detail?.members.length ?? 1) - 1);
  const reloadDetail = () => (state.detail ? loadDetail(state.detail.roomId).catch(() => {}) : undefined);
  /** 엔진 결과 → 화면 상태. 대기열에 들어갔으면 안내 문구, 실패면 원인별 문구. */
  function reflect(r, { okNote = null } = {}) {
    if (r.status === "done") set({ shareNote: okNote, error: null });
    else if (r.status === "queued") set({ shareNote: engine.describe("NETWORK"), error: null });
    else if (r.status === "noop") set({ shareNote: null });
    else set({ shareNote: null, error: shareError(r.code ?? "UNKNOWN") });
  }

  /** 빈 시간 상태 갱신. persist면 방별 필터를 로컬에 저장한다(FREE-3, 서버에는 쓰지 않는다). */
  function setFree(patch, persist = false) {
    const free = { ...state.free, ...patch };
    set({ free });
    if (persist && free.roomId) {
      const { period, filters, excludeStale, view, targetUids } = free;
      try { fstore.setItem(FREE_KEY_PREFIX + free.roomId, JSON.stringify({ period, filters, excludeStale, view, targetUids })); } catch { /* 저장 실패는 이번 실행 값으로 버틴다 */ }
    }
  }
  let freeMemo = null;
  function buildFree(d, events) {
    const f = state.free;
    const nowD = engine.nowDate();
    const nowMs = nowD.getTime();
    // 지난 시간은 후보에서 빼되, 칸이 30분 눈금에 맞도록 지금을 다음 30분 경계로 올린다(조금 보수적으로 지나간 쪽을 더 뺀다).
    const aligned = new Date(Math.ceil(nowMs / HALF_HOUR_MS) * HALF_HOUR_MS);
    const range = periodRange({ kind: f.period.kind, fromDate: f.period.fromDate, toDate: f.period.toDate, now: nowD });
    const mine = d.members.find((x) => x.uid === uid());
    let me = null;
    if (mine?.sharing?.state === "on") { // 나의 바쁨은 서버 문서가 아니라 로컬 최신 계산(FREE-1 규칙 5)
      const p = projectShare({ events, roomId: d.roomId, visibility: myVisibility(), now: nowD });
      me = { uid: mine.uid, blocks: p.blocks, coverageFrom: p.coverageFrom, coverageTo: p.coverageTo };
    }
    const docs = new Map(f.docs.map((x) => [x.uid, x]));
    const members = d.members.map((x) => ({ uid: x.uid, displayName: x.displayName, sharing: x.sharing, freeBusy: docs.get(x.uid) ?? null }));
    const result = computeFreeTime({ members, me, range, filters: f.filters, targetUids: f.targetUids, excludeStale: f.excludeStale, staleDays: DEFAULT_STALE_DAYS, nowMs, now: aligned, withCells: true });
    return {
      result, range, clamped: range.clamped, basis: basisText(result.summary),
      othersSharing: d.members.filter((x) => x.uid !== uid() && x.sharing?.state === "on").length,
      empty: result.ok && result.summary.targetCount > 0 && result.slots.length === 0,
      lastUpdateMin: f.docsAtMs == null ? null : Math.max(0, Math.floor((nowMs - f.docsAtMs) / 60000)),
      grid: buildFreeGrid(result), list: buildFreeList(result), unknown: buildUnknownList(result),
    };
  }

  const api = {
    getState: () => state,
    subscribe(f) { subs.add(f); return () => subs.delete(f); },

    /** 로그인 상태를 구독한다. 한 번만 시작된다. */
    start() {
      if (started) return () => api.stop();
      started = true;
      offShare = engine.subscribe(() => set({ share: engine.getSnapshot() }));
      offVis = vis.subscribe(() => { if (vis.visible()) blockedRoom = null; syncListeners(); });
      offAuth = server.auth.onChange((user) => {
        if (!user) { loadSeq++; engine.setUser(null); set({ user: null, phase: "signedOut", rooms: [], detail: null, invites: [], screen: "list", confirm: null, error: null, sharePreview: null, shareNote: null, free: freshFree(null, null, screenReader) }); return; }
        void startSession(user);
      });
      return () => api.stop();
    },
    stop() { detachWatch(); offAuth?.(); offAuth = null; offShare?.(); offShare = null; offVis?.(); offVis = null; started = false; subs.clear(); },

    async signIn() {
      set({ busy: true, error: null });
      try { await server.auth.signInWithGoogle(); set({ busy: false }); } catch (e) {
        set({ busy: false, error: { code: e?.code ?? "UNKNOWN", message: e?.message || "로그인하지 못했어요." } });
      }
    },
    async submitName(name) {
      set({ busy: true, error: null });
      try {
        await server.firestore.ensureUser(uid(), name);
        set({ busy: false });
        await startSession(state.user);
      } catch (e) {
        set({ busy: false, error: { code: e instanceof UserDocError ? e.code : "UNKNOWN", message: e instanceof UserDocError ? NAME_MESSAGE : "문제가 생겼어요. 잠시 후 다시 시도해 주세요." } });
      }
    },

    refresh: loadRooms,
    /** "invite"로 가면 서버의 활성 초대 목록을 다시 받는다(화면을 나갔다 와도 철회할 수 있게). 그 Promise를 돌려준다. */
    go(screen) {
      set({ screen, error: null, confirm: null });
      return screen === "invite" ? api.loadInvites() : undefined;
    },
    back() {
      // 공유 미리보기에서 뒤로 가면 서버 쓰기 없이 방 상세로 돌아온다(4.5 수용 기준).
      if (state.screen === "invite" || state.screen === "settings" || state.screen === "sharePreview") set({ screen: "detail", error: null, confirm: null, sharePreview: null });
      else set({ screen: "list", error: null, confirm: null, detail: null, sharePreview: null, shareNote: null, free: freshFree(null, null, screenReader), join: { code: "", preview: null } });
    },

    async openRoom(roomId) {
      blockedRoom = null;
      set({ screen: "detail", detail: null, error: null, confirm: null, sharePreview: null, shareNote: null, invites: state.detail?.roomId === roomId ? state.invites : [], free: freshFree(roomId, loadFreeSaved(roomId), screenReader) });
      await run("openRoom", () => loadDetail(roomId));
    },

    // ---- S-11 방 만들기
    async createRoom({ name, defaultVisibility = "busy" }) {
      const key = `${name}|${defaultVisibility}`;
      if (!createReq || createReq.key !== key) createReq = { key, id: newRequestId() };
      const requestId = createReq.id;
      const r = await run("createRoom", () => server.rooms.createRoom({ name, defaultVisibility, requestId }));
      if (!r) return undefined;
      createReq = null;
      await loadRooms();
      await api.openRoom(r.roomId);
      return r;
    },

    // ---- S-18 초대
    async loadInvites() {
      const roomId = state.detail?.roomId;
      if (!roomId) return undefined;
      const r = await run("listInvites", () => server.rooms.listInvites(roomId));
      if (!r || state.detail?.roomId !== roomId) return r;
      // 서버 목록 + 이 화면에서 만든 것(코드가 있다). 같은 ID면 로컬 것(코드·철회 표시)을 우선한다. 목록을 받는 동안 만든 것도 남긴다.
      const local = new Map(state.invites.map((i) => [i.inviteId, i]));
      const fromServer = r.invites.map((i) => ({ ...i, ...(local.get(i.inviteId) ?? {}) }));
      const seen = new Set(r.invites.map((i) => i.inviteId));
      set({ invites: [...state.invites.filter((i) => !seen.has(i.inviteId)), ...fromServer] });
      return r;
    },
    async makeInvite(ttlDays = 7) {
      const roomId = state.detail?.roomId;
      const r = await run("createInvite", () => server.rooms.createInvite({ roomId, ttlDays }));
      if (r) set({ invites: [{ inviteId: r.inviteId, code: r.code, codeDisplay: r.codeDisplay, expiresAt: r.expiresAt, ttlDays: r.ttlDays ?? ttlDays, revoked: false }, ...state.invites] });
      return r;
    },
    async revokeInvite(inviteId) {
      const r = await run("revokeInvite", () => server.rooms.revokeInvite(state.detail.roomId, inviteId));
      if (r) set({ invites: state.invites.map((i) => (i.inviteId === inviteId ? { ...i, revoked: true } : i)) });
      return r;
    },

    // ---- S-19 참여 확인
    setJoinCode(code) { set({ join: { code, preview: null }, error: null }); },
    async preview() {
      if (!state.join.code.trim()) { set({ error: { code: "INVALID_ARGUMENT", message: "초대 코드를 입력해 주세요." } }); return; }
      const code = state.join.code;
      const p = await run("previewInvite", () => server.rooms.previewInvite(code));
      if (!p) return;
      set({ join: { code, preview: p } });
      // 4.3: 이미 멤버면 바로 방 상세로. joinRoom은 멱등이라(쓰지 않고 roomId만 돌려줌) 이미 멤버일 때의 방 ID를 얻는 데 쓴다.
      if (p.alreadyMember) await api.join();
    },
    async join() {
      const { code, preview } = state.join;
      if (!preview) return undefined;
      if (!joinReq || joinReq.code !== code) joinReq = { code, id: newRequestId() };
      const requestId = joinReq.id;
      const r = await run("joinRoom", () => server.rooms.joinRoom({ code, requestId }));
      if (!r) return undefined;
      joinReq = null;
      set({ join: { code: "", preview: null } });
      await loadRooms();
      await api.openRoom(r.roomId);
      return r;
    },
    cancelJoin() { joinReq = null; set({ join: { code: "", preview: null }, screen: "list", error: null }); },

    // ---- 공유(PRD 4.5~4.8). 쓰기는 engine(투영 함수 결과 + 한 배치)이 한다. 화면은 이 동작만 부른다.
    badge: (roomId) => engine.badge(roomId),
    /** 이 방에서 내가 쓰는 공개 범위(로컬 기록 > 서버 멤버 문서 > 방 기본값). */
    myVisibility: () => (state.detail ? myVisibility() : "busy"),
    /** 일정별 제목 공개 토글 대상(이 방에서 바쁨 블록을 만드는 일정). */
    shareEvents: () => (state.detail ? listShareableEvents({ events: getEvents(), roomId: state.detail.roomId, visibility: myVisibility(), now: engine.nowDate() }) : []),
    dismissNotice(id) { engine.dismissNotice(id); },
    async retryFailed(id) { reflect(await engine.retryFailed(id)); await reloadDetail(); },

    /** 4.5 1~2단계: "공유 시작" → 미리보기 화면. 서버 쓰기 없음. */
    openSharePreview() {
      const d = state.detail;
      if (!d || d.room.status === "closed") return;
      const visibility = d.me?.sharing?.visibility ?? d.room.defaultVisibility ?? "busy"; // 방 기본값이 미리 선택돼 있다
      const preview = engine.preview({ roomId: d.roomId, visibility, otherMemberCount: otherCount() });
      set({ screen: "sharePreview", error: null, shareNote: null, sharePreview: { roomId: d.roomId, mode: "start", visibility, preview, titleAck: false } });
    },
    /** 미리보기 안에서 공개 범위를 바꾼다(다시 계산해서 보여 준다). */
    setPreviewVisibility(visibility) {
      const sp = state.sharePreview;
      if (!sp || sp.mode === "toggle" || (visibility !== "busy" && visibility !== "title")) return;
      const preview = engine.preview({ roomId: sp.roomId, visibility, otherMemberCount: otherCount() });
      set({ sharePreview: { ...sp, visibility, preview, titleAck: false } });
    },
    /** "이대로 공유"(시작·범위 확대·일정 토글 켬 공통). 방 기본값이 바쁨만인데 제목 공개를 골랐으면 확인 문구를 한 번 더 보인다. */
    async confirmShare() {
      const sp = state.sharePreview;
      if (!sp || state.busy) return undefined;
      if (sp.mode === "start" && sp.visibility === "title" && state.detail?.room.defaultVisibility === "busy" && !sp.titleAck) {
        set({ sharePreview: { ...sp, titleAck: true } });
        return { status: "needAck" };
      }
      set({ busy: true, error: null });
      let r;
      try {
        if (sp.mode === "start") r = await engine.start({ roomId: sp.roomId, token: sp.preview.token });
        else if (sp.mode === "widen") r = await engine.setVisibility({ roomId: sp.roomId, visibility: sp.visibility, token: sp.preview.token });
        else {
          applyTitleShare?.(sp.toggle.eventId, sp.roomId, sp.toggle.value); // 로컬 일정이 먼저 바뀐다(SYNC-1)
          r = await engine.titleChanged(sp.roomId, { narrow: false });
        }
      } catch { r = { status: "failed", code: "UNKNOWN" }; }
      set({ busy: false, screen: "detail", sharePreview: null });
      reflect(r, { okNote: sp.mode === "start" ? "공유 중 · 방금 올림" : null });
      await reloadDetail();
      return r;
    },
    /** 내 공개 범위 변경. 바쁨→제목은 미리보기를 다시 거치고, 제목→바쁨은 확인 없이 즉시 적용한다(SHARE-5). */
    async changeVisibility(visibility) {
      const d = state.detail;
      if (!d || state.share.rooms[d.roomId]?.intent !== "on" || myVisibility() === visibility) return undefined;
      if (visibility === "title") {
        const preview = engine.preview({ roomId: d.roomId, visibility, otherMemberCount: otherCount() });
        set({ screen: "sharePreview", error: null, shareNote: null, sharePreview: { roomId: d.roomId, mode: "widen", visibility, preview, titleAck: false } });
        return { status: "preview" };
      }
      set({ busy: true, error: null });
      const r = await engine.setVisibility({ roomId: d.roomId, visibility });
      set({ busy: false });
      reflect(r);
      await reloadDetail();
      return r;
    },
    /** 일정별 제목 공개(4.6). value: true(이 방에 제목 공개)·false(바쁨만)·null(방 설정으로 되돌리기). 넓히는 쪽은 미리보기를 거친다. */
    async toggleEventTitle(eventId, value) {
      const d = state.detail;
      const ev = getEvents().find((e) => e.id === eventId);
      if (!d || !ev || !applyTitleShare || state.share.rooms[d.roomId]?.intent !== "on") return undefined;
      const vis = myVisibility();
      const before = titleShared(ev, d.roomId, vis);
      const after = titleShared(withTitleShare(ev, d.roomId, value), d.roomId, vis);
      if (after && !before) {
        const events = getEvents().map((e) => (e.id === eventId ? withTitleShare(e, d.roomId, value) : e));
        const preview = engine.preview({ roomId: d.roomId, visibility: vis, otherMemberCount: otherCount(), events });
        set({ screen: "sharePreview", error: null, shareNote: null, sharePreview: { roomId: d.roomId, mode: "toggle", visibility: vis, preview, titleAck: false, toggle: { eventId, value } } });
        return { status: "preview" };
      }
      applyTitleShare(eventId, d.roomId, value);
      if (before === after) return { status: "noop" }; // 보이는 모습이 같아서 서버에 쓰지 않는다
      const r = await engine.titleChanged(d.roomId, { narrow: true }); // 좁힘: 서버의 제목을 바로 지운다
      reflect(r);
      return r;
    },
    async refreshShare() {
      const d = state.detail; if (!d) return undefined;
      set({ busy: true, error: null });
      const r = await engine.refresh(d.roomId);
      set({ busy: false });
      reflect(r, { okNote: "공유 중 · 방금 올림" });
      await reloadDetail();
      return r;
    },

    // ---- 공통 빈 시간(4.9, FREE-1~4). 계산은 클라이언트 순수 함수(lib/free). 데이터는 setFreeBusyDocs로 받는다(리스너 연결은 4/4).
    /** 이 방의 freeBusy 문서 배열(각 문서에 uid 포함)을 받는다. 같은 값으로 다시 부르면 최신 값으로 바꾼다. */
    setFreeBusyDocs(docs, { atMs = null } = {}) {
      const list = Array.isArray(docs) ? docs.filter((x) => x && typeof x === "object" && typeof x.uid === "string") : [];
      setFree({ docs: list, docsAtMs: atMs ?? engine.nowDate().getTime(), connected: true, picked: null });
    },
    /** 리스너 연결 상태. 끊겨도 마지막 값으로 계속 보이고 상단에 안내만 붙는다(4.9 실패·예외). */
    setFreeConnection(connected) { setFree({ connected: connected !== false }); },
    setFreePeriod(period) {
      const kind = period?.kind;
      if (kind !== "thisWeek" && kind !== "nextWeek" && kind !== "custom") return;
      setFree({ period: { kind, fromDate: period.fromDate ?? state.free.period.fromDate, toDate: period.toDate ?? state.free.period.toDate }, picked: null }, true);
    },
    /** patch: { minLength?, dayWindow?, days? }. 잘못된 값은 정리 규칙(normalizeFilters)대로 기본값으로 돌아간다. */
    setFreeFilters(patch) { setFree({ filters: normalizeFilters({ ...state.free.filters, ...patch }), picked: null }, true); },
    quickWindow(key) { if (QUICK_WINDOWS[key]) api.setFreeFilters({ dayWindow: { ...QUICK_WINDOWS[key] } }); },
    setFreeExcludeStale(on) { setFree({ excludeStale: !!on, picked: null }, true); },
    setFreeView(view) { if (view === "grid" || view === "list") setFree({ view }, true); },
    toggleFreeTargets() { setFree({ targetsOpen: !state.free.targetsOpen }); },
    /** 대상 체크박스(FREE-2 규칙 2). 미공유 멤버는 넣을 수 없다. 전원 선택으로 돌아오면 "공유 중 전원"(null) 기본값이 된다. */
    toggleFreeTarget(memberUid) {
      const d = state.detail;
      const m = d?.members.find((x) => x.uid === memberUid);
      if (!m || m.sharing?.state !== "on") return;
      const sharing = d.members.filter((x) => x.sharing?.state === "on").map((x) => x.uid);
      const cur = new Set(state.free.targetUids ?? sharing);
      if (cur.has(memberUid)) cur.delete(memberUid); else cur.add(memberUid);
      const next = sharing.filter((u) => cur.has(u));
      setFree({ targetUids: next.length === sharing.length ? null : next, picked: null }, true);
    },
    /** 결과가 0일 때 쓰는 완화 버튼(4.9): "shorter"(최소 길이 줄이기) · "wider"(시간대 한 시간씩 넓히기) · "targets"(대상 목록 열기). */
    relaxFree(kind) {
      const f = state.free.filters;
      if (kind === "shorter") {
        const lower = [...MIN_LENGTH_STEPS].reverse().find((x) => x < f.minLength);
        if (lower) api.setFreeFilters({ minLength: lower });
      } else if (kind === "wider") {
        api.setFreeFilters({ dayWindow: { startMin: Math.max(0, f.dayWindow.startMin - 60), endMin: Math.min(1440, f.dayWindow.endMin + 60) } });
      } else if (kind === "targets") setFree({ targetsOpen: true });
    },
    /** 빈 시간 칸·목록 행을 누름(4.9 6단계). 4.10 약속 확정 시트는 P0-5라서 지금은 선택한 시간만 기억한다. */
    selectFreeSlot(slotStart) {
      const v = api.freeView();
      setFree({ picked: v?.result ? pickedRange(v.result, slotStart) : null });
    },
    clearFreeSlot() { setFree({ picked: null }); },
    /** 화면이 그릴 모델: { result, basis, grid, list, unknown, othersSharing, ... }. 입력이 같으면 같은 객체를 돌려준다. */
    freeView() {
      const d = state.detail;
      if (!d || d.roomId !== state.free.roomId) return null;
      const events = getEvents();
      const m = freeMemo;
      if (m && m.free === state.free && m.detail === d && m.share === state.share && m.events === events) return m.value;
      const value = buildFree(d, events);
      freeMemo = { free: state.free, detail: d, share: state.share, events, value };
      return value;
    },

    // ---- S-20·S-21 설정·멤버 관리
    ask(confirm) { set({ confirm, error: null }); },
    cancelConfirm() { set({ confirm: null, error: null }); },
    /** 확인 단계의 실행. closeText는 방 닫기에서 사용자가 다시 입력한 방 이름. */
    async confirmAction(closeText = "") {
      const c = state.confirm; const d = state.detail;
      if (c?.kind === "stopAll") { // 설정의 "모든 방 공유 중지"(4.8 6단계): 목록에서도 부를 수 있다
        set({ busy: true, error: null });
        const rs = await engine.stopAll();
        set({ busy: false, confirm: null });
        const bad = rs.find((x) => x.status === "failed" || x.status === "rejected");
        if (bad) set({ error: shareError(bad.code ?? "UNKNOWN") });
        else set({ shareNote: rs.some((x) => x.status === "queued") ? engine.describe("NETWORK") : "모든 방의 공유를 중지했어요." });
        return rs;
      }
      if (!c || !d) return undefined;
      const roomId = d.roomId;
      let r;
      if (c.kind === "stopShare") {
        // 4.8: 삭제 + off를 한 배치로. 오프라인이면 "중지 대기 중"으로 남고 연결되면 중지가 먼저 나간다.
        set({ busy: true, error: null });
        r = await engine.stop(roomId);
        set({ busy: false, confirm: null });
        reflect(r, { okNote: "공유를 중지했어요." });
        await reloadDetail();
        return r;
      } else if (c.kind === "leave") {
        r = await run("leaveRoom", () => server.rooms.leaveRoom(roomId));
        if (r) { engine.forgetRoom(roomId); set({ confirm: null, screen: "list", detail: null, invites: [], sharePreview: null, shareNote: null, free: freshFree(null, null, screenReader) }); await loadRooms(); }
        else if (state.error?.code === "OWNER_MUST_TRANSFER") set({ confirm: null }); // 메시지는 남기고 방장 넘기기로 안내
      } else if (c.kind === "kick") {
        r = await run("removeMember", () => server.rooms.removeMember(roomId, c.uid));
        if (r) { set({ confirm: null }); await loadDetail(roomId).catch(() => {}); await loadRooms(); }
      } else if (c.kind === "transfer") {
        r = await run("transferOwnership", () => server.rooms.transferOwnership(roomId, c.uid));
        if (r) { set({ confirm: null }); await loadDetail(roomId).catch(() => {}); await loadRooms(); }
      } else if (c.kind === "close") {
        r = await run("closeRoom", () => server.rooms.closeRoom(roomId, closeText));
        if (r) { set({ confirm: null, invites: [] }); await loadDetail(roomId).catch(() => {}); }
      }
      return r;
    },
  };
  return api;
}
