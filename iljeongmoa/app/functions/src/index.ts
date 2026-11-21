import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { ApiError, handleExtractFromImage, handleExtractFromText, handleGetUsage, Deps } from "./handlers";
import { SERVER_ERROR_STATUS, ServerError } from "./errors";
import { handleRenameDisplayName, type MemberRef, type RenameStore } from "./rename";

/**
 * 호출형 함수 연결부. 본체는 handlers.ts·rename.ts(테스트됨). 여기서는 인증 정보와 오류 형식만 Firebase에 맞춘다.
 * users/{uid}는 첫 로그인 때 클라이언트가 만든다(AUTH-1 규칙 4, 8.2)이므로 Auth onCreate 함수는 두지 않는다.
 */
if (!getApps().length) initializeApp();
const deps = (): Deps => ({ db: getFirestore() });

const STATUS = { UNAUTHENTICATED: "unauthenticated", INVALID_ARGUMENT: "invalid-argument", LIMIT_EXCEEDED: "resource-exhausted", EXTRACTION_FAILED: "internal", ALREADY_IN_PROGRESS: "aborted" } as const;

async function wrap<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) {
    if (e instanceof ApiError) throw new HttpsError(STATUS[e.code], e.message, { code: e.code, ...e.details });
    throw new HttpsError("internal", "서버 오류", { code: "EXTRACTION_FAILED" });
  }
}

// timeout은 멈춘 요청 판정(usage.ts STALE_MS, 5분)보다 짧아야 한다
const opts = { region: "asia-northeast3", maxInstances: 10, timeoutSeconds: 240 };
export const extractFromText = onCall(opts, (req) => wrap(() => handleExtractFromText(deps(), req.auth?.uid, req.data)));
export const extractFromImage = onCall({ ...opts, memory: "512MiB" }, (req) => wrap(() => handleExtractFromImage(deps(), req.auth?.uid, req.data)));
export const getUsage = onCall(opts, (req) => wrap(() => handleGetUsage(deps(), req.auth?.uid, req.data)));

/** Firestore Admin 트랜잭션을 rename.ts의 store 모양으로 맞춘다. */
export function createRenameStore(db: Firestore): RenameStore {
  return {
    transact: (fn) =>
      db.runTransaction(async (t) =>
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

/** ServerError를 HttpsError로 바꾼다. 그 밖의 오류는 그대로 던져 internal로 나가게 한다. */
function toHttpsError(e: unknown): unknown {
  if (e instanceof ServerError) return new HttpsError(SERVER_ERROR_STATUS[e.code], e.message, e.details);
  return e;
}

// TODO(DQ-35): 리전·배포는 Blaze 전환 뒤 확정.
export const renameDisplayName = onCall({ region: "asia-northeast3" }, async (req) => {
  try {
    return await handleRenameDisplayName(createRenameStore(getFirestore()), req.auth?.uid, req.data);
  } catch (e) {
    throw toHttpsError(e);
  }
});
