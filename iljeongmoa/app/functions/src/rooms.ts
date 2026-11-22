import { createHash, randomBytes } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { hasForbiddenChar } from "./displayName";
import { asPlainObject, needUid, ServerError } from "./errors";
import { generateInviteCode, formatInviteCode, hashInviteCode, normalizeInviteCode } from "./invite";
import { DEV_SALT, rateKeys, reserveAttempt, settleAttempt } from "./rateLimit";
import { runRoomTx } from "./txRetry";

/**
 * PRD_v3 ROOM-1·ROOM-2: createRoom · createInvite · previewInvite · joinRoom.
 * Firebase 함수 런타임에 의존하지 않는다(Admin Firestore만). 호출자 정보(uid·App Check·IP)는 래퍼(index.ts)가 ctx로 넘긴다.
 * 서버는 규칙을 우회하므로 각 함수 안에서 uid·역할 검사를 직접 한다(8.3).
 */

// TODO(DQ-5): 방 최대 인원·사용자당 방 수 확정 전 제안값.
export const MAX_MEMBERS = 30;
export const MAX_ROOMS_PER_USER = 20;
export const ROOM_NAME_MAX = 30;
export const INVITE_TTL_DAYS = [1, 7, 30] as const; // DQ-24: 기본 7일 [제안]
export const DEFAULT_INVITE_TTL_DAYS = 7;

export interface CallContext {
  uid?: string | null;
  /** App Check 검증을 통과한 앱 정보. 토큰이 없거나 무효면 없다. */
  app?: { appId: string } | null;
  /** 호출 요청의 원본 요청에서 읽은 IP(래퍼가 채운다). */
  ip?: string | null;
  /** 로그인 토큰의 auth_time(초). 최근 재인증 검사용(deleteAccount). 래퍼가 채운다. */
  authTime?: number | null;
}
export interface RoomDeps {
  db: Firestore;
  now?: () => Date;
  /** 기본 true. 에뮬레이터 개발에서만 index.ts가 false로 둔다. */
  requireAppCheck?: boolean;
  /** rateLimits 문서 ID용 HMAC 키. TODO(DQ-35) */
  salt?: string;
  maxMembers?: number;
  maxRoomsPerUser?: number;
}

type Visibility = "busy" | "title";
const nowOf = (d: RoomDeps) => d.now?.() ?? new Date();
const saltOf = (d: RoomDeps) => d.salt ?? process.env.RATE_LIMIT_SALT ?? DEV_SALT;
const maxMembersOf = (d: RoomDeps) => d.maxMembers ?? MAX_MEMBERS;
const maxRoomsOf = (d: RoomDeps) => d.maxRoomsPerUser ?? MAX_ROOMS_PER_USER;

/** 방장 화면용 초대 ID: 무작위 128비트(hex 32자). 코드 해시(문서 키)와 무관해서 노출돼도 코드를 추측할 수 없다. */
const newPublicInviteId = (): string => randomBytes(16).toString("hex");
const REQUEST_ID =/^[A-Za-z0-9_-]{8,128}$/;
const ROOM_ID = /^[A-Za-z0-9_-]{1,64}$/;
const invalidInvite = () => new ServerError("INVITE_INVALID", "초대가 만료됐거나 올바르지 않다");

function requestIdOf(d: Record<string, unknown>): string {
  if (typeof d.requestId !== "string" || !REQUEST_ID.test(d.requestId)) throw new ServerError("INVALID_ARGUMENT", "requestId 형식이 올바르지 않다");
  return d.requestId;
}
function requireApp(deps: RoomDeps, ctx: CallContext): void {
  if (deps.requireAppCheck !== false && !ctx.app) {
    throw new ServerError("APP_CHECK_REQUIRED", "앱을 최신 버전으로 업데이트해 달라");
  }
}

export function parseRoomName(raw: unknown): string {
  const bad = () => new ServerError("INVALID_ARGUMENT", "방 이름은 줄바꿈·제어문자 없이 1~30자여야 한다");
  if (typeof raw !== "string" || hasForbiddenChar(raw)) throw bad();
  const v = raw.normalize("NFC").trim();
  if (!v || [...v].length > ROOM_NAME_MAX) throw bad();
  return v;
}

