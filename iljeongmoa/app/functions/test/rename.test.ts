import { describe, expect, it } from "vitest";
import { checkDisplayName, validateDisplayName } from "../src/displayName";
import { ServerError } from "../src/errors";
import { handleRenameDisplayName, MAX_RENAME_WRITES, planRename } from "../src/rename";
import { createRenameStore } from "../src/renameStore";
import type { MemberRef, RenameStore, RenameTx, RenameWrite } from "../src/rename";

type Doc = Record<string, any>;

/** 메모리 저장소. transact 안에서 읽고, update는 커밋 시점에 한꺼번에 반영한다(실패하면 반영 없음). */
function fakeStore({ users = {}, members = {} }: { users?: Record<string, Doc>; members?: Record<string, Partial<MemberRef>[]> } = {}) {
  const docs: Record<string, Doc> = { ...users };
  const log = { commits: 0 };
  const store = {
    docs,
    log,
    async transact<T>(fn: (tx: RenameTx) => Promise<T>): Promise<T> {
      const pending: RenameWrite[] = [];
      const tx: RenameTx = {
        getUser: async (uid) => (docs[`users/${uid}`] ? { ...docs[`users/${uid}`] } : null),
        listMembers: async (uid) => (members[uid] ?? []).map((m) => ({ ...m }) as MemberRef),
        update: (w) => void pending.push(...w),
      };
      const r = await fn(tx);
      if (pending.length) log.commits++;
      for (const w of pending) docs[w.path] = { ...docs[w.path], ...w.data };
      return r;
    },
  };
  return store satisfies RenameStore;
}

const code = async (p: Promise<unknown>) => {
  try { await p; } catch (e) { return e instanceof ServerError ? e.code : "other"; }
  return "no-error";
};

describe("표시 이름 검증 (AUTH-1 규칙 5)", () => {
  it("1~20자 허용, 앞뒤 공백 제거", () => expect(validateDisplayName("  수연 ")).toBe("수연"));
  it("20자 허용, 21자 거절", () => {
    expect(checkDisplayName("가".repeat(20)).ok).toBe(true);
    expect(checkDisplayName("가".repeat(21))).toEqual({ ok: false, problem: "too-long" });
  });
  it("이모지는 코드 포인트 1개로 센다", () => expect(checkDisplayName("😀".repeat(20)).ok).toBe(true));
  it("빈 문자열·공백만 거절", () => {
    expect(checkDisplayName("")).toEqual({ ok: false, problem: "empty" });
    expect(checkDisplayName("   ")).toEqual({ ok: false, problem: "empty" });
  });
  it("줄바꿈·제어문자·방향 제어 문자 거절", () => {
    for (const bad of ["a\nb", "a\tb", "a\u0000b", "a b", "a‮b", "a\u0085b"]) {
      expect(checkDisplayName(bad)).toEqual({ ok: false, problem: "control" });
    }
  });
  it("문자열이 아니면 거절", () => {
    for (const bad of [null, undefined, 3, {}, ["a"]]) expect(checkDisplayName(bad)).toEqual({ ok: false, problem: "type" });
  });
});

describe("ServerError details 모양", () => {
  it("details에 항상 code를 넣고 세부 값을 유지한다", () => {
    expect(new ServerError("INVALID_ARGUMENT", "x", { problem: "empty" }).details).toEqual({ code: "INVALID_ARGUMENT", problem: "empty" });
    expect(new ServerError("UNAUTHENTICATED", "x").details).toEqual({ code: "UNAUTHENTICATED" });
  });
  it("잘못된 이름은 problem을 담아 던진다", () => {
    try { validateDisplayName(""); throw new Error("no-throw"); } catch (e) {
      expect((e as ServerError).details).toEqual({ code: "INVALID_ARGUMENT", problem: "empty" });
    }
  });
});

describe("createRenameStore 경합 재시도 (txRetry)", () => {
  const aborted = () => Object.assign(new Error("aborted"), { code: 10 });
  const fakeDb = (failures: number, err: () => Error = aborted) => {
    const calls = { n: 0 };
    const db = {
      runTransaction: async (fn: (t: unknown) => Promise<unknown>) => {
        calls.n++;
        if (calls.n <= failures) throw err();
        return fn({ get: async () => ({ exists: true, data: () => ({}), docs: [] }), getAll: async () => [], update: () => {} });
      },
      doc: (p: string) => ({ path: p }),
      collection: (p: string) => ({ path: p }),
    };
    return { db: db as never, calls };
  };

  it("ABORTED는 재시도해 성공한다", async () => {
    const { db, calls } = fakeDb(2);
    expect(await createRenameStore(db).transact(async () => "ok")).toBe("ok");
    expect(calls.n).toBe(3);
  });
  it("ABORTED가 계속되면 첫 시도 + 3회 재시도 뒤 UNAVAILABLE", async () => {
    const { db, calls } = fakeDb(99);
    const e = await createRenameStore(db).transact(async () => "ok").catch((x) => x);
    expect(e).toBeInstanceOf(ServerError);
    expect(e.code).toBe("UNAVAILABLE");
    expect(e.details).toMatchObject({ code: "UNAVAILABLE" });
    expect(calls.n).toBe(4);
  });
  it("ABORTED가 아닌 오류는 재시도 없이 그대로 던진다", async () => {
    const { db, calls } = fakeDb(99, () => Object.assign(new Error("boom"), { code: 13 }));
    await expect(createRenameStore(db).transact(async () => "ok")).rejects.toThrow("boom");
    expect(calls.n).toBe(1);
  });
});

