import { describe, it, expect } from "vitest";
import { createMockMeetingServer, BACKEND_METHODS } from "./mockServer.js";
import { createMeetingClient, toMeetingError, zonedToUtc, utcToZoned, formatInZone, draftFromEvent, parseInviteInput, inviteShareText, stripInviteFromUrl } from "./meetingClient.js";
import { ERROR_CODES, E_CODES, MeetingError, describeMeetingError, newerMeeting, routeReady, POLICY } from "./contract.js";
import { createLocalStore, KEY, emptyState } from "../store.js";

const H = 3600e3;
const T0 = Date.UTC(2026, 10, 17, 0, 0); // 서버 시계
function setup({ policy, latency } = {}) {
  const clock = { t: T0 };
  const server = createMockMeetingServer({ now: () => clock.t, policy, latency });
  let n = 0;
  const as = (uid) => createMeetingClient({ backend: server.asUser(uid), newId: () => `req-${uid}-${++n}` });
  return { clock, server, as, a: as("uA"), b: as("uB"), c: as("uC") };
}
const fail = async (p) => { try { await p; } catch (e) { return e; } throw new Error("성공하면 안 됨"); };
const base = (o = {}) => ({ title: "팀플", startAt: T0 + 48 * H, timezone: "Asia/Seoul", ...o });
const randomLatency = () => new Promise((r) => setTimeout(r, Math.random() * 3));

async function roomWithInvite(env, o) {
  const { meeting } = await env.a.createMeeting(base(o));
  const invite = await env.a.createInvite({ meetingId: meeting.meetingId });
  return { meeting, invite };
}

describe("계약: 오류 코드와 E1~E8", () => {
  it("E1~E8이 정의되고 P0-A와 P0-B 오류가 각 실패 화면으로 간다", () => {
    expect(Object.keys(E_CODES)).toEqual(["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"]);
    const liveErrors = { CONSENT_REQUIRED: "E1", LOCATION_DENIED: "E1", LOCATION_UNAVAILABLE: "E2",
      ROUTE_UNAVAILABLE: "E4", SHARING_EXPIRED: "E6", RATE_LIMITED: "E4", POLICY_PENDING: null };
    for (const [code, v] of Object.entries(ERROR_CODES)) {
      if (Object.hasOwn(liveErrors, code)) expect(v.e).toBe(liveErrors[code]);
      else expect([null, "E3", "E5", "E8"]).toContain(v.e);
      expect(describeMeetingError(new MeetingError(code)).message).toBeTruthy();
    }
  });
  it("모르는 오류·Firebase 오류를 계약 코드로 바꾸고 서버 원문을 쓰지 않는다", () => {
    expect(toMeetingError({ code: "functions/failed-precondition", details: { code: "VERSION_CONFLICT", currentVersion: 4 } })).toMatchObject({ code: "VERSION_CONFLICT", details: { currentVersion: 4 } });
    expect(toMeetingError({ code: "functions/unauthenticated" }).code).toBe("UNAUTHENTICATED");
    expect(toMeetingError(new TypeError("Failed to fetch")).code).toBe("NETWORK");
    const d = describeMeetingError(toMeetingError(new Error("stack: secret")));
    expect(d).toMatchObject({ code: "UNKNOWN", e: "E3", action: "retry" });
    expect(d.message).not.toContain("secret");
  });
  it("P0-B 위치 API는 명시적인 공유 시작·중지와 업로드·조회 계약을 제공한다", () => {
    expect(BACKEND_METHODS).toEqual(["createMeeting", "listMyMeetings", "getMeeting", "updateMeeting", "createInvite",
      "listInvites", "revokeInvite", "joinByInvite", "leaveMeeting", "removeMember", "startSharing", "stopSharing",
      "uploadLocation", "getLocation", "getParticipants", "publishSummary", "setArrival", "closeMeeting",
      "requestDeletion", "deletionStatus", "sendSignal"]);
  });
});

