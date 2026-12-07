import type { Firestore, Transaction } from "firebase-admin/firestore";
import { ServerError } from "./errors";

/**
 * 방 처리 함수(rooms.ts·roomAdmin.ts)의 트랜잭션 경합 처리.
 * 같은 방 문서에 요청이 몰리면 Firestore가 락 경합(ABORTED)으로 SDK 내장 재시도를 다 쓰고 실패할 수 있다.
 * 그 경우만 짧은 지수 백오프로 몇 번 더 시도하고, 그래도 안 되면 ServerError UNAVAILABLE로 바꾼다
 * (웹은 details.code로 "잠시 후 다시 시도해 주세요"를 보여 준다). 다른 오류(ServerError 포함)는 그대로 던진다.
 * 트랜잭션 본문은 읽기·검증·쓰기만 하므로 다시 실행해도 안전하다. usage.ts는 이 도우미를 쓰지 않는다.
 */
export const TX_RETRIES = 3; // 첫 시도 뒤 재시도 횟수
export const TX_BACKOFF_BASE_MS = 25;

export const isAborted = (e: unknown): boolean => {
  const code = (e as { code?: unknown } | null)?.code;
  return code === 10 || code === "aborted" || code === "ABORTED";
};

export async function withContentionRetry<T>(
  fn: () => Promise<T>,
  opts: { retries?: number; baseMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  const retries = opts.retries ?? TX_RETRIES;
  const baseMs = opts.baseMs ?? TX_BACKOFF_BASE_MS;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (!isAborted(e)) throw e;
      if (attempt >= retries) throw new ServerError("UNAVAILABLE", "요청이 몰려 처리하지 못했다. 잠시 후 다시 시도해 달라", { reason: "CONTENTION" });
      await sleep(baseMs * 2 ** attempt * (0.5 + Math.random())); // 25·50·100ms 안팎 + 흔들림
    }
  }
}

/** db.runTransaction + 경합 재시도. */
export const runRoomTx = <T>(db: Firestore, update: (t: Transaction) => Promise<T>): Promise<T> =>
  withContentionRetry(() => db.runTransaction(update));
