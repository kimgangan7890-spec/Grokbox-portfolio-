import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { asPlainObject, needUid, ServerError } from "./errors";
import { closeCore, deleteUserNotes, leaveCore, transferCore } from "./roomAdmin";
import type { CallContext } from "./rooms";

/**
 * PRD_v3 AUTH-3 / 4.17 / 9.6 계정 삭제: deleteAccount.
 * 서버가 모두 처리한다(클라이언트는 문서를 하나씩 지우지 않는다, 규칙 1). Firebase 함수 런타임에 의존하지 않는다(Admin Firestore + 주입된 auth).
 *
 * 순서(규칙 3): ① 방장 방 이전·닫기 → ② 모든 방에서 나가기 → ③ 약속·초대·bans 익명화 → ④ users/{uid} 재귀 삭제 → ⑤ Auth 사용자 삭제.
 *  - ③을 ② 뒤에 둔다: 멤버 문서가 남아 있으면 규칙이 새 메모·약속 쓰기를 허용한다.
 *  - 각 단계는 멱등이다. 진행 기록 accountDeletions/{uid}.step(끝낸 단계 수)부터 다시 돌려도 안전하다.
 *  - Auth 삭제가 마지막이라 중간에 실패하면 사용자가 다시 호출할 수 있다(재인증 포함). 예약 재개 함수는 만들지 않는다.
 * 로그에 uid·이름을 남기지 않는다. 진행 기록에는 이름·방 이름·본문을 넣지 않는다.
 */

export const REAUTH_WINDOW_MS = 5 * 60_000; // [제안] auth_time 5분 이내. 클라이언트도 같은 값을 쓴다.
export const ACCOUNT_DELETION_RECORD_DAYS = 30; // TODO(DQ-10): 계정 삭제 진행 기록 보관(완료 + 30일) 확정값으로 교체
const MAX_PLANS = 50;
const ROOM_ID = /^[A-Za-z0-9_-]{1,64}$/;
const UID = /^[A-Za-z0-9_-]{1,128}$/;
export const DELETED_UID = "deleted";

export interface AccountDeps {
  db: Firestore;
  /** firebase-admin의 auth(). 테스트에서는 { deleteUser: vi.fn() }을 주입한다. */
  auth: { deleteUser(uid: string): Promise<void> };
  now?: () => Date;
  /** 테스트용: 단계 n의 작업이 끝난 직후, 진행 기록을 올리기 전에 부른다. 운영 래퍼는 넘기지 않는다. */
  afterStep?: (n: number) => void | Promise<void>;
}

export type OwnerPlan = { roomId: string; action: "transfer"; toUid: string } | { roomId: string; action: "close" };

function parsePlans(raw: unknown): OwnerPlan[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_PLANS) throw new ServerError("INVALID_ARGUMENT", "ownerPlans 형식이 올바르지 않다");
  const seen = new Set<string>();
  return raw.map((p): OwnerPlan => {
    const o = asPlainObject(p, ["roomId", "action", "toUid"]);
    if (typeof o.roomId !== "string" || !ROOM_ID.test(o.roomId) || seen.has(o.roomId)) throw new ServerError("INVALID_ARGUMENT", "roomId 형식이 올바르지 않다");
    seen.add(o.roomId);
    if (o.action === "close") {
      if (o.toUid !== undefined) throw new ServerError("INVALID_ARGUMENT", "닫기에는 toUid를 쓸 수 없다");
      return { roomId: o.roomId, action: "close" };
    }
    if (o.action === "transfer") {
      if (typeof o.toUid !== "string" || !UID.test(o.toUid)) throw new ServerError("INVALID_ARGUMENT", "toUid 형식이 올바르지 않다");
      return { roomId: o.roomId, action: "transfer", toUid: o.toUid };
    }
    throw new ServerError("INVALID_ARGUMENT", "action이 올바르지 않다");
  });
}