describe("규칙 1: 시각·시간대", () => {
  it("서울 18:00은 UTC 09:00으로 저장하고 화면에 시간대를 같이 보인다", () => {
    const t = zonedToUtc("2026-12-01", "18:00", "Asia/Seoul");
    expect(t).toBe(Date.UTC(2026, 11, 1, 9, 0));
    expect(utcToZoned(t, "Asia/Seoul")).toEqual({ date: "2026-12-01", time: "18:00" });
    expect(formatInZone(t, "Asia/Seoul")).toContain("Asia/Seoul");
    expect(zonedToUtc("2026-07-01", "12:00", "America/New_York")).toBe(Date.UTC(2026, 6, 1, 16, 0)); // 서머타임
  });
  it("서버가 지난 시각·종료가 시작보다 빠름·모르는 시간대를 거절한다(기기 시계가 아니라 서버 시계 기준)", async () => {
    const env = setup();
    const reasons = async (o) => (await fail(env.a.createMeeting(base(o)))).details.reason;
    expect(await reasons({ startAt: T0 - 1 })).toBe("startPast");
    expect(await reasons({ endAt: T0 + 47 * H })).toBe("endBeforeStart");
    expect(await reasons({ endAt: T0 + 48 * H })).toBe("endBeforeStart");
    expect(await reasons({ timezone: "Mars/Base" })).toBe("badTimezone");
    expect(await reasons({ endAt: T0 + 100 * H })).toBe("tooLongDuration");
    expect(await reasons({ startAt: T0 + 400 * 24 * H })).toBe("startTooFar");
    expect((await fail(env.a.createMeeting(base({ title: "  " })))).details).toMatchObject({ field: "title", reason: "required" });
    expect(env.server.inspect().meetings).toHaveLength(0);
  });
  it("시각 없이 만들면 초안(draft)이고 경로 계산 준비가 안 된다(DQ-23 제안)", async () => {
    const env = setup();
    const { meeting } = await env.a.createMeeting({ title: "미정 모임" });
    expect(meeting).toMatchObject({ status: "draft", startAt: null, timezone: "Asia/Seoul", version: 1 });
    expect(routeReady(meeting)).toBe(false);
  });
});

describe("MEET-1 방 만들기: 멱등 키로 중복 생성 방지", () => {
  it("같은 요청 ID로 2회(순차·동시) 생성해도 방 1개·주최 멤버 1개", async () => {
    const env = setup({ latency: randomLatency });
    const r1 = await env.a.createMeeting({ ...base(), requestId: "same-req-1" });
    const r2 = await env.a.createMeeting({ ...base(), requestId: "same-req-1" });
    const [r3, r4] = await Promise.all([env.a.createMeeting({ ...base(), requestId: "same-req-2" }), env.a.createMeeting({ ...base(), requestId: "same-req-2" })]);
    expect(r2.meeting.meetingId).toBe(r1.meeting.meetingId);
    expect(r4.meeting.meetingId).toBe(r3.meeting.meetingId);
    const db = env.server.inspect();
    expect(db.meetings).toHaveLength(2);
    expect(db.members.filter((m) => m.role === "owner")).toHaveLength(2);
    expect(r1.members).toEqual([expect.objectContaining({ uid: "uA", role: "owner" })]);
  });
  it("같은 요청 ID에 다른 내용이면 거절한다", async () => {
    const env = setup();
    await env.a.createMeeting({ ...base(), requestId: "same-req-3" });
    expect((await fail(env.a.createMeeting({ ...base({ title: "다른 제목" }), requestId: "same-req-3" }))).details.reason).toBe("requestIdReused");
  });
  it("다른 사용자의 같은 요청 ID는 서로 섞이지 않는다", async () => {
    const env = setup();
    const x = await env.a.createMeeting({ ...base(), requestId: "shared-req" });
    const y = await env.b.createMeeting({ ...base(), requestId: "shared-req" });
    expect(x.meeting.meetingId).not.toBe(y.meeting.meetingId);
  });
  it("주최자별 최대 활성 방 수를 서버가 지킨다", async () => {
    const env = setup({ policy: { maxActiveOwned: 2 } });
    await env.a.createMeeting(base()); await env.a.createMeeting(base());
    expect((await fail(env.a.createMeeting(base()))).code).toBe("LIMIT_EXCEEDED");
  });
  it("인증이 없으면 아무 호출도 처리하지 않는다", async () => {
    const server = createMockMeetingServer({ now: () => T0 });
    const anon = createMeetingClient({ backend: server.connect(() => null) });
    expect((await fail(anon.createMeeting(base()))).code).toBe("UNAUTHENTICATED");
    expect((await fail(anon.listMyMeetings())).code).toBe("UNAUTHENTICATED");
    expect(server.inspect().meetings).toHaveLength(0);
  });
});

