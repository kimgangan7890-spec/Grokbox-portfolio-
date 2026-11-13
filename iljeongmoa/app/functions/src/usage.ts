import type { Firestore } from "firebase-admin/firestore";
import { Plan, UsageConfig, UsageKind, DEFAULT_CONFIG } from "./config";
import { periodFor } from "./period";

/**
 * 저장 구조(원문은 저장하지 않는다. 개수와 요청 ID만 둔다)
 *  users/{uid}                          { plan, trialEndsAt }
 *  users/{uid}/usage/{kind}__{period}   { kind, period, count }
 *  users/{uid}/usageRequests/{requestId} { kind, usageDoc, refunded, createdAt }
 */
export type ConsumeResult =
  | { ok: true; used: number; limit: number | null; remaining: number | null; resetsAt: string; duplicated: boolean }
  | { ok: false; code: "LIMIT_EXCEEDED"; used: number; limit: number; remaining: 0; resetsAt: string };

export class UsageError extends Error {
  constructor(public code: "INVALID_ARGUMENT", message: string) {
    super(message);
  }
}

const REQUEST_ID = /^[A-Za-z0-9_-]{8,128}$/;

export function effectivePlan(user: { plan?: string; trialEndsAt?: { toDate(): Date } | Date | null } | undefined, now: Date): Plan | "trial" {
  if (user?.plan === "premium") return "premium";
  const t = user?.trialEndsAt;
  const end = t ? (t instanceof Date ? t : t.toDate()) : null;
  if (end && now < end) return "trial";
  return "free";
}

export async function consume(
  db: Firestore,
  uid: string,
  kind: UsageKind,
  requestId: string,
  opts: { now?: Date; config?: UsageConfig } = {},
): Promise<ConsumeResult> {
  if (!uid) throw new UsageError("INVALID_ARGUMENT", "uid가 필요하다");
  if (!REQUEST_ID.test(requestId)) throw new UsageError("INVALID_ARGUMENT", "requestId 형식이 올바르지 않다");
  const now = opts.now ?? new Date();
  const cfg = opts.config ?? DEFAULT_CONFIG;
  const userRef = db.doc(`users/${uid}`);
  const reqRef = db.doc(`users/${uid}/usageRequests/${requestId}`);

  return db.runTransaction(async (tx) => {
    const [userSnap, reqSnap] = await Promise.all([tx.get(userRef), tx.get(reqRef)]);
    const rule = cfg.limits[effectivePlan(userSnap.data(), now)][kind];
    const period = periodFor(rule.window, now, cfg.semesters);
    const usageRef = db.doc(`users/${uid}/usage/${kind}__${period.key}`);
    const resetsAt = period.resetsAt.toISOString();

    if (reqSnap.exists && !reqSnap.data()!.refunded) {
      // 같은 요청 재시도: 이중 차감 없이 현재 상태를 돌려준다.
      const usedSnap = await tx.get(db.doc(reqSnap.data()!.usageDoc));
      const used = (usedSnap.data()?.count as number | undefined) ?? 0;
      const limit = rule.limit;
      return { ok: true as const, used, limit, remaining: limit === null ? null : Math.max(0, limit - used), resetsAt, duplicated: true };
    }

    const usageSnap = await tx.get(usageRef);
    const used = (usageSnap.data()?.count as number | undefined) ?? 0;
    if (rule.limit !== null && used >= rule.limit) {
      return { ok: false as const, code: "LIMIT_EXCEEDED" as const, used, limit: rule.limit, remaining: 0 as const, resetsAt };
    }
    tx.set(usageRef, { kind, period: period.key, count: used + 1 }, { merge: true });
    tx.set(reqRef, { kind, usageDoc: usageRef.path, refunded: false, createdAt: now });
    return {
      ok: true as const,
      used: used + 1,
      limit: rule.limit,
      remaining: rule.limit === null ? null : rule.limit - (used + 1),
      resetsAt,
      duplicated: false,
    };
  });
}

/** 추출이 실패했을 때 차감을 되돌린다. 같은 requestId는 한 번만 되돌린다. */
export async function refund(db: Firestore, uid: string, requestId: string): Promise<{ refunded: boolean }> {
  if (!REQUEST_ID.test(requestId)) throw new UsageError("INVALID_ARGUMENT", "requestId 형식이 올바르지 않다");
  const reqRef = db.doc(`users/${uid}/usageRequests/${requestId}`);
  return db.runTransaction(async (tx) => {
    const reqSnap = await tx.get(reqRef);
    if (!reqSnap.exists || reqSnap.data()!.refunded) return { refunded: false };
    const usageRef = db.doc(reqSnap.data()!.usageDoc);
    const usageSnap = await tx.get(usageRef);
    const count = (usageSnap.data()?.count as number | undefined) ?? 0;
    tx.set(usageRef, { count: Math.max(0, count - 1) }, { merge: true });
    tx.update(reqRef, { refunded: true });
    return { refunded: true };
  });
}

export interface UsageView { used: number; limit: number | null; remaining: number | null; resetsAt: string }

/** 남은 횟수 표시용 읽기 전용 조회. 차감하지 않고 문서도 만들지 않는다. */
export async function peekUsage(
  db: Firestore,
  uid: string,
  opts: { now?: Date; config?: UsageConfig } = {},
): Promise<Record<UsageKind, UsageView>> {
  if (!uid) throw new UsageError("INVALID_ARGUMENT", "uid가 필요하다");
  const now = opts.now ?? new Date();
  const cfg = opts.config ?? DEFAULT_CONFIG;
  const plan = effectivePlan((await db.doc(`users/${uid}`).get()).data(), now);
  const out = {} as Record<UsageKind, UsageView>;
  for (const kind of Object.keys(cfg.limits[plan]) as UsageKind[]) {
    const rule = cfg.limits[plan][kind];
    const period = periodFor(rule.window, now, cfg.semesters);
    const snap = await db.doc(`users/${uid}/usage/${kind}__${period.key}`).get();
    const used = (snap.data()?.count as number | undefined) ?? 0;
    out[kind] = { used, limit: rule.limit, remaining: rule.limit === null ? null : Math.max(0, rule.limit - used), resetsAt: period.resetsAt.toISOString() };
  }
  return out;
}
