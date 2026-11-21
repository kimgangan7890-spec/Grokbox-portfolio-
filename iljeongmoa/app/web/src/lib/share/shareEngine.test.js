import { describe, it, expect } from "vitest";
import { createShareEngine, BACKOFF_SEC, DEBOUNCE_MS, MAX_RETRIES, REFRESH_MS, classifyShareError } from "./shareEngine.js";
import { createMemoryStorage } from "./outbox.js";
import { withTitleShare } from "./preview.js";
import { createMockServer } from "../server/mock.js";

const NOW0 = new Date(2026, 10, 22, 10, 0).getTime(); // 2026-11-22(일) 10:00
const ME = { uid: "u-me", displayName: "나" };
const ev = (o) => ({ id: Math.random().toString(36).slice(2), title: "x", source: "manual", ...o });
const SECRET = "고객사 A 미팅";

async function boot({ visibility = "busy", events = [ev({ date: "2026-11-23", start: "14:00", end: "15:00", title: SECRET })], online = true } = {}) {
  const m = createMockServer({ user: ME, rooms: true });
  m.backends.docs.set(`users/${ME.uid}`, { displayName: "나" });
  const { roomId } = await m.server.rooms.createRoom({ name: "독서모임", defaultVisibility: visibility });
  const clock = { t: NOW0 };
  const net = { online };
  const timers = [];
  const storage = createMemoryStorage();
  let evs = events;
  const make = () => createShareEngine({
    server: m.server, getEvents: () => evs, storage, now: () => clock.t, online: () => net.online, newId: (() => { let n = 0; return () => `id${++n}`; })(),
    schedule: (fn, ms) => { const t = { fn, ms, off: false }; timers.push(t); return () => { t.off = true; }; },
  });
  const engine = make();
  engine.setUser(ME);
  const batches = () => m.backends.log.firestore.filter((l) => l[0] === "batch");
  const fire = async () => { const live = timers.filter((t) => !t.off); timers.length = 0; for (const t of live) { t.off = true; t.fn(); } await engine.flush(); };
  const startShare = async (vis = visibility) => {
    const p = engine.preview({ roomId, visibility: vis, otherMemberCount: 0 });
    return engine.start({ roomId, token: p.token });
  };
  return { m, roomId, engine, clock, net, timers, storage, batches, fire, startShare, setEvents: (e) => { evs = e; }, make, docs: m.backends.docs,
    member: () => m.backends.docs.get(`rooms/${roomId}/members/${ME.uid}`), fb: () => m.backends.docs.get(`rooms/${roomId}/freeBusy/${ME.uid}`), titles: () => m.backends.docs.get(`rooms/${roomId}/titles/${ME.uid}`) };
}

