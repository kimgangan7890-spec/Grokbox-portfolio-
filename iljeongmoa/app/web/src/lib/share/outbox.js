/*
 * 서버 쓰기 대기열(PRD_v3 11.4, SYNC-1·3·4). 키 `ilmoa.v3.outbox`.
 * 항목에는 작업 종류·방 ID·대상 ID·requestId·생성 시각·재시도 횟수만 둔다. 공유 블록·제목은 실행 시점에 로컬 데이터로 다시 만든다(제목을 남기지 않음).
 * 순수한 목록 관리다: 서버를 부르지 않고, 저장소(localStorage 모양)만 주입받는다.
 */
export const OUTBOX_KEY = "ilmoa.v3.outbox";

/** 11.4 표의 우선순위(작을수록 먼저). 이번 단계에서 실제로 쓰는 것은 공유 계열(shareStop·titleRevoke·sharePublish·titlePublish)이다. */
export const PRIORITY = Object.freeze({
  shareStop: 1, titleRevoke: 1, noteDelete: 2, sharePublish: 3, titlePublish: 3,
  meetupCreate: 4, meetupUpdate: 4, meetupCancel: 4, noteWrite: 5,
});
/** 같은 방에서 "공유 배치 한 번"으로 처리되는 종류. 하나가 실행되면 나머지도 같은 결과를 이미 담는다. */
export const PUBLISH_KINDS = Object.freeze(["sharePublish", "titlePublish", "titleRevoke"]);

/**
 * 본문(payload)을 둘 수 있는 종류(11.4 "약속·메모 본문은 대기열에 남는다"). payload는 JSON으로 저장되는 입력 값이다
 * (약속은 {title, placeName, description, startMin, endMin, ...}, 메모는 {text, etaText}). Timestamp 같은 SDK 값은 넣지 않고 실행 때 모델이 문서를 만든다.
 * 공유 계열 항목에는 payload를 두지 않는다.
 */
export const PAYLOAD_KINDS = Object.freeze(["meetupCreate", "meetupUpdate", "meetupCancel", "noteWrite", "noteDelete"]);

export function createMemoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}

const isItem = (x) => x && typeof x === "object" && typeof x.kind === "string" && x.kind in PRIORITY
  && typeof x.roomId === "string" && typeof x.requestId === "string" && Number.isFinite(x.createdAt);

