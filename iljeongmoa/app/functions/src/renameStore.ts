import type { Firestore } from "firebase-admin/firestore";
import type { MemberRef, RenameStore } from "./rename";
import { runRoomTx } from "./txRetry";

/** Firestore Admin 트랜잭션을 rename.ts의 store 모양으로 맞춘다. index.ts(함수 등록)와 테스트가 함께 쓴다. */
export function createRenameStore(db: Firestore): RenameStore {
  return {
    // 경합(ABORTED)은 3회 재시도 뒤 UNAVAILABLE. 방 함수들과 같은 정책(txRetry.ts).
    transact: (fn) =>
      runRoomTx(db, async (t) =>
        fn({
          async getUser(uid) {
            const snap = await t.get(db.doc(`users/${uid}`));
            return snap.exists ? (snap.data() as { displayName?: string }) : null;
          },
          // 내 방 목록은 서버가 쓰는 users/{uid}/roomIndex로 찾는다(컬렉션 그룹 쿼리는 별도 색인이 필요해 피한다).
          async listMembers(uid) {
            const index = await t.get(db.collection(`users/${uid}/roomIndex`));
            const refs = index.docs.map((d) => db.doc(`rooms/${d.id}/members/${uid}`));
            if (refs.length === 0) return [];
            const snaps = await t.getAll(...refs);
            return snaps
              .filter((s) => s.exists)
              .map((s): MemberRef => ({ roomId: s.ref.parent.parent!.id, displayName: s.data()!.displayName }));
          },
          update(writes) {
            for (const w of writes) t.update(db.doc(w.path), w.data);
          },
        }),
      ),
  };
}
