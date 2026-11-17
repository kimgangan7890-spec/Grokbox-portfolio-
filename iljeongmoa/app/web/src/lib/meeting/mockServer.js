/*
 * 인메모리 모의 모임 서버(테스트·개발용). 실제 서버가 아니다. 새로고침하면 사라진다.
 * contract.js의 계약대로 동작해 클라이언트·화면을 실제 서버 없이 만들고 시험하게 한다.
 *
 * 실제 서버(TODO(DQ-20·DQ-21): 착수 시점·인증 방식 미정)는 같은 이름의 호출을 제공해야 한다.
 * - 인증: 호출자 uid는 서버가 인증에서 얻는다. 요청 본문의 uid를 믿지 않는다(4.14 원칙 1).
 * - 트랜잭션: 아래 handler는 await 없이 한 번에 읽고-검사하고-쓴다. 실제 서버에서는
 *   Firestore 트랜잭션 등으로 같은 원자성을 보장해야 한다(정원 경합·버전 경합·중복 생성).
 * - 시계: 만료·시각 검증은 서버 시계(now)로만 한다(규칙 1).
 * - 초대 토큰: 원문을 저장하지 않고 SHA-256 해시만 둔다(MEET-2 규칙 1). 로그에 남기지 않는다.
 * - 개인 일정·메모·T9·좌표 이력은 저장하지 않는다. 최신 위치는 liveServer의 R3 접근 계약을 따른다.
 */
import {
  MeetingError, POLICY, OPEN_STATUS, TOKEN, checkRequestId, checkSchedule, checkDestination, checkTitle, checkNickname,
} from "./contract.js";

import { installLiveServer, LIVE_METHODS } from "./liveServer.js";