describe("공유 시작(SHARE-1, 4.5)", () => {
  it("미리보기만 보고 뒤로 가면 서버 쓰기가 0건이다", async () => {
    const t = await boot();
    const before = t.m.backends.log.firestore.length;
    const p = t.engine.preview({ roomId: t.roomId, visibility: "busy", otherMemberCount: 2 });
    expect(p.summary).toBe("이 방 멤버 2명에게 앞으로 4주 동안의 바쁜 시간이 보여요.");
    expect(t.batches()).toHaveLength(0);
    expect(t.m.backends.log.firestore.length).toBe(before);
  });

  it("미리보기 토큰이 없으면 시작하지 못하고, 토큰은 한 번만 쓸 수 있다", async () => {
    const t = await boot();
    expect(await t.engine.start({ roomId: t.roomId, token: undefined })).toEqual({ status: "rejected", code: "PREVIEW_REQUIRED" });
    expect(await t.engine.start({ roomId: t.roomId, token: "forged" })).toEqual({ status: "rejected", code: "PREVIEW_REQUIRED" });
    const p = t.engine.preview({ roomId: t.roomId, visibility: "busy" });
    expect(await t.engine.start({ roomId: "other-room", token: p.token })).toMatchObject({ code: "PREVIEW_REQUIRED" }); // 다른 방 토큰은 거절
    expect((await t.engine.start({ roomId: t.roomId, token: p.token })).status).toBe("done");
    expect(await t.engine.start({ roomId: t.roomId, token: p.token })).toMatchObject({ code: "PREVIEW_REQUIRED" });
    expect(t.batches()).toHaveLength(1);
  });

  it("한 배치에 freeBusy·titles 삭제·멤버 sharing 세 쓰기, 세 문서의 세대가 같다. 비공개 제목 문자열은 어디에도 없다", async () => {
    const t = await boot();
    expect((await t.startShare()).status).toBe("done");
    const [[, ops]] = t.batches();
    expect(ops.map((o) => `${o.op}:${o.path.split("/").slice(2, 3)}`)).toEqual(["set:freeBusy", "delete:titles", "update:members"]);
    expect(t.member().sharing).toMatchObject({ state: "on", visibility: "busy", generation: 1 });
    expect(t.fb().generation).toBe(1);
    expect(t.titles()).toBeUndefined();
    expect(JSON.stringify([...t.docs.entries()])).not.toContain("고객사");
    expect(t.engine.badge(t.roomId).key).toBe("on");
  });

  it("제목 공개를 고르면 titles 문서가 같은 세대로 같은 배치에 들어간다", async () => {
    const t = await boot({ visibility: "title" });
    await t.startShare("title");
    expect(t.batches()[0][1].map((o) => o.op)).toEqual(["set", "set", "update"]);
    expect(t.titles()).toMatchObject({ generation: 1, uid: ME.uid });
    expect(t.titles().items[0].title).toBe(SECRET);
  });

  it("오프라인이면 '연결되면 올릴게요' 상태로 대기열에 남고, 연결되면 올라간다", async () => {
    const t = await boot({ online: false });
    const r = await t.startShare();
    expect(r).toEqual({ status: "queued", code: "NETWORK" });
    expect(t.batches()).toHaveLength(0);
    expect(t.engine.badge(t.roomId).key).toBe("pending");
    expect(t.engine.getSnapshot().queue).toHaveLength(1);
    t.net.online = true;
    await t.engine.onOnline();
    expect(t.batches()).toHaveLength(1);
    expect(t.member().sharing.state).toBe("on");
    expect(t.engine.badge(t.roomId).key).toBe("on");
    expect(t.engine.getSnapshot().queue).toHaveLength(0);
  });

  it("처음 시작이 권한 거절로 실패하면 꺼짐으로 되돌리고 원인 문구를 낸다", async () => {
    const t = await boot();
    t.m.backends.failNext("batch", Object.assign(new Error("denied"), { code: "permission-denied" }));
    const r = await t.startShare();
    expect(r).toEqual({ status: "failed", code: "PERMISSION" });
    expect(t.engine.badge(t.roomId).key).toBe("off");
    expect(t.engine.getSnapshot().rooms[t.roomId].intent).toBe("off");
    expect(t.engine.getSnapshot().failed).toHaveLength(1);
  });
});

