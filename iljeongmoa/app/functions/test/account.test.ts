import { beforeAll, describe, expect, it, vi } from "vitest";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { ACCOUNT_DELETION_RECORD_DAYS, handleDeleteAccount, REAUTH_WINDOW_MS, type AccountDeps } from "../src/account";
import { ServerError } from "../src/errors";
import { handleLeaveRoom, handleRemoveMember } from "../src/roomAdmin";
import { handleMemberWritten } from "../src/sharingCount";
import { handleCreateInvite, handleCreateRoom, handleJoinRoom, type CallContext } from "../src/rooms";

/** 에뮬레이터용. AUTH-3 ①②, 4.17 계정 삭제, 9.9 둘째 기준. Auth는 주입한 모의를 쓴다. */
let db: FirebaseFirestore.Firestore;
let n = 0;
const RUN = Math.random().toString(36).slice(2, 8); // 실행마다 고유한 접두어(같은 에뮬레이터 재실행 격리)
const uniq = () => `${RUN}${Date.now().toString(36)}${(n++).toString(36)}`;
const NOW = () => new Date();
const ctx = (uid: string, authTime: number | null = Math.floor(Date.now() / 1000)): CallContext => ({ uid, app: { appId: "test-app" }, ip: null, authTime });
const reqId = () => `req-${uniq()}-abcdefgh`;
const mkUser = async (name = "수연") => {
  const uid = `u${uniq()}`;
  await db.doc(`users/${uid}`).set({ displayName: name, createdAt: new Date(), schemaRev: 3 });
  return uid;
};
const roomDeps = () => ({ db });
const exists = async (path: string) => (await db.doc(path).get()).exists;
const get = async (path: string) => (await db.doc(path).get()).data();
const fail = async (p: Promise<unknown>): Promise<ServerError> => {
  try { await p; } catch (e) { if (e instanceof ServerError) return e; throw e; }
  throw new Error("실패해야 하는 호출이 성공했다");
};

async function mkRoom(owner: string, name: string, members: string[] = []) {
  const { roomId } = await handleCreateRoom(roomDeps(), ctx(owner), { requestId: reqId(), name });
  if (members.length) {
    const inv = await handleCreateInvite(roomDeps(), ctx(owner), { roomId });
    for (const m of members) await handleJoinRoom(roomDeps(), ctx(m), { requestId: reqId(), code: inv.code });
  }
  return roomId;
}

/** 이 테스트가 만든 범위(users/{me}, accountDeletions/{me}, 이 world의 방들)만 재귀로 훑어, 경로에 내 uid가 들어간 문서(빈 부모 문서 포함)를 찾는다. */
async function pathsWith(w: World): Promise<string[]> {
  const needle = w.me;
  const found: string[] = [];
  const walkDoc = async (ref: FirebaseFirestore.DocumentReference) => {
    if (ref.path.includes(needle)) found.push(ref.path);
    for (const c of await ref.listCollections()) await walkCol(c);
  };
  const walkCol = async (col: FirebaseFirestore.CollectionReference) => {
    for (const d of await col.listDocuments()) await walkDoc(d);
  };
  for (const root of [`users/${w.me}`, `accountDeletions/${w.me}`, ...[w.A, w.B, w.C, w.D, w.E].map((r) => `rooms/${r}`)]) {
    const ref = db.doc(root);
    // 루트는 listDocuments를 거치지 않으므로, 문서도 하위 컬렉션도 없으면 건너뛴다(DB 전체 훑기와 같은 결과).
    if ((await ref.get()).exists || (await ref.listCollections()).length > 0) await walkDoc(ref);
  }
  return found.sort();
}