/** 같은 uid·requestId는 항상 같은 방 ID가 된다(중복 방 방지, ROOM-1 규칙 6). */
export const roomIdFor = (uid: string, requestId: string): string =>
  "r_" + createHash("sha256").update(`${uid}:${requestId}`).digest("hex").slice(0, 20);

/**
 * 방 수 상한(DQ-5)에 들어가는 "참여 중인" 방 수. PRD 4.2·ROOM-1 규칙 5는 "참여 방 수"라고만 하고 닫힌 방을 세는지 말하지 않는다.
 * 닫힌 방은 더 이상 참여·사용할 수 없고 roomIndex에는 목록에서 지울 때까지 남으므로 상한에서 뺀다(방 문서가 없는 색인도 뺀다).
 * 색인 수가 상한 미만이면 방 문서를 읽지 않는다(상한에 닿을 수 없다).
 */
async function activeRoomCount(t: FirebaseFirestore.Transaction, db: Firestore, index: FirebaseFirestore.QuerySnapshot, maxRooms: number): Promise<number> {
  if (index.size < maxRooms) return index.size;
  const rooms = await Promise.all(index.docs.map((i) => t.get(db.doc(`rooms/${i.id}`))));
  return rooms.filter((r) => r.exists && r.data()!.status === "active").length;
}

const initialSharing =(visibility: Visibility) => ({ state: "off", visibility, generation: 0, publishedAt: null });

// ---------------------------------------------------------------- createRoom
export async function handleCreateRoom(deps: RoomDeps, ctx: CallContext, data: unknown) {
  const uid = needUid(ctx.uid);
  const d = asPlainObject(data, ["requestId", "name", "defaultVisibility"]);
  const requestId = requestIdOf(d);
  const name = parseRoomName(d.name);
  const visibility = d.defaultVisibility === undefined ? "busy" : d.defaultVisibility;
  if (visibility !== "busy" && visibility !== "title") throw new ServerError("INVALID_ARGUMENT", "defaultVisibility는 busy 또는 title이다");
  const roomId = roomIdFor(uid, requestId);
  const now = nowOf(deps);
  const { db } = deps;
  const maxRooms = maxRoomsOf(deps);

  return runRoomTx(db, async (t) => {
    const roomRef = db.doc(`rooms/${roomId}`);
    const existing = await t.get(roomRef);
    if (existing.exists) {
      const r = existing.data()!;
      return { roomId, name: r.name as string, defaultVisibility: r.defaultVisibility as Visibility, maxMembers: r.maxMembers as number, created: false };
    }
    const [user, index] = await Promise.all([t.get(db.doc(`users/${uid}`)), t.get(db.collection(`users/${uid}/roomIndex`))]);
    if (!user.exists) throw new ServerError("FAILED_PRECONDITION", "사용자 문서가 아직 없다(첫 로그인 생성 먼저)");
    if ((await activeRoomCount(t, db, index, maxRooms)) >= maxRooms) throw new ServerError("RESOURCE_EXHAUSTED", "참여할 수 있는 방 수 상한이다", { reason: "ROOM_LIMIT", limit: maxRooms });
    const maxMembers = maxMembersOf(deps);

    t.create(roomRef, {
      name,
      ownerUid: uid,
      status: "active",
      defaultVisibility: visibility,
      timezone: "Asia/Seoul",
      memberCount: 1,
      sharingCount: 0,
      maxMembers,
      nextMeetup: null,
      upcomingMeetupCount: 0,
      createdAt: now,
      updatedAt: now,
      closedAt: null,
    });
    t.create(db.doc(`rooms/${roomId}/members/${uid}`), {
      uid,
      role: "owner",
      displayName: user.data()!.displayName,
      joinedAt: now,
      sharing: initialSharing(visibility),
    });
    t.create(db.doc(`users/${uid}/roomIndex/${roomId}`), { roomId, name, role: "owner", joinedAt: now });
    return { roomId, name, defaultVisibility: visibility as Visibility, maxMembers, created: true };
  });
}

