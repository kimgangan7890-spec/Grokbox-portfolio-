import type { Firestore } from "firebase-admin/firestore";
import { asPlainObject, needUid, ServerError } from "./errors";
import { parseRoomName, type CallContext, type RoomDeps } from "./rooms";
import { runRoomTx } from "./txRetry";

/**
 * PRD_v3 ROOM-4·5·6 / 4.16 / 9.6: leaveRoom · removeMember · transferOwnership · closeRoom · revokeInvite.
 * Firebase 함수 런타임에 의존하지 않는다(Admin Firestore만). 서버는 규칙을 우회하므로 역할 검사를 직접 한다(8.3).
 *
 * 원칙
 *  - 멤버 문서·roomIndex·memberCount·freeBusy·titles는 한 트랜잭션(참여와 겹쳐도 memberCount 일관).
 *    sharingCount는 줄이지 않는다(sharingCount.ts 트리거가 공유 중 멤버를 다시 센다). 방을 닫을 때만 0으로 쓴다(트리거도 닫힌 방은 0).
 *  - 약속 하위 notes 삭제(개수 제한 없음)는 트랜잭션 뒤에 한다. 멤버 문서가 이미 없으므로 규칙이 새 메모 쓰기를 막는다.
 *    뒷정리는 멱등이라, 중간에 실패해도 같은 호출을 다시 하면 이어서 지운다.
 *  - 방 없음·멤버 아님·방장 아님은 구별하지 않고 PERMISSION_DENIED(방 존재 여부를 드러내지 않는다).
 */

const ROOM_ID = /^[A-Za-z0-9_-]{1,64}$/;
const UID = /^[A-Za-z0-9_-]{1,128}$/;
const INVITE_ID = /^[0-9a-f]{32}$/; // 방장 화면용 무작위 ID(rooms.ts newPublicInviteId). 코드 해시(문서 키)와 다르다.
const nowOf = (d: RoomDeps) => d.now?.() ?? new Date();
const denied = (msg = "권한이 없다") => new ServerError("PERMISSION_DENIED", msg);

function roomIdOf(d: Record<string, unknown>): string {
  if (typeof d.roomId !== "string" || !ROOM_ID.test(d.roomId)) throw new ServerError("INVALID_ARGUMENT", "roomId 형식이 올바르지 않다");
  return d.roomId;
}
function uidOf(raw: unknown, field: string): string {
  if (typeof raw !== "string" || !UID.test(raw)) throw new ServerError("INVALID_ARGUMENT", `${field} 형식이 올바르지 않다`);
  return raw;
}

// ---------------------------------------------------------------- 뒷정리(멱등)
/** 한 사람의 약속 메모 `meetups/*\/notes/{uid}` 삭제. 없는 문서 삭제는 무해하다. */
export async function deleteUserNotes(db: Firestore, roomId: string, uid: string): Promise<void> {
  const meetups = await db.collection(`rooms/${roomId}/meetups`).select().get();
  const writer = db.bulkWriter();
  for (const m of meetups.docs) writer.delete(m.ref.collection("notes").doc(uid));
  await writer.close();
}

/** 닫힌 방: 모든 freeBusy·titles·notes 삭제, 남은 초대 철회. 멱등. */
async function purgeRoomShared(db: Firestore, roomId: string, now: Date): Promise<void> {
  await db.recursiveDelete(db.collection(`rooms/${roomId}/freeBusy`));
  await db.recursiveDelete(db.collection(`rooms/${roomId}/titles`));
  const meetups = await db.collection(`rooms/${roomId}/meetups`).select().get();
  for (const m of meetups.docs) await db.recursiveDelete(m.ref.collection("notes"));
  const invites = await db.collection("invites").where("roomId", "==", roomId).where("revoked", "==", false).get();
  const writer = db.bulkWriter();
  for (const i of invites.docs) writer.update(i.ref, { revoked: true, revokedAt: now });
  await writer.close();
}

type Tx = FirebaseFirestore.Transaction;

/**
 * 트랜잭션 안에서 대상 멤버를 지운다(읽기 단계). 쓰기는 반환된 apply()가 한다.
 * leaveRoom·removeMember 공통: 멤버 문서, roomIndex, freeBusy, titles 삭제, memberCount 감소. sharingCount는 트리거가 맞춘다.
 */