interface World { me: string; x: string; y: string; owner: string; A: string; B: string; C: string; D: string; E: string; meetups: string[] }
/** 방 A(내가 방장, 멤버 2명), 방 B(혼자 방장), 방 C(일반 멤버), 방 D(예전에 나감), 방 E(내보내짐). */
async function world(): Promise<World> {
  const me = await mkUser("나"), x = await mkUser("멤버엑스"), y = await mkUser("멤버와이"), owner = await mkUser("다른방장");
  const A = await mkRoom(me, "방A", [x, y]);
  const B = await mkRoom(me, "방B");
  const C = await mkRoom(owner, "방C", [me]);
  const D = await mkRoom(owner, "방D", [me]);
  const E = await mkRoom(owner, "방E", [me]);
  const meetups: string[] = [];
  const put = async (roomId: string, id: string, extra: Record<string, unknown>) => {
    await db.doc(`rooms/${roomId}/meetups/${id}`).set({ title: "약속", version: 1, createdBy: me, updatedBy: me, targetUids: [me, owner], ...extra });
    meetups.push(`rooms/${roomId}/meetups/${id}`);
  };
  await put(A, "m1", {});
  await put(A, "m2", { createdBy: x, updatedBy: me });
  await put(C, "m3", { createdBy: owner, targetUids: [me] });
  await put(D, "m4", {});
  for (const [roomId, mid] of [[A, "m1"], [A, "m2"], [C, "m3"], [D, "m4"], [A, "m1"]]) {
    await db.doc(`rooms/${roomId}/meetups/${mid}/notes/${me}`).set({ uid: me, text: `곧 도착 ${uniq()}` });
  }
  for (const roomId of [A, B, C]) {
    await db.doc(`rooms/${roomId}/freeBusy/${me}`).set({ uid: me, generation: 1, blocks: "" });
    await db.doc(`rooms/${roomId}/titles/${me}`).set({ uid: me, generation: 1 });
  }
  await db.doc(`users/${me}/usage/2026-11`).set({ count: 3 });
  await db.doc(`users/${me}/usageRequests/r1`).set({ status: "done" });
  await handleLeaveRoom(roomDeps(), ctx(me), { roomId: D }); // 내가 만든 m4는 남는다
  await handleRemoveMember(roomDeps(), ctx(owner), { roomId: E, uid: me }); // bans/{me}
  return { me, x, y, owner, A, B, C, D, E, meetups };
}

const plansOf = (w: World) => ({ ownerPlans: [{ roomId: w.A, action: "transfer", toUid: w.x }] });
const mkDeps = (extra: Partial<AccountDeps> = {}): AccountDeps & { auth: { deleteUser: ReturnType<typeof vi.fn> } } =>
  ({ db, auth: { deleteUser: vi.fn(async () => undefined) }, now: NOW, ...extra } as never);

async function expectFullyDeleted(w: World) {
  // 9.9 둘째 기준 / AUTH-3 ①: uid가 경로에 들어간 문서는 진행 기록 하나뿐이다.
  expect(await pathsWith(w)).toEqual([`accountDeletions/${w.me}`]);
  for (const path of w.meetups) {
    const m = await get(path);
    if (!m) continue;
    expect(m.createdBy === w.me || m.updatedBy === w.me).toBe(false);
    expect(m.targetUids ?? []).not.toContain(w.me);
  }
  expect((await get(w.meetups[0]))!.createdBy).toBe("deleted"); // 방 A 약속(작성 me)
  expect((await get(w.meetups[3]))!.createdBy).toBe("deleted"); // 나간 방 D의 약속
  expect((await get(w.meetups[0]))!.version).toBe(1); // version은 올리지 않는다
  expect((await get(`rooms/${w.A}`))!.ownerUid).toBe(w.x);
  expect((await get(`rooms/${w.A}`))!.status).toBe("active");
  expect((await get(`rooms/${w.B}`))!.status).toBe("closed");
  expect((await get(`rooms/${w.B}`))!.ownerUid).toBe("deleted");
  expect((await get(`rooms/${w.C}`))!.memberCount).toBe(1);
  expect((await get(`rooms/${w.E}/bans/${w.me}`))).toBeUndefined();
}

beforeAll(() => { if (!getApps().length) initializeApp({ projectId: "demo-ilmoa" }); db = getFirestore(); });