// ---------------------------------------------------------------- createInvite
export async function handleCreateInvite(deps: RoomDeps, ctx: CallContext, data: unknown) {
  const uid = needUid(ctx.uid);
  requireApp(deps, ctx);
  const d = asPlainObject(data, ["roomId", "ttlDays"]);
  if (typeof d.roomId !== "string" || !ROOM_ID.test(d.roomId)) throw new ServerError("INVALID_ARGUMENT", "roomId 형식이 올바르지 않다");
  const ttlDays = d.ttlDays === undefined ? DEFAULT_INVITE_TTL_DAYS : d.ttlDays;
  if (!(INVITE_TTL_DAYS as readonly unknown[]).includes(ttlDays)) throw new ServerError("INVALID_ARGUMENT", "ttlDays는 1·7·30 중 하나다");
  const now = nowOf(deps);
  const { db } = deps;
  const roomId = d.roomId;

  const [room, member] = await Promise.all([db.doc(`rooms/${roomId}`).get(), db.doc(`rooms/${roomId}/members/${uid}`).get()]);
  // 방이 없는 경우와 방장이 아닌 경우를 구별하지 않는다.
  if (!room.exists || !member.exists || room.data()!.ownerUid !== uid || member.data()!.role !== "owner") {
    throw new ServerError("PERMISSION_DENIED", "방장만 초대를 만들 수 있다");
  }
  if (room.data()!.status !== "active") throw new ServerError("ROOM_CLOSED", "닫힌 방이다");

  const expiresAt = new Date(now.getTime() + (ttlDays as number) * 24 * 60 * 60 * 1000);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateInviteCode();
    const inviteId = newPublicInviteId();
    try {
      await db.doc(`invites/${hashInviteCode(code)}`).create({ roomId, publicId: inviteId, createdBy: uid, createdAt: now, expiresAt, revoked: false, useCount: 0, maxUses: null });
    } catch (e) {
      if ((e as { code?: number }).code === 6) continue; // ALREADY_EXISTS: 해시 충돌이면 다시 뽑는다
      throw e;
    }
    // 원문 코드는 이 응답에만 있다.
    return { inviteId, code, codeDisplay: formatInviteCode(code), expiresAt: expiresAt.toISOString(), ttlDays: ttlDays as number };
  }
  throw new ServerError("FAILED_PRECONDITION", "초대 코드를 만들지 못했다. 다시 시도해 달라");
}

// ---------------------------------------------------------------- preview / join 공통
/** 초대 코드로 초대 문서를 찾고 유효성만 확인한다. 없음·형식 오류·만료·철회·사용 횟수 소진은 모두 INVITE_INVALID. */
type Snap = FirebaseFirestore.DocumentSnapshot;
function checkInvite(snap: Snap, now: Date): { roomId: string } {
  const v = snap.exists ? snap.data()! : null;
  if (!v || v.revoked === true || (v.expiresAt?.toMillis?.() ?? 0) <= now.getTime() || (v.maxUses != null && (v.useCount ?? 0) >= v.maxUses)) {
    throw invalidInvite();
  }
  return { roomId: v.roomId as string };
}

/**
 * previewInvite·joinRoom 공통 틀: 로그인 → App Check → 입력 → 시도 제한 확인 → 본체 → (코드가 틀렸으면) 실패 기록.
 * 실패로 세는 것은 INVITE_INVALID(추측 시도)뿐이다. 성공·방 가득 참 등은 세지 않는다.
 */
async function guarded<T>(deps: RoomDeps, ctx: CallContext, data: unknown, keys: string[], body: (uid: string, code: string, d: Record<string, unknown>) => Promise<T>): Promise<T> {
  const uid = needUid(ctx.uid);
  requireApp(deps, ctx);
  const d = asPlainObject(data, keys);
  if (typeof d.code !== "string") throw new ServerError("INVALID_ARGUMENT", "code가 필요하다");
  if (keys.includes("requestId")) requestIdOf(d);
  const now = nowOf(deps);
  const rk = rateKeys(uid, ctx.ip);
  const salt = saltOf(deps);
  const reservation = await reserveAttempt(deps.db, salt, rk, now); // 차단 확인 + 자리 예약(한 트랜잭션)
  let failed = false;
  try {
    const code = normalizeInviteCode(d.code);
    if (!code) throw invalidInvite(); // 형식이 틀린 코드도 없는 코드와 똑같이 취급(시도로 센다)
    return await body(uid, code, d);
  } catch (e) {
    failed = e instanceof ServerError && e.code === "INVITE_INVALID";
    throw e;
  } finally {
    // 정산이 실패하면(드묾) 예약이 창이 끝날 때까지 남아 더 보수적으로 막힐 뿐이다.
    await settleAttempt(deps.db, salt, rk, reservation, failed, nowOf(deps)).catch(() => undefined);
  }
}

