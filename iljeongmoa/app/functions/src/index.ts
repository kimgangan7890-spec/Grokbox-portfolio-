import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { ApiError, handleExtractFromImage, handleExtractFromText, handleGetUsage, Deps } from "./handlers";

/** 호출형 함수 연결부. 본체는 handlers.ts(테스트됨). 여기서는 인증 정보와 오류 형식만 Firebase에 맞춘다. */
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