describe("MEET-2 초대·참여·나가기", () => {
  it("초대 토큰 원문은 서버에 남지 않고 해시만 저장된다", async () => {
    const env = setup();
    const { invite } = await roomWithInvite(env);
    expect(invite.token).toMatch(/^[A-Za-z0-9_-]{22,}$/);
    await env.b.joinByInvite({ code: invite.token, nickname: "비" });
    const dump = JSON.stringify(env.server.inspect());
    expect(dump).not.toContain(invite.token);
    expect(env.server.inspect().invites[0].tokenHash).toBeTruthy();
  });
  it("초대 만료는 모임 시작을 넘지 않는다", async () => {
    const env = setup();
    const { invite } = await roomWithInvite(env, { startAt: T0 + 2 * H });
    expect(invite.expiresAt).toBe(T0 + 2 * H);
  });
  it("① 시작을 앞당기면 기존 초대 만료도 줄고, 다시 늦춰도 만료가 늘어나지 않는다", async () => {
    const env = setup();
    const { meeting, invite } = await roomWithInvite(env, { startAt: T0 + 4 * H });
    const earlier = T0 + H;
    await env.a.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: 1, patch: { startAt: earlier } });
    expect((await env.a.listInvites(meeting.meetingId))[0]).toMatchObject({ expiresAt: earlier, usable: true });
    await env.a.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: 2, patch: { startAt: T0 + 5 * H } });
    env.clock.t = earlier - 1;
    await env.b.joinByInvite({ code: invite.token, nickname: "비" });
    env.clock.t = earlier;
    expect((await env.a.listInvites(meeting.meetingId))[0]).toMatchObject({ expiresAt: earlier, usable: false });
    await expect(env.c.joinByInvite({ code: invite.token, nickname: "씨" })).rejects.toMatchObject({ code: "INVITE_UNAVAILABLE" });
  });
  it("같은 사람이 여러 번 눌러도 인원이 늘지 않는다", async () => {
    const env = setup({ latency: randomLatency });
    const { meeting, invite } = await roomWithInvite(env);
    await Promise.all([env.b.joinByInvite({ code: invite.token, nickname: "비" }), env.b.joinByInvite({ code: invite.token, nickname: "비" })]);
    const again = await env.b.joinByInvite({ code: `https://x.invalid/#join=${invite.token}`, nickname: "비" });
    expect(again.already).toBe(true);
    expect(again.meeting.memberCount).toBe(2);
    expect((await env.a.getMeeting(meeting.meetingId)).members.map((m) => m.uid)).toEqual(["uA", "uB"]);
    expect(env.server.inspect().invites[0].usedCount).toBe(1);
  });
  it("정원 경합: 마지막 1자리에 동시 참여 2건이면 1명만 승인(여러 번 반복)", async () => {
    for (let round = 0; round < 15; round++) {
      const env = setup({ policy: { capacity: 3 }, latency: randomLatency });
      const { meeting, invite } = await roomWithInvite(env);
      await env.b.joinByInvite({ code: invite.token, nickname: "비" });
      const results = await Promise.allSettled([env.c.joinByInvite({ code: invite.token, nickname: "씨" }), env.as("uD").joinByInvite({ code: invite.token, nickname: "디" })]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(results.find((r) => r.status === "rejected").reason.code).toBe("CAPACITY_FULL");
      expect((await env.a.getMeeting(meeting.meetingId)).members).toHaveLength(3);
    }
  });
  it("만료된 초대로는 참여도, 방 읽기도 거절된다", async () => {
    const env = setup();
    const { meeting, invite } = await roomWithInvite(env);
    env.clock.t = invite.expiresAt; // 기기 시계가 아니라 서버 시계가 지났다
    const e = await fail(env.b.joinByInvite({ code: invite.token, nickname: "비" }));
    expect(e.code).toBe("INVITE_UNAVAILABLE");
    expect(describeMeetingError(e)).toMatchObject({ e: "E5", message: "사용할 수 없는 초대예요. 새 초대를 요청해 주세요." });
    expect((await fail(env.b.getMeeting(meeting.meetingId))).code).toBe("NOT_MEMBER");
    expect(env.server.inspect().members).toHaveLength(1);
  });
  it("철회된 초대는 거절하되 기존 멤버는 그대로(링크 철회 ≠ 강퇴)", async () => {
    const env = setup();
    const { meeting, invite } = await roomWithInvite(env);
    await env.b.joinByInvite({ code: invite.token, nickname: "비" });
    await env.a.revokeInvite({ meetingId: meeting.meetingId, inviteId: invite.inviteId });
    expect((await fail(env.c.joinByInvite({ code: invite.token, nickname: "씨" }))).code).toBe("INVITE_UNAVAILABLE");
    expect((await env.b.getMeeting(meeting.meetingId)).meeting.memberCount).toBe(2);
    expect((await env.a.listInvites(meeting.meetingId))[0]).toMatchObject({ usable: false, usedCount: 1 });
  });
  it("위조·없는 토큰·잘못된 형식은 모두 같은 E5 안내(방 존재를 알리지 않음)", async () => {
    const env = setup();
    await roomWithInvite(env);
    const errs = await Promise.all(["A".repeat(22), "짧음", "", "zzzzzzzzzzzzzzzzzzzzzzzzzz"].map((code) => fail(env.b.joinByInvite({ code, nickname: "비" }))));
    for (const e of errs) { expect(e.code).toBe("INVITE_UNAVAILABLE"); expect(e.details).toEqual({}); }
  });
  it("종료된 방의 초대는 쓸 수 없다", async () => {
    const env = setup();
    const { meeting, invite } = await roomWithInvite(env);
    await env.a.leaveMeeting({ meetingId: meeting.meetingId, ownerAction: "end" });
    expect((await fail(env.b.joinByInvite({ code: invite.token, nickname: "비" }))).code).toBe("INVITE_UNAVAILABLE");
  });
  it("초대 발급 재시도(같은 요청 ID)는 초대를 늘리지 않고, 받지 못한 이전 토큰은 무효가 된다", async () => {
    const env = setup();
    const { meeting } = await env.a.createMeeting(base());
    const i1 = await env.a.createInvite({ meetingId: meeting.meetingId, requestId: "invite-req-1" });
    const i2 = await env.a.createInvite({ meetingId: meeting.meetingId, requestId: "invite-req-1" });
    expect(i2.inviteId).toBe(i1.inviteId);
    expect(env.server.inspect().invites).toHaveLength(1);
    expect((await fail(env.b.joinByInvite({ code: i1.token, nickname: "비" }))).code).toBe("INVITE_UNAVAILABLE");
    await env.b.joinByInvite({ code: i2.token, nickname: "비" });
  });
  it("주최자는 나갈 때 넘기기/종료를 골라야 하고, 넘기면 새 주최자가 편집한다(DQ-24 미정)", async () => {
    const env = setup();
    const { meeting, invite } = await roomWithInvite(env);
    await env.b.joinByInvite({ code: invite.token, nickname: "비" });
    expect((await fail(env.a.leaveMeeting({ meetingId: meeting.meetingId }))).details.field).toBe("ownerAction");
    await env.a.leaveMeeting({ meetingId: meeting.meetingId, ownerAction: "transfer", transferTo: "uB" });
    const r = await env.b.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: 1, patch: { title: "넘겨받은 팀플" } });
    expect(r.meeting).toMatchObject({ ownerUid: "uB", myRole: "owner", version: 2 });
  });
  it("공유 문구에는 코드와 만료만 있고 목적지 주소는 없다", async () => {
    const env = setup();
    const { meeting, invite } = await roomWithInvite(env, { destination: { name: "정문", address: "대전 유성구 대학로 99" } });
    const s = inviteShareText(invite, meeting);
    expect(s).toContain(invite.token);
    expect(s).not.toContain("대학로");
    expect(parseInviteInput(`  ${invite.token} `)).toBe(invite.token);
    expect(parseInviteInput("ilmoa://x?join=abc")).toBe(null);
  });
  it("교환 뒤 주소에서 초대 토큰을 지운다", () => {
    const calls = [];
    expect(stripInviteFromUrl({ hash: "#join=AAAAAAAAAAAAAAAAAAAAAA", search: "", pathname: "/index.html" }, { replaceState: (...a) => calls.push(a) })).toBe(true);
    expect(calls).toEqual([[null, "", "/index.html"]]);
    expect(stripInviteFromUrl({ hash: "#settings", search: "", pathname: "/" }, { replaceState: () => calls.push(1) })).toBe(false);
  });
});