// ---------------------------------------------------------------- previewInvite
export async function handlePreviewInvite(deps: RoomDeps, ctx: CallContext, data: unknown) {
  const { db } = deps;
  const now = nowOf(deps);
  return guarded(deps, ctx, data, ["code"], async (uid, code) => {
    const invite = await db.doc(`invites/${hashInviteCode(code)}`).get();
    const { roomId } = checkInvite(invite, now);
    const room = await db.doc(`rooms/${roomId}`).get();
    if (!room.exists) throw invalidInvite();
    const r = room.data()!;
    if (r.status !== "active") throw new ServerError("ROOM_CLOSED", "닫힌 방이다");
    const [owner, me] = await Promise.all([db.doc(`rooms/${roomId}/members/${r.ownerUid}`).get(), db.doc(`rooms/${roomId}/members/${uid}`).get()]);
    // 멤버 명단·시간표는 참여 전에 보여 주지 않는다. 이름·인원·공개 범위만.
    return {
      roomName: r.name as string,
      ownerName: (owner.data()?.displayName as string | undefined) ?? "",
      memberCount: r.memberCount as number,
      maxMembers: r.maxMembers as number,
      defaultVisibility: r.defaultVisibility as Visibility,
      expiresAt: invite.data()!.expiresAt.toDate().toISOString() as string,
      alreadyMember: me.exists,
    };
  });
}

// ---------------------------------------------------------------- joinRoom
export async function handleJoinRoom(deps: RoomDeps, ctx: CallContext, data: unknown) {
  const { db } = deps;
  const now = nowOf(deps);
  const maxRooms = maxRoomsOf(deps);
  return guarded(deps, ctx, data, ["requestId", "code"], (uid, code) =>
    runRoomTx(db, async (t) => {
      const inviteRef = db.doc(`invites/${hashInviteCode(code)}`);
      const invite = await t.get(inviteRef);
      const { roomId } = checkInvite(invite, now);
      const roomRef = db.doc(`rooms/${roomId}`);
      const memberRef = db.doc(`rooms/${roomId}/members/${uid}`);
      const [room, member, ban, user, index] = await Promise.all([
        t.get(roomRef),
        t.get(memberRef),
        t.get(db.doc(`rooms/${roomId}/bans/${uid}`)),
        t.get(db.doc(`users/${uid}`)),
        t.get(db.collection(`users/${uid}/roomIndex`)),
      ]);
      if (!room.exists) throw invalidInvite();
      const r = room.data()!;
      if (r.status !== "active") throw new ServerError("ROOM_CLOSED", "닫힌 방이다");
      if (member.exists) return { roomId, alreadyMember: true }; // 멱등: 쓰지 않는다
      if (ban.exists) throw new ServerError("BANNED", "이 방에 다시 참여하려면 방장에게 문의해 달라"); // TODO(DQ-26)
      if (!user.exists) throw new ServerError("FAILED_PRECONDITION", "사용자 문서가 아직 없다(첫 로그인 생성 먼저)");
      if ((await activeRoomCount(t, db, index, maxRooms)) >= maxRooms) throw new ServerError("RESOURCE_EXHAUSTED", "참여할 수 있는 방 수 상한이다", { reason: "ROOM_LIMIT", limit: maxRooms });
      // 방 문서 값(maxMembers)이 기준이다. 없으면(비정상) 서버 기본값.
      const cap = typeof r.maxMembers === "number" ? r.maxMembers : maxMembersOf(deps);
      if ((r.memberCount as number) >= cap) throw new ServerError("ROOM_FULL", "방 인원이 가득 찼다", { maxMembers: cap });

      t.create(memberRef, {
        uid,
        role: "member",
        displayName: user.data()!.displayName,
        joinedAt: now,
        sharing: initialSharing(r.defaultVisibility as Visibility),
      });
      t.create(db.doc(`users/${uid}/roomIndex/${roomId}`), { roomId, name: typeof r.name === "string" ? r.name : "", role: "member", joinedAt: now });
      t.update(roomRef, { memberCount: (r.memberCount as number) + 1, updatedAt: now });
      t.update(inviteRef, { useCount: ((invite.data()!.useCount as number) ?? 0) + 1 });
      return { roomId, alreadyMember: false };
    }),
  );
}
