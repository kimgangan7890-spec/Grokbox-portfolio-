import { describe, it, expect } from "vitest";
import { createMockServer } from "./mock.js";
import { MeetupError } from "./firestore.js";
import { buildMeetupCreate, buildMeetupEdit, buildMeetupCancel, buildNote, parseMeetup, meetupIdFor } from "../meetups/meetupModel.js";

const ME = { uid: "u-me", displayName: "나" };
const MIN = 60000;
const NOW = Date.parse("2026-12-01T00:00:00Z");
const denied = () => Object.assign(new Error("rules"), { code: "permission-denied" });

function setup() {
  const m = createMockServer({ user: ME });
  const fs = m.server.firestore;
  const b = m.backends;
  const ts = fs.ts, serverTime = fs.serverTime();
  const create = (over = {}, uid = "u-me") => buildMeetupCreate({
    input: { title: "모임", placeName: "카페", description: "", startMin: Math.round(NOW / MIN) + 60, endMin: Math.round(NOW / MIN) + 120, ...over },
    basis: { sharedCount: 1, memberCount: 2 }, targetUids: ["u-me"], uid, ts, serverTime,
  }).doc;
  return { m, fs, b, ts, serverTime, create };
}
const seed = (b, id, doc) => b.docs.set(`rooms/r1/meetups/${id}`, doc);