describe("공유 갱신(SYNC-1, 4.7)", () => {
  it("30초 안에 일정 5개를 고쳐도 방마다 freeBusy 쓰기는 1회다", async () => {
    const t = await boot();
    await t.startShare();
    for (let i = 0; i < 5; i++) {
      t.setEvents([ev({ date: "2026-11-23", start: "14:00", end: `15:${10 + i}`, title: SECRET }), ev({ date: "2026-11-24", start: "09:00", end: "10:00" })]);
      t.engine.eventsChanged();
    }
    expect(t.batches()).toHaveLength(1); // 아직 30초가 안 지났다
    expect(t.timers.filter((x) => !x.off)).toHaveLength(1);
    expect(t.timers[0].ms).toBe(DEBOUNCE_MS);
    expect(t.engine.badge(t.roomId).key).toBe("pending");
    await t.fire();
    expect(t.batches()).toHaveLength(2);
    expect(t.member().sharing.generation).toBe(2);
    expect(t.engine.badge(t.roomId).key).toBe("on");
  });

  it("공유 중인 방이 없으면 일정이 바뀌어도 대기열도 서버도 건드리지 않는다", async () => {
    const t = await boot();
    expect(t.engine.eventsChanged()).toBe(false);
    expect(t.engine.getSnapshot().queue).toHaveLength(0);
    expect(t.timers).toHaveLength(0);
    expect(t.m.backends.log.firestore.filter((l) => l[0] === "batch")).toHaveLength(0);
  });

  it("내용이 같으면 쓰지 않는다. 6시간 미만 foreground도 쓰기 0회, 6시간 뒤에는 같아도 쓴다", async () => {
    const t = await boot();
    await t.startShare();
    t.engine.eventsChanged();
    await t.fire(); // 같은 일정 → 건너뜀
    expect(t.batches()).toHaveLength(1);
    t.clock.t += REFRESH_MS - 60000;
    await t.engine.onForeground();
    expect(t.batches()).toHaveLength(1);
    t.clock.t += 120000;
    await t.engine.onForeground();
    expect(t.batches()).toHaveLength(2);
    expect(t.member().sharing.generation).toBe(2);
  });

  it("오프라인에서 일정을 고치면 대기열에 한 줄만 두고, 연결되면 최신 계산으로 올린다", async () => {
    const t = await boot();
    await t.startShare();
    t.net.online = false;
    t.setEvents([ev({ date: "2026-11-25", start: "10:00", end: "11:00" })]);
    t.engine.eventsChanged(); t.engine.eventsChanged();
    await t.fire();
    expect(t.batches()).toHaveLength(1);
    expect(t.engine.getSnapshot().queue).toHaveLength(1);
    t.net.online = true;
    await t.engine.onOnline();
    expect(t.batches()).toHaveLength(2);
    expect(t.fb().blocks).toMatch(/^\d{8}-\d{8}$/);
  });
});

