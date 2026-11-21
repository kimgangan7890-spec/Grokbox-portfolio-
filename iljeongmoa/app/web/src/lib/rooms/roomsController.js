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

const NAME_MESSAGE = "이름은 줄바꿈 없이 1~20자로 입력해 주세요.";

export function createRoomsController({ server, initialJoinCode = "" }) {
  let state = {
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

  const set = (patch) => { state = { ...state, ...patch }; subs.forEach((f) => f()); };
  const errMsg = (e, fn) => (e instanceof RoomError ? e.message : describeRoomError(e, { fn }).message);
  const fail = (e, fn) => { set({ busy: false, error: { code: e instanceof RoomError ? e.code : describeRoomError(e, { fn }).code, message: errMsg(e, fn) } }); };
  const uid = () => state.user?.uid;

  async function run(fn, work) {
    set({ busy: true, error: null });
    try { const r = await work(); set({ busy: false }); return r; } catch (e) { fail(e, fn); return undefined; }
  }

  async function startSession(user) {
    const seq = ++loadSeq;
    set({ user, phase: "loading", error: null });
    try { await server.start(); } catch { /* App Check가 꺼져 있거나 실패해도 화면은 연다. 호출이 거절되면 안내가 나온다. */ }
    let profile;
    try { profile = await server.firestore.getUser(user.uid); } catch (e) { if (seq === loadSeq) set({ phase: "ready", listError: "목록을 새로 받지 못했어요" }); return; }
    if (seq !== loadSeq) return;
    if (!profile) { set({ phase: "needName" }); return; }
    set({ phase: "ready" });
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
    set({ detail: { roomId, room, members, me } });
  }

  const api = {
    getState: () => state,
    subscribe(f) { subs.add(f); return () => subs.delete(f); },

    /** 로그인 상태를 구독한다. 한 번만 시작된다. */
    start() {
      if (started) return () => api.stop();
      started = true;
      offAuth = server.auth.onChange((user) => {
        if (!user) { loadSeq++; set({ user: null, phase: "signedOut", rooms: [], detail: null, invites: [], screen: "list", confirm: null, error: null }); return; }
        void startSession(user);
      });
      return () => api.stop();
    },
    stop() { offAuth?.(); offAuth = null; started = false; subs.clear(); },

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
      if (state.screen === "invite" || state.screen === "settings") set({ screen: "detail", error: null, confirm: null });
      else set({ screen: "list", error: null, confirm: null, detail: null, join: { code: "", preview: null } });
    },

    async openRoom(roomId) {
      set({ screen: "detail", detail: null, error: null, confirm: null, invites: state.detail?.roomId === roomId ? state.invites : [] });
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

    // ---- S-20·S-21 설정·멤버 관리
    ask(confirm) { set({ confirm, error: null }); },
    cancelConfirm() { set({ confirm: null, error: null }); },
    /** 확인 단계의 실행. closeText는 방 닫기에서 사용자가 다시 입력한 방 이름. */
    async confirmAction(closeText = "") {
      const c = state.confirm; const d = state.detail;
      if (!c || !d) return undefined;
      const roomId = d.roomId;
      let r;
      if (c.kind === "leave") {
        r = await run("leaveRoom", () => server.rooms.leaveRoom(roomId));
        if (r) { set({ confirm: null, screen: "list", detail: null, invites: [] }); await loadRooms(); }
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
