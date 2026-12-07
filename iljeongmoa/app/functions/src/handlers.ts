import type { Firestore } from "firebase-admin/firestore";
import { UsageConfig, UsageKind } from "./config";
import { parseImageInput, parseTextInput } from "./input";
import { claimRerun, consume, peekUsage, refund, resultFresh, RESULT_TTL_MS, UsageError, UsageView } from "./usage";

/**
 * 호출형 함수의 본체 뼈대(API.md 1~2장). Firebase에 의존하지 않는 순수 함수라 에뮬레이터 테스트만으로 검증한다.
 * 흐름: 로그인 확인 → 입력 검증 → 차감 → 추출 → (실패하면 차감 되돌림) → 응답.
 * 실제 AI 호출은 아직 없다. Extractor를 주입하며, 기본값은 "아직 연결 안 됨"으로 실패시켜 차감을 되돌린다.
 */
export type ApiErrorCode = "UNAUTHENTICATED" | "INVALID_ARGUMENT" | "LIMIT_EXCEEDED" | "EXTRACTION_FAILED" | "ALREADY_IN_PROGRESS";

export class ApiError extends Error {
  constructor(public code: ApiErrorCode, message: string, public details: Record<string, unknown> = {}) {
    super(message);
  }
}

export type Item = Record<string, unknown>;
export type ExtractRequest =
  | { kind: "text"; source: "mail" | "kakao" | "text"; text: string; received?: string }
  | { kind: "image"; imageBase64: string };
export type Extractor = (req: ExtractRequest) => Promise<Item[]>;

export const notConnectedExtractor: Extractor = async () => {
  throw new Error("추출기가 아직 연결되지 않았다");
};

export interface Deps { db: Firestore; extractor?: Extractor; now?: () => Date; config?: UsageConfig }

const needUid = (uid: string | undefined | null): string => {
  if (!uid) throw new ApiError("UNAUTHENTICATED", "로그인이 필요하다");
  return uid;
};

async function parsed<T>(fn: () => T): Promise<T> {
  try { return fn(); } catch (e) {
    if (e instanceof UsageError) throw new ApiError("INVALID_ARGUMENT", e.message);
    throw e;
  }
}

const viewOf = (r: { used: number; limit: number | null; remaining: number | null; resetsAt: string }): UsageView =>
  ({ used: r.used, limit: r.limit, remaining: r.remaining, resetsAt: r.resetsAt });

async function run(deps: Deps, uid: string, kind: UsageKind, requestId: string, req: ExtractRequest) {
  const now = deps.now?.() ?? new Date();
  const c = await consume(deps.db, uid, kind, requestId, { now, config: deps.config });
  if (!c.ok) throw new ApiError("LIMIT_EXCEEDED", "사용 한도를 모두 썼다", { kind, used: c.used, limit: c.limit, resetsAt: c.resetsAt });
  const requestRef = deps.db.doc(`users/${uid}/usageRequests/${requestId}`);
  if (c.duplicated) {
    const saved = (await requestRef.get()).data();
    if (resultFresh(saved, now)) return { items: saved!.items as Item[], usage: viewOf(c) };
    // 결과가 없거나(처리 중/멈춤) 보관 기간이 지났다(TTL 삭제는 늦을 수 있다). 이미 한 번 차감된 요청이라
    // 추가 차감 없이, 멈췄거나 만료로 확인될 때만 한 번 더 처리한다. 5분 안의 처리 중이면 기존대로 답한다.
    if (!(await claimRerun(deps.db, uid, requestId, now)))
      throw new ApiError("ALREADY_IN_PROGRESS", "같은 요청을 처리하고 있다. 잠시 후 다시 시도해 달라");
  }
  let items: Item[];
  try {
    items = await (deps.extractor ?? notConnectedExtractor)(req);
    if (!Array.isArray(items)) throw new Error("추출 결과 형식 오류");
  } catch {
    await refund(deps.db, uid, requestId).catch(() => undefined); // 되돌리기에 실패해도 사용자에겐 추출 실패만 알린다
    throw new ApiError("EXTRACTION_FAILED", "일정을 뽑지 못했다. 다시 시도해 달라");
  }
  try {
    await requestRef.set({ items, completedAt: now, expiresAt: new Date(now.getTime() + RESULT_TTL_MS) }, { merge: true });
  } catch {
    // 결과를 못 남기면 같은 requestId가 계속 막히므로, 차감을 되돌리고 처리 중 표시를 지운다
    await refund(deps.db, uid, requestId).catch(() => undefined);
    throw new ApiError("EXTRACTION_FAILED", "결과를 저장하지 못했다. 다시 시도해 달라");
  }
  return { items, usage: viewOf(c) };
}

export async function handleExtractFromText(deps: Deps, uid: string | undefined | null, data: unknown) {
  const id = needUid(uid);
  const input = await parsed(() => parseTextInput(data));
  return run(deps, id, "ai_extract", input.requestId, { kind: "text", source: input.source, text: input.text, received: input.received });
}

export async function handleExtractFromImage(deps: Deps, uid: string | undefined | null, data: unknown) {
  const id = needUid(uid);
  const input = await parsed(() => parseImageInput(data));
  return run(deps, id, "ocr", input.requestId, { kind: "image", imageBase64: input.imageBase64 });
}

export async function handleGetUsage(deps: Deps, uid: string | undefined | null, data: unknown) {
  const id = needUid(uid);
  if (data !== undefined && data !== null && !(typeof data === "object" && !Array.isArray(data) && Object.keys(data as object).length === 0))
    throw new ApiError("INVALID_ARGUMENT", "getUsage는 입력이 없다");
  return { usage: await peekUsage(deps.db, id, { now: deps.now?.(), config: deps.config }) };
}