function planRemoval(db: Firestore, roomId: string, uid: string, room: FirebaseFirestore.DocumentSnapshot, member: FirebaseFirestore.DocumentSnapshot, now: Date) {
  const r = room.data()!;
  return (t: Tx, extraRoom: Record<string, unknown> = {}) => {
    t.delete(member.ref);
    t.delete(db.doc(`users/${uid}/roomIndex/${roomId}`));
    t.delete(db.doc(`rooms/${roomId}/freeBusy/${uid}`));
    t.delete(db.doc(`rooms/${roomId}/titles/${uid}`));
    // sharingCount는 여기서 줄이지 않는다: 멤버 문서 삭제를 보고 트리거(sharingCount.ts onMemberWritten)가 다시 세어 맞춘다(이중 감소 방지).
    t.update(room.ref, {
      memberCount: Math.max(0, (r.memberCount as number) - 1),
      updatedAt: now,
      ...extraRoom,
    });
  };
}

// ---------------------------------------------------------------- leaveRoom
/** 나가기 본체(ID 검사는 호출자 몫). leaveRoom과 deleteAccount(account.ts)가 함께 쓴다. */
export async function leaveCore(db: Firestore, roomId: string, uid: string, now: Date) {
  const out = await runRoomTx(db, async (t) => {
    const roomRef = db.doc(`rooms/${roomId}`);
    const [room, member] = await Promise.all([t.get(roomRef), t.get(db.doc(`rooms/${roomId}/members/${uid}`))]);
    if (!room.exists) return { left: false, closed: false, roomExists: false };
    if (!member.exists) return { left: false, closed: false, roomExists: true }; // 이미 나갔다: 멱등(남은 메모만 정리)
    const r = room.data()!;
    const plan = planRemoval(db, roomId, uid, room, member, now);
    const isOwner = r.ownerUid === uid;
    if (r.status === "closed") { // 닫힌 방은 소유권 이전 없이 나갈 수 있다(목록에서 지우기)
      plan(t);
      return { left: true, closed: true, roomExists: true };
    }
    if (isOwner) {
      if ((r.memberCount as number) > 1) {
        throw new ServerError("OWNER_MUST_TRANSFER", "나가기 전에 새 방장을 골라 달라");
      }
      // 마지막 멤버(방장)가 나가면 방 닫기와 같다(ROOM-4 규칙 6).
      plan(t, { status: "closed", closedAt: now, sharingCount: 0 });
      return { left: true, closed: true, roomExists: true };
    }
    plan(t);
    return { left: true, closed: false, roomExists: true };
  });

  if (out.roomExists) {
    await deleteUserNotes(db, roomId, uid);
    if (out.closed) await purgeRoomShared(db, roomId, now);
  }
  return out;
}

export async function handleLeaveRoom(deps: RoomDeps, ctx: CallContext, data: unknown) {
  const uid = needUid(ctx.uid);
  const d = asPlainObject(data, ["roomId"]);
  const roomId = roomIdOf(d);
  const out = await leaveCore(deps.db, roomId, uid, nowOf(deps));
  return { roomId, left: out.left, closed: out.closed };
}

// ---------------------------------------------------------------- removeMember
export async function handleRemoveMember(deps: RoomDeps, ctx: CallContext, data: unknown) {
  const uid = needUid(ctx.uid);
  const d = asPlainObject(data, ["roomId", "uid"]);
  const roomId = roomIdOf(d);
  const target = uidOf(d.uid, "uid");
  const { db } = deps;
  const now = nowOf(deps);

  const removed = await runRoomTx(db, async (t) => {
    const roomRef = db.doc(`rooms/${roomId}`);
    const [room, me, tm, ban] = await Promise.all([
      t.get(roomRef),
      t.get(db.doc(`rooms/${roomId}/members/${uid}`)),
      t.get(db.doc(`rooms/${roomId}/members/${target}`)),
      t.get(db.doc(`rooms/${roomId}/bans/${target}`)),
    ]);
    if (!room.exists || !me.exists || room.data()!.ownerUid !== uid || me.data()!.role !== "owner") throw denied("방장만 내보낼 수 있다");
    if (room.data()!.status !== "active") throw new ServerError("ROOM_CLOSED", "닫힌 방이다");
    if (target === uid) throw new ServerError("INVALID_ARGUMENT", "자기 자신은 내보낼 수 없다. 나가기를 써 달라");
    if (!tm.exists) {
      if (ban.exists) return false; // 이미 내보냈다: 멱등(남은 메모만 정리)
      throw new ServerError("FAILED_PRECONDITION", "방 멤버가 아니다");
    }
    planRemoval(db, roomId, target, room, tm, now)(t);
    // TODO(DQ-26): 재참여 정책. 기본은 재참여 거절 [제안]이라 bans에 기록한다(joinRoom이 BANNED로 거절).
    t.set(ban.ref, { uid: target, bannedAt: now, bannedBy: uid });
    return true;
  });
  await deleteUserNotes(db, roomId, target);
  return { roomId, uid: target, removed };
}