describe("약속·메모 쓰기(어댑터, mock)", () => {
  it("만들기: 문서가 쓰이고 같은 ID는 한 개뿐", async () => {
    const { fs, b, create } = setup();
    const id = meetupIdFor("u-me", "req1");
    expect(await fs.createMeetup("r1", id, create())).toEqual({ created: true });
    expect(b.docs.get(`rooms/r1/meetups/${id}`).version).toBe(1);
  });

  it("응답을 잃고 다시 보내 규칙이 거절해도, 내가 만든 같은 약속이면 성공으로 처리한다(11.6)", async () => {
    const { fs, b, create } = setup();
    const id = meetupIdFor("u-me", "req1");
    const doc = create();
    b.failNext("setAfter", Object.assign(new Error("net"), { code: "unavailable" }));
    await expect(fs.createMeetup("r1", id, doc)).rejects.toMatchObject({ code: "unavailable" }); // 반영됐지만 응답 유실: 일반 오류
    b.failNext("set", denied()); // 두 번째는 규칙이 같은 ID 재생성을 거절
    expect(await fs.createMeetup("r1", id, doc)).toEqual({ created: false });
  });

  it("거절됐는데 남이 만든 문서이거나 시간이 다르면 오류를 그대로 던진다", async () => {
    const { fs, b, create } = setup();
    seed(b, "x1", { ...create({}, "u-other"), createdBy: "u-other" });
    b.failNext("set", denied());
    await expect(fs.createMeetup("r1", "x1", create())).rejects.toMatchObject({ code: "permission-denied" });
    seed(b, "x2", create({ title: "다른 시간", startMin: Math.round(NOW / MIN) + 300, endMin: Math.round(NOW / MIN) + 360 }));
    b.failNext("set", denied());
    await expect(fs.createMeetup("r1", "x2", create())).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("변경: 최신 version이 앞서 있으면 MEETUP_CONFLICT와 문구, 최신 문서를 함께 준다(11.5)", async () => {
    const { fs, b, ts, serverTime, create } = setup();
    seed(b, "m1", create());
    const prev = parseMeetup(b.docs.get("rooms/r1/meetups/m1"), "m1");
    // 다른 사람이 먼저 v2로 바꿨다
    b.docs.set("rooms/r1/meetups/m1", { ...b.docs.get("rooms/r1/meetups/m1"), title: "먼저 바뀜", version: 2, updatedBy: "u-other" });
    b.failNext("update", denied());
    const { doc } = buildMeetupEdit(prev, { title: "내 변경" }, "u-me", { ts, serverTime });
    const err = await fs.updateMeetup("r1", "m1", doc).catch((e) => e);
    expect(err).toBeInstanceOf(MeetupError);
    expect(err.code).toBe("MEETUP_CONFLICT");
    expect(err.message).toBe("다른 사람이 먼저 바꿨어요");
    expect(err.latest).toMatchObject({ meetupId: "m1", title: "먼저 바뀜", version: 2 });
  });

  it("변경: 같은 사람이 같은 version으로 다른 내용을 쓰면 MEETUP_CONFLICT이다(응답 유실로 보지 않는다)", async () => {
    const { fs, b, ts, serverTime, create } = setup();
    seed(b, "m1", create());
    const prev = parseMeetup(b.docs.get("rooms/r1/meetups/m1"), "m1");
    const first = buildMeetupEdit(prev, { title: "먼저 바꿈" }, "u-me", { ts, serverTime });
    expect(await fs.updateMeetup("r1", "m1", first.doc)).toEqual({ updated: true });
    const second = buildMeetupEdit(prev, { title: "늦게 바꿈" }, "u-me", { ts, serverTime });
    b.failNext("update", denied());
    const err = await fs.updateMeetup("r1", "m1", second.doc).catch((e) => e);
    expect(err).toBeInstanceOf(MeetupError);
    expect(err.code).toBe("MEETUP_CONFLICT");
    expect(err.message).toBe("다른 사람이 먼저 바꿨어요");
    expect(err.latest).toMatchObject({ title: "먼저 바꿈", version: 2, updatedBy: "u-me" });
  });

  it("변경: version이 그대로인데 거절되면(권한·닫힘) 거절 오류를 그대로 던진다", async () => {
    const { fs, b, ts, serverTime, create } = setup();
    seed(b, "m1", create());
    const prev = parseMeetup(b.docs.get("rooms/r1/meetups/m1"), "m1");
    b.failNext("update", denied());
    const { doc } = buildMeetupEdit(prev, { title: "변경" }, "u-me", { ts, serverTime });
    await expect(fs.updateMeetup("r1", "m1", doc)).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("변경·취소: 응답 유실 뒤 재시도 거절은 내 쓰기가 이미 반영됐으면 성공으로 본다", async () => {
    const { fs, b, serverTime, create } = setup();
    seed(b, "m1", create());
    const prev = parseMeetup(b.docs.get("rooms/r1/meetups/m1"), "m1");
    const doc = buildMeetupCancel(prev, "u-me", { serverTime });
    await fs.cancelMeetup("r1", "m1", doc);
    expect(b.docs.get("rooms/r1/meetups/m1")).toMatchObject({ status: "cancelled", version: 2 });
    b.failNext("update", denied()); // 같은 문서를 다시 보냄 → 규칙이 거절(이미 취소됨)
    expect(await fs.cancelMeetup("r1", "m1", doc)).toEqual({ updated: false });
  });

  it("메모 쓰기·삭제", async () => {
    const { fs, b, ts, serverTime, create } = setup();
    seed(b, "m1", create());
    const meetup = parseMeetup(b.docs.get("rooms/r1/meetups/m1"), "m1");
    const { doc } = buildNote({ text: "10분 늦어요", etaText: "10:10", uid: "u-me", meetup, ts, serverTime });
    await fs.writeNote("r1", "m1", "u-me", doc);
    expect(b.docs.get("rooms/r1/meetups/m1/notes/u-me")).toMatchObject({ uid: "u-me", text: "10분 늦어요" });
    await fs.deleteNote("r1", "m1", "u-me");
    expect(b.docs.has("rooms/r1/meetups/m1/notes/u-me")).toBe(false);
    await expect(fs.deleteNote("r1", "m1", "u-me")).resolves.toBeUndefined(); // 없는 문서 삭제도 성공
  });

  it("경로에 쓸 수 없는 ID는 서버를 부르기 전에 거절한다", async () => {
    const { fs, b } = setup();
    await expect(fs.createMeetup("r1", "a/b", {})).rejects.toMatchObject({ code: "INVALID_ID" });
    expect(() => fs.watchNotes("r1", "../x")).toThrow();
    expect(b.log.firestore).toHaveLength(0);
  });
});

describe("약속 읽기(어댑터, mock)", () => {
  function seeded() {
    const s = setup();
    const base = Math.round(NOW / MIN);
    // 끝 시각 순서: p(과거) < a < b < c < d < e < f < g(7개). 취소 약속 d 포함
    const put = (id, off, over = {}) => seed(s.b, id, { ...s.create({ startMin: base + off, endMin: base + off + 30 }), ...over });
    put("p", -600); put("a", 10); put("b", 20); put("c", 30); put("d", 40, { status: "cancelled" }); put("e", 50); put("f", 60); put("g", 70);
    return s;
  }
  it("listUpcomingMeetups: 끝나지 않은 약속을 endAt 순으로 limit 5개, 취소도 포함", async () => {
    const { fs } = seeded();
    const rows = await fs.listUpcomingMeetups("r1", { nowMs: NOW, limit: 5 });
    expect(rows.map((r) => r.meetupId)).toEqual(["a", "b", "c", "d", "e"]);
    expect(rows.find((r) => r.meetupId === "d").status).toBe("cancelled");
  });
  it("listPastMeetups: 끝난 약속만, endAt 내림차순", async () => {
    const { fs } = seeded();
    expect((await fs.listPastMeetups("r1", { nowMs: NOW })).map((r) => r.meetupId)).toEqual(["p"]);
  });
  it("listNotes: 한 약속의 메모를 단발로 읽고(리스너 0), 약속 ID 형식을 검사한다", async () => {
    const { fs, b } = seeded();
    b.docs.set("rooms/r1/meetups/a/notes/u1", { text: "곧 도착" });
    expect(await fs.listNotes("r1", "a")).toEqual([{ text: "곧 도착", uid: "u1" }]);
    expect(await fs.listNotes("r1", "b")).toEqual([]);
    expect(fs.activeListeners()).toBe(0);
    await expect(fs.listNotes("r1", "../x")).rejects.toThrow();
  });
  it("getMeetupsByIds: 30개씩 나눠 in 쿼리(35개 → 2회), 중복 제거", async () => {
    const { fs, b } = seeded();
    const ids = Array.from({ length: 35 }, (_, i) => `id${i}`);
    ids[0] = "a"; ids[1] = "g";
    const before = b.log.firestore.filter((x) => x[0] === "query").length;
    const rows = await fs.getMeetupsByIds("r1", [...ids, "a"]);
    expect(b.log.firestore.filter((x) => x[0] === "query").length - before).toBe(2);
    expect(b.log.firestore.filter((x) => x[0] === "query").at(-2)[2].idIn).toHaveLength(30);
    expect(rows.map((r) => r.meetupId).sort()).toEqual(["a", "g"]);
  });
  it("읽기는 리스너를 만들지 않는다", async () => {
    const { fs, b } = seeded();
    await fs.listUpcomingMeetups("r1", { nowMs: NOW });
    expect(b.watchCount()).toBe(0);
    expect(fs.activeListeners()).toBe(0);
  });
});

describe("리스너 참조 계수(titles·meetups·notes)", () => {
  it("같은 방을 두 번 붙여도 SDK 리스너는 1개, 둘 다 해제하면 0개. activeListeners에 잡힌다", () => {
    const { fs, b } = setup();
    const noop = { onDocs() {} };
    const off1 = fs.watchMeetups("r1", { nowMs: NOW, ...noop });
    const off2 = fs.watchMeetups("r1", { nowMs: NOW, ...noop });
    const t1 = fs.watchTitles("r1", noop), t2 = fs.watchTitles("r1", noop);
    const n1 = fs.watchNotes("r1", "m1", noop), n2 = fs.watchNotes("r1", "m1", noop);
    expect(b.watchCount()).toBe(3);
    expect(fs.activeListeners()).toBe(3);
    off1(); t1(); n1();
    expect(b.watchCount()).toBe(3); // 아직 한 쪽이 남아 있다
    off2(); t2(); n2();
    expect(b.watchCount()).toBe(0);
    expect(fs.activeListeners()).toBe(0);
  });
  it("다른 now(쿼리 식이 다름)면 다른 리스너, 같은 식이면 하나", () => {
    const { fs, b } = setup();
    const a = fs.watchMeetups("r1", { nowMs: NOW });
    const c = fs.watchMeetups("r1", { nowMs: NOW + 1000 });
    expect(b.watchCount()).toBe(2);
    a(); c();
    expect(b.watchCount()).toBe(0);
  });
  it("watchMeetups는 새 약속을 받고, fromCache 스냅샷도 걸러 내지 않는다", async () => {
    const { fs, b, create } = setup();
    const got = [];
    const off = fs.watchMeetups("r1", { nowMs: NOW, onDocs: (rows, meta) => got.push([rows.map((r) => r.meetupId), meta?.fromCache]) });
    expect(got.at(-1)).toEqual([[], false]);
    await fs.createMeetup("r1", "m2", create());      // 서버 쓰기 → 리스너가 새 약속을 받는다
    expect(got.at(-1)).toEqual([["m2"], false]);
    b.emitCached("rooms/r1/meetups");                  // 오프라인 캐시 스냅샷
    expect(got.at(-1)).toEqual([["m2"], true]);        // 무시하지 않고 그대로 전달
    off();
  });
  it("watchTitles·watchNotes는 문서를 해석해 준다", () => {
    const { fs, b } = setup();
    b.docs.set("rooms/r1/titles/u-a", { generation: 2, items: [{ s: 1, e: 2, title: "x" }] });
    b.docs.set("rooms/r1/meetups/m1/notes/u-a", { uid: "u-a", text: "곧 가요" });
    let titles, notes;
    const o1 = fs.watchTitles("r1", { onDocs: (v) => { titles = v; } });
    const o2 = fs.watchNotes("r1", "m1", { onDocs: (v) => { notes = v; } });
    expect(titles).toEqual([{ uid: "u-a", generation: 2, items: [{ s: 1, e: 2, title: "x" }] }]);
    expect(notes).toEqual([{ uid: "u-a", text: "곧 가요" }]);
    o1(); o2();
  });
  it("권한 거부 오류는 denied로 전달되고 리스너 항목이 치워진다", () => {
    const { fs, b } = setup();
    let info = null;
    fs.watchMeetups("r1", { nowMs: NOW, onError: (e, i) => { info = i; } });
    b.emitWatchError("rooms/r1/meetups", { code: "permission-denied" });
    expect(info).toEqual({ denied: true });
    expect(fs.activeListeners()).toBe(0);
    expect(b.watchCount()).toBe(0);
  });
});