/** 내가 속했거나 속했던 방: users/{uid}/roomIndex ∪ 컬렉션 그룹 members(uid == 나). */
async function myRoomIds(db: Firestore, uid: string): Promise<string[]> {
  const ids = new Set<string>();
  const idx = await db.collection(`users/${uid}/roomIndex`).select().get();
  for (const d of idx.docs) ids.add(d.id);
  const ms = await db.collectionGroup("members").where("uid", "==", uid).get();
  for (const d of ms.docs) {
    const roomId = d.ref.parent.parent?.id;
    if (roomId) ids.add(roomId);
  }
  return [...ids];
}

/** 내가 방장인 active 방 중 다른 멤버가 있는 방(계획이 필요한 방). */
async function ownedRoomsWithOthers(db: Firestore, uid: string, roomIds: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const roomId of roomIds) {
    const room = await db.doc(`rooms/${roomId}`).get();
    if (!room.exists || room.data()!.ownerUid !== uid || room.data()!.status !== "active") continue;
    const members = await db.collection(`rooms/${roomId}/members`).limit(2).get();
    if (members.docs.some((m) => m.id !== uid)) out.push(roomId);
  }
  return out;
}

async function checkPlans(db: Firestore, uid: string, roomIds: string[], plans: OwnerPlan[]): Promise<void> {
  const need = await ownedRoomsWithOthers(db, uid, roomIds);
  const planned = new Map(plans.map((p) => [p.roomId, p]));
  const missing = need.filter((r) => !planned.has(r));
  if (missing.length > 0) throw new ServerError("OWNER_PLAN_REQUIRED", "방장인 방마다 새 방장을 정하거나 방을 닫아 달라", { roomIds: missing });
  for (const roomId of need) {
    const p = planned.get(roomId)!;
    if (p.action !== "transfer") continue;
    const to = await db.doc(`rooms/${roomId}/members/${p.toUid}`).get();
    if (p.toUid === uid || !to.exists) throw new ServerError("FAILED_PRECONDITION", "새 방장이 방 멤버가 아니다");
  }
}

// ---------------------------------------------------------------- 단계
async function step1OwnerRooms(db: Firestore, uid: string, plans: OwnerPlan[], now: Date) {
  for (const p of plans) {
    const room = await db.doc(`rooms/${p.roomId}`).get();
    if (!room.exists || room.data()!.ownerUid !== uid || room.data()!.status !== "active") continue; // 이미 처리됨(멱등)
    if (p.action === "transfer") await transferCore(db, p.roomId, uid, p.toUid, now);
    else await closeCore(db, p.roomId, uid, now);
  }
}

async function step2LeaveAll(db: Firestore, uid: string, now: Date) {
  for (const roomId of await myRoomIds(db, uid)) {
    const out = await leaveCore(db, roomId, uid, now); // 혼자인 방장 방은 닫히고, 닫힌 방은 멤버 문서만 지운다
    if (!out.roomExists) continue;
    if (!out.left) await deleteUserNotes(db, roomId, uid); // 멤버 문서만 먼저 사라진 방의 남은 메모
  }
}

