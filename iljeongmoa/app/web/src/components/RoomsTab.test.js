import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RoomsView } from "./RoomsTab.jsx";
import { createRoomsController } from "../lib/rooms/roomsController.js";
import { createMockServer } from "../lib/server/mock.js";

// jsdom 등 DOM 테스트 도구가 설치돼 있지 않아(패키지 설치 금지) 클릭 대신 컨트롤러 동작을 부르고,
// 그 상태를 RoomsView로 그린 HTML을 확인한다. 화면은 상태를 그리기만 하므로 동작·화면 연결이 함께 검증된다.
const ME = { uid: "u-me", displayName: "나" };
const html = (ctl, extra = {}) => renderToStaticMarkup(createElement(RoomsView, { state: ctl.getState(), actions: ctl, ...extra }));
const tick = () => new Promise((r) => setTimeout(r, 0));

async function boot({ user = ME, profile = { displayName: "나" }, initialJoinCode = "", rooms } = {}) {
  const m = createMockServer({ user, rooms: rooms ?? true });
  if (profile && user) m.backends.docs.set(`users/${user.uid}`, profile);
  const ctl = createRoomsController({ server: m.server, initialJoinCode });
  ctl.start();
  await tick(); await tick();
  return { ...m, ctl };
}
const other = (m, uid, name = uid) => { m.backends.docs.set(`users/${uid}`, { displayName: name }); m.backends.setUser({ uid, displayName: name }); };

describe("로그인 전·표시 이름", () => {
  it("로그인 전에는 서버를 부르지 않고 안내와 로그인 버튼만 보인다", async () => {
    const m = await boot({ user: null, profile: null });
    expect(html(m.ctl)).toContain("Google로 로그인");
    expect(m.backends.log.functions).toEqual([]);
    expect(m.backends.log.firestore).toEqual([]);
  });

  it("users 문서가 없으면 표시 이름 확인을 거친다", async () => {
    const m = await boot({ profile: null });
    expect(html(m.ctl)).toContain("방에서 보일 이름");
    await m.ctl.submitName("줄\n바꿈");
    expect(html(m.ctl)).toContain("이름은 줄바꿈 없이 1~20자로 입력해 주세요.");
    await m.ctl.submitName("틈이");
    expect(m.backends.docs.get("users/u-me").displayName).toBe("틈이");
    expect(html(m.ctl)).toContain("아직 방이 없어요");
  });
});

describe("S-10 방 목록 · S-11 방 만들기", () => {
  it("빈 목록 문구와 두 버튼", async () => {
    const m = await boot();
    const h = html(m.ctl);
    expect(h).toContain("아직 방이 없어요. 방을 만들거나 받은 초대 링크를 열어 보세요.");
    expect(h).toContain("방 만들기"); expect(h).toContain("코드로 참여");
    expect(m.backends.log.firestore.some((l) => l[0] === "list")).toBe(true); // 목록은 한 번 읽는다(리스너 없음)
  });

  it("방을 만들면 상세로 가고 '준비 중' 자리표시와 멤버가 보인다. 공유는 꺼져 있다", async () => {
    const m = await boot();
    m.ctl.go("create");
    expect(html(m.ctl)).toContain("0/30");
    await m.ctl.createRoom({ name: "독서모임", defaultVisibility: "busy" });
    const h = html(m.ctl);
    expect(m.ctl.getState().screen).toBe("detail");
    expect(h).toContain("독서모임");
    expect(h).toContain("내 시간표는 아직 공유되지 않았어요");
    expect(h).toContain('data-testid="free-alone"'); // 3/4: 빈 시간 자리표시는 실제 구역으로 바뀌었다(공유 중인 다른 멤버가 없으면 안내)
    expect(h).not.toContain("placeholder-meetups"); expect(h).not.toContain("준비 중이에요."); // P0-5 4/5: 약속 자리표시는 실제 구역(빈 상태)으로 바뀌었다
    expect(h).toContain("아직 정한 약속이 없어요. 비는 시간을 눌러 정해 보세요");
    expect(h).toContain("나 (나)"); expect(h).toContain("방장");
    expect(m.ctl.getState().rooms.map((r) => r.name)).toEqual(["독서모임"]);
  });

  it("이름이 비면 만들기 버튼이 꺼져 있다", async () => {
    const m = await boot();
    m.ctl.go("create");
    expect(html(m.ctl)).toMatch(/<button class="primary" type="submit" disabled="">만들기<\/button>/);
  });

  it("실패 뒤 같은 입력 재시도는 같은 requestId로 보낸다", async () => {
    const m = await boot();
    m.backends.failNext("callable", Object.assign(new Error("x"), { code: "functions/unavailable" }));
    await m.ctl.createRoom({ name: "독서모임" });
    expect(m.ctl.getState().error.message).toBe("연결되면 다시 시도해 주세요");
    await m.ctl.createRoom({ name: "독서모임" });
    const ids = m.backends.log.functions.filter(([n]) => n === "createRoom").map(([, d]) => d.requestId);
    expect(ids).toHaveLength(2); expect(ids[0]).toBe(ids[1]);
    expect(m.ctl.getState().rooms).toHaveLength(1);
  });

  it("방 수 상한 오류 문구", async () => {
    const m = await boot({ rooms: { maxRoomsPerUser: 1 } });
    await m.ctl.createRoom({ name: "하나" });
    m.ctl.go("create");
    await m.ctl.createRoom({ name: "둘" });
    expect(html(m.ctl)).toContain("방은 최대 1개까지 참여할 수 있어요");
  });
});