export const BACKEND_METHODS = ["createMeeting", "listMyMeetings", "getMeeting", "updateMeeting", "createInvite",
  "listInvites", "revokeInvite", "joinByInvite", "leaveMeeting", "removeMember", ...LIVE_METHODS];

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export async function sha256(text) {
  const d = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return b64url(new Uint8Array(d));
}
const stable = (v) => (v && typeof v === "object" && !Array.isArray(v)
  ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}`
  : Array.isArray(v) ? `[${v.map(stable).join(",")}]` : JSON.stringify(v ?? null));
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const err = (code, details) => new MeetingError(code, details);

/**
 * @param {object} o
 * @param {() => number} [o.now] 서버 시계(UTC ms)
 * @param {(n:number) => Uint8Array} [o.randomBytes]
 * @param {() => Promise<void>} [o.latency] 호출마다 트랜잭션 전에 기다릴 시간(경합 시험용)
 * @param {Partial<typeof POLICY>} [o.policy] 시험용 정책 덮어쓰기
 */
export function createMockMeetingServer({ now = () => Date.now(), randomBytes, latency = async () => {}, policy = {} } = {}) {
  const P = { ...POLICY, ...policy };
  const rand = randomBytes ?? ((n) => globalThis.crypto.getRandomValues(new Uint8Array(n)));
  const db = { meetings: new Map(), members: new Map(), invites: new Map(), receipts: new Map() };
  const memberKey = (mid, uid) => `${mid}/${uid}`;
  const newId = (p) => `${p}_${b64url(rand(9))}`;
  // TODO(DQ-25): 토큰 길이 미정. 임시 16바이트(128비트) → 22자.
  const newToken = () => b64url(rand(16));

  const activeMembers = (mid) => [...db.members.values()].filter((x) => x.meetingId === mid && x.status === "active");
  const view = (m, uid) => ({
    meetingId: m.meetingId, ownerUid: m.ownerUid, title: m.title, startAt: m.startAt, endAt: m.endAt, timezone: m.timezone,
    status: m.status, version: m.version, destination: clone(m.destination), destinationVersion: m.destinationVersion,
    changedBy: m.changedBy, createdAt: m.createdAt, updatedAt: m.updatedAt, audienceVersion: m.audienceVersion,
    memberCount: activeMembers(m.meetingId).length, capacity: m.capacity,
    myRole: db.members.get(memberKey(m.meetingId, uid))?.role ?? null,
  });
  const memberList = (mid) => activeMembers(mid).map(({ uid, nickname, role, joinedAt }) => ({ uid, nickname, role, joinedAt }));

  /** 규칙 3: 인증·활성 멤버·방 상태 검증. 없는 방과 비멤버는 같은 오류(방 존재를 알리지 않는다, E5/E8). */
  function requireMember(uid, meetingId, { write = false } = {}) {
    const m = typeof meetingId === "string" ? db.meetings.get(meetingId) : null;
    const me = m ? db.members.get(memberKey(meetingId, uid)) : null;
    if (!m || !me || me.status !== "active" || m.status === "deleted" || m.status === "deletionPending") throw err("NOT_MEMBER");
    if (write && !OPEN_STATUS.has(m.status)) throw err("MEETING_CLOSED");
    return { m, me };
  }
  const requireOwner = (me, rule) => { if (rule === "owner" && me.role !== "owner") throw err("PERMISSION_DENIED"); };

  function closeInvites(mid, t) { for (const inv of db.invites.values()) if (inv.meetingId === mid && !inv.revokedAt) inv.revokedAt = t; }

  const live = installLiveServer({ db, requireMember, activeMembers, memberKey, newId, closeInvites, now, policy });
  const handlers = {
    ...live.handlers,
    createMeeting(uid, d, t) {
      const title = checkTitle(d.title);
      const sch = checkSchedule({ startAt: d.startAt, endAt: d.endAt, timezone: d.timezone ?? P.defaultTimezone }, t);
      const destination = d.destination === undefined ? null : checkDestination(d.destination);
      const owned = [...db.meetings.values()].filter((m) => m.ownerUid === uid && OPEN_STATUS.has(m.status)).length;
      if (owned >= P.maxActiveOwned) throw err("LIMIT_EXCEEDED", { limit: P.maxActiveOwned });
      const m = { meetingId: newId("m"), ownerUid: uid, title, ...sch, status: sch.startAt === null ? "draft" : "active",
        version: 1, destination, destinationVersion: destination ? 1 : 0, changedBy: uid, createdAt: t, updatedAt: t,
        audienceVersion: 1, capacity: P.capacity };
      db.meetings.set(m.meetingId, m);
      // TODO(DQ-21): 주최자 닉네임 입력 방식 미정. 임시로 요청의 nickname, 없으면 "주최자".
      db.members.set(memberKey(m.meetingId, uid), { meetingId: m.meetingId, uid, nickname: checkNickname(d.nickname ?? "주최자"),
        role: "owner", status: "active", joinedAt: t, leftAt: null });
      return { meeting: view(m, uid), members: memberList(m.meetingId) };
    },
    listMyMeetings(uid) {
      const mine = [...db.members.values()].filter((x) => x.uid === uid && x.status === "active").map((x) => db.meetings.get(x.meetingId))
        .filter((m) => m && m.status !== "deleted" && m.status !== "deletionPending");
      return { meetings: mine.map((m) => view(m, uid)).sort((a, b) => (a.startAt ?? Infinity) - (b.startAt ?? Infinity) || a.createdAt - b.createdAt) };
    },
    getMeeting(uid, d) {
      const { m } = requireMember(uid, d.meetingId);
      return { meeting: view(m, uid), members: memberList(m.meetingId) };
    },
    /** MEET-3 + MEET-1 수정. 낙관적 잠금: expectedVersion이 현재 버전과 달라야 하면 거절(VERSION_CONFLICT). */
    updateMeeting(uid, d, t) {
      const { m, me } = requireMember(uid, d.meetingId, { write: true });
      requireOwner(me, P.editors);
      if (!Number.isSafeInteger(d.expectedVersion)) throw err("INVALID_ARGUMENT", { field: "expectedVersion", reason: "required" });
      if (d.expectedVersion !== m.version) throw err("VERSION_CONFLICT", { currentVersion: m.version });
      const p = d.patch && typeof d.patch === "object" ? d.patch : {};
      const next = {};
      if ("title" in p) next.title = checkTitle(p.title);
      if ("startAt" in p || "endAt" in p || "timezone" in p) {
        Object.assign(next, checkSchedule({ startAt: "startAt" in p ? p.startAt : m.startAt, endAt: "endAt" in p ? p.endAt : m.endAt,
          timezone: "timezone" in p ? p.timezone : m.timezone }, t));
      }
      if ("destination" in p) next.destination = checkDestination(p.destination);
      const changed = Object.keys(next).filter((k) => stable(next[k]) !== stable(m[k]));
      if (!changed.length) throw err("INVALID_ARGUMENT", { field: "patch", reason: "noChange" });
      for (const k of changed) m[k] = next[k];
      if (changed.includes("destination")) m.destinationVersion += 1;
      if (changed.includes("startAt") && m.startAt !== null) {
        for (const inv of db.invites.values()) if (inv.meetingId === m.meetingId) inv.expiresAt = Math.min(inv.expiresAt, m.startAt);
      }
      // 규칙 5: 목적지·약속 시각 버전이 바뀌면 이전 경로 응답은 폐기 대상이 된다(P0-B의 계산이 version을 비교).
      m.version += 1; m.changedBy = uid; m.updatedAt = t;
      if (m.status === "draft" && m.startAt !== null) m.status = "active";
      // TODO(DQ-23): 시각을 지워 초안으로 되돌리는 것을 허용할지 미정. 지금은 시각 없음을 허용하고 상태만 유지한다.
      return { meeting: view(m, uid), changed };
    },
    createInvite(uid, d, t, ctx) {
      const { m, me } = requireMember(uid, d.meetingId, { write: true });
      requireOwner(me, P.inviters);
      const expiresAt = Math.min(t + P.inviteTtlMs, m.startAt ?? Infinity);
      if (expiresAt <= t) throw err("MEETING_CLOSED");
      const prior = ctx.receipt?.inviteId ? db.invites.get(ctx.receipt.inviteId) : null;
      // 같은 요청 ID 재시도: 원문 토큰을 서버에 남기지 않으므로 같은 초대의 토큰을 새로 바꿔 돌려준다(초대 중복 생성 없음).
      const inv = prior ?? { inviteId: newId("i"), meetingId: m.meetingId, createdBy: uid, createdAt: t, expiresAt,
        revokedAt: null, maxUses: P.inviteMaxUses, usedCount: 0, tokenHash: null };
      inv.tokenHash = ctx.tokenHash;
      db.invites.set(inv.inviteId, inv);
      return { invite: { inviteId: inv.inviteId, token: ctx.token, expiresAt: inv.expiresAt }, _receipt: { inviteId: inv.inviteId } };
    },
    listInvites(uid, d, t) {
      const { m, me } = requireMember(uid, d.meetingId);
      requireOwner(me, P.inviters);
      return { invites: [...db.invites.values()].filter((i) => i.meetingId === m.meetingId)
        .map(({ inviteId, expiresAt, revokedAt, usedCount, maxUses, createdAt }) => ({ inviteId, createdAt, expiresAt, revokedAt, usedCount, maxUses,
          usable: !revokedAt && expiresAt > t && (maxUses === null || usedCount < maxUses) })) };
    },
    revokeInvite(uid, d, t) {
      const { m, me } = requireMember(uid, d.meetingId);
      requireOwner(me, P.inviters);
      const inv = db.invites.get(d.inviteId);
      if (!inv || inv.meetingId !== m.meetingId) throw err("INVALID_ARGUMENT", { field: "inviteId", reason: "required" });
      if (!inv.revokedAt) inv.revokedAt = t; // 기존 멤버는 그대로(링크 철회 ≠ 강퇴)
      return { ok: true };
    },
    /** MEET-2 참여. 유효성 확인과 가입을 한 트랜잭션으로. 이미 멤버면 인원을 늘리지 않고 그대로 돌려준다. */
    joinByInvite(uid, d, t, ctx) {
      const nickname = checkNickname(d.nickname);
      const inv = [...db.invites.values()].find((i) => i.tokenHash === ctx.tokenHash);
      const m = inv ? db.meetings.get(inv.meetingId) : null;
      if (!inv || !m || inv.revokedAt || inv.expiresAt <= t || (m.startAt !== null && t >= m.startAt) || !OPEN_STATUS.has(m.status)) throw err("INVITE_UNAVAILABLE");
      const key = memberKey(m.meetingId, uid), prev = db.members.get(key);
      if (prev?.status === "active") return { meeting: view(m, uid), members: memberList(m.meetingId), already: true };
      if (prev?.status === "removed" && !P.removedCanRejoin) throw err("INVITE_UNAVAILABLE");
      if (inv.maxUses !== null && inv.usedCount >= inv.maxUses) throw err("INVITE_UNAVAILABLE");
      if (activeMembers(m.meetingId).length >= m.capacity) throw err("CAPACITY_FULL");
      // TODO(DQ-25): 주최 승인(requireApproval) 흐름은 미정이라 만들지 않았다.
      db.members.set(key, { meetingId: m.meetingId, uid, nickname, role: "member", status: "active", joinedAt: t, leftAt: null });
      inv.usedCount += 1; m.audienceVersion += 1;
      // 참여는 위치 공유 동의·시간표 등록이 아니다(규칙 2). 공유 세션·개인 일정을 만들지 않는다.
      return { meeting: view(m, uid), members: memberList(m.meetingId), already: false };
    },
    /** MEET-2 나가기. 주최자는 ownerAction("transfer"+transferTo | "end")을 골라야 한다(DQ-24 미정이라 둘 다 지원). */
    leaveMeeting(uid, d, t) {
      const { m, me } = requireMember(uid, d.meetingId);
      if (me.role === "owner") {
        if (d.ownerAction === "transfer") {
          const to = db.members.get(memberKey(m.meetingId, d.transferTo));
          if (!to || to.status !== "active" || to.uid === uid) throw err("INVALID_ARGUMENT", { field: "transferTo", reason: "required" });
          to.role = "owner"; m.ownerUid = to.uid;
        } else if (d.ownerAction === "end") {
          if (OPEN_STATUS.has(m.status)) live.close(m, "ended", t);
          // TODO(DQ-35·DQ-37): 종료 후 읽기 허용·삭제 시점(MEET-9)은 P0-B. 지금은 상태만 ended로 둔다.
        } else throw err("INVALID_ARGUMENT", { field: "ownerAction", reason: "required" });
      }
      live.removeRecipient(m.meetingId, uid);
      me.status = "left"; me.leftAt = t; me.role = "member"; m.audienceVersion += 1;
      // 즉시 접근 철회: 이후 이 uid의 모든 읽기·쓰기는 NOT_MEMBER. 본인 공유 중지는 P0-B(공유 세션이 아직 없음).
      return { left: true, meetingStatus: m.status };
    },
    removeMember(uid, d, t) {
      const { m, me } = requireMember(uid, d.meetingId, { write: true });
      requireOwner(me, "owner");
      const target = db.members.get(memberKey(m.meetingId, d.uid));
      if (!target || target.status !== "active" || target.uid === uid) throw err("INVALID_ARGUMENT", { field: "uid", reason: "required" });
      live.removeRecipient(m.meetingId, target.uid);
      target.status = "removed"; target.leftAt = t; m.audienceVersion += 1;
      return { ok: true };
    },
  };

  // 같은 결과를 돌려줘야 하는(멱등) 쓰기 호출. 읽기 호출은 요청 ID가 필요 없다.
  const IDEMPOTENT = new Set(["createMeeting", "updateMeeting", "createInvite", "joinByInvite", "leaveMeeting", "removeMember"]);
  const TOKEN_IN = new Set(["joinByInvite"]);

  async function call(auth, name, data = {}) {
    if (!Object.hasOwn(handlers, name)) throw err("INVALID_ARGUMENT", { field: "name", reason: "required" });
    const uid = auth?.();
    if (typeof uid !== "string" || !uid) throw err("UNAUTHENTICATED");
    const d = data && typeof data === "object" ? clone(data) : {};
    const ctx = {};
    let rkey = null, fingerprint = null;
    if (IDEMPOTENT.has(name)) {
      checkRequestId(d.requestId);
      rkey = `${uid}:${name}:${d.requestId}`;
      const { requestId, ...rest } = d;
      fingerprint = await sha256(stable(rest)); // 토큰 원문이 섞여도 영수증에는 해시만 남는다
    }
    if (TOKEN_IN.has(name)) {
      if (typeof d.token !== "string" || !TOKEN.test(d.token)) throw err("INVITE_UNAVAILABLE");
      ctx.tokenHash = await sha256(d.token);
    }
    if (name === "createInvite") { ctx.token = newToken(); ctx.tokenHash = await sha256(ctx.token); }
    await latency();
    // ---- 여기부터 await 없음: 한 트랜잭션 ----
    const t = now();
    live.sweep(t);
    const receipt = rkey ? db.receipts.get(rkey) : null;
    if (receipt && receipt.fingerprint !== fingerprint) throw err("INVALID_ARGUMENT", { field: "requestId", reason: "requestIdReused" });
    if (receipt && name !== "createInvite") {
      // 재시도: 같은 결과. 나갔거나 권한을 잃었으면 지금 상태를 다시 검사한다.
      if (name !== "leaveMeeting") requireMember(uid, receipt.meetingId, { write: name !== "createMeeting" });
      return clone(receipt.result);
    }
    ctx.receipt = receipt?.data ?? null;
    const out = handlers[name](uid, d, t, ctx);
    const { _receipt, ...result } = out;
    // TODO(DQ-37): 처리 영수증(R7) 보관 기한 미정. 모의 서버는 지우지 않는다.
    if (rkey) db.receipts.set(rkey, { fingerprint, at: t, meetingId: result.meeting?.meetingId ?? d.meetingId ?? null,
      data: _receipt ?? null, result: name === "createInvite" ? null : clone(result) });
    return clone(result);
  }

  return {
    /** uid로 로그인한 사용자의 백엔드 연결. getUid는 인증 상태가 바뀌어도 매 호출 다시 읽는다. */
    runDeletion: live.runDeletion,
    connect(getUid) { return { call: (name, data) => call(getUid, name, data) }; },
    asUser(uid) { return { call: (name, data) => call(() => uid, name, data) }; },
    /** 시험용: 내부 표를 복사해 본다(실제 서버에는 없는 기능). */
    inspect() {
      return { meetings: clone([...db.meetings.values()]), members: clone([...db.members.values()]),
        shareSessions: clone([...db.shareSessions.values()]), liveLocations: clone([...db.liveLocations.values()]),
        arrivalSummaries: clone([...db.arrivalSummaries.values()]), statusSignals: clone([...db.statusSignals.values()]),
        statusReceipts: clone([...db.statusReceipts.values()]), deletionJobs: clone([...db.deletionJobs.values()]),
        invites: clone([...db.invites.values()]), receipts: clone([...db.receipts.entries()]), collections: Object.keys(db) };
    },
  };
}