describe("AUTH-3 deleteAccount", () => {
  it("방 3개 멤버·메모·약속이 있는 사용자가 삭제를 끝내면 uid 경로가 진행 기록 하나뿐이고 약속 createdBy는 deleted다", async () => {
    const w = await world();
    expect(await pathsWith(w)).not.toEqual([]);
    const d = mkDeps();
    expect(await handleDeleteAccount(d, ctx(w.me), plansOf(w))).toEqual({ alreadyDone: false });
    await expectFullyDeleted(w);
    expect(d.auth.deleteUser).toHaveBeenCalledWith(w.me);
    // 다른 멤버 데이터는 그대로
    expect(await exists(`rooms/${w.A}/members/${w.y}`)).toBe(true);
    expect(await exists(`users/${w.y}`)).toBe(true);
    expect((await get(`rooms/${w.A}/members/${w.x}`))!.role).toBe("owner");
    // 내가 만든 방 B의 공유 데이터는 없다
    expect(await exists(`rooms/${w.B}/freeBusy/${w.me}`)).toBe(false);
  });

  it("단계 3에서 중단되면 진행 기록은 step 2·running이고, 다시 부르면 끝까지 가며 세 번째 호출은 alreadyDone이다", async () => {
    const w = await world();
    const boom = new Error("중단");
    await expect(handleDeleteAccount(mkDeps({ afterStep: (k) => { if (k === 3) throw boom; } }), ctx(w.me), plansOf(w))).rejects.toBe(boom);
    const rec = (await get(`accountDeletions/${w.me}`))!;
    expect(rec.step).toBe(2);
    expect(rec.status).toBe("running");
    // 이어받을 때는 저장된 계획을 쓴다(새 요청에 계획이 없어도 된다)
    const d = mkDeps();
    expect(await handleDeleteAccount(d, ctx(w.me), {})).toEqual({ alreadyDone: false });
    await expectFullyDeleted(w);
    expect(d.auth.deleteUser).toHaveBeenCalledTimes(1);
    const again = mkDeps();
    expect(await handleDeleteAccount(again, ctx(w.me), plansOf(w))).toEqual({ alreadyDone: true });
    expect(again.auth.deleteUser).not.toHaveBeenCalled();
  });

  it("단계 4·5(users 삭제 후, Auth 삭제 전)에서 중단돼도 다시 부르면 끝난다", async () => {
    const w = await world();
    await expect(handleDeleteAccount(mkDeps({ afterStep: (k) => { if (k === 4) throw new Error("중단"); } }), ctx(w.me), plansOf(w))).rejects.toThrow("중단");
    expect((await get(`accountDeletions/${w.me}`))!.step).toBe(3);
    expect(await handleDeleteAccount(mkDeps(), ctx(w.me), plansOf(w))).toEqual({ alreadyDone: false });
    await expectFullyDeleted(w);
  });

  it("재인증이 없거나 오래됐으면 REAUTH_REQUIRED이고 아무 문서도 바뀌지 않는다", async () => {
    const w = await world();
    const before = await pathsWith(w);
    const old = Math.floor((Date.now() - REAUTH_WINDOW_MS - 60_000) / 1000);
    for (const t of [null, old]) {
      const e = await fail(handleDeleteAccount(mkDeps(), ctx(w.me, t), plansOf(w)));
      expect(e.code).toBe("REAUTH_REQUIRED");
    }
    expect(await pathsWith(w)).toEqual(before);
    expect(await exists(`accountDeletions/${w.me}`)).toBe(false);
    expect((await get(`rooms/${w.A}`))!.ownerUid).toBe(w.me);
  });

  it("방장 방 계획이 빠지면 OWNER_PLAN_REQUIRED(roomIds)이고 혼자인 방은 계획이 없어도 된다", async () => {
    const w = await world();
    const e = await fail(handleDeleteAccount(mkDeps(), ctx(w.me), {}));
    expect(e.code).toBe("OWNER_PLAN_REQUIRED");
    expect(e.details.roomIds).toEqual([w.A]);
    expect(await exists(`accountDeletions/${w.me}`)).toBe(false);
    expect((await get(`rooms/${w.B}`))!.status).toBe("active");
    // A는 닫기로, B(혼자)는 계획 없이 통과
    await handleDeleteAccount(mkDeps(), ctx(w.me), { ownerPlans: [{ roomId: w.A, action: "close" }] });
    expect((await get(`rooms/${w.A}`))!.status).toBe("closed");
    expect((await get(`rooms/${w.B}`))!.status).toBe("closed");
  });

  it("transfer 대상이 멤버가 아니면 거절하고 아무것도 바꾸지 않는다", async () => {
    const w = await world();
    const e = await fail(handleDeleteAccount(mkDeps(), ctx(w.me), { ownerPlans: [{ roomId: w.A, action: "transfer", toUid: w.owner }] }));
    expect(e.code).toBe("FAILED_PRECONDITION");
    expect(await exists(`accountDeletions/${w.me}`)).toBe(false);
    expect((await get(`rooms/${w.A}`))!.ownerUid).toBe(w.me);
  });

  it("로그인하지 않았으면 UNAUTHENTICATED, 허용되지 않은 필드·형식은 INVALID_ARGUMENT", async () => {
    expect((await fail(handleDeleteAccount(mkDeps(), { uid: null, authTime: 1 }, {}))).code).toBe("UNAUTHENTICATED");
    const me = await mkUser();
    expect((await fail(handleDeleteAccount(mkDeps(), ctx(me), { extra: 1 }))).code).toBe("INVALID_ARGUMENT");
    expect((await fail(handleDeleteAccount(mkDeps(), ctx(me), { ownerPlans: [{ roomId: "r", action: "x" }] }))).code).toBe("INVALID_ARGUMENT");
    expect((await fail(handleDeleteAccount(mkDeps(), ctx(me), { ownerPlans: [{ roomId: "r", action: "close", toUid: "u" }] }))).code).toBe("INVALID_ARGUMENT");
    expect(await exists(`users/${me}`)).toBe(true);
  });

  it("deleteUser가 auth/user-not-found를 던지면 성공으로 처리하고, 다른 오류는 전달해 다시 부를 수 있게 둔다", async () => {
    const me = await mkUser();
    const notFound = mkDeps({ auth: { deleteUser: vi.fn(async () => { throw Object.assign(new Error("x"), { code: "auth/user-not-found" }); }) } });
    expect(await handleDeleteAccount(notFound, ctx(me), {})).toEqual({ alreadyDone: false });
    expect((await get(`accountDeletions/${me}`))!.status).toBe("done");

    const me2 = await mkUser();
    const other = mkDeps({ auth: { deleteUser: vi.fn(async () => { throw Object.assign(new Error("x"), { code: "auth/internal-error" }); }) } });
    await expect(handleDeleteAccount(other, ctx(me2), {})).rejects.toThrow("x");
    expect((await get(`accountDeletions/${me2}`))!.step).toBe(4);
    expect(await handleDeleteAccount(mkDeps(), ctx(me2), {})).toEqual({ alreadyDone: false });
  });

  it("진행 기록은 허용 키만 갖고 이름·방 이름이 없으며 expiresAt은 completedAt + 30일이다", async () => {
    const w = await world();
    await handleDeleteAccount(mkDeps(), ctx(w.me), plansOf(w));
    const rec = (await get(`accountDeletions/${w.me}`))!;
    expect(Object.keys(rec).sort()).toEqual(["attempts", "completedAt", "expiresAt", "startedAt", "status", "step", "updatedAt"]);
    expect(rec.status).toBe("done");
    expect(rec.step).toBe(5);
    const dump = JSON.stringify(rec);
    for (const s of ["나", "멤버엑스", "방A", "방B", "독서"]) expect(dump.includes(`"${s}"`)).toBe(false);
    expect(rec.expiresAt.toMillis() - rec.completedAt.toMillis()).toBe(ACCOUNT_DELETION_RECORD_DAYS * 86_400_000);
  });

  it("내가 만든 초대는 작성자를 지우고 철회하며, 내가 한 내보내기 기록은 bannedBy만 deleted가 된다", async () => {
    const w = await world();
    const invs = await db.collection("invites").where("createdBy", "==", w.me).get();
    expect(invs.size).toBeGreaterThan(0);
    // 내가 방장일 때 내보낸 멤버: 방 A에서 y를 내보내 bans/{y}.bannedBy == me
    await handleRemoveMember(roomDeps(), ctx(w.me), { roomId: w.A, uid: w.y });
    await handleDeleteAccount(mkDeps(), ctx(w.me), { ownerPlans: [{ roomId: w.A, action: "transfer", toUid: w.x }] });
    for (const i of invs.docs) {
      const v = (await i.ref.get()).data()!;
      expect(v.createdBy).toBe("deleted");
      expect(v.revoked).toBe(true);
    }
    expect((await get(`rooms/${w.A}/bans/${w.y}`))!.bannedBy).toBe("deleted");
  });

  it("보안: 요청에 다른 사용자 uid를 넣으면 거절되고 그 사용자의 문서·Auth는 그대로다", async () => {
    const w = await world();
    const victim = await mkUser("피해자");
    await db.doc(`users/${victim}/usage/2026-11`).set({ count: 1 });
    for (const field of ["uid", "targetUid", "userId"]) {
      const d = mkDeps();
      const e = await fail(handleDeleteAccount(d, ctx(w.me), { [field]: victim, ...plansOf(w) }));
      expect(e.code).toBe("INVALID_ARGUMENT");
      expect(d.auth.deleteUser).not.toHaveBeenCalled();
    }
    expect(await exists(`accountDeletions/${victim}`)).toBe(false);
    expect(await exists(`accountDeletions/${w.me}`)).toBe(false);
    expect(await exists(`users/${victim}`)).toBe(true);
    expect(await exists(`users/${victim}/usage/2026-11`)).toBe(true);
  });

  it("보안: 호출자가 남의 방 계획이나 남의 uid(toUid)를 넣어도 호출자 자신만 처리되고 남의 방·계정은 그대로다", async () => {
    const w = await world();
    const victim = await mkUser("피해자");
    const vRoom = await mkRoom(victim, "피해자방", [w.x]);
    const attacker = await mkUser("공격자");
    const d = mkDeps();
    // 남의 방에 대한 닫기·이전 계획: 호출자가 방장이 아니므로 무시된다.
    expect(await handleDeleteAccount(d, ctx(attacker), { ownerPlans: [{ roomId: vRoom, action: "close" }, { roomId: w.A, action: "transfer", toUid: victim }] })).toEqual({ alreadyDone: false });
    expect(d.auth.deleteUser).toHaveBeenCalledTimes(1);
    expect(d.auth.deleteUser).toHaveBeenCalledWith(attacker);
    expect((await get(`rooms/${vRoom}`))!.status).toBe("active");
    expect((await get(`rooms/${vRoom}`))!.ownerUid).toBe(victim);
    expect((await get(`rooms/${w.A}`))!.ownerUid).toBe(w.me);
    expect(await exists(`users/${victim}`)).toBe(true);
    expect(await exists(`accountDeletions/${victim}`)).toBe(false);
    expect(await exists(`users/${attacker}`)).toBe(false);
    expect(await exists(`rooms/${vRoom}/members/${w.x}`)).toBe(true);
  });

  it("삭제 뒤 sharingCount: 공유 중이던 멤버가 삭제되고 member 쓰기 트리거를 처리하면 방의 sharingCount가 1 줄어든다", async () => {
    const w = await world();
    const on = { sharing: { state: "on", visibility: "busy", generation: 1, publishedAt: new Date() } };
    await db.doc(`rooms/${w.A}/members/${w.me}`).set(on, { merge: true });
    await db.doc(`rooms/${w.A}/members/${w.x}`).set(on, { merge: true });
    const before = (await db.doc(`rooms/${w.A}/members/${w.me}`).get()).data();
    await handleMemberWritten(db, w.A, undefined, before); // 공유 시작 이벤트(트리거 흉내)
    expect((await get(`rooms/${w.A}`))!.sharingCount).toBe(2);
    await handleDeleteAccount(mkDeps(), ctx(w.me), plansOf(w));
    expect(await exists(`rooms/${w.A}/members/${w.me}`)).toBe(false);
    // 삭제된 멤버 문서 이벤트를 트리거 핸들러에 넘긴다(index.ts onMemberWritten과 같은 호출).
    const out = await handleMemberWritten(db, w.A, before, undefined);
    expect(out).toMatchObject({ skipped: false, sharingCount: 1 });
    expect((await get(`rooms/${w.A}`))!.sharingCount).toBe(1);
    await handleMemberWritten(db, w.A, before, undefined); // 같은 이벤트 재처리도 같은 값(멱등)
    expect((await get(`rooms/${w.A}`))!.sharingCount).toBe(1);
  });
});
