import { Timestamp, type Firestore } from "firebase-admin/firestore";
import { runRoomTx } from "./txRetry";

/**
 * PRD_v3 8.3 트리거 `onMeetupWritten`: rooms.upcomingMeetupCount·rooms.nextMeetup 요약 유지 + endAt이 바뀐 약속의 notes.expiresAt 재작성.
 * Firebase 함수 런타임에 의존하지 않는다(Admin Firestore만). index.ts가 이 핸들러를 이벤트에 연결한다.
 *
 * 방식: sharingCount.ts와 같이 증감이 아니라 **다시 센다**(retry: true, 중복·순서 뒤바뀜에도 같은 값, 멱등).
 * 값이 같으면 방 문서를 쓰지 않는다(방 리스너가 쓸데없이 깨지 않게, 14장). updatedAt은 같이 쓰지 않는다.
 * 쿼리는 `status == confirmed && endAt >= now`(7.12 복합 인덱스 status ASC + endAt ASC).
 * 수는 쓰기가 있을 때만 다시 세므로 느슨한 상한이다(8.2 주석).
 */

type Data = Record<string, unknown> | undefined | null;
export type NextMeetup = { meetupId: string; title: string; startAt: Timestamp };

const NOTE_TTL_MS = 12 * 3600e3; // 메모 expiresAt = endAt + 12시간(규칙 notes)

const ms = (v: unknown): number | null => (v instanceof Timestamp ? v.toMillis() : null);

/** 다가오는 확정 약속인가: status == confirmed && endAt >= now. */
export function isUpcomingConfirmed(m: Data, now: Timestamp): boolean {
  const end = ms(m?.endAt);
  return m?.status === "confirmed" && end !== null && end >= now.toMillis();
}

/** 다가오는 확정 약속 목록 → 가장 이른 1건(startAt, 같으면 meetupId 순) 요약. 없으면 null. */
export function pickNextMeetup(list: { meetupId: string; title: unknown; startAt: unknown }[]): NextMeetup | null {
  let best: NextMeetup | null = null;
  for (const m of list) {
    if (!(m.startAt instanceof Timestamp) || typeof m.title !== "string") continue;
    if (!best || m.startAt.toMillis() < best.startAt.toMillis() || (m.startAt.toMillis() === best.startAt.toMillis() && m.meetupId < best.meetupId)) {
      best = { meetupId: m.meetupId, title: m.title, startAt: m.startAt };
    }
  }
  return best;
}

/** 이 쓰기로 endAt이 바뀌었나(생성·삭제는 메모가 없으므로 아니다). */
export function endAtChanged(before: Data, after: Data): boolean {
  if (!before || !after) return false;
  return ms(before.endAt) !== ms(after.endAt);
}

const sameNext = (a: unknown, b: NextMeetup | null): boolean => {
  if (b === null) return a === null || a === undefined;
  const x = a as { meetupId?: unknown; title?: unknown; startAt?: unknown } | null | undefined;
  return !!x && x.meetupId === b.meetupId && x.title === b.title && ms(x.startAt) === b.startAt.toMillis();
};

/** 다가오는 확정 약속을 세어 방 문서의 요약을 맞춘다. 같은 트랜잭션에서 읽고 써서 동시 실행에도 마지막 값이 맞다. 방이 없으면 아무것도 안 한다. */
export async function syncMeetupSummary(
  db: Firestore,
  roomId: string,
  now: Timestamp,
): Promise<{ written: boolean; upcomingMeetupCount: number | null; nextMeetup: NextMeetup | null }> {
  return runRoomTx(db, async (t) => {
    const roomRef = db.doc(`rooms/${roomId}`);
    const room = await t.get(roomRef);
    if (!room.exists) return { written: false, upcomingMeetupCount: null, nextMeetup: null };
    const snap = await t.get(db.collection(`rooms/${roomId}/meetups`).where("status", "==", "confirmed").where("endAt", ">=", now));
    const count = snap.size;
    const next = pickNextMeetup(snap.docs.map((d) => ({ meetupId: d.id, title: d.get("title"), startAt: d.get("startAt") })));
    const cur = room.data()!;
    if (cur.upcomingMeetupCount === count && sameNext(cur.nextMeetup, next)) return { written: false, upcomingMeetupCount: count, nextMeetup: next };
    t.update(roomRef, { upcomingMeetupCount: count, nextMeetup: next });
    return { written: true, upcomingMeetupCount: count, nextMeetup: next };
  });
}

/** endAt이 바뀐 약속의 메모 전부의 expiresAt을 새 endAt + 12시간으로 다시 쓴다(이미 같은 값이면 쓰지 않는다). 쓴 개수를 돌려준다. */
export async function syncNotesExpiry(db: Firestore, roomId: string, meetupId: string, endAt: Timestamp): Promise<number> {
  const target = Timestamp.fromMillis(endAt.toMillis() + NOTE_TTL_MS);
  const notes = await db.collection(`rooms/${roomId}/meetups/${meetupId}/notes`).get();
  const stale = notes.docs.filter((d) => ms(d.get("expiresAt")) !== target.toMillis());
  if (stale.length === 0) return 0;
  const bw = db.bulkWriter();
  for (const d of stale) void bw.update(d.ref, { expiresAt: target });
  await bw.close();
  return stale.length;
}

/** 약속 문서 쓰기 이벤트 핸들러(전·후 데이터). 요약은 매번 다시 세고, endAt이 바뀐 경우에만 메모 TTL을 갱신한다. */
export async function handleMeetupWritten(
  db: Firestore,
  roomId: string,
  meetupId: string,
  before: Data,
  after: Data,
  now: Timestamp = Timestamp.now(),
): Promise<{ summary: Awaited<ReturnType<typeof syncMeetupSummary>>; notesRewritten: number }> {
  const summary = await syncMeetupSummary(db, roomId, now);
  let notesRewritten = 0;
  if (endAtChanged(before, after) && after?.endAt instanceof Timestamp) notesRewritten = await syncNotesExpiry(db, roomId, meetupId, after.endAt);
  return { summary, notesRewritten };
}
