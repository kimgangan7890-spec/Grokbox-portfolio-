import { createHmac } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { ServerError } from "./errors";

/**
 * 초대 시도 제한(ROOM-2 규칙 5). 실패한 시도만 uid별·IP별로 센다. 성공한 시도는 세지 않는다.
 * 카운터는 서버 전용 rateLimits/{키 해시}. 문서 ID는 uid·IP 원문이 아니라 HMAC 해시이고, 문서 본문에도 원문이 없다.
 * 수치 [제안]: uid 10회/10분, IP 30회/10분. 창(window)이 끝나면 카운터가 처음부터 다시 시작한다.
 * 차단 10분은 한도에 닿은(실패가 max회째가 된) 그 시점부터 센다(ROOM-2 규칙 5 "넘으면 10분 동안"). 첫 실패 시점이 아니다.
 *
 * 동시 요청: 시도 시작 때 한 트랜잭션으로 "차단 확인 + 자리 예약(inflight+1)"을 하고, 끝나면 한 트랜잭션으로 정산한다
 * (실패면 count+1, 한도에 닿으면 blockedUntil 기록. 성공·그 밖의 오류면 count는 그대로).
 * count+inflight가 max에 닿은 뒤의 시도는 본체가 시작되기 전에 거절되므로, 동시에 몇 건이 와도 한도를 넘는 시도는 처리되지 않는다.
 */
export const RATE_WINDOW_MS = 10 * 60 * 1000;
export const RATE_DOC_TTL_MS = 24 * 60 * 60 * 1000; // expiresAt 1일(TTL 정책은 배포 설정)
export const RATE_MAX_UID = 10;
export const RATE_MAX_IP = 30;
/** 진행 중인 시도가 자리를 다 채워서 거절할 때 알려 주는 재시도 힌트(초). */
export const INFLIGHT_RETRY_SECONDS = 5;

/** TODO(DQ-35): 실제 배포에서는 Secret Manager 값(RATE_LIMIT_SALT)을 쓴다. 이 기본값은 에뮬레이터·테스트용이다. */
export const DEV_SALT = "teum-dev-rate-limit-salt";

export interface RateKey { scope: "uid" | "ip"; value: string; max: number }
/** 정산 때 같은 창(window)의 예약인지 확인하는 표지. */
export interface Reservation { windowStartMs: number }

export const rateDocId = (salt: string, scope: string, value: string): string =>
  createHmac("sha256", salt).update(`invite:${scope}:${value}`).digest("hex");

export function rateKeys(uid: string, ip: string | null | undefined): RateKey[] {
  const keys: RateKey[] = [{ scope: "uid", value: uid, max: RATE_MAX_UID }];
  if (ip) keys.push({ scope: "ip", value: ip, max: RATE_MAX_IP });
  return keys;
}

const toMs = (v: unknown): number => (v && typeof (v as { toMillis?: unknown }).toMillis === "function" ? (v as { toMillis(): number }).toMillis() : 0);
const refOf = (db: Firestore, salt: string, k: RateKey) => db.doc(`rateLimits/${rateDocId(salt, k.scope, k.value)}`);
const limited = (retryMs: number) =>
  new ServerError("RESOURCE_EXHAUSTED", "잠시 후 다시 시도해 달라", { reason: "RATE_LIMITED", retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)) });

/**
 * 같은 카운터 문서에 요청이 몰리면 Firestore 트랜잭션이 경합(ABORTED)으로 내장 재시도를 다 쓰고 실패할 수 있다.
 * 그 경우만 짧게 쉬었다가 다시 시도한다. 정산이 실패하면 예약이 새어 정상 사용자가 막힐 수 있어서 정산에도 쓴다.
 */
async function retryContention<T>(fn: () => Promise<T>, attempts = 12): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      const code = (e as { code?: unknown }).code;
      const contended = code === 10 || code === "aborted" || code === 4 || code === "deadline-exceeded";
      if (!contended || i >= attempts) throw e;
      await new Promise((r) => setTimeout(r, 10 + Math.random() * 40 * i));
    }
  }
}

/**
 * 시도 1건의 자리를 예약한다(확인과 예약이 한 트랜잭션). 차단 중이거나 한도가 찼으면 RESOURCE_EXHAUSTED.
 * 맞는 코드여도 막는다. 하나라도 걸리면 어떤 키에도 예약하지 않는다.
 */
export async function reserveAttempt(db: Firestore, salt: string, keys: RateKey[], now: Date): Promise<Reservation[]> {
  return retryContention(() => db.runTransaction(async (t) => {
    const refs = keys.map((k) => refOf(db, salt, k));
    const snaps = await t.getAll(...refs);
    let retryMs = 0;
    const next = snaps.map((s, i) => {
      const d = s.exists ? s.data()! : null;
      const open = !!d && toMs(d.windowStart) + RATE_WINDOW_MS > now.getTime();
      const count = open ? (d!.count as number) : 0;
      const inflight = open ? ((d!.inflight as number | undefined) ?? 0) : 0;
      // 차단은 창(첫 실패+10분)이 끝난 뒤에도 이어질 수 있다(한도에 닿은 시점부터 10분이므로). 창이 끝난 문서도 차단 시각은 본다.
      const blockedUntil = d ? toMs(d.blockedUntil) : 0;
      if (blockedUntil > now.getTime()) retryMs = Math.max(retryMs, blockedUntil - now.getTime());
      else if (count + inflight >= keys[i].max) retryMs = Math.max(retryMs, INFLIGHT_RETRY_SECONDS * 1000);
      return { count, inflight, windowStart: open ? d!.windowStart : now, blockedUntil: open ? (d!.blockedUntil ?? null) : null };
    });
    if (retryMs > 0) throw limited(retryMs);
    next.forEach((n, i) => {
      t.set(refs[i], {
        kind: "invite",
        scope: keys[i].scope,
        count: n.count,
        inflight: n.inflight + 1,
        blockedUntil: n.blockedUntil,
        windowStart: n.windowStart,
        updatedAt: now,
        expiresAt: new Date(now.getTime() + RATE_DOC_TTL_MS),
      });
    });
    return next.map((n) => ({ windowStartMs: toMs(n.windowStart) || now.getTime() }));
  }));
}

/**
 * 예약을 정산한다(한 트랜잭션). failed면 실패 1회를 센다. 이번 실패로 count가 max에 닿으면 그 시점(now)부터 10분 차단.
 * 예약한 창이 이미 끝나 문서가 새 창으로 넘어갔으면 건드리지 않는다.
 */
export async function settleAttempt(db: Firestore, salt: string, keys: RateKey[], reservations: Reservation[], failed: boolean, now: Date): Promise<void> {
  await retryContention(() => db.runTransaction(async (t) => {
    const refs = keys.map((k) => refOf(db, salt, k));
    const snaps = await t.getAll(...refs);
    snaps.forEach((s, i) => {
      if (!s.exists) return;
      const d = s.data()!;
      if (toMs(d.windowStart) !== reservations[i].windowStartMs) return;
      const count = (d.count as number) + (failed ? 1 : 0);
      t.update(refs[i], {
        count,
        inflight: Math.max(0, ((d.inflight as number | undefined) ?? 0) - 1),
        ...(failed && count >= keys[i].max ? { blockedUntil: new Date(now.getTime() + RATE_WINDOW_MS) } : {}),
        updatedAt: now,
        expiresAt: new Date(now.getTime() + RATE_DOC_TTL_MS),
      });
    });
  }));
}