export function createOutbox({ storage = createMemoryStorage(), now = () => Date.now(), newId = () => Math.random().toString(36).slice(2) + Date.now().toString(36), key = OUTBOX_KEY } = {}) {
  let uid = null;
  let items = [];
  let seq = 0;

  const persist = () => { try { storage.setItem(key, JSON.stringify({ v: 1, uid, items })); } catch { /* 저장소 오류는 이번 실행의 메모리 대기열로 버틴다 */ } };
  const read = () => {
    try {
      const raw = JSON.parse(storage.getItem(key) ?? "null");
      if (raw && typeof raw === "object" && Array.isArray(raw.items)) return { uid: typeof raw.uid === "string" ? raw.uid : null, items: raw.items.filter(isItem) };
    } catch { /* 깨진 값은 비어 있는 대기열로 본다 */ }
    return { uid: null, items: [] };
  };

  const api = {
    /** 로그인 사용자를 정한다. 저장된 대기열이 다른 사용자 것이면 비운다(다른 계정의 작업을 보내지 않는다). 대기열이 바뀌면 true. */
    load(nextUid) {
      const saved = read();
      uid = nextUid;
      const same = saved.uid === nextUid;
      const changed = !same && saved.items.length > 0;
      items = same ? saved.items.map((i, n) => ({ ...i, seq: Number.isFinite(i.seq) ? i.seq : n + 1 })) : [];
      seq = items.reduce((m, i) => Math.max(m, i.seq), 0);
      if (!same) persist();
      return changed;
    },
    uid: () => uid,
    /** 우선순위 → 생성 순서. */
    ordered() { return [...items].sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || a.createdAt - b.createdAt || a.seq - b.seq); },
    all: () => items.map((i) => ({ ...i })),
    forRoom: (roomId) => items.filter((i) => i.roomId === roomId).map((i) => ({ ...i })),
    has: (roomId, kinds) => items.some((i) => i.roomId === roomId && (!kinds || kinds.includes(i.kind))),
    size: () => items.length,

    /**
     * 작업을 넣는다. 11.4 합치기 규칙을 적용한다. 돌려주는 값은 대기열 항목, 또는 무효화돼 넣지 않았으면 null(SYNC-4: 중지 대기 중인 방의 공유 갱신).
     */
    enqueue({ kind, roomId, targetId = null, payload }) {
      if (!(kind in PRIORITY)) throw new RangeError(`알 수 없는 작업 종류: ${kind}`);
      const isPublish = PUBLISH_KINDS.includes(kind);
      if (isPublish && items.some((i) => i.roomId === roomId && i.kind === "shareStop")) return null;
      const sameKey = (i) => i.roomId === roomId && (i.targetId ?? null) === (targetId ?? null);
      const drop = (pred) => { items = items.filter((i) => !pred(i)); };
      if (kind === "shareStop") drop((i) => i.roomId === roomId && PUBLISH_KINDS.includes(i.kind));
      else if (kind === "titleRevoke") drop((i) => i.roomId === roomId && i.kind === "titlePublish");
      else if (kind === "meetupCancel") drop((i) => sameKey(i) && i.kind === "meetupUpdate"); // 취소하면 기다리던 변경은 필요 없다
      else if (kind === "noteDelete") drop((i) => sameKey(i) && i.kind === "noteWrite");
      // 같은 방(또는 같은 대상)에 같은 종류가 이미 있으면 하나로 합친다. 내용은 실행 시점에 다시 만든다.
      const lastOnly = ["meetupUpdate", "meetupCancel", "noteWrite"].includes(kind);
      const mergeable = ["shareStop", "titleRevoke", "sharePublish", "titlePublish", "noteDelete"].includes(kind);
      if (mergeable) { const hit = items.find((i) => i.kind === kind && sameKey(i)); if (hit) return { ...hit }; }
      if (lastOnly) drop((i) => i.kind === kind && sameKey(i));
      const item = { kind, roomId, targetId, requestId: newId(), createdAt: now(), retries: 0, seq: ++seq };
      // 약속·메모 본문(11.4)은 meetup·note 계열에만 남긴다. 공유 계열에는 본문을 두지 않는다(제목 미보관).
      if (payload !== undefined && PAYLOAD_KINDS.includes(kind)) item.payload = JSON.parse(JSON.stringify(payload));
      items.push(item);
      persist();
      return { ...item };
    },
    /** 같은 방의 중지 대기를 취소한다(중지 대기 중에 다시 공유를 시작한 경우). */
    cancelStop(roomId) { const n = items.length; items = items.filter((i) => !(i.roomId === roomId && i.kind === "shareStop")); if (items.length !== n) persist(); return items.length !== n; },
    remove(requestId) { const n = items.length; items = items.filter((i) => i.requestId !== requestId); if (items.length !== n) persist(); },
    /** 방의 공유 배치 종류를 모두 뺀다. before(ms)가 있으면 그 시각 이전(포함)에 만든 것만 — 실행 중에 새로 들어온 갱신은 남긴다. */
    removePublish(roomId, before = Infinity) {
      const n = items.length;
      items = items.filter((i) => !(i.roomId === roomId && PUBLISH_KINDS.includes(i.kind) && i.seq <= before));
      if (items.length !== n) persist();
    },
    lastSeq: () => seq,
    clearRoom(roomId) { const n = items.length; items = items.filter((i) => i.roomId !== roomId); if (items.length !== n) persist(); },
    clear() { items = []; persist(); },
    /** 재시도 횟수를 1 올리고 올린 값을 돌려준다. 이미 없으면 null. */
    bump(requestId) {
      const it = items.find((i) => i.requestId === requestId);
      if (!it) return null;
      it.retries += 1; persist();
      return it.retries;
    },
  };
  return api;
}
