import type { Firestore } from "firebase-admin/firestore";

/**
 * 닫힌 방 정리(PRD 9.6 "방 닫기" 행, 8.3 마지막 행). 예약 함수 purgeClosedRooms의 본체.
 * 닫힌 지 보관 기간이 지난 방의 멤버별 roomIndex를 지우고(목록 "30일 표시 후 사라짐"), 방 문서와 모든 하위 컬렉션을 지운다.
 * 순서: roomIndex 먼저 → recursiveDelete. 중간에 실패해도 방이 남아 있으므로 다음 실행이 이어서 처리한다(멱등).
 */
export const CLOSED_ROOM_RETENTION_DAYS = 30; // TODO(DQ-10): 닫힌 방 보관 기간 확정값으로 교체
export const PURGE_MAX_ROOMS_PER_RUN = 50;
export const EXPIRED_INVITE_RETENTION_DAYS = 7; // TODO(DQ-10): 9.7 초대 "만료 + 7일" 확정값으로 교체
export const PURGE_MAX_INVITES_PER_RUN = 400;

/**
 * 만료된 초대 정리(PRD 9.7 초대 행: 만료 + 7일). expiresAt은 유효 기간 끝이라 TTL을 그 필드에 걸면 만료 즉시 지워진다.
 * 그래서 invites.expiresAt의 TTL은 쓰지 않고(firestore.indexes.json) 이 예약 함수가 만료 뒤 보관 기간이 지난 문서를 지운다. 멱등.
 */
export async function handlePurgeExpiredInvites(db: Firestore, now: Date, maxDocs = PURGE_MAX_INVITES_PER_RUN): Promise<{ purged: number }> {
  const cutoff = new Date(now.getTime() - EXPIRED_INVITE_RETENTION_DAYS * 86_400_000);
  const snap = await db.collection("invites").where("expiresAt", "<=", cutoff).orderBy("expiresAt", "asc").limit(maxDocs).get();
  const w = db.bulkWriter();
  for (const d of snap.docs) w.delete(d.ref);
  await w.close();
  return { purged: snap.size };
}

export async function handlePurgeClosedRooms(db: Firestore, now: Date, maxRooms = PURGE_MAX_ROOMS_PER_RUN): Promise<{ purged: number }> {
  const cutoff = new Date(now.getTime() - CLOSED_ROOM_RETENTION_DAYS * 86_400_000);
  const rooms = await db.collection("rooms").where("status", "==", "closed").where("closedAt", "<=", cutoff).orderBy("closedAt", "asc").limit(maxRooms).get();
  let purged = 0;
  for (const room of rooms.docs) {
    const members = await room.ref.collection("members").get();
    for (const m of members.docs) await db.doc(`users/${m.id}/roomIndex/${room.id}`).delete();
    await db.recursiveDelete(room.ref);
    purged++;
  }
  return { purged };
}
