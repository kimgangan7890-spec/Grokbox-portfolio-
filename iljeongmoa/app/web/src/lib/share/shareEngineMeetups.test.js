import { describe, it, expect } from "vitest";
import { createShareEngine } from "./shareEngine.js";
import { createMemoryStorage } from "./outbox.js";
import { createMockServer } from "../server/mock.js";

// 약속·메모 대기열 실행(11.4, 4.10 표). 공유 계열 실행은 shareEngine.test.js.
const NOW0 = new Date(2026, 10, 22, 10, 0).getTime();
const ME = { uid: "u-me", displayName: "나" };

async function boot({ online = true } = {}) {
  const m = createMockServer({ user: ME, rooms: true });
  m.backends.docs.set(`users/${ME.uid}`, { displayName: "나" });
  const { roomId } = await m.server.rooms.createRoom({ name: "독서모임" });
  const net = { online };
  const engine = createShareEngine({ server: m.server, getEvents: () => [], storage: createMemoryStorage(), now: () => NOW0, online: () => net.online, schedule: () => () => {} });
  engine.setUser(ME);
  const sets = () => m.backends.log.firestore.filter((l) => l[0] === "set" && /\/meetups\//.test(l[1]));
  return { m, roomId, engine, net, docs: m.backends.docs, sets };
}
const payload = () => ({ meetupId: "m_u-me_r1", input: { title: "저녁", placeName: "", description: "", startMin: 29700000, endMin: 29700060 }, basis: { sharedCount: 1, memberCount: 1 }, targetUids: [] });

describe("약속·메모 대기열 실행(11.4, 4.10 표)", () => {
  it("오프라인이면 본문과 함께 남고, 연결되면 한 번 보내고 대기열이 빈다", async () => {
    const t = await boot({ online: false });
    const r = await t.engine.queueMeetup({ kind: "meetupCreate", roomId: t.roomId, targetId: "m_u-me_r1", payload: payload() });
    expect(r.status).toBe("queued");
    expect(t.engine.getSnapshot().queue[0].payload.input.title).toBe("저녁");
    t.net.online = true;
    await t.engine.flush({ all: true });
    expect(t.sets()).toHaveLength(1);
    expect(t.engine.getSnapshot().queue).toHaveLength(0);
  });

  it("공유 계열 항목에는 본문이 저장되지 않는다", async () => {
    const t = await boot({ online: false });
    const p = t.engine.preview({ roomId: t.roomId, visibility: "busy", otherMemberCount: 0 });
    await t.engine.start({ roomId: t.roomId, token: p.token });
    const q = t.engine.getSnapshot().queue;
    expect(q.length).toBeGreaterThan(0);
    expect(q.every((i) => i.payload === undefined)).toBe(true);
  });

  it("방이 닫혀 거절되면 다시 시도하지 않고 ROOM_CLOSED로 본문과 함께 실패 기록에 남는다", async () => {
    const t = await boot();
    t.docs.set(`rooms/${t.roomId}`, { ...t.docs.get(`rooms/${t.roomId}`), status: "closed" });
    t.m.backends.failNext("set", { code: "permission-denied" });
    const r = await t.engine.queueMeetup({ kind: "meetupCreate", roomId: t.roomId, targetId: "m_u-me_r1", payload: payload() });
    expect(r).toMatchObject({ status: "failed", code: "ROOM_CLOSED" });
    const f = t.engine.getSnapshot().failed;
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ kind: "meetupCreate", code: "ROOM_CLOSED" });
    expect(f[0].payload.input.title).toBe("저녁");
    expect(t.engine.getSnapshot().queue).toHaveLength(0);
    t.engine.discardFailed(f[0].id);
    expect(t.engine.getSnapshot().failed).toHaveLength(0);
  });

  it("멤버가 아니게 되면(내보내짐) 그 방의 대기열을 모두 버린다", async () => {
    const t = await boot();
    t.docs.delete(`rooms/${t.roomId}/members/${ME.uid}`);
    t.m.backends.failNext("set", { code: "permission-denied" });
    const r = await t.engine.queueMeetup({ kind: "meetupCreate", roomId: t.roomId, targetId: "m_u-me_r1", payload: payload() });
    expect(r.status).toBe("dropped");
    expect(t.engine.getSnapshot().queue).toHaveLength(0);
  });
});