async function step3Anonymize(db: Firestore, uid: string, now: Date) {
  const w = db.bulkWriter();
  // 약속: version·updatedAt은 올리지 않는다(내용이 바뀌지 않는다. 다른 멤버의 편집이 이유 없이 충돌하지 않게).
  for (const d of (await db.collectionGroup("meetups").where("createdBy", "==", uid).get()).docs) w.update(d.ref, { createdBy: DELETED_UID });
  for (const d of (await db.collectionGroup("meetups").where("updatedBy", "==", uid).get()).docs) w.update(d.ref, { updatedBy: DELETED_UID });
  for (const d of (await db.collectionGroup("meetups").where("targetUids", "array-contains", uid).get()).docs) w.update(d.ref, { targetUids: FieldValue.arrayRemove(uid) });
  // 내가 만든 초대: 작성자를 지우고 아직 유효하면 철회한다.
  for (const d of (await db.collection("invites").where("createdBy", "==", uid).get()).docs) {
    w.update(d.ref, d.data().revoked === true ? { createdBy: DELETED_UID } : { createdBy: DELETED_UID, revoked: true, revokedAt: now });
  }
  // 내보내기 기록: 내가 한 것은 작성자만 지우고, 나에 대한 것(경로에 uid)은 지운다.
  for (const d of (await db.collectionGroup("bans").where("bannedBy", "==", uid).get()).docs) w.update(d.ref, { bannedBy: DELETED_UID });
  for (const d of (await db.collectionGroup("bans").where("uid", "==", uid).get()).docs) w.delete(d.ref);
  // 내가 방장인 채 닫힌 방
  for (const d of (await db.collection("rooms").where("ownerUid", "==", uid).get()).docs) w.update(d.ref, { ownerUid: DELETED_UID });
  await w.close();
}

// ---------------------------------------------------------------- deleteAccount
export async function handleDeleteAccount(deps: AccountDeps, ctx: CallContext, data: unknown): Promise<{ alreadyDone: boolean }> {
  const uid = needUid(ctx.uid);
  const d = asPlainObject(data ?? {}, ["ownerPlans"]);
  const requested = parsePlans(d.ownerPlans);
  const { db } = deps;
  const now = deps.now?.() ?? new Date();
  const recRef = db.doc(`accountDeletions/${uid}`);

  const rec = await recRef.get();
  if (rec.exists && rec.data()!.status === "done") return { alreadyDone: true };

  // 사전 조건(규칙 2). 하나라도 어기면 아무것도 지우지 않고 진행 기록도 만들지 않는다.
  if (typeof ctx.authTime !== "number" || now.getTime() - ctx.authTime * 1000 > REAUTH_WINDOW_MS) {
    throw new ServerError("REAUTH_REQUIRED", "본인 확인을 다시 해 달라");
  }
  const resuming = rec.exists && Array.isArray(rec.data()!.plans);
  const plans: OwnerPlan[] = resuming ? (rec.data()!.plans as OwnerPlan[]) : requested; // 이어받을 때는 저장된 계획이 우선
  await checkPlans(db, uid, await myRoomIds(db, uid), plans);

  const startStep = resuming ? (rec.data()!.step as number) : 0;
  if (!rec.exists) await recRef.set({ status: "running", step: 0, plans, startedAt: now, updatedAt: now, attempts: 1 });
  else await recRef.update({ updatedAt: now, attempts: FieldValue.increment(1) });

  const steps: Array<() => Promise<void>> = [
    () => step1OwnerRooms(db, uid, plans, now),
    () => step2LeaveAll(db, uid, now),
    () => step3Anonymize(db, uid, now),
    () => db.recursiveDelete(db.doc(`users/${uid}`)), // usage·usageRequests·roomIndex·옛 하위 컬렉션까지
    async () => {
      try { await deps.auth.deleteUser(uid); } catch (e) {
        if ((e as { code?: string })?.code !== "auth/user-not-found") throw e; // 이미 없으면 성공
      }
    },
  ];
  for (let n = startStep + 1; n <= steps.length; n++) {
    await steps[n - 1]();
    await deps.afterStep?.(n);
    await recRef.update({ step: n, updatedAt: deps.now?.() ?? new Date() });
  }

  const completedAt = deps.now?.() ?? new Date();
  await recRef.update({
    status: "done",
    plans: FieldValue.delete(), // 완료 뒤에는 계획(다른 멤버 uid 포함)을 남기지 않는다
    completedAt,
    expiresAt: new Date(completedAt.getTime() + ACCOUNT_DELETION_RECORD_DAYS * 86_400_000),
    updatedAt: completedAt,
  });
  return { alreadyDone: false };
}