// ---------------------------------------------------------------- transferOwnership
/** 소유권 이전 본체. transferOwnership과 deleteAccount가 함께 쓴다. */
export async function transferCore(db: Firestore, roomId: string, uid: string, toUid: string, now: Date) {
  return runRoomTx(db, async (t) => {
    const roomRef = db.doc(`rooms/${roomId}`);
    const [room, me, to] = await Promise.all([t.get(roomRef), t.get(db.doc(`rooms/${roomId}/members/${uid}`)), t.get(db.doc(`rooms/${roomId}/members/${toUid}`))]);
    if (!room.exists || !me.exists || room.data()!.ownerUid !== uid || me.data()!.role !== "owner") throw denied("방장만 소유권을 넘길 수 있다");
    if (room.data()!.status !== "active") throw new ServerError("ROOM_CLOSED", "닫힌 방이다");
    if (toUid === uid) throw new ServerError("INVALID_ARGUMENT", "다른 멤버를 골라 달라");
    if (!to.exists) throw new ServerError("FAILED_PRECONDITION", "대상이 방 멤버가 아니다");
    t.update(roomRef, { ownerUid: toUid, updatedAt: now });
    t.update(me.ref, { role: "member" });
    t.update(to.ref, { role: "owner" });
    // merge: 색인 문서가 없어도 쓰기가 실패하지 않게(roomId를 같이 써서 빈 껍데기 문서가 되지 않게 한다).
    t.set(db.doc(`users/${uid}/roomIndex/${roomId}`), { roomId, role: "member" }, { merge: true });
    t.set(db.doc(`users/${toUid}/roomIndex/${roomId}`), { roomId, role: "owner" }, { merge: true });
    return { roomId, ownerUid: toUid };
  });
}

export async function handleTransferOwnership(deps: RoomDeps, ctx: CallContext, data: unknown) {
  const uid = needUid(ctx.uid);
  const d = asPlainObject(data, ["roomId", "toUid"]);
  const roomId = roomIdOf(d);
  const toUid = uidOf(d.toUid, "toUid");
  return transferCore(deps.db, roomId, uid, toUid, nowOf(deps));
}

// ---------------------------------------------------------------- closeRoom
/** 방 닫기 본체. confirm이 undefined면 확인 이름 검사를 하지 않는다(deleteAccount의 방장 방 닫기). 방장 검사는 항상 한다. */
export async function closeCore(db: Firestore, roomId: string, uid: string, now: Date, confirm?: string) {
  const alreadyClosed = await runRoomTx(db, async (t) => {
    const roomRef = db.doc(`rooms/${roomId}`);
    const [room, me] = await Promise.all([t.get(roomRef), t.get(db.doc(`rooms/${roomId}/members/${uid}`))]);
    if (!room.exists || !me.exists || room.data()!.ownerUid !== uid || me.data()!.role !== "owner") throw denied("방장만 방을 닫을 수 있다");
    const r = room.data()!;
    if (confirm !== undefined && confirm !== r.name) throw new ServerError("INVALID_ARGUMENT", "방 이름이 다르다", { reason: "CONFIRM_NAME_MISMATCH" });
    if (r.status === "closed") return true; // 멱등: 뒷정리만 다시
    // sharingCount 0: 공유 데이터가 모두 지워지므로 요약도 0(멤버 문서의 sharing.state는 보관 기간 동안 그대로 둔다).
    t.update(roomRef, { status: "closed", closedAt: now, sharingCount: 0, updatedAt: now });
    return false;
  });
  // 상태가 closed로 커밋된 뒤라 joinRoom은 이미 거절된다. 아래는 멱등 뒷정리다.
  await purgeRoomShared(db, roomId, now);
  return { roomId, closed: true, alreadyClosed };
}

export async function handleCloseRoom(deps: RoomDeps, ctx: CallContext, data: unknown) {
  const uid = needUid(ctx.uid);
  const d = asPlainObject(data, ["roomId", "confirmName"]);
  const roomId = roomIdOf(d);
  if (typeof d.confirmName !== "string") throw new ServerError("INVALID_ARGUMENT", "confirmName이 필요하다");
  return closeCore(deps.db, roomId, uid, nowOf(deps), d.confirmName.normalize("NFC").trim());
}

