/*
 * 공유 엔진(PRD_v3 4.5~4.8, SHARE-1~5, SYNC-1·3·4, 11.4~11.6). 화면이 아니라 "내 시간표를 방에 올리고 거두는" 규칙을 가진다.
 *  - 쓰기는 firestore 어댑터의 publishShare·stopShare(투영 함수 결과 + 한 배치)뿐이다.
 *  - 서버에 보낼 작업은 로컬 대기열(outbox.js)에 먼저 넣고 실행한다. 오프라인·실패는 대기열에 남는다.
 *  - 공유 블록·제목은 대기열에 담지 않고 실행 시점의 로컬 일정으로 다시 만든다.
 * 로컬에 따로 남기는 것(`ilmoa.v3.shareMeta`): 방별 { intent, state, visibility, generation, publishedAtMs, sig, forceNext, inflight }.
 *   intent = 내가 원하는 상태(on/off), state = 서버에 올라간 것으로 아는 상태. 둘이 다르면 "전송 대기"다.
 */
import { createMemoryStorage, createOutbox, PUBLISH_KINDS } from "./outbox.js";
import { DEFAULT_WEEKS, hashBlocks, projectShare, serializeBlocks } from "./projection.js";
import { buildPreview, shareSignature } from "./preview.js";
import { shareBadge } from "./status.js";
import { buildMeetupCancel, buildMeetupCreate, buildMeetupEdit, buildNote, parseMeetup } from "../meetups/meetupModel.js";

/** 약속·메모 계열(11.4): 본문(payload)은 대기열에 남고, 실행 때 모델이 문서를 만든다. 변경·취소(meetupUpdate·meetupCancel)는 payload에 {meetupId, prev(바꾸기 전 약속), patch}를 두고, 전송 때 prev.version + 1로 문서를 만든다. */
export const MEETUP_KINDS = Object.freeze(["meetupCreate", "meetupUpdate", "meetupCancel", "noteWrite", "noteDelete"]);

export const META_KEY = "ilmoa.v3.shareMeta";
export const DEBOUNCE_MS = 30000;            // 4.7 규칙 1 [제안]: 연속 수정은 30초 묶어서 한 번
export const REFRESH_MS = 6 * 3600 * 1000;   // 4.7 규칙 2: 마지막 공유가 6시간 이상 지났으면 새로 올린다
export const BACKOFF_SEC = Object.freeze([2, 4, 8, 16, 32]); // 11.6
export const MAX_RETRIES = BACKOFF_SEC.length;
export const COMMIT_TIMEOUT_MS = 15000;      // 오프라인이면 SDK 쓰기 약속이 끝나지 않아서, 이 시간이 지나면 연결 문제로 본다

/** code → 사용자 문구. */
export function describeShareCode(code) {
  switch (code) {
    case "NETWORK": return "연결되면 올릴게요.";
    case "PERMISSION": return "이 방에 공유하지 못했어요. 방이 닫혔거나 멤버가 아닐 수 있어요.";
    case "MEMBER_GONE": return "이 방에서 내보내졌어요.";
    case "INVALID": return "너무 잘게 나뉜 일정이 많아요. 일정을 정리한 뒤 다시 시도해 주세요.";
    case "PREVIEW_REQUIRED": return "공유 미리보기를 먼저 확인해 주세요.";
    case "NOT_SIGNED_IN": return "로그인한 뒤에 공유할 수 있어요.";
    case "ROOM_CLOSED": return "방이 닫혀서 보내지 못했어요.";
    case "MEETUP_CONFLICT": return "다른 사람이 먼저 바꿨어요. 다시 바꿀까요?";
    default: return "문제가 생겼어요. 잠시 후 다시 시도해 주세요.";
  }
}

class GoneError extends Error { constructor() { super("member gone"); this.code = "MEMBER_GONE"; } }

