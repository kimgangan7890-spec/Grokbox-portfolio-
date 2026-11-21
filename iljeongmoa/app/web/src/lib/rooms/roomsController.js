/*
 * 방 화면(S-10~S-21)의 상태와 동작. 화면(RoomsTab.jsx)은 이 컨트롤러의 상태를 그리고 동작을 부르기만 한다.
 * 서버는 주입받는다(createServer 결과 또는 모의). 로그인 전에는 서버를 부르지 않는다(AUTH-1).
 *
 * state.phase: "loading" | "signedOut" | "needName" | "ready"
 * state.screen: "list"(S-10) | "create"(S-11) | "detail"(S-12) | "invite"(S-18) | "join"(S-19) | "settings"(S-20·S-21)
 * 방 목록은 한 번 읽는다(리스너 없음, 4.4). 방 상세도 지금은 한 번 읽고 동작 뒤 다시 읽는다. TODO(P0-3): 방 상세 리스너(SYNC-2).
 */
import { describeRoomError, RoomError } from "../server/rooms.js";
import { UserDocError } from "../server/firestore.js";
import { newRequestId } from "../functionsClient.js";
import { createShareEngine } from "../share/shareEngine.js";
import { listShareableEvents, withTitleShare } from "../share/preview.js";
import { titleShared } from "../share/projection.js";

const NAME_MESSAGE = "이름은 줄바꿈 없이 1~20자로 입력해 주세요.";

/**
 * share: 공유 엔진(앱 전체가 하나를 같이 쓴다). 없으면 이 서버로 새로 만든다(테스트).
 * getEvents: 내 로컬 일정 목록. applyTitleShare(eventId, roomId, value): 일정의 방별 제목 공개 덮어쓰기를 로컬 저장소에 반영(true·false·null).
 * state.screen에 "sharePreview"(S-13)가 추가된다. state.sharePreview = { roomId, mode: "start"|"widen"|"toggle", visibility, preview, titleAck, toggle? }.
 */
export function createRoomsController({ server, initialJoinCode = "", share = null, getEvents = () => [], applyTitleShare = null }) {
  const engine = share ?? createShareEngine({ server, getEvents });
  let state = {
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

  const set = (patch) => { state = { ...state, ...patch }; subs.forEach((f) => f()); };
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

  const api = {
    getState: () => state,
    subscribe(f) { subs.add(f); return () => subs.delete(f); },

    /** 로그인 상태를 구독한다. 한 번만 시작된다. */
    start() {
      if (started) return () => api.stop();
      started = true;
      offShare = engine.subscribe(() => set({ share: engine.getSnapshot() }));
      offAuth = server.auth.onChange((user) => {
        if (!user) { loadSeq++; engine.setUser(null); set({ user: null, phase: "signedOut", rooms: [], detail: null, invites: [], screen: "list", confirm: null, error: null, sharePreview: null, shareNote: null }); return; }
        void startSession(user);
      });
      return () => api.stop();
    },
    stop() { offAuth?.(); offAuth = null; offShare?.(); offShare = null; started = false; subs.clear(); },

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
      else set({ screen: "list", error: null, confirm: null, detail: null, sharePreview: null, shareNote: null, join: { code: "", preview: null } });
    },

    async openRoom(roomId) {
      set({ screen: "detail", detail: null, error: null, confirm: null, sharePreview: null, shareNote: null, invites: state.detail?.roomId === roomId ? state.invites : [] });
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
        if (r) { engine.forgetRoom(roomId); set({ confirm: null, screen: "list", detail: null, invites: [] }); await loadRooms(); }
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