describe("재시도·멱등(SYNC-3, 11.6)", () => {
  it("연결 오류는 2·4·8·16·32초 간격으로 다시 시도하고 5회 뒤 '보내지 못한 작업'이 된다", async () => {
    const t = await boot();
    await t.startShare();
    t.setEvents([ev({ date: "2026-11-26", start: "10:00", end: "11:00" })]);
    t.engine.eventsChanged();
    const unavailable = () => Object.assign(new Error("x"), { code: "unavailable" });
    const waits = [];
    for (let i = 0; i < MAX_RETRIES; i++) {
      t.m.backends.failNext("batch", unavailable());
      t.timers.length = 0;
      await t.engine.flush({ all: true });
      const retryTimer = t.timers.filter((x) => !x.off).map((x) => x.ms);
      if (i < MAX_RETRIES - 1) waits.push(retryTimer[retryTimer.length - 1]);
    }
    expect(waits).toEqual(BACKOFF_SEC.slice(0, 4).map((s) => s * 1000));
    const snap = t.engine.getSnapshot();
    expect(snap.queue).toHaveLength(0);
    expect(snap.failed).toMatchObject([{ kind: "sharePublish", roomId: t.roomId, code: "NETWORK" }]);
    // 다시 보내기
    expect((await t.engine.retryFailed(snap.failed[0].id)).status).toBe("done");
    expect(t.engine.getSnapshot().failed).toHaveLength(0);
  });

  it("쓰기는 반영됐는데 응답만 잃어도, 같은 작업을 몇 번 다시 시도해도 서버 상태는 1회만 반영된다", async () => {
    const t = await boot();
    await t.startShare(); // 세대 1
    t.setEvents([ev({ date: "2026-11-26", start: "10:00", end: "11:00" })]);
    t.engine.eventsChanged();
    t.m.backends.failNext("batchAfter", Object.assign(new Error("lost"), { code: "unavailable" }));
    await t.engine.flush({ all: true });
    expect(t.member().sharing.generation).toBe(2); // 서버에는 이미 반영
    expect(t.engine.getSnapshot().queue).toHaveLength(1);
    await t.engine.flush({ all: true });
    await t.engine.flush({ all: true });
    expect(t.batches()).toHaveLength(2); // 시작 1 + 갱신 1, 재시도는 새 배치를 만들지 않았다
    expect(t.member().sharing.generation).toBe(2);
    expect(t.engine.getSnapshot().queue).toHaveLength(0);
  });

  it("다른 기기가 먼저 세대를 올려 거절되면 최신 세대를 읽어 +1로 다시 시도한다", async () => {
    const t = await boot();
    await t.startShare();
    t.setEvents([ev({ date: "2026-11-27", start: "10:00", end: "11:00" })]);
    t.engine.eventsChanged();
    // 우리가 세대 1을 읽은 뒤 커밋 직전에 다른 기기가 세대 5로 올려서, 우리 쓰기(세대 2)가 거절된다.
    const backend = t.m.backends.firestoreBackend;
    const realCommit = backend.commitBatch;
    backend.commitBatch = async () => {
      backend.commitBatch = realCommit;
      t.docs.set(`rooms/${t.roomId}/members/${ME.uid}`, { ...t.member(), sharing: { state: "on", visibility: "busy", generation: 5, publishedAt: null } });
      throw Object.assign(new Error("denied"), { code: "permission-denied" });
    };
    await t.engine.flush({ all: true });
    await t.engine.flush({ all: true });
    expect(t.member().sharing.generation).toBe(6);
    expect(t.engine.getSnapshot().failed).toHaveLength(0);
  });

  it("내보내진 방의 대기열은 모두 버려지고 재시도하지 않는다(11.5)", async () => {
    const t = await boot();
    await t.startShare();
    t.setEvents([ev({ date: "2026-11-27", start: "10:00", end: "11:00" })]);
    t.engine.eventsChanged(); t.engine.titleChanged(t.roomId, { narrow: true }).catch(() => {});
    t.net.online = false; await t.engine.flush({ all: true }); t.net.online = true;
    t.docs.delete(`rooms/${t.roomId}/members/${ME.uid}`);
    t.m.backends.failNext("batch", Object.assign(new Error("denied"), { code: "permission-denied" }));
    await t.engine.flush({ all: true });
    const snap = t.engine.getSnapshot();
    expect(snap.queue).toHaveLength(0);
    expect(snap.rooms[t.roomId]).toBeUndefined();
    expect(snap.notices).toMatchObject([{ roomId: t.roomId, kind: "kicked" }]);
  });

  it("권한·형식 거절은 재시도하지 않고 바로 실패 처리한다", () => {
    expect(classifyShareError(Object.assign(new Error(), { code: "permission-denied" }))).toBe("denied");
    expect(classifyShareError(Object.assign(new Error(), { code: "invalid-argument" }))).toBe("invalid");
    expect(classifyShareError(Object.assign(new Error(), { code: "unavailable" }))).toBe("network");
    expect(classifyShareError(Object.assign(new Error(), { code: "unauthenticated" }))).toBe("auth");
  });
});