// ---------------------------------------------------------------- revokeInvite
export async function handleRevokeInvite(deps: RoomDeps, ctx: CallContext, data: unknown) {
  const uid = needUid(ctx.uid);
  const d = asPlainObject(data, ["roomId", "inviteId"]);
  const roomId = roomIdOf(d);
  if (typeof d.inviteId !== "string" || !INVITE_ID.test(d.inviteId)) throw new ServerError("INVALID_ARGUMENT", "inviteId 형식이 올바르지 않다");
  const { db } = deps;
  const now = nowOf(deps);

  return runRoomTx(db, async (t) => {
    // 이 방의 초대 중에서만 찾는다: 다른 방의 초대는 없는 초대와 같게 다룬다.
    const [room, me, found] = await Promise.all([
      t.get(db.doc(`rooms/${roomId}`)),
      t.get(db.doc(`rooms/${roomId}/members/${uid}`)),
      t.get(db.collection("invites").where("roomId", "==", roomId).where("publicId", "==", d.inviteId).limit(1)),
    ]);
    if (!room.exists || !me.exists || room.data()!.ownerUid !== uid || me.data()!.role !== "owner") throw denied("방장만 초대를 철회할 수 있다");
    const invite = found.docs[0];
    if (!invite) throw new ServerError("INVITE_INVALID", "초대를 찾을 수 없다");
    const inviteId = d.inviteId as string;
    if (invite.data().revoked === true) return { inviteId, revoked: true, alreadyRevoked: true };
    t.update(invite.ref, { revoked: true, revokedAt: now });
    return { inviteId, revoked: true, alreadyRevoked: false };
  });
}

// ---------------------------------------------------------------- listInvites
/**
 * 방장 전용: 이 방의 활성 초대(철회되지 않았고 만료 전이며 사용 횟수가 남은 것). 화면을 나갔다 와도 철회할 수 있게 한다(S-18).
 * 응답에는 코드 원문도 코드 해시(문서 키)도 없다. inviteId는 무작위 공개 ID(publicId)다.
 * 닫힌 방은 모든 초대가 철회돼 있어 빈 목록이다.
 */
export async function handleListInvites(deps: RoomDeps, ctx: CallContext, data: unknown) {
  const uid = needUid(ctx.uid);
  const d = asPlainObject(data, ["roomId"]);
  const roomId = roomIdOf(d);
  const { db } = deps;
  const now = nowOf(deps);

  const [room, me] = await Promise.all([db.doc(`rooms/${roomId}`).get(), db.doc(`rooms/${roomId}/members/${uid}`).get()]);
  if (!room.exists || !me.exists || room.data()!.ownerUid !== uid || me.data()!.role !== "owner") throw denied("방장만 초대 목록을 볼 수 있다");

  // 복합 색인: invites(roomId, revoked, expiresAt) — PRD 7.11 색인 표.
  const snap = await db.collection("invites").where("roomId", "==", roomId).where("revoked", "==", false).where("expiresAt", ">", now).orderBy("expiresAt").limit(100).get();
  const iso = (v: unknown): string => (v as FirebaseFirestore.Timestamp).toDate().toISOString();
  const invites = snap.docs
    .map((s) => s.data())
    .filter((v) => typeof v.publicId === "string" && !(v.maxUses != null && (v.useCount ?? 0) >= v.maxUses))
    .map((v) => ({
      inviteId: v.publicId as string,
      createdAt: iso(v.createdAt),
      expiresAt: iso(v.expiresAt),
      maxUses: (v.maxUses ?? null) as number | null,
      useCount: (v.useCount ?? 0) as number,
      revoked: false,
    }))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)); // 최근 것 먼저
  return { roomId, invites };
}

// ---------------------------------------------------------------- renameRoom
/**
 * 방 이름 변경(방장). 방 이름 사본이 있는 모든 멤버의 users/{uid}/roomIndex/{roomId}.name을 같은 트랜잭션에서 갱신한다(PRD 7.4).
 * 규칙(firestore.rules)은 방장의 직접 이름 변경을 거절한다(T-56). 방 이름은 이 함수로만 바꾼다(색인 사본 갱신 때문).
 */
export async function handleRenameRoom(deps: RoomDeps, ctx: CallContext, data: unknown) {
  const uid = needUid(ctx.uid);
  const d = asPlainObject(data, ["roomId", "name"]);
  const roomId = roomIdOf(d);
  const name = parseRoomName(d.name);
  const { db } = deps;
  const now = nowOf(deps);

  return runRoomTx(db, async (t) => {
    const roomRef = db.doc(`rooms/${roomId}`);
    const [room, me, members] = await Promise.all([t.get(roomRef), t.get(db.doc(`rooms/${roomId}/members/${uid}`)), t.get(db.collection(`rooms/${roomId}/members`))]);
    if (!room.exists || !me.exists || room.data()!.ownerUid !== uid || me.data()!.role !== "owner") throw denied("방장만 방 이름을 바꿀 수 있다");
    if (room.data()!.status !== "active") throw new ServerError("ROOM_CLOSED", "닫힌 방이다");
    if (room.data()!.name === name) return { roomId, name, changed: false }; // 멱등
    t.update(roomRef, { name, updatedAt: now });
    for (const m of members.docs) t.set(db.doc(`users/${m.id}/roomIndex/${roomId}`), { roomId, name }, { merge: true });
    return { roomId, name, changed: true };
  });
}
