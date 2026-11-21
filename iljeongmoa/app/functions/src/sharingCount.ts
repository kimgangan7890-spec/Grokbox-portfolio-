import type { Firestore } from "firebase-admin/firestore";
import { runRoomTx } from "./txRetry";

/**
 * PRD_v3 7장·8.3 트리거 `onMemberWritten`: rooms.sharingCount 요약 유지.
 * Firebase 함수 런타임에 의존하지 않는다(Admin Firestore만). index.ts가 이 핸들러를 이벤트에 연결한다.
 *
 * 방식: 증감(+1/-1)이 아니라 **다시 센다**. 이벤트는 중복·순서 뒤바뀜이 있을 수 있어 증감이면 어긋나지만,
 * "지금 sharing.state == on인 멤버 수"를 세어 쓰면 몇 번 실행돼도 같은 값이 나온다(멱등).
 * 그래서 roomAdmin.ts(나가기·내보내기)는 sharingCount를 직접 줄이지 않고 이 트리거만 값을 맞춘다(이중 감소 없음).
 *
 * 방 문서는 `sharing.state`가 바뀌거나 멤버 문서가 생기고 지워질 때(공유 중이던 멤버)만 쓴다(공유 갱신마다 쓰지 않는다, 14장).
 * 닫힌 방은 공유 데이터가 모두 지워지므로 0이다(멤버 문서의 sharing.state는 보관 기간 동안 그대로 남는다).
 */

type MemberData = Record<string, unknown> | undefined | null;

/** 멤버 문서가 "공유 중"인가. 문서 없음·sharing 없음은 아니다. */
export function isSharingOn(member: MemberData): boolean {
  const sharing = member?.sharing as { state?: unknown } | undefined;
  return sharing?.state === "on";
}

/** 이 쓰기가 sharingCount에 영향을 주는가: 공유 중 여부가 바뀐 경우만(생성·삭제 포함). 공유 갱신(세대 +1, on→on)은 아니다. */
export function sharingStateChanged(before: MemberData, after: MemberData): boolean {
  return isSharingOn(before) !== isSharingOn(after);
}

/** 방 상태와 공유 중 멤버 수 → 방 문서에 있어야 할 sharingCount. */
export function targetSharingCount(roomStatus: unknown, onCount: number): number {
  return roomStatus === "active" ? onCount : 0;
}

/** 공유 중 멤버를 세어 방 문서의 sharingCount를 맞춘다. 같은 트랜잭션에서 읽고 써서 동시 실행에도 마지막 값이 맞다. 방이 없으면 아무것도 안 한다. */
export async function syncSharingCount(db: Firestore, roomId: string): Promise<{ written: boolean; sharingCount: number | null }> {
  return runRoomTx(db, async (t) => {
    const roomRef = db.doc(`rooms/${roomId}`);
    const room = await t.get(roomRef);
    if (!room.exists) return { written: false, sharingCount: null };
    const agg = await t.get(db.collection(`rooms/${roomId}/members`).where("sharing.state", "==", "on").count());
    const target = targetSharingCount(room.data()!.status, agg.data().count);
    if (room.data()!.sharingCount === target) return { written: false, sharingCount: target };
    t.update(roomRef, { sharingCount: target });
    return { written: true, sharingCount: target };
  });
}

/** 멤버 문서 쓰기 이벤트 핸들러(순수 입력: 전·후 데이터). 공유 중 여부가 안 바뀌면 방 문서를 읽지도 쓰지도 않는다. */
export async function handleMemberWritten(db: Firestore, roomId: string, before: MemberData, after: MemberData): Promise<{ written: boolean; sharingCount: number | null; skipped: boolean }> {
  if (!sharingStateChanged(before, after)) return { written: false, sharingCount: null, skipped: true };
  return { ...(await syncSharingCount(db, roomId)), skipped: false };
}