describe("공유 중지(SHARE-3·SYNC-4, 4.8)", () => {
  it("중지 배치: 두 문서 삭제 + off, 세대 +1, publishedAt null, visibility 그대로", async () => {
    const t = await boot({ visibility: "title" });
    await t.startShare("title");
    expect((await t.engine.stop(t.roomId)).status).toBe("done");
    const [, ops] = t.batches()[1];
    expect(ops.map((o) => o.op)).toEqual(["delete", "delete", "update"]);
    expect(t.fb()).toBeUndefined(); expect(t.titles()).toBeUndefined();
    expect(t.member().sharing).toEqual({ state: "off", visibility: "title", generation: 2, publishedAt: null });
    expect(t.engine.badge(t.roomId).key).toBe("off");
  });

  it("오프라인 중지: '중지 대기 중', 대기 중이던 공유 갱신은 무효, 연결되면 중지 배치만 나간다", async () => {
    const t = await boot();
    await t.startShare();
    t.setEvents([ev({ date: "2026-11-27", start: "10:00", end: "11:00" })]);
    t.engine.eventsChanged();
    t.net.online = false;
    const r = await t.engine.stop(t.roomId);
    expect(r.status).toBe("queued");
    expect(t.engine.badge(t.roomId).key).toBe("stopping");
    expect(t.engine.getSnapshot().queue.map((q) => q.kind)).toEqual(["shareStop"]);
    expect(t.engine.eventsChanged()).toBe(false); // 중지 대기 중에는 새 갱신을 만들지 않는다
    expect(t.engine.getSnapshot().queue.map((q) => q.kind)).toEqual(["shareStop"]);
    t.net.online = true;
    await t.engine.onOnline();
    expect(t.batches()).toHaveLength(2); // 시작 + 중지. 갱신 배치는 없다
    expect(t.batches()[1][1].map((o) => o.op)).toEqual(["delete", "delete", "update"]);
    expect(t.member().sharing.state).toBe("off");
  });

  it("응답을 잃은 중지를 다시 시도하면 이미 off인 서버 상태를 성공으로 본다", async () => {
    const t = await boot();
    await t.startShare();
    t.m.backends.failNext("batchAfter", Object.assign(new Error("lost"), { code: "unavailable" }));
    expect((await t.engine.stop(t.roomId)).status).toBe("queued");
    expect(t.member().sharing.state).toBe("off");
    await t.engine.flush({ all: true });
    expect(t.batches()).toHaveLength(2);
    expect(t.engine.getSnapshot().queue).toHaveLength(0);
    expect(t.engine.badge(t.roomId).key).toBe("off");
  });

  it("중지 대기 중에 다시 시작하면 중지 대기를 취소하고 새로 올린다", async () => {
    const t = await boot();
    await t.startShare();
    t.net.online = false;
    await t.engine.stop(t.roomId);
    await t.startShare();
    expect(t.engine.getSnapshot().queue.map((q) => q.kind)).toEqual(["sharePublish"]);
    t.net.online = true;
    await t.engine.onOnline();
    expect(t.member().sharing.state).toBe("on");
  });

  it("모든 방 공유 중지는 공유 중인 방 전부에 같은 동작을 한다", async () => {
    const t = await boot();
    const { roomId: r2 } = await t.m.server.rooms.createRoom({ name: "둘째" });
    await t.startShare();
    const p = t.engine.preview({ roomId: r2, visibility: "busy" });
    await t.engine.start({ roomId: r2, token: p.token });
    const out = await t.engine.stopAll();
    expect(out.map((x) => x.status)).toEqual(["done", "done"]);
    expect(t.docs.get(`rooms/${r2}/members/${ME.uid}`).sharing.state).toBe("off");
    expect(t.member().sharing.state).toBe("off");
    expect(t.fb()).toBeUndefined();
  });
});

