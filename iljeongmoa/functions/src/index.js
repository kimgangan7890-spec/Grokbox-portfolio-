import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { SERVER_ERROR_STATUS, ServerError } from "./logic/errors.js";
import { handleRenameDisplayName } from "./logic/rename.js";

/**
 * firebase-functions v2 래퍼. firebase-admin은 이 파일에서만 쓴다. 판단은 logic/*.js가 한다.
 * P0-1 범위: renameDisplayName만. users/{uid}는 첫 로그인 때 클라이언트가 만든다(AUTH-1 규칙 4, 규칙 8.2)
 * 이므로 Auth onCreate 함수는 두지 않는다. 방 함수는 P0-2, assistantParse·getUsage는 P0-6.
 */
initializeApp();

// TODO(DQ-35): 리전·배포는 Blaze 전환 뒤 확정. 지금은 에뮬레이터 전용.
const REGION = "asia-northeast3";

/** Firestore Admin 트랜잭션을 logic의 store 모양으로 맞춘다. */
export function createRenameStore(db) {
  return {
    transact: (fn) =>
      db.runTransaction(async (t) => {
        const tx = {
          async getUser(uid) {
            const snap = await t.get(db.doc(`users/${uid}`));
            return snap.exists ? snap.data() : null;
          },
          // 내 방 목록은 서버가 쓰는 users/{uid}/roomIndex로 찾는다(컬렉션 그룹 쿼리는 별도 색인이 필요해 피한다).
          async listMembers(uid) {
            const index = await t.get(db.collection(`users/${uid}/roomIndex`));
            const refs = index.docs.map((d) => db.doc(`rooms/${d.id}/members/${uid}`));
            if (refs.length === 0) return [];
            const snaps = await t.getAll(...refs);
            return snaps.filter((s) => s.exists).map((s) => ({ roomId: s.ref.parent.parent.id, displayName: s.data().displayName }));
          },
          update(writes) {
            for (const w of writes) t.update(db.doc(w.path), w.data);
          },
        };
        return fn(tx);
      }),
  };
}

/** logic의 ServerError를 HttpsError로 바꾼다. 그 밖의 오류는 그대로 던져 internal로 나가게 한다. */
function toHttpsError(e) {
  if (e instanceof ServerError) return new HttpsError(SERVER_ERROR_STATUS[e.code], e.message, e.details);
  return e;
}

export const renameDisplayName = onCall({ region: REGION }, async (request) => {
  try {
    return await handleRenameDisplayName(createRenameStore(getFirestore()), request.auth?.uid, request.data);
  } catch (e) {
    throw toHttpsError(e);
  }
});