describe("planRename", () => {
  it("users 먼저, 방 ID 순, 중복 제거", () => {
    const w = planRename("u1", "새", [{ roomId: "b" }, { roomId: "a" }, { roomId: "b" }]);
    expect(w.map((x) => x.path)).toEqual(["users/u1", "rooms/a/members/u1", "rooms/b/members/u1"]);
  });
  it("이미 같은 이름인 멤버 문서는 건너뛴다", () => {
    const w = planRename("u1", "새", [{ roomId: "a", displayName: "새" }, { roomId: "b", displayName: "옛" }]);
    expect(w.map((x) => x.path)).toEqual(["users/u1", "rooms/b/members/u1"]);
  });
});

describe("renameDisplayName (AUTH-1 수용 기준)", () => {
  it("방 2개 멤버: users와 두 멤버 문서가 모두 새 이름", async () => {
    const store = fakeStore({
      users: { "users/u1": { displayName: "옛" } },
      members: { u1: [{ roomId: "r1", displayName: "옛" }, { roomId: "r2", displayName: "옛" }] },
    });
    const r = await handleRenameDisplayName(store, "u1", { displayName: "수연" });
    expect(r).toEqual({ displayName: "수연", changed: true, updatedMembers: 2 });
    expect(store.docs["users/u1"].displayName).toBe("수연");
    expect(store.docs["rooms/r1/members/u1"].displayName).toBe("수연");
    expect(store.docs["rooms/r2/members/u1"].displayName).toBe("수연");
    expect(store.log.commits).toBe(1);
  });
  it("방이 없어도 users만 바뀐다", async () => {
    const store = fakeStore({ users: { "users/u1": { displayName: "옛" } } });
    const r = await handleRenameDisplayName(store, "u1", { displayName: "새" });
    expect(r).toEqual({ displayName: "새", changed: true, updatedMembers: 0 });
  });
  it("같은 이름이면 쓰지 않는다(멱등)", async () => {
    const store = fakeStore({ users: { "users/u1": { displayName: "수연" } }, members: { u1: [{ roomId: "r1", displayName: "수연" }] } });
    const r = await handleRenameDisplayName(store, "u1", { displayName: "수연" });
    expect(r.changed).toBe(false);
    expect(store.log.commits).toBe(0);
  });
  it("users는 같지만 멤버 문서가 어긋나 있으면 맞춘다", async () => {
    const store = fakeStore({ users: { "users/u1": { displayName: "수연" } }, members: { u1: [{ roomId: "r1", displayName: "옛" }] } });
    const r = await handleRenameDisplayName(store, "u1", { displayName: "수연" });
    expect(r).toEqual({ displayName: "수연", changed: true, updatedMembers: 1 });
  });
  it("남의 문서는 건드리지 않는다(호출자 uid만 사용)", async () => {
    const store = fakeStore({
      users: { "users/u1": { displayName: "옛" }, "users/u2": { displayName: "다른" } },
      members: { u1: [{ roomId: "r1" }], u2: [{ roomId: "r1" }] },
    });
    await handleRenameDisplayName(store, "u1", { displayName: "새" });
    expect(store.docs["users/u2"].displayName).toBe("다른");
    expect(store.docs["rooms/r1/members/u2"]).toBeUndefined();
  });
  it("로그인 안 하면 UNAUTHENTICATED", async () => {
    expect(await code(handleRenameDisplayName(fakeStore(), null, { displayName: "a" }))).toBe("UNAUTHENTICATED");
    expect(await code(handleRenameDisplayName(fakeStore(), undefined, { displayName: "a" }))).toBe("UNAUTHENTICATED");
  });
  it("잘못된 이름·여분 필드·객체 아님은 INVALID_ARGUMENT, 쓰기 없음", async () => {
    const store = fakeStore({ users: { "users/u1": { displayName: "옛" } } });
    expect(await code(handleRenameDisplayName(store, "u1", { displayName: "a\nb" }))).toBe("INVALID_ARGUMENT");
    expect(await code(handleRenameDisplayName(store, "u1", { displayName: "a", plan: "premium" }))).toBe("INVALID_ARGUMENT");
    expect(await code(handleRenameDisplayName(store, "u1", null))).toBe("INVALID_ARGUMENT");
    expect(await code(handleRenameDisplayName(store, "u1", []))).toBe("INVALID_ARGUMENT");
    expect(store.docs["users/u1"].displayName).toBe("옛");
  });
  it("users 문서가 없으면 FAILED_PRECONDITION", async () => {
    expect(await code(handleRenameDisplayName(fakeStore(), "u1", { displayName: "새" }))).toBe("FAILED_PRECONDITION");
  });
  it("쓰기 상한을 넘으면 RESOURCE_EXHAUSTED, 아무것도 쓰지 않는다", async () => {
    const many = Array.from({ length: MAX_RENAME_WRITES }, (_, i) => ({ roomId: `r${i}`, displayName: "옛" }));
    const store = fakeStore({ users: { "users/u1": { displayName: "옛" } }, members: { u1: many } });
    expect(await code(handleRenameDisplayName(store, "u1", { displayName: "새" }))).toBe("RESOURCE_EXHAUSTED");
    expect(store.log.commits).toBe(0);
  });
});