describe("규칙 3: 비멤버·탈퇴자·강퇴자 인가 거절", () => {
  it("비멤버의 읽기·쓰기는 없는 방과 똑같이 거절된다", async () => {
    const env = setup();
    const { meeting } = await roomWithInvite(env);
    const ops = (mid) => [env.b.getMeeting(mid), env.b.updateMeeting({ meetingId: mid, expectedVersion: 1, patch: { title: "x" } }),
      env.b.createInvite({ meetingId: mid }), env.b.listInvites(mid), env.b.leaveMeeting({ meetingId: mid })];
    const real = await Promise.all(ops(meeting.meetingId).map(fail));
    const ghost = await Promise.all(ops("m_doesnotexist").map(fail));
    expect(real.map((e) => [e.code, e.details])).toEqual(ghost.map((e) => [e.code, e.details]));
    expect(real.every((e) => e.code === "NOT_MEMBER")).toBe(true);
    expect(await env.b.listMyMeetings()).toEqual([]);
  });
  it("나간 사람은 즉시 모든 접근을 잃는다(같은 요청 ID 재시도 포함)", async () => {
    const env = setup();
    const { meeting, invite } = await roomWithInvite(env);
    const join = await env.b.joinByInvite({ code: invite.token, nickname: "비", requestId: "join-req-b1" });
    await env.b.leaveMeeting({ meetingId: meeting.meetingId });
    for (const p of [env.b.getMeeting(meeting.meetingId), env.b.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: 1, patch: { title: "x" } }),
      env.b.leaveMeeting({ meetingId: meeting.meetingId }), env.b.joinByInvite({ code: invite.token, nickname: "비", requestId: join.requestId })]) {
      expect((await fail(p)).code).toBe("NOT_MEMBER");
    }
    expect(describeMeetingError(new MeetingError("NOT_MEMBER"))).toMatchObject({ e: "E8", message: "더 이상 참여 중이 아니에요." });
    expect((await env.a.getMeeting(meeting.meetingId)).members.map((m) => m.uid)).toEqual(["uA"]);
    expect(await env.b.listMyMeetings()).toEqual([]);
  });
  it("강퇴된 사람은 접근을 잃고 같은 링크로 다시 들어오지 못한다(DQ-25 임시)", async () => {
    const env = setup();
    const { meeting, invite } = await roomWithInvite(env);
    await env.b.joinByInvite({ code: invite.token, nickname: "비" });
    expect((await fail(env.b.removeMember({ meetingId: meeting.meetingId, uid: "uA" }))).code).toBe("PERMISSION_DENIED");
    await env.a.removeMember({ meetingId: meeting.meetingId, uid: "uB" });
    expect((await fail(env.b.getMeeting(meeting.meetingId))).code).toBe("NOT_MEMBER");
    expect((await fail(env.b.joinByInvite({ code: invite.token, nickname: "비" }))).code).toBe("INVITE_UNAVAILABLE");
  });
  it("③ removeMember 동일 요청의 동시·순차 재시도는 멱등이며 인원·수신자 버전을 한 번만 바꾼다", async () => {
    const env = setup({ latency: randomLatency });
    const { meeting, invite } = await roomWithInvite(env);
    await env.b.joinByInvite({ code: invite.token, nickname: "비" });
    const req = { meetingId: meeting.meetingId, uid: "uB", requestId: "remove-req-b1" };
    expect(await Promise.all([env.a.removeMember(req), env.a.removeMember(req)])).toEqual([{ ok: true }, { ok: true }]);
    const before = env.server.inspect();
    env.clock.t += 1000;
    expect(await env.a.removeMember(req)).toEqual({ ok: true });
    expect(env.server.inspect()).toEqual(before);
    expect((await env.a.getMeeting(meeting.meetingId)).meeting).toMatchObject({ memberCount: 1, audienceVersion: 3 });
    await expect(env.a.removeMember({ ...req, uid: "uC" })).rejects.toMatchObject({ details: { reason: "requestIdReused" } });
    await expect(env.b.getMeeting(meeting.meetingId)).rejects.toMatchObject({ code: "NOT_MEMBER" });
  });
  it("일반 멤버는 목적지·시각을 못 바꾸고 초대도 못 만든다(DQ-26 제안: 주최자 편집)", async () => {
    const env = setup();
    const { meeting, invite } = await roomWithInvite(env);
    await env.b.joinByInvite({ code: invite.token, nickname: "비" });
    expect((await fail(env.b.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: 1, patch: { destination: { name: "후문" } } }))).code).toBe("PERMISSION_DENIED");
    expect((await fail(env.b.createInvite({ meetingId: meeting.meetingId }))).code).toBe("PERMISSION_DENIED");
    expect((await env.b.getMeeting(meeting.meetingId)).meeting.destination).toBe(null);
  });
  it("종료된 방에는 쓸 수 없다", async () => {
    const env = setup();
    const { meeting, invite } = await roomWithInvite(env);
    await env.b.joinByInvite({ code: invite.token, nickname: "비" });
    await env.a.leaveMeeting({ meetingId: meeting.meetingId, ownerAction: "end" });
    expect((await env.b.getMeeting(meeting.meetingId)).meeting.status).toBe("ended");
    // TODO(DQ-35): 종료 후 읽기 허용 여부 미정. 지금은 남은 멤버가 상태(ended)만 읽고 쓰기는 거절된다.
    const e = await fail(env.b.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: 1, patch: { title: "x" } }));
    expect(e.code).toBe("MEETING_CLOSED");
    expect(describeMeetingError(e).e).toBe("E8");
    expect((await fail(env.a.getMeeting(meeting.meetingId))).code).toBe("NOT_MEMBER"); // 나간 주최자
  });
});