describe("공개 범위·일정별 제목(SHARE-2·5, 4.6)", () => {
  it("일정 X만 켜면 titles에는 X 제목 1개만 있다. 끄면 문서가 삭제된다(빈 문서 금지)", async () => {
    const x = ev({ id: "X", date: "2026-11-23", start: "14:00", end: "15:00", title: "공개할 일정" });
    const y = ev({ id: "Y", date: "2026-11-24", start: "14:00", end: "15:00", title: SECRET });
    const t = await boot({ events: [x, y] });
    await t.startShare();
    t.setEvents([withTitleShare(x, t.roomId, true), y]);
    expect((await t.engine.titleChanged(t.roomId, { narrow: false })).status).toBe("done");
    expect(t.titles().items).toHaveLength(1);
    expect(t.titles().items[0].title).toBe("공개할 일정");
    expect(JSON.stringify([...t.docs.entries()])).not.toContain("고객사");
    expect(t.fb().generation).toBe(t.titles().generation); // 같은 세대
    t.setEvents([withTitleShare(x, t.roomId, false), y]);
    expect((await t.engine.titleChanged(t.roomId, { narrow: true })).status).toBe("done");
    expect(t.titles()).toBeUndefined();
    expect(t.member().sharing.generation).toBe(3);
  });

  it("바쁨→제목 확대는 미리보기 토큰이 필요하고, 제목→바쁨 축소는 즉시 적용되며 titles가 지워진다", async () => {
    const t = await boot();
    await t.startShare();
    expect(await t.engine.setVisibility({ roomId: t.roomId, visibility: "title" })).toMatchObject({ code: "PREVIEW_REQUIRED" });
    expect(t.batches()).toHaveLength(1);
    const p = t.engine.preview({ roomId: t.roomId, visibility: "title" });
    expect((await t.engine.setVisibility({ roomId: t.roomId, visibility: "title", token: p.token })).status).toBe("done");
    expect(t.member().sharing.visibility).toBe("title");
    expect(t.titles().items).toHaveLength(1);
    expect((await t.engine.setVisibility({ roomId: t.roomId, visibility: "busy" })).status).toBe("done"); // 토큰 없이 즉시
    expect(t.member().sharing.visibility).toBe("busy");
    expect(t.titles()).toBeUndefined();
  });

  it("공유 중이 아닌 방에는 공개 범위·제목 변경을 쓰지 않는다", async () => {
    const t = await boot();
    expect(await t.engine.titleChanged(t.roomId, { narrow: true })).toEqual({ status: "noop" });
    expect(await t.engine.setVisibility({ roomId: t.roomId, visibility: "busy" })).toMatchObject({ status: "rejected" });
    expect(t.batches()).toHaveLength(0);
  });
});

describe("기록 보존·계정", () => {
  it("앱을 다시 열어도 로컬 기록과 대기열을 이어받는다", async () => {
    const t = await boot({ online: false });
    await t.startShare();
    const again = t.make();
    expect(again.getSnapshot().queue.map((q) => q.kind)).toEqual(["sharePublish"]);
    expect(again.getSnapshot().rooms[t.roomId].intent).toBe("on");
  });

  it("다른 계정으로 로그인하면 이전 계정의 기록·대기열을 버린다", async () => {
    const t = await boot({ online: false });
    await t.startShare();
    t.engine.setUser({ uid: "u-other" });
    expect(t.engine.getSnapshot().queue).toHaveLength(0);
    expect(t.engine.getSnapshot().rooms).toEqual({});
  });

  it("대기열 항목에는 일정 제목이 저장되지 않는다", async () => {
    const t = await boot({ online: false, visibility: "title" });
    await t.startShare("title");
    expect([...t.storage.getItem("ilmoa.v3.outbox") ?? ""].join("")).not.toContain("고객사");
  });

  it("방 상세를 열 때 서버의 내 sharing 상태로 로컬 기록을 맞춘다(대기 작업이 없을 때만)", async () => {
    const t = await boot();
    t.engine.reconcile(t.roomId, { state: "on", visibility: "title", generation: 7, publishedAt: null });
    expect(t.engine.getSnapshot().rooms[t.roomId]).toMatchObject({ intent: "on", state: "on", visibility: "title", generation: 7 });
    t.net.online = false;
    await t.engine.stop(t.roomId);
    t.engine.reconcile(t.roomId, { state: "on", visibility: "busy", generation: 7, publishedAt: null });
    expect(t.engine.getSnapshot().rooms[t.roomId].intent).toBe("off"); // 중지 대기 중이라 서버 값으로 덮지 않는다
  });
});