describe("S-18 초대 · S-19 참여 확인", () => {
  async function ownerWithRoom() {
    const m = await boot();
    await m.ctl.createRoom({ name: "독서모임" });
    return m;
  }

  it("코드 만들기·복사·철회", async () => {
    const m = await ownerWithRoom();
    m.ctl.go("invite");
    await m.ctl.makeInvite(7);
    const copied = [];
    const h = html(m.ctl, { copy: (t) => copied.push(t) });
    expect(h).toMatch(/data-testid="invite-code">[A-Z0-9]{5}-[A-Z0-9]{5}</);
    expect(h).toContain("초대 철회"); expect(h).toContain("복사");
    const inv = m.ctl.getState().invites[0];
    await m.ctl.revokeInvite(inv.inviteId);
    const h2 = html(m.ctl);
    expect(h2).toContain("철회됨");
    expect(h2).not.toContain("초대 철회");
  });

  it("화면을 나갔다 와도(새 컨트롤러) 서버 목록에서 초대를 철회할 수 있다(코드는 다시 보이지 않는다)", async () => {
    const m = await ownerWithRoom();
    const roomId = m.ctl.getState().detail.roomId;
    await m.ctl.go("invite");
    const made = await m.ctl.makeInvite(7);
    const again = createRoomsController({ server: m.server });
    again.start(); await tick(); await tick();
    await again.openRoom(roomId);
    await again.go("invite");
    const st = again.getState();
    expect(st.invites.map((i) => i.inviteId)).toEqual([made.inviteId]);
    const h = html(again);
    expect(h).toContain("초대 철회"); expect(h).toContain("invite-nocode");
    expect(h).not.toContain(made.code); expect(h).not.toContain(made.codeDisplay);
    await again.revokeInvite(made.inviteId);
    expect(html(again)).toContain("철회됨");
    await again.go("invite"); // 다시 열면 서버 목록에서도 빠져 있다
    expect(again.getState().invites.filter((i) => !i.revoked)).toEqual([]);
  });

  it("목록을 받는 동안 만든 초대와 합쳐진다(코드는 만든 쪽에만)", async () => {
    const m = await ownerWithRoom();
    const p = m.ctl.go("invite");
    const made = await m.ctl.makeInvite(7);
    await p;
    const list = m.ctl.getState().invites;
    expect(list.filter((i) => i.inviteId === made.inviteId)).toHaveLength(1);
    expect(list.find((i) => i.inviteId === made.inviteId).code).toBe(made.code);
  });

  it("참여 확인: 코드 입력 → 미리보기(명단 없음) → 참여 → 방 상세, 공유는 꺼짐", async () => {
    const o = await ownerWithRoom();
    await o.ctl.makeInvite(7);
    const code = o.ctl.getState().invites[0].codeDisplay;
    other(o, "u-b", "비");
    o.backends.docs.set("users/u-b", { displayName: "비" });
    const b = createRoomsController({ server: o.server }); b.start(); await tick(); await tick();
    b.go("join"); b.setJoinCode(code.toLowerCase());
    await b.preview();
    const h = html(b);
    expect(h).toContain("독서모임"); expect(h).toContain("방장 나"); expect(h).toContain("1/30명"); expect(h).toContain("바쁨만");
    expect(h).toContain("참여해도 내 시간표는 바로 공유되지 않아요.");
    expect(h).not.toContain("비</span>"); // 멤버 명단은 참여 전에 보이지 않는다
    await b.join();
    expect(b.getState().screen).toBe("detail");
    expect(b.getState().detail.me.sharing).toEqual({ state: "off", visibility: "busy", generation: 0, publishedAt: null });
    expect(b.getState().rooms.map((r) => r.name)).toEqual(["독서모임"]);
  });

  it("틀린·철회된 코드는 같은 만료 문구, 참여 안 됨", async () => {
    const o = await ownerWithRoom();
    await o.ctl.makeInvite(7);
    const inv = o.ctl.getState().invites[0];
    await o.ctl.revokeInvite(inv.inviteId);
    other(o, "u-b");
    const b = createRoomsController({ server: o.server }); b.start(); await tick(); await tick();
    for (const c of [inv.code, "ZZZZZ-ZZZZZ"]) {
      b.go("join"); b.setJoinCode(c); await b.preview();
      expect(html(b)).toContain("초대가 만료됐어요. 초대한 사람에게 새 링크를 요청해 주세요");
    }
    expect(o.backends.docs.has("rooms/" + o.ctl.getState().detail.roomId + "/members/u-b")).toBe(false);
  });

  it("시도 제한·App Check 오류 문구", async () => {
    const m = await boot();
    m.ctl.go("join"); m.ctl.setJoinCode("ABCDE-FGHJK");
    m.backends.failNext("callable", Object.assign(new Error("x"), { code: "functions/resource-exhausted", details: { code: "RESOURCE_EXHAUSTED", reason: "RATE_LIMITED" } }));
    await m.ctl.preview();
    expect(html(m.ctl)).toContain("잠시 후 다시 시도해 주세요");
    m.backends.failNext("callable", Object.assign(new Error("x"), { code: "functions/unauthenticated" }));
    await m.ctl.preview();
    expect(html(m.ctl)).toContain("앱을 최신 버전으로 업데이트해 주세요");
  });

  it("방이 닫힘·가득 참·재참여 거절 문구", async () => {
    const o = await boot({ rooms: { maxMembers: 1 } });
    await o.ctl.createRoom({ name: "작은방" });
    await o.ctl.makeInvite(7);
    const code = o.ctl.getState().invites[0].code;
    other(o, "u-b");
    const b = createRoomsController({ server: o.server }); b.start(); await tick(); await tick();
    b.go("join"); b.setJoinCode(code); await b.preview(); await b.join();
    expect(html(b)).toContain("방 인원이 가득 찼어요");
    o.backends.setUser(ME);
    o.ctl.go("settings"); o.ctl.ask({ kind: "close" });
    await o.ctl.confirmAction("작은방");
    other(o, "u-b"); await tick(); await tick(); // 사용자가 바뀌면 컨트롤러가 세션을 다시 연다
    b.setJoinCode(code); await b.preview();
    // 방을 닫으면 모든 초대가 철회되므로 서버도 만료와 같은 오류를 돌려준다(4.16 수용 기준: 모든 초대 코드로 joinRoom 거절).
    expect(html(b)).toContain("초대가 만료됐어요");
    // 철회 직전에 닫힌 방(경합)은 ROOM_CLOSED 문구
    o.backends.failNext("callable", Object.assign(new Error("x"), { code: "functions/failed-precondition", details: { code: "ROOM_CLOSED" } }));
    await b.preview();
    expect(html(b)).toContain("이 방은 닫혔어요");
  });

  it("초대 코드로 열었다면(initialJoinCode) 로그인 뒤 바로 참여 확인 화면", async () => {
    const o = await ownerWithRoom();
    await o.ctl.makeInvite(7);
    const code = o.ctl.getState().invites[0].code;
    other(o, "u-b");
    const b = createRoomsController({ server: o.server, initialJoinCode: code }); b.start(); await tick(); await tick(); await tick();
    expect(b.getState().screen).toBe("join");
    expect(html(b)).toContain("독서모임");
  });

  it("이미 멤버면 바로 방 상세로", async () => {
    const o = await ownerWithRoom();
    await o.ctl.makeInvite(7);
    const code = o.ctl.getState().invites[0].code;
    o.ctl.back();
    o.ctl.go("join"); o.ctl.setJoinCode(code);
    await o.ctl.preview();
    expect(o.ctl.getState().screen).toBe("detail");
  });
});