describe("MEET-3 목적지·약속 시각과 버전 경합", () => {
  it("변경마다 버전이 오르고 목적지 버전·변경자가 기록된다. 초안은 시각을 정하면 active", async () => {
    const env = setup();
    const { meeting } = await env.a.createMeeting({ title: "미정" });
    const r1 = await env.a.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: 1, patch: { startAt: T0 + 5 * H } });
    expect(r1.meeting).toMatchObject({ status: "active", version: 2, destinationVersion: 0 });
    const r2 = await env.a.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: 2, patch: { destination: { name: "중앙도서관", address: "대전", meetingPoint: "1층 입구" } } });
    expect(r2.meeting).toMatchObject({ version: 3, destinationVersion: 1, changedBy: "uA", updatedAt: T0 });
    expect(r2.changed).toEqual(["destination"]);
    expect((await fail(env.a.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: 3, patch: { destination: r2.meeting.destination } }))).details.reason).toBe("noChange");
  });
  it("낡은 버전으로 쓰면 VERSION_CONFLICT(E8)와 현재 버전을 돌려준다", async () => {
    const env = setup();
    const { meeting } = await env.a.createMeeting(base());
    await env.a.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: 1, patch: { title: "A" } });
    const e = await fail(env.a.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: 1, patch: { title: "B" } }));
    expect(e).toMatchObject({ code: "VERSION_CONFLICT", details: { currentVersion: 2 } });
    expect(describeMeetingError(e)).toMatchObject({ e: "E8", action: "refresh" });
    expect((await env.a.getMeeting(meeting.meetingId)).meeting.title).toBe("A");
  });
  it("같은 버전으로 동시에 2건 쓰면 1건만 반영된다(여러 번 반복)", async () => {
    for (let round = 0; round < 15; round++) {
      const env = setup({ latency: randomLatency });
      const { meeting } = await env.a.createMeeting(base());
      const rs = await Promise.allSettled(["정문", "후문"].map((name) => env.a.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: 1, patch: { destination: { name } } })));
      expect(rs.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(rs.find((r) => r.status === "rejected").reason.code).toBe("VERSION_CONFLICT");
      expect((await env.a.getMeeting(meeting.meetingId)).meeting).toMatchObject({ version: 2, destinationVersion: 1 });
    }
  });
  it("같은 요청 ID 재시도는 버전을 두 번 올리지 않는다", async () => {
    const env = setup();
    const { meeting } = await env.a.createMeeting(base());
    const req = { meetingId: meeting.meetingId, expectedVersion: 1, patch: { title: "새 제목" }, requestId: "upd-req-01" };
    await env.a.updateMeeting(req);
    expect((await env.a.updateMeeting(req)).meeting.version).toBe(2);
  });
  it("좌표 없는 목적지는 0이 아니라 null이며 경로 계산 준비 안 됨. 좌표 반쪽·범위 밖은 거절", async () => {
    const env = setup();
    const { meeting } = await env.a.createMeeting(base({ destination: { name: "학생회관" } }));
    expect(meeting.destination).toMatchObject({ provider: "manual", lat: null, lng: null });
    expect(routeReady(meeting)).toBe(false);
    for (const d of [{ name: "x", lat: 36.3 }, { name: "x", lat: 91, lng: 127 }, { name: "x", lat: NaN, lng: 1 }]) {
      expect((await fail(env.a.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: 1, patch: { destination: d } }))).details.reason).toBe("badCoordinate");
    }
    const ok = await env.a.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: 1, patch: { destination: { name: "학생회관", lat: 36.37, lng: 127.36 } } });
    expect(routeReady(ok.meeting)).toBe(true);
  });
  it("늦게 도착한 옛 버전 응답은 화면 상태를 덮지 않는다(규칙 5)", () => {
    const v3 = { meetingId: "m1", version: 3, title: "새" }, v2 = { meetingId: "m1", version: 2, title: "옛" };
    expect(newerMeeting(v3, v2)).toBe(v3);
    expect(newerMeeting(v2, v3)).toBe(v3);
    expect(newerMeeting(null, v2)).toBe(v2);
  });
});