const fbCode = (e) => String(e?.code ?? "").replace(/^(firestore|functions)\//, "");
/** 오류 → "network"(재시도) | "denied"(권한 거절) | "auth" | "invalid"(재시도 없음). */
export function classifyShareError(e) {
  const c = fbCode(e);
  if (e instanceof GoneError) return "gone";
  if (["unavailable", "deadline-exceeded", "aborted", "cancelled", "network-request-failed", "internal", "unknown"].includes(c)) return "network";
  if (c === "permission-denied" || c === "not-found") return "denied";
  if (c === "unauthenticated") return "auth";
  if (["invalid-argument", "resource-exhausted", "failed-precondition", "out-of-range", "already-exists"].includes(c)) return "invalid";
  if (e?.name === "TypeError" || /network|fetch|offline/i.test(String(e?.message ?? ""))) return "network";
  return "network"; // 모르는 오류는 5회까지만 다시 시도한다
}

/** Firestore Timestamp·Date·숫자 → ms(모르면 null). 모의 서버의 서버 시각 표지는 null. */
export const tsMs = (v) => {
  if (v && typeof v.toMillis === "function") return v.toMillis();
  if (v instanceof Date) return v.getTime();
  return Number.isFinite(v) ? v : null;
};

const defaultSchedule = (fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); };
const defaultOnline = () => globalThis.navigator?.onLine !== false;
const freshMeta = (uid = null) => ({ v: 1, uid, rooms: {}, failed: [], notices: [] });