describe("S-20·S-21 설정 메뉴", () => {
  async function roomOf3() {
    const o = await boot();
    await o.ctl.createRoom({ name: "모임" });
    await o.ctl.makeInvite(7);
    const code = o.ctl.getState().invites[0].code;
    const roomId = o.ctl.getState().detail.roomId;
    for (const u of ["u-b", "u-c"]) { other(o, u, u === "u-b" ? "비" : "씨"); const c = createRoomsController({ server: o.server }); c.start(); await tick(); await tick(); c.setJoinCode(code); await c.preview(); await c.join(); }
    o.backends.setUser(ME);
    await tick(); await tick();
    await o.ctl.openRoom(roomId);
    return { ...o, roomId };
  }

  it("방장이 다른 멤버가 있는 방에서 나가려 하면 방장 넘기기 안내", async () => {
    const o = await roomOf3();
    o.ctl.go("settings"); o.ctl.ask({ kind: "leave" });
    expect(html(o.ctl)).toContain("내 공유 시간·공개 제목·도착 메모가 지워져요");
    await o.ctl.confirmAction();
    expect(html(o.ctl)).toContain("나가기 전에 새 방장을 골라 주세요.");
    expect(o.ctl.getState().screen).toBe("settings");
  });

  it("소유권 이전 뒤 나가기", async () => {
    const o = await roomOf3();
    o.ctl.go("settings");
    expect(html(o.ctl)).toContain("방장 넘기기");
    o.ctl.ask({ kind: "transfer", uid: "u-b" });
    expect(html(o.ctl)).toContain("비님에게 방장을 넘길까요?");
    await o.ctl.confirmAction();
    expect(o.ctl.getState().detail.room.ownerUid).toBe("u-b");
    expect(html(o.ctl)).not.toContain("멤버 관리"); // 더는 방장이 아니다
    o.ctl.ask({ kind: "leave" });
    await o.ctl.confirmAction();
    expect(o.ctl.getState().screen).toBe("list");
    expect(o.ctl.getState().rooms).toEqual([]);
  });

  it("내보내기: 확인 문구 → 멤버 목록에서 사라진다", async () => {
    const o = await roomOf3();
    o.ctl.go("settings");
    o.ctl.ask({ kind: "kick", uid: "u-c" });
    expect(html(o.ctl)).toContain("씨님을 내보낼까요?");
    await o.ctl.confirmAction();
    expect(o.ctl.getState().detail.members.map((m) => m.uid)).toEqual(["u-me", "u-b"]);
    expect(o.backends.docs.has(`rooms/${o.roomId}/bans/u-c`)).toBe(true);
  });

  it("방 닫기: 이름이 다르면 거절 문구, 맞으면 닫힘 표시", async () => {
    const o = await roomOf3();
    o.ctl.go("settings"); o.ctl.ask({ kind: "close" });
    expect(html(o.ctl)).toContain("“모임”");
    await o.ctl.confirmAction("다른 이름");
    expect(html(o.ctl)).toContain("방 이름이 달라요. 다시 입력해 주세요.");
    await o.ctl.confirmAction(" 모임 ");
    expect(o.ctl.getState().detail.room.status).toBe("closed");
    expect(html(o.ctl)).toContain("목록에서 지우기");
    o.ctl.back();
    expect(html(o.ctl)).toContain("이 방은 닫혔어요");
  });

  it("멤버(방장 아님)에게는 방 닫기·내보내기·초대가 보이지 않는다", async () => {
    const o = await roomOf3();
    o.backends.setUser({ uid: "u-b", displayName: "비" });
    const b = createRoomsController({ server: o.server }); b.start(); await tick(); await tick();
    await b.openRoom(o.roomId);
    b.go("settings");
    const hb = html(b);
    expect(hb).toContain("방 나가기");
    expect(hb).not.toContain("방 닫기"); expect(hb).not.toContain("내보내기");
    b.back();
    expect(html(b)).not.toContain(">초대<");
  });
});
