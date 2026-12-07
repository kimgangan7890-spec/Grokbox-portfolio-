import { beforeAll, describe, expect, it } from "vitest";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { CLOSED_ROOM_RETENTION_DAYS, EXPIRED_INVITE_RETENTION_DAYS, handlePurgeClosedRooms, handlePurgeExpiredInvites } from "../src/purge";

/** 에뮬레이터용. purgeClosedRooms 본체(9.6 방 닫기 행). onSchedule 래퍼는 부르지 않고 본체만 시험한다. */
let db: FirebaseFirestore.Firestore;
let n = 0;
const uniq = () => `${Date.now().toString(36)}${(n++).toString(36)}`;
const DAY = 86_400_000;
const exists = async (path: string) => (await db.doc(path).get()).exists;

beforeAll(() => { if (!getApps().length) initializeApp({ projectId: "demo-ilmoa" }); db = getFirestore(); });

/** 방 + 멤버 2명 + 약속·메모·freeBusy·titles·bans·roomIndex. */
async function mkRoom(status: "active" | "closed", closedAt: Date | null) {
  const roomId = `r-${uniq()}`;
  const [a, b] = [`ua-${uniq()}`, `ub-${uniq()}`];
  await db.doc(`rooms/${roomId}`).set({ name: "독서모임", ownerUid: a, status, closedAt, memberCount: 2 });
  for (const u of [a, b]) {
    await db.doc(`rooms/${roomId}/members/${u}`).set({ uid: u, role: u === a ? "owner" : "member" });
    await db.doc(`users/${u}/roomIndex/${roomId}`).set({ roomId, name: "독서모임" });
    await db.doc(`rooms/${roomId}/freeBusy/${u}`).set({ uid: u });
    await db.doc(`rooms/${roomId}/titles/${u}`).set({ uid: u });
    await db.doc(`rooms/${roomId}/meetups/m1/notes/${u}`).set({ uid: u, text: "곧 도착" });
  }
  await db.doc(`rooms/${roomId}/meetups/m1`).set({ title: "약속", createdBy: a });
  await db.doc(`rooms/${roomId}/bans/x1`).set({ uid: "x1", bannedBy: a });
  return { roomId, a, b };
}
const paths = (r: { roomId: string; a: string; b: string }) => [
  `rooms/${r.roomId}`, `rooms/${r.roomId}/members/${r.a}`, `rooms/${r.roomId}/members/${r.b}`, `rooms/${r.roomId}/meetups/m1`,
  `rooms/${r.roomId}/meetups/m1/notes/${r.a}`, `rooms/${r.roomId}/bans/x1`, `rooms/${r.roomId}/freeBusy/${r.a}`, `rooms/${r.roomId}/titles/${r.b}`,
  `users/${r.a}/roomIndex/${r.roomId}`, `users/${r.b}/roomIndex/${r.roomId}`,
];

describe("purgeClosedRooms", () => {
  it("보관 기간(30일)이 지난 닫힌 방은 방·멤버·약속·메모·bans와 모든 멤버의 roomIndex가 사라진다", async () => {
    const now = new Date();
    const old = await mkRoom("closed", new Date(now.getTime() - (CLOSED_ROOM_RETENTION_DAYS + 1) * DAY));
    for (const p of paths(old)) expect(await exists(p)).toBe(true);
    const out = await handlePurgeClosedRooms(db, now);
    expect(out.purged).toBeGreaterThanOrEqual(1);
    for (const p of paths(old)) expect(await exists(p)).toBe(false);
  });

  it("29일 전에 닫힌 방과 active 방은 그대로 남는다", async () => {
    const now = new Date();
    const recent = await mkRoom("closed", new Date(now.getTime() - 29 * DAY));
    const active = await mkRoom("active", null);
    await handlePurgeClosedRooms(db, now);
    for (const p of [...paths(recent), ...paths(active)]) expect(await exists(p)).toBe(true);
  });

  it("두 번 돌려도 오류가 없고 두 번째는 이 방을 다시 처리하지 않는다", async () => {
    const now = new Date();
    const old = await mkRoom("closed", new Date(now.getTime() - 40 * DAY));
    await handlePurgeClosedRooms(db, now);
    await expect(handlePurgeClosedRooms(db, now)).resolves.toBeDefined();
    expect(await exists(`rooms/${old.roomId}`)).toBe(false);
  });

  it("한 번에 최대 N개 방만 처리하고 나머지는 다음 실행이 처리한다", async () => {
    const now = new Date();
    const rs = [await mkRoom("closed", new Date(now.getTime() - 50 * DAY)), await mkRoom("closed", new Date(now.getTime() - 51 * DAY))];
    // 다른 테스트가 남긴 대상이 없도록 먼저 비운다
    await handlePurgeClosedRooms(db, now);
    const more = [await mkRoom("closed", new Date(now.getTime() - 50 * DAY)), await mkRoom("closed", new Date(now.getTime() - 51 * DAY))];
    expect((await handlePurgeClosedRooms(db, now, 1)).purged).toBe(1);
    expect((await handlePurgeClosedRooms(db, now, 1)).purged).toBe(1);
    for (const r of [...rs, ...more]) expect(await exists(`rooms/${r.roomId}`)).toBe(false);
  });
});

describe("purgeExpiredInvites (9.7 초대 만료 + 7일)", () => {
  const mkInvite = async (expiresAt: Date) => {
    const id = `inv-${uniq()}`;
    await db.doc(`invites/${id}`).set({ roomId: `r-${uniq()}`, createdBy: "u1", revoked: false, expiresAt });
    return `invites/${id}`;
  };

  it("만료 7일이 지난 초대는 지우고, 7일 안에 만료된 초대와 아직 유효한 초대는 남긴다", async () => {
    const now = new Date();
    const old = await mkInvite(new Date(now.getTime() - (EXPIRED_INVITE_RETENTION_DAYS + 1) * DAY));
    const old2 = await mkInvite(new Date(now.getTime() - 30 * DAY));
    const within = await mkInvite(new Date(now.getTime() - (EXPIRED_INVITE_RETENTION_DAYS - 1) * DAY));
    const justExpired = await mkInvite(new Date(now.getTime() - 60_000));
    const valid = await mkInvite(new Date(now.getTime() + 3 * DAY));
    const out = await handlePurgeExpiredInvites(db, now);
    expect(out.purged).toBeGreaterThanOrEqual(2);
    for (const p of [old, old2]) expect(await exists(p)).toBe(false);
    for (const p of [within, justExpired, valid]) expect(await exists(p)).toBe(true);
  });

  it("두 번 돌려도 오류가 없고, 한 번에 최대 N개만 처리하고 나머지는 다음 실행이 처리한다", async () => {
    const now = new Date();
    await handlePurgeExpiredInvites(db, now); // 다른 테스트가 남긴 대상을 먼저 비운다
    const ps = [await mkInvite(new Date(now.getTime() - 20 * DAY)), await mkInvite(new Date(now.getTime() - 21 * DAY))];
    expect((await handlePurgeExpiredInvites(db, now, 1)).purged).toBe(1);
    expect((await handlePurgeExpiredInvites(db, now, 1)).purged).toBe(1);
    expect((await handlePurgeExpiredInvites(db, now)).purged).toBe(0);
    for (const p of ps) expect(await exists(p)).toBe(false);
  });
});