export function createShareEngine({
  server = null, getServer = null, getEvents = () => [], storage = createMemoryStorage(), now = () => Date.now(),
  schedule = defaultSchedule, online = defaultOnline, weeks = DEFAULT_WEEKS, newId, commitTimeoutMs = COMMIT_TIMEOUT_MS,
} = {}) {
  const loadServer = getServer ?? (async () => { if (!server) throw new Error("server가 필요하다"); return server; });
  const outbox = createOutbox({ storage, now, ...(newId ? { newId } : {}) });
  const subs = new Set();
  const tokens = new Map();              // 미리보기 확인 토큰(SHARE-1 규칙 2)
  const notBefore = new Map();           // requestId → 다시 시도할 수 있는 시각(ms)
  let meta = freshMeta();
  let uid = null;                        // 저장된 기록의 주인
  let authUid = null;                    // 지금 로그인한 사용자(확인된 값)
  let authWatch = null;
  let windowOpen = false;                // 4.7 30초 묶음 구간
  let cancelWindow = null;
  let cancelRetry = null;
  let chain = Promise.resolve();
  let version = 0;
  let snapshot = null;

  const persistMeta = () => { try { storage.setItem(META_KEY, JSON.stringify(meta)); } catch { /* 저장소 오류는 메모리 값으로 버틴다 */ } };
  const readMeta = () => {
    try {
      const raw = JSON.parse(storage.getItem(META_KEY) ?? "null");
      if (raw && typeof raw === "object" && raw.rooms && typeof raw.rooms === "object") {
        return { ...freshMeta(typeof raw.uid === "string" ? raw.uid : null), ...raw, failed: Array.isArray(raw.failed) ? raw.failed : [], notices: Array.isArray(raw.notices) ? raw.notices : [] };
      }
    } catch { /* 깨진 값은 비어 있는 기록으로 본다 */ }
    return freshMeta();
  };
  const emit = () => { version += 1; snapshot = null; subs.forEach((f) => f()); };

  // 앱을 다시 열면 저장된 기록·대기열을 그대로 이어받는다(로그인 확인은 나중에).
  { const saved = readMeta(); meta = saved; uid = saved.uid; if (uid) outbox.load(uid); }

  const room = (roomId) => meta.rooms[roomId] ?? null;
  const ensureRoom = (roomId) => (meta.rooms[roomId] ??= { intent: "off", state: "off", visibility: "busy", generation: 0, publishedAtMs: null, sig: null, forceNext: false, inflight: null });
  const nowDate = () => new Date(now());

  /** 로그인 사용자 알림. 다른 계정이면 이전 계정의 기록·대기열을 비운다. */
  function setUser(user) {
    const next = user?.uid ?? null;
    authUid = next;
    if (next && next !== uid) { uid = next; meta = freshMeta(next); outbox.load(next); outbox.clear(); persistMeta(); }
    emit();
  }
  function watchAuth(s) {
    if (authWatch) return authWatch;
    authWatch = new Promise((resolve) => { let first = true; s.auth.onChange((u) => { setUser(u); if (first) { first = false; resolve(); } }); });
    return authWatch;
  }

  function armWindow() {
    windowOpen = true;
    if (cancelWindow) return;
    cancelWindow = schedule(() => { cancelWindow = null; windowOpen = false; void api.flush(); }, DEBOUNCE_MS);
  }
  function armRetry(ms) {
    if (cancelRetry) cancelRetry();
    cancelRetry = schedule(() => { cancelRetry = null; void api.flush(); }, ms);
  }

  const withTimeout = (p) => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error("commit timeout"), { code: "deadline-exceeded" })), commitTimeoutMs);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });

  function dropRoom(roomId, notice = true) {
    outbox.clearRoom(roomId);
    delete meta.rooms[roomId];
    if (notice) meta.notices.push({ id: `${roomId}:${now()}`, roomId, kind: "kicked", at: now() });
    persistMeta();
  }
  function failFinal(item, code, extra = {}) {
    outbox.remove(item.requestId); notBefore.delete(item.requestId);
    // 약속 본문은 "보내지 못한 약속"을 보여 주고 내 일정에만 추가하는 데 쓰므로 함께 남긴다(11.4, 4.10 표).
    meta.failed = [...meta.failed, { id: item.requestId, kind: item.kind, roomId: item.roomId, code, at: now(), targetId: item.targetId ?? null, ...(item.payload !== undefined ? { payload: item.payload } : {}), ...extra }].slice(-20);
    const m = room(item.roomId);
    // 처음 올리려던 것이 실패했으면 공유 상태를 꺼짐으로 되돌린다(4.5 실패 표).
    if (m && PUBLISH_KINDS.includes(item.kind) && m.state !== "on") { m.intent = "off"; m.forceNext = false; m.inflight = null; }
    persistMeta();
    return { requestId: item.requestId, kind: item.kind, roomId: item.roomId, status: "failed", code };
  }

  // ---- 작업 실행
  async function doPublish(item, s, seqAtStart) {
    const { roomId } = item;
    const m = room(roomId);
    if (!m || m.intent !== "on") return "dropped"; // 중지됐거나 시작 의사가 없다
    const proj = projectShare({ events: getEvents(), roomId, visibility: m.visibility, now: nowDate(), weeks });
    const sig = shareSignature(proj);
    const member = await s.firestore.getMember(roomId, uid);
    if (!member) throw new GoneError();
    const sh = member.sharing ?? { state: "off", visibility: m.visibility, generation: 0 };
    const serverGen = Number.isInteger(sh.generation) ? sh.generation : 0;
    // 11.6: 쓰기는 됐는데 응답만 잃었다면 서버의 세대·hash가 내 것과 같다 → 성공으로 처리한다.
    if (m.inflight && m.inflight.generation === serverGen && sh.state === "on" && m.inflight.sig === sig) {
      const fb = await s.firestore.getFreeBusy(roomId, uid);
      if (fb && fb.generation === serverGen && fb.hash === m.inflight.hash) {
        Object.assign(m, { state: "on", generation: serverGen, sig, publishedAtMs: tsMs(sh.publishedAt) ?? now(), forceNext: false, inflight: null });
        persistMeta(); outbox.removePublish(roomId, seqAtStart);
        return "done";
      }
    }
    // 4.7 규칙 5: 내용이 이전과 같으면 쓰지 않는다(강제 쓰기 제외).
    if (!m.forceNext && sh.state === "on" && m.state === "on" && m.sig === sig && m.visibility === sh.visibility) {
      m.generation = serverGen; m.publishedAtMs ??= tsMs(sh.publishedAt); persistMeta(); outbox.removePublish(roomId, seqAtStart);
      return "skipped";
    }
    const generation = serverGen + 1;
    m.inflight = { generation, sig, hash: hashBlocks(serializeBlocks(proj.blocks)) };
    persistMeta();
    await withTimeout(s.firestore.publishShare({ roomId, uid, visibility: m.visibility, generation, projection: proj }));
    Object.assign(m, { state: "on", generation, sig, publishedAtMs: now(), forceNext: false, inflight: null });
    persistMeta(); outbox.removePublish(roomId, seqAtStart);
    return "done";
  }

  async function doStop(item, s) {
    const { roomId } = item;
    const member = await s.firestore.getMember(roomId, uid);
    if (!member) { dropRoom(roomId, false); return "done"; } // 이미 멤버가 아니면 지울 것도 없다
    const sh = member.sharing ?? { state: "off", visibility: "busy", generation: 0 };
    const visibility = sh.visibility === "title" ? "title" : "busy";
    let generation = Number.isInteger(sh.generation) ? sh.generation : 0;
    if (sh.state !== "off") { generation += 1; await withTimeout(s.firestore.stopShare({ roomId, uid, visibility, generation })); }
    const m = ensureRoom(roomId);
    Object.assign(m, { intent: "off", state: "off", visibility, generation, publishedAtMs: null, sig: null, forceNext: false, inflight: null });
    persistMeta();
    return "done";
  }

  async function doMeetupItem(item, s) {
    const p = item.payload ?? {};
    const ts = (ms) => s.firestore.ts(ms);
    if (item.kind === "meetupCreate") {
      const r = buildMeetupCreate({ input: p.input, basis: p.basis, targetUids: p.targetUids ?? [], uid, ts, serverTime: s.firestore.serverTime() });
      if (!r.ok) throw Object.assign(new Error(r.problem), { code: "invalid-argument" });
      await withTimeout(s.firestore.createMeetup(item.roomId, p.meetupId, r.doc));
    } else if (item.kind === "meetupUpdate" || item.kind === "meetupCancel") {
      // 대기열에서 기다린 변경·취소(11.4). 같은 내용이 이미 반영됐으면 어댑터의 sameMeetupWrite가 성공으로 본다.
      const prev = p.prev;
      if (!prev || !Number.isInteger(prev.version)) throw Object.assign(new Error("prev"), { code: "invalid-argument" });
      let doc;
      if (item.kind === "meetupCancel") doc = buildMeetupCancel(prev, uid, { serverTime: s.firestore.serverTime() });
      else {
        const r = buildMeetupEdit(prev, p.patch, uid, { ts, serverTime: s.firestore.serverTime() });
        if (!r.ok) throw Object.assign(new Error(r.problem), { code: "invalid-argument" });
        doc = r.doc;
      }
      await withTimeout(s.firestore.updateMeetup(item.roomId, p.meetupId, doc));
    } else if (item.kind === "noteWrite") {
      const r = buildNote({ text: p.text, etaText: p.etaText, uid, meetup: { status: "confirmed", endAt: p.endAt }, ts, serverTime: s.firestore.serverTime() });
      if (!r.ok) throw Object.assign(new Error(r.problem), { code: "invalid-argument" });
      await withTimeout(s.firestore.writeNote(item.roomId, p.meetupId, uid, r.doc));
    } else if (item.kind === "noteDelete") {
      await withTimeout(s.firestore.deleteNote(item.roomId, p.meetupId, p.uid ?? uid));
    } else throw Object.assign(new Error("unsupported"), { code: "invalid-argument" });
    return "done";
  }

  async function runItem(item, s) {
    const base = { requestId: item.requestId, kind: item.kind, roomId: item.roomId };
    const seqAtStart = outbox.lastSeq();
    try {
      const status = MEETUP_KINDS.includes(item.kind) ? await doMeetupItem(item, s) : item.kind === "shareStop" ? await doStop(item, s) : await doPublish(item, s, seqAtStart);
      outbox.remove(item.requestId); notBefore.delete(item.requestId);
      return { ...base, status };
    } catch (e) { return handleError(item, e, s, base); }
  }

  async function handleError(item, e, s, base) {
    if (e?.code === "MEETUP_CONFLICT") { // 다른 사람이 먼저 바꿨다: 다시 시도하지 않는다. 내 수정(payload)과 최신 약속을 남겨 사용자가 고르게 한다(11.5).
      const raw = e.latest; let latest = null;
      try { latest = raw ? parseMeetup(raw, raw.meetupId ?? item.targetId) : null; } catch { latest = null; }
      return failFinal(item, "MEETUP_CONFLICT", { latest });
    }
    let kind = classifyShareError(e);
    if (kind === "denied" || kind === "gone") {
      // 권한 거절은 "멤버가 아님/방이 닫힘/세대 경합" 중 하나다. 서버 상태를 다시 읽어 구별한다(11.5).
      let member; let readOk = true;
      try { member = await s.firestore.getMember(item.roomId, uid); } catch { readOk = false; }
      if (!readOk) kind = "network";
      else if (!member) { dropRoom(item.roomId, true); return { ...base, status: "dropped", code: "MEMBER_GONE" }; }
      else if (MEETUP_KINDS.includes(item.kind)) {
        // 약속·메모: 멤버는 맞는데 거절됐다. 방이 닫혔으면 다시 시도하지 않고 "보내지 못한 약속"으로 남긴다(4.10 표, 11.5).
        let closed = null; try { closed = (await s.firestore.getRoom(item.roomId))?.status === "closed"; } catch { kind = "network"; }
        if (closed !== null) return failFinal(item, closed ? "ROOM_CLOSED" : "PERMISSION");
      } else if (item.kind === "shareStop" && member.sharing?.state === "off") {
        const m = ensureRoom(item.roomId); Object.assign(m, { intent: "off", state: "off", generation: member.sharing.generation ?? m.generation, publishedAtMs: null, sig: null, inflight: null }); persistMeta();
        outbox.remove(item.requestId); return { ...base, status: "done" };
      } else if (item.kind !== "shareStop" && room(item.roomId)?.inflight && member.sharing?.generation !== room(item.roomId).inflight.generation - 1) {
        kind = "conflict"; // 다른 기기가 먼저 세대를 올렸다 → 최신 세대를 읽어 +1로 다시 시도(11.5)
      } else return failFinal(item, "PERMISSION");
    }
    if (kind === "invalid") return failFinal(item, "INVALID");
    if (kind === "auth") return { ...base, status: "retry", code: "NOT_SIGNED_IN" };
    const retries = outbox.bump(item.requestId);
    if (retries === null) return { ...base, status: "dropped" };
    if (retries >= MAX_RETRIES) return failFinal(item, kind === "conflict" ? "PERMISSION" : "NETWORK");
    const wait = kind === "conflict" ? 0 : BACKOFF_SEC[retries - 1] * 1000;
    notBefore.set(item.requestId, now() + wait);
    armRetry(Math.max(wait, 1));
    return { ...base, status: "retry", code: "NETWORK" };
  }

  async function doFlush({ rooms = null, all = false } = {}) {
    const results = [];
    if (!outbox.size()) return results; // 할 일이 없으면 서버 모듈도 부르지 않는다
    if (!online()) return results;
    const s = await loadServer();
    await watchAuth(s);
    if (!authUid || authUid !== uid) return results;
    const explicit = all || !!rooms;
    const tried = new Set();
    for (;;) {
      const item = outbox.ordered().find((it) => {
        if (tried.has(it.requestId)) return false;
        if (rooms && !rooms.includes(it.roomId) && !all) return false;
        if (!explicit && windowOpen && it.kind === "sharePublish") return false; // 30초 묶음 안
        if (!explicit && (notBefore.get(it.requestId) ?? 0) > now()) return false;
        return true;
      });
      if (!item) break;
      tried.add(item.requestId);
      results.push(await runItem(item, s));
      emit();
    }
    emit();
    return results;
  }

  const outcomeOf = (results, roomId) => {
    const mine = results.filter((r) => r.roomId === roomId);
    const last = mine[mine.length - 1];
    if (!last) return { status: "queued", code: "NETWORK" };
    if (last.status === "done" || last.status === "skipped") return { status: "done" };
    if (last.status === "retry") return { status: "queued", code: last.code };
    return { status: last.status === "dropped" ? "dropped" : "failed", code: last.code ?? "UNKNOWN" };
  };
  const runNow = async (roomId) => {
    emit();
    if (!online()) return { status: "queued", code: "NETWORK" };
    return outcomeOf(await api.flush({ rooms: [roomId] }), roomId);
  };

  const api = {
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    getSnapshot() {
      return (snapshot ??= { version, uid, rooms: JSON.parse(JSON.stringify(meta.rooms)), queue: outbox.all(), failed: [...meta.failed], notices: [...meta.notices] });
    },
    setUser,
    nowDate,
    isOnline: () => !!online(),
    badge: (roomId) => shareBadge({ meta: room(roomId), queue: outbox.forRoom(roomId), now: now() }),
    describe: describeShareCode,

    /** 4.5 2단계: 공유 미리보기. 서버를 부르지 않는다. 시작·범위 확대는 여기서 받은 토큰이 있어야 한다. */
    preview({ roomId, visibility = "busy", otherMemberCount = 0, events = null }) {
      const p = buildPreview({ events: events ?? getEvents(), roomId, visibility, now: nowDate(), weeks, otherMemberCount });
      const token = (newId ?? (() => Math.random().toString(36).slice(2)))();
      tokens.set(token, { roomId, visibility });
      if (tokens.size > 20) tokens.delete(tokens.keys().next().value);
      return { ...p, token };
    },
    consumeToken(token, roomId, visibility) {
      const t = tokens.get(token);
      if (!t || t.roomId !== roomId || (visibility && t.visibility !== visibility)) return null;
      tokens.delete(token);
      return t;
    },

    /** 4.5 3~5단계: "이대로 공유". 미리보기 토큰이 없으면 거절한다(SHARE-1 규칙 2). */
    async start({ roomId, token }) {
      if (!uid || authUid !== uid) return { status: "failed", code: "NOT_SIGNED_IN" };
      const t = api.consumeToken(token, roomId);
      if (!t) return { status: "rejected", code: "PREVIEW_REQUIRED" };
      const m = ensureRoom(roomId);
      Object.assign(m, { intent: "on", visibility: t.visibility, forceNext: true });
      outbox.cancelStop(roomId);
      meta.failed = meta.failed.filter((f) => f.roomId !== roomId);
      outbox.enqueue({ kind: "sharePublish", roomId });
      persistMeta();
      return runNow(roomId);
    },

    /** 4.8: 공유 중지. 대기 중이던 공유 갱신은 무효가 되고(SYNC-4) 중지가 먼저 나간다. 오프라인이면 "중지 대기 중". */
    async stop(roomId) {
      const m = ensureRoom(roomId);
      m.intent = "off"; m.forceNext = false;
      outbox.enqueue({ kind: "shareStop", roomId });
      persistMeta();
      return runNow(roomId);
    },
    /** 설정의 "모든 방 공유 중지". 공유 중이거나 켜 두려던 모든 방에 같은 동작. */
    async stopAll() {
      const ids = Object.entries(meta.rooms).filter(([, m]) => m.intent === "on" || m.state === "on").map(([id]) => id);
      const out = [];
      for (const id of ids) { const m = room(id); m.intent = "off"; outbox.enqueue({ kind: "shareStop", roomId: id }); }
      persistMeta(); emit();
      if (online() && ids.length) { const results = await api.flush({ all: true }); for (const id of ids) out.push({ roomId: id, ...outcomeOf(results, id) }); }
      else for (const id of ids) out.push({ roomId: id, status: "queued", code: "NETWORK" });
      return out;
    },

    /** 4.6·SHARE-5: 내 공개 범위 변경. 넓히는 쪽(바쁨→제목)은 미리보기 토큰이 필요하고, 좁히는 쪽은 즉시 적용한다. */
    async setVisibility({ roomId, visibility, token = null }) {
      const m = room(roomId);
      if (!m || m.intent !== "on") return { status: "rejected", code: "NOT_SHARING" };
      if (m.visibility === visibility) return { status: "done" };
      const widen = m.visibility === "busy" && visibility === "title";
      if (widen && !api.consumeToken(token, roomId, visibility)) return { status: "rejected", code: "PREVIEW_REQUIRED" };
      m.visibility = visibility;
      outbox.enqueue({ kind: widen ? "sharePublish" : "titleRevoke", roomId });
      persistMeta();
      return runNow(roomId);
    },
    /** 4.6 3·5단계: 일정별 제목 공개가 바뀜. 좁힘(narrow)이면 제목 삭제가 우선순위 1로 나간다. 호출 전에 로컬 일정은 이미 바뀌어 있어야 한다. */
    async titleChanged(roomId, { narrow = false } = {}) {
      const m = room(roomId);
      if (!m || m.intent !== "on") return { status: "noop" };
      outbox.enqueue({ kind: narrow ? "titleRevoke" : "titlePublish", roomId });
      return runNow(roomId);
    },
    /** "지금 갱신": 내용이 같아도 새로 올린다. */
    async refresh(roomId) {
      const m = room(roomId);
      if (!m || m.intent !== "on") return { status: "rejected", code: "NOT_SHARING" };
      m.forceNext = true;
      outbox.enqueue({ kind: "sharePublish", roomId });
      persistMeta();
      return runNow(roomId);
    },

    /** SYNC-1·4.7: 내 일정이 바뀜. 공유 중인 방마다 공유 갱신을 하나 예약하고 30초 묶음 뒤 보낸다. 공유 중인 방이 없으면 아무것도 하지 않는다. */
    eventsChanged() {
      let any = false;
      for (const [roomId, m] of Object.entries(meta.rooms)) {
        if (m.intent !== "on") continue;
        if (outbox.enqueue({ kind: "sharePublish", roomId })) any = true;
      }
      if (any) { armWindow(); emit(); }
      return any;
    },
    /** 앱이 앞으로 옴(4.7 규칙 2, 11.3): 마지막 공유가 6시간 이상 지났으면 강제 갱신을 예약하고, 대기열을 비운다. */
    async onForeground() {
      for (const [roomId, m] of Object.entries(meta.rooms)) {
        if (m.intent === "on" && m.state === "on" && Number.isFinite(m.publishedAtMs) && now() - m.publishedAtMs >= REFRESH_MS) {
          m.forceNext = true; outbox.enqueue({ kind: "sharePublish", roomId });
        }
      }
      persistMeta();
      return api.flush({ all: true });
    },
    /** 네트워크 복귀(11.6): 기다림 없이 한 번 다시 보낸다. */
    onOnline() { return api.flush({ all: true }); },

    /** 방 상세를 열 때 서버의 내 멤버 문서와 로컬 기록을 맞춘다(다른 기기에서 바꾼 경우 등). 이 방에 대기 작업이 있으면 건드리지 않는다. */
    reconcile(roomId, sharing) {
      if (!sharing || outbox.has(roomId)) return;
      const m = ensureRoom(roomId);
      const on = sharing.state === "on";
      Object.assign(m, {
        intent: on ? "on" : "off", state: on ? "on" : "off", visibility: sharing.visibility === "title" ? "title" : "busy",
        generation: Number.isInteger(sharing.generation) ? sharing.generation : m.generation,
        publishedAtMs: on ? (tsMs(sharing.publishedAt) ?? m.publishedAtMs ?? now()) : null,
        sig: on ? m.sig : null, inflight: null,
      });
      if (!on) m.forceNext = false;
      persistMeta(); emit();
    },
    /**
     * 약속·메모 작업을 대기열에 넣고 바로 실행한다(11.4). payload는 입력 값(모델이 실행 때 문서를 만든다).
     * 돌려주는 값: { status: "done" | "queued"(오프라인·재시도 대기) | "failed"(code: ROOM_CLOSED 등) | "dropped" }.
     */
    async queueMeetup({ kind, roomId, targetId = null, payload }) {
      if (!MEETUP_KINDS.includes(kind)) return { status: "rejected", code: "INVALID" };
      if (!uid || authUid !== uid) return { status: "failed", code: "NOT_SIGNED_IN" };
      const item = outbox.enqueue({ kind, roomId, targetId, payload });
      emit();
      if (!online()) return { status: "queued", code: "NETWORK", requestId: item.requestId };
      const mine = (await api.flush({ rooms: [roomId] })).find((r) => r.requestId === item.requestId);
      const requestId = item.requestId;
      if (!mine || mine.status === "retry") return { status: "queued", code: "NETWORK", requestId };
      if (mine.status === "done") return { status: "done", requestId };
      return { status: mine.status === "dropped" ? "dropped" : "failed", code: mine.code ?? "UNKNOWN", requestId };
    },
    /** 보내지 못한 기록 하나를 버린다("내 일정에만 추가"를 고른 뒤 등). */
    discardFailed(id) { meta.failed = meta.failed.filter((x) => x.id !== id); persistMeta(); emit(); },
    /** 로그아웃에서 "버리고 로그아웃": 대기열과 보내지 못한 기록을 모두 비운다(AUTH-2). */
    discardPending() { outbox.clear(); meta.failed = []; persistMeta(); emit(); },
    /** 로그아웃 정리(AUTH-2 규칙 2): 같은 계정의 기록·대기열·타이머까지 메모리에서 비운다. 저장소 키 삭제는 호출한 쪽이 한다. 다시 로그인하면 멤버 문서로 reconcile한다. */
    resetLocal() {
      cancelWindow?.(); cancelRetry?.(); cancelWindow = null; cancelRetry = null; windowOpen = false;
      tokens.clear(); notBefore.clear();
      outbox.clear(); outbox.load(null);
      meta = freshMeta(); uid = null;
      emit();
    },
    /** 방에서 나갔거나 방이 사라짐: 이 방의 기록·대기열을 버린다. */
    forgetRoom(roomId) { dropRoom(roomId, false); emit(); },
    dismissNotice(id) { meta.notices = meta.notices.filter((n) => n.id !== id); persistMeta(); emit(); },
    /** 보내지 못한 작업 다시 보내기(S-25 대신 화면의 버튼). */
    async retryFailed(id) {
      const f = meta.failed.find((x) => x.id === id);
      if (!f) return { status: "noop" };
      meta.failed = meta.failed.filter((x) => x.id !== id);
      const m = room(f.roomId);
      if (MEETUP_KINDS.includes(f.kind)) { outbox.enqueue({ kind: f.kind, roomId: f.roomId, targetId: f.targetId ?? null, payload: f.payload }); persistMeta(); return runNow(f.roomId); }
      if (f.kind === "shareStop") { if (m) m.intent = "off"; outbox.enqueue({ kind: "shareStop", roomId: f.roomId }); }
      else if (m) { m.intent = "on"; m.forceNext = true; outbox.enqueue({ kind: "sharePublish", roomId: f.roomId }); }
      persistMeta();
      return runNow(f.roomId);
    },

    /** 대기열 실행. 같은 시각에는 한 번에 하나만 돈다(순서대로). opts: { rooms:[roomId], all:true } — 없으면 30초 묶음·기다림을 지킨다. */
    flush(opts = {}) {
      const run = chain.then(() => doFlush(opts));
      chain = run.catch(() => {});
      return run;
    },
    dispose() { cancelWindow?.(); cancelRetry?.(); cancelWindow = null; cancelRetry = null; subs.clear(); },
    /** 테스트·진단용 */
    _debug: { outbox, meta: () => meta },
  };
  return api;
}
