import { createHmac } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { ServerError } from "./errors";

/**
 * 초대 시도 제한(ROOM-2 규칙 5). 실패한 시도만 uid별·IP별로 센다. 성공한 시도는 세지 않는다.
 * 카운터는 서버 전용 rateLimits/{키 해시}. 문서 ID는 uid·IP 원문이 아니라 HMAC 해시이고, 문서 본문에도 원문이 없다.
 * 수치 [제안]: uid 10회/10분, IP 30회/10분. 창(window)이 끝나면 카운터가 처음부터 다시 시작한다.
 */
export const RATE_WINDOW_MS = 10 * 60 * 1000;
export const RATE_DOC_TTL_MS = 24 * 60 * 60 * 1000; // expiresAt 1일(TTL 정책은 배포 설정)
export const RATE_MAX_UID = 10;
export const RATE_MAX_IP = 30;

/** TODO(DQ-35): 실제 배포에서는 Secret Manager 값(RATE_LIMIT_SALT)을 쓴다. 이 기본값은 에뮬레이터·테스트용이다. */
export const DEV_SALT = "teum-dev-rate-limit-salt";

export interface RateKey { scope: "uid" | "ip"; value: string; max: number }

export const rateDocId = (salt: string, scope: string, value: string): string =>
  createHmac("sha256", salt).update(`invite:${scope}:${value}`).digest("hex");

export function rateKeys(uid: string, ip: string | null | undefined): RateKey[] {
  const keys: RateKey[] = [{ scope: "uid", value: uid, max: RATE_MAX_UID }];
  if (ip) keys.push({ scope: "ip", value: ip, max: RATE_MAX_IP });
  return keys;
}

const toMs = (v: unknown): number => (v && typeof (v as { toMillis?: unknown }).toMillis === "function" ? (v as { toMillis(): number }).toMillis() : 0);

/** 한도를 넘은 상태면 RESOURCE_EXHAUSTED. 맞는 코드여도 막는다. */
export async function assertNotLimited(db: Firestore, salt: string, keys: RateKey[], now: Date): Promise<void> {
  const snaps = await Promise.all(keys.map((k) => db.doc(`rateLimits/${rateDocId(salt, k.scope, k.value)}`).get()));
  let retryMs = 0;
  snaps.forEach((s, i) => {
    if (!s.exists) return;
    const d = s.data()!;
    const until = toMs(d.windowStart) + RATE_WINDOW_MS;
    if (until > now.getTime() && (d.count as number) >= keys[i].max) retryMs = Math.max(retryMs, until - now.getTime());
  });
  if (retryMs > 0) {
    throw new ServerError("RESOURCE_EXHAUSTED", "잠시 후 다시 시도해 달라", { reason: "RATE_LIMITED", retryAfterSeconds: Math.ceil(retryMs / 1000) });
  }
}

/** 실패 1회를 모든 키에 센다(한 트랜잭션). */
export async function recordFailure(db: Firestore, salt: string, keys: RateKey[], now: Date): Promise<void> {
  await db.runTransaction(async (t) => {
    const refs = keys.map((k) => db.doc(`rateLimits/${rateDocId(salt, k.scope, k.value)}`));
    const snaps = await t.getAll(...refs);
    snaps.forEach((s, i) => {
      const d = s.exists ? s.data()! : null;
      const fresh = !d || toMs(d.windowStart) + RATE_WINDOW_MS <= now.getTime();
      t.set(refs[i], {
        kind: "invite",
        scope: keys[i].scope,
        count: fresh ? 1 : (d!.count as number) + 1,
        windowStart: fresh ? now : d!.windowStart,
        updatedAt: now,
        expiresAt: new Date(now.getTime() + RATE_DOC_TTL_MS),
      });
    });
  });
}
