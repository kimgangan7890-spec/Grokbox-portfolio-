import { validateDisplayName } from "./displayName";
import { asPlainObject, needUid, ServerError } from "./errors";

/**
 * PRD_v3 AUTH-1 규칙 6·8.3: renameDisplayName — 표시 이름을 바꾸는 유일한 경로.
 * users/{uid}.displayName과 내 모든 rooms/{roomId}/members/{uid}.displayName을 한 트랜잭션으로 바꾼다.
 * 약속·메모에는 이름 사본이 없어 퍼뜨릴 곳은 이 둘뿐이다(M3).
 * Firebase에 의존하지 않는다. 읽기·쓰기는 store(래퍼가 만든 어댑터)가 맡는다:
 *   store.transact(fn(tx)) — tx.getUser(uid), tx.listMembers(uid) → [{roomId, displayName}], tx.update(writes)
 */

/** 한 커밋 쓰기 상한(Firestore 500). TODO(DQ-5): 사용자당 방 수 상한이 정해지면 그 값 + 1 이하인지 확인한다. */
export const MAX_RENAME_WRITES = 500;

export interface MemberRef { roomId: string; displayName?: string }
export interface RenameWrite { path: string; data: { displayName: string } }
export interface RenameTx {
  getUser(uid: string): Promise<{ displayName?: string } | null>;
  listMembers(uid: string): Promise<MemberRef[]>;
  update(writes: RenameWrite[]): void;
}
export interface RenameStore { transact<T>(fn: (tx: RenameTx) => Promise<T>): Promise<T> }
export interface RenameResult { displayName: string; changed: boolean; updatedMembers: number }

export function parseRenameInput(data: unknown): { displayName: string } {
  const d = asPlainObject(data, ["displayName"]);
  return { displayName: validateDisplayName(d.displayName) };
}

/** 바꿀 문서 목록. users 문서가 먼저, 멤버 문서는 방 ID 순(중복 제거). 이미 같은 이름인 멤버 문서는 건너뛴다. */
export function planRename(uid: string, displayName: string, members: Partial<MemberRef>[]): RenameWrite[] {
  const rooms = [
    ...new Set(
      members
        .filter((m) => typeof m.roomId === "string" && m.roomId && m.displayName !== displayName)
        .map((m) => m.roomId as string),
    ),
  ].sort();
  return [
    { path: `users/${uid}`, data: { displayName } },
    ...rooms.map((roomId) => ({ path: `rooms/${roomId}/members/${uid}`, data: { displayName } })),
  ];
}

export async function handleRenameDisplayName(
  store: RenameStore,
  uid: string | null | undefined,
  data: unknown,
): Promise<RenameResult> {
  const id = needUid(uid);
  const { displayName } = parseRenameInput(data);
  return store.transact(async (tx) => {
    const user = await tx.getUser(id);
    // 첫 로그인 때 클라이언트가 users/{uid}를 만든다(AUTH-1 규칙 4·6). 없으면 바꿀 대상이 없다.
    if (!user) throw new ServerError("FAILED_PRECONDITION", "사용자 문서가 아직 없다(첫 로그인 생성 먼저)");
    const members = await tx.listMembers(id);
    const writes = planRename(id, displayName, members);
    const memberWrites = writes.length - 1;
    if (user.displayName === displayName && memberWrites === 0) {
      return { displayName, changed: false, updatedMembers: 0 };
    }
    if (writes.length > MAX_RENAME_WRITES) {
      throw new ServerError("RESOURCE_EXHAUSTED", "방이 너무 많아 한 번에 바꿀 수 없다", { rooms: memberWrites });
    }
    tx.update(writes);
    return { displayName, changed: true, updatedMembers: memberWrites };
  });
}