describe("생성·참여만으로 개인 일정 저장 0건, 위치 업로드 0건", () => {
  it("기존 일정에서 고른 필드만 복사하고 메모·준비물·원문은 가져오지 않는다", () => {
    const ev = { id: "e1", title: "스터디", date: "2026-11-20", start: "18:00", location: "중앙도서관", detail: "비밀 메모", note: "원문", bring: ["노트북"], bringDone: [true] };
    expect(draftFromEvent(ev, { title: true, time: true, place: true })).toEqual({ title: "스터디", date: "2026-11-20", time: "18:00", destination: { name: "중앙도서관", address: "" } });
    expect(draftFromEvent(ev, { title: true })).toEqual({ title: "스터디" });
  });
  it("만들기·초대·참여·목적지 설정 전체 흐름에서 기기 저장소 쓰기 0회, 서버에 위치·개인 일정 없음", async () => {
    const mem = new Map(), writes = [];
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => { writes.push(k); mem.set(k, v); } };
    const local = createLocalStore(storage);
    const before = { ...emptyState(), events: [{ id: "e1", title: "스터디", date: "2026-11-20", start: "18:00", detail: "비밀 메모", bring: ["노트북"] }] };
    await local.save(before); writes.length = 0;

    const server = createMockMeetingServer({ now: () => T0 });
    const sent = [];
    const spy = (uid) => { const b = server.asUser(uid); return { call: (n, d) => { sent.push([n, JSON.parse(JSON.stringify(d))]); return b.call(n, d); } }; };
    const a = createMeetingClient({ backend: spy("uA") }), b = createMeetingClient({ backend: spy("uB") });
    const draft = draftFromEvent((await local.get()).events[0], { title: true, time: true });
    const { meeting } = await a.createMeeting({ title: draft.title, startAt: zonedToUtc(draft.date, draft.time, "Asia/Seoul"), timezone: "Asia/Seoul", home: "집 주소", detail: "비밀 메모" });
    const invite = await a.createInvite({ meetingId: meeting.meetingId });
    await b.joinByInvite({ code: invite.token, nickname: "비", lat: 1, lng: 2 });
    await a.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: 1, patch: { destination: { name: "정문" }, location: { lat: 1 } } });
    await b.getMeeting(meeting.meetingId); await b.listMyMeetings();

    expect(writes).toEqual([]); // 개인 일정·meetingLinks 저장 0건
    expect(await local.get()).toEqual(before);
    // v3(7.13): meetingLinks는 상태에 없다(변환 때 legacy.kept로만 보관). 새로 생기지도 않아야 한다.
    expect(JSON.parse(mem.get(KEY)).meetingLinks ?? []).toEqual([]);
    const body = JSON.stringify(sent);
    for (const bad of ["비밀 메모", "노트북", "집 주소", "\"home\"", "\"detail\"", "\"bring\"", "\"location\""]) expect(body).not.toContain(bad);
    // 좌표 키는 목적지 안에서만(값 null) 나온다. 참여자 위치 업로드 0건.
    for (const [, d] of sent) { const { destination, patch, ...rest } = d; expect(JSON.stringify(rest)).not.toMatch(/"(lat|lng)"/); }
    const db = server.inspect();
    const liveCollections = ["shareSessions", "liveLocations", "arrivalSummaries", "statusSignals", "statusReceipts", "deletionJobs"];
    expect(db.collections).toEqual(["meetings", "members", "invites", "receipts", ...liveCollections]);
    for (const name of liveCollections) expect(db[name]).toEqual([]);
    expect(sent.map(([name]) => name)).toEqual(["createMeeting", "createInvite", "joinByInvite", "updateMeeting", "getMeeting", "listMyMeetings"]);
    for (const m of db.members) expect(Object.keys(m).sort()).toEqual(["joinedAt", "leftAt", "meetingId", "nickname", "role", "status", "uid"]);
    for (const bad of ["비밀 메모", "노트북", "집 주소", '"home"', '"detail"', '"bring"', '"location"']) expect(JSON.stringify(db)).not.toContain(bad);
  });
  it("정책 기본값은 PRD 후보 안에 있다(확정 아님, TODO(DQ))", () => {
    expect([5, 10, 20]).toContain(POLICY.capacity);
    expect(POLICY.editors).toBe("owner");
    expect(POLICY.inviteTtlMs).toBe(24 * H);
  });
});
