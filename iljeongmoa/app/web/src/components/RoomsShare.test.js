import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RoomsView } from "./RoomsTab.jsx";
import { createRoomsController } from "../lib/rooms/roomsController.js";
import { createShareEngine } from "../lib/share/shareEngine.js";
import { createMemoryStorage } from "../lib/share/outbox.js";
import { withTitleShare } from "../lib/share/preview.js";
import { createMockServer } from "../lib/server/mock.js";

// DOM 도구가 없어서 컨트롤러 동작을 부른 뒤 그 상태를 RoomsView로 그린 HTML을 본다(RoomsTab.test.js와 같은 방식).
const NOW0 = new Date(2026, 10, 22, 10, 0).getTime();
const ME = { uid: "u-me", displayName: "나" };
const SECRET = "고객사 A 미팅";
const html = (ctl) => renderToStaticMarkup(createElement(RoomsView, { state: ctl.getState(), actions: ctl }));
const tick = () => new Promise((r) => setTimeout(r, 0));
const ev = (o) => ({ id: Math.random().toString(36).slice(2), title: "x", source: "manual", ...o });

async function boot({ events, online = true } = {}) {
  const m = createMockServer({ user: ME, rooms: true });
  m.backends.docs.set(`users/${ME.uid}`, { displayName: "나" });
  const local = { events: events ?? [ev({ id: "E1", date: "2026-11-23", start: "14:00", end: "15:00", title: SECRET }), ev({ id: "E2", date: "2026-11-24", start: "09:00", end: "10:00", title: "스터디" })] };
  const clock = { t: NOW0 }; const net = { online };
  const engine = createShareEngine({ server: m.server, getEvents: () => local.events, storage: createMemoryStorage(), now: () => clock.t, online: () => net.online, schedule: () => () => {} });
  const applyTitleShare = (id, roomId, value) => { local.events = local.events.map((e) => (e.id === id ? withTitleShare(e, roomId, value) : e)); };
  const ctl = createRoomsController({ server: m.server, share: engine, getEvents: () => local.events, applyTitleShare });
  ctl.start(); await tick(); await tick();
  const writes = () => m.backends.log.firestore.filter((l) => ["batch", "set", "update"].includes(l[0]));
  return { ...m, docs: m.backends.docs, ctl, engine, clock, net, local, writes, all: () => JSON.stringify([...m.backends.docs.entries()]) };
}
async function inRoom(t, { name = "독서모임", defaultVisibility = "busy" } = {}) {
  await t.ctl.createRoom({ name, defaultVisibility });
  return t.ctl.getState().detail.roomId;
}

describe("공유 미리보기(S-13, 4.5)", () => {
  it("공유 시작 버튼이 활성이고 누르면 미리보기가 열린다: 요약 문구·빠지는 것 목록·이번 주 모습", async () => {
    const t = await boot();
    await inRoom(t);
    const detail = html(t.ctl);
    expect(detail).toContain("내 시간표는 아직 공유되지 않았어요");
    expect(detail).toMatch(/<button class="small primary"[^>]*>공유 시작<\/button>/);
    expect(detail).not.toContain("준비 중)");
    t.ctl.openSharePreview();
    const h = html(t.ctl);
    expect(t.ctl.getState().screen).toBe("sharePreview");
    expect(h).toContain("이 방 멤버 0명에게 앞으로 4주 동안의 바쁜 시간이 보여요.");
    for (const x of ["메모", "장소", "준비물", "반복 규칙", "일정 개수"]) expect(h).toContain(x);
    expect(h).toContain("14:00–15:00 바쁨"); // 바쁨만이면 회색 블록 표시, 제목 없음
    expect(h).not.toContain("고객사");
    expect(h).toContain("이대로 공유");
  });

  it("뒤로 가면 서버 쓰기가 0건이다", async () => {
    const t = await boot();
    await inRoom(t);
    const n = t.writes().length;
    t.ctl.openSharePreview();
    t.ctl.back();
    expect(t.ctl.getState().screen).toBe("detail");
    expect(t.ctl.getState().sharePreview).toBeNull();
    expect(t.writes().length).toBe(n);
    expect(t.writes().some((w) => w[0] === "batch")).toBe(false);
  });

  it("제목 공개로 바꾸면 블록 안에 제목이 보이고, 방 기본값이 바쁨만이면 확인 문구를 한 번 더 보인다", async () => {
    const t = await boot();
    const roomId = await inRoom(t, { defaultVisibility: "busy" });
    t.ctl.openSharePreview();
    t.ctl.setPreviewVisibility("title");
    expect(html(t.ctl)).toContain(`14:00–15:00 ${SECRET}`);
    const first = await t.ctl.confirmShare();
    expect(first).toEqual({ status: "needAck" });
    expect(html(t.ctl)).toContain("제목 공개를 고르면 친구에게 일정 제목이 보여요");
    expect(html(t.ctl)).toContain("제목 공개로 공유");
    expect(t.writes().some((w) => w[0] === "batch")).toBe(false); // 아직 쓰지 않았다
    await t.ctl.confirmShare();
    expect(t.docs.get(`rooms/${roomId}/members/${ME.uid}`).sharing).toMatchObject({ state: "on", visibility: "title", generation: 1 });
  });

  it("일정이 0개면 안내 문구를 보인다", async () => {
    const t = await boot({ events: [] });
    await inRoom(t);
    t.ctl.openSharePreview();
    expect(html(t.ctl)).toContain("지금 일정이 없어서 전부 빈 시간으로 보여요.");
  });
});

describe("공유 시작 → 상세·뱃지(4.4·4.5)", () => {
  it("바쁨만으로 공유하면 '공유 중 · 방금 올림'과 중지·갱신 버튼이 보이고, 서버 어디에도 비공개 제목이 없다", async () => {
    const t = await boot();
    const roomId = await inRoom(t);
    t.ctl.openSharePreview();
    const r = await t.ctl.confirmShare();
    expect(r.status).toBe("done");
    const h = html(t.ctl);
    expect(t.ctl.getState().screen).toBe("detail");
    expect(h).toContain("공유 중 · 방금 올림");
    expect(h).toContain("지금 갱신"); expect(h).toContain("공유 중지");
    expect(h).toContain('data-badge="on"');
    expect(t.all()).not.toContain("고객사");
    expect(t.all()).not.toContain("스터디");
    expect(t.docs.get(`rooms/${roomId}/freeBusy/${ME.uid}`).generation).toBe(1);
    // 멤버 구역도 서버 값으로 "공유 중"
    expect(h).toContain('<span class="chip">공유 중</span>');
  });

  it("목록 뱃지: 꺼짐 → 공유 중 → (7일 뒤) 오래됨 → 전송 대기 → 중지 대기 중", async () => {
    const t = await boot();
    const roomId = await inRoom(t);
    t.ctl.back();
    expect(html(t.ctl)).toContain('data-badge="off"');
    await t.ctl.openRoom(roomId);
    t.ctl.openSharePreview(); await t.ctl.confirmShare();
    t.ctl.back();
    expect(html(t.ctl)).toMatch(/data-badge="on">공유 중</);
    t.clock.t += 8 * 86400000;
    expect(html(t.ctl)).toMatch(/data-badge="stale">오래됨</);
    // 오프라인 일정 변경 → 전송 대기
    t.clock.t = NOW0; t.net.online = false;
    t.engine.eventsChanged();
    expect(html(t.ctl)).toMatch(/data-badge="pending">전송 대기</);
    // 오프라인 중지 → 중지 대기 중
    await t.ctl.openRoom(roomId);
    t.ctl.ask({ kind: "stopShare" });
    await t.ctl.confirmAction();
    t.ctl.back();
    expect(html(t.ctl)).toMatch(/data-badge="stopping">중지 대기 중</);
    t.net.online = true;
    await t.engine.onOnline();
    expect(html(t.ctl)).toMatch(/data-badge="off">꺼짐</);
  });

  it("오프라인에서 공유를 시작하면 '연결되면 올릴게요'가 보이고 상대에게는 아직 안 올라간다", async () => {
    const t = await boot({ online: false });
    const roomId = await inRoom(t);
    t.ctl.openSharePreview();
    await t.ctl.confirmShare();
    const h = html(t.ctl);
    expect(h).toContain("연결되면 올릴게요");
    expect(h).toContain('data-badge="pending"');
    expect(t.docs.get(`rooms/${roomId}/members/${ME.uid}`).sharing.state).toBe("off");
    t.net.online = true; await t.engine.onOnline();
    expect(t.docs.get(`rooms/${roomId}/members/${ME.uid}`).sharing.state).toBe("on");
  });

  it("시작이 거절되면 꺼짐으로 되돌아가고 원인 문구가 보인다", async () => {
    const t = await boot();
    await inRoom(t);
    t.backends.failNext("batch", Object.assign(new Error("x"), { code: "permission-denied" }));
    t.ctl.openSharePreview();
    await t.ctl.confirmShare();
    const h = html(t.ctl);
    expect(h).toContain("이 방에 공유하지 못했어요");
    expect(h).toContain("내 시간표는 아직 공유되지 않았어요");
  });
});

describe("공유 중지(4.8)", () => {
  it("확인 문구를 보이고, 확인하면 두 문서가 지워지고 내 줄이 미공유로 돌아온다", async () => {
    const t = await boot();
    const roomId = await inRoom(t);
    t.ctl.openSharePreview(); await t.ctl.confirmShare();
    t.ctl.ask({ kind: "stopShare" });
    expect(html(t.ctl)).toContain("이 방에서 내 바쁜 시간과 공개 제목이 지워져요. 방에는 계속 남아 있어요.");
    await t.ctl.confirmAction();
    expect(t.docs.has(`rooms/${roomId}/freeBusy/${ME.uid}`)).toBe(false);
    expect(t.docs.has(`rooms/${roomId}/titles/${ME.uid}`)).toBe(false);
    const h = html(t.ctl);
    expect(h).toContain("내 시간표는 아직 공유되지 않았어요");
    expect(h).toContain('<span class="chip">미공유</span>');
  });

  it("오프라인이면 '중지 대기 중'을 보이고 갱신·중지 버튼은 숨긴다", async () => {
    const t = await boot();
    await inRoom(t);
    t.ctl.openSharePreview(); await t.ctl.confirmShare();
    t.net.online = false;
    t.ctl.ask({ kind: "stopShare" }); await t.ctl.confirmAction();
    const h = html(t.ctl);
    expect(h).toContain("중지 대기 중");
    expect(h).toContain("연결되면 공유를 중지해요");
    expect(h).not.toContain("지금 갱신");
  });

  it("방 설정에서도 중지할 수 있고, 목록의 '모든 방 공유 중지'는 공유 중인 모든 방을 끈다", async () => {
    const t = await boot();
    const a = await inRoom(t, { name: "A방" });
    t.ctl.openSharePreview(); await t.ctl.confirmShare();
    t.ctl.back();
    const b = await inRoom(t, { name: "B방" });
    t.ctl.openSharePreview(); await t.ctl.confirmShare();
    t.ctl.go("settings");
    expect(html(t.ctl)).toContain("공유 중지");
    t.ctl.back(); t.ctl.back();
    expect(html(t.ctl)).toContain("모든 방 공유 중지");
    t.ctl.ask({ kind: "stopAll" });
    expect(html(t.ctl)).toContain("공유 중인 모든 방에서");
    await t.ctl.confirmAction();
    for (const id of [a, b]) {
      expect(t.docs.get(`rooms/${id}/members/${ME.uid}`).sharing.state).toBe("off");
      expect(t.docs.has(`rooms/${id}/freeBusy/${ME.uid}`)).toBe(false);
    }
    expect(html(t.ctl)).not.toContain("모든 방 공유 중지</button>");
  });
});

describe("공개 범위·일정별 제목 공개(4.6, SHARE-5)", () => {
  async function sharing(t) { const roomId = await inRoom(t); t.ctl.openSharePreview(); await t.ctl.confirmShare(); return roomId; }

  it("공유 중 상세에 일정별 토글이 보이고, 켜기는 미리보기를 거쳐 그 일정 제목만 올라간다", async () => {
    const t = await boot();
    const roomId = await sharing(t);
    expect(html(t.ctl)).toContain(">바쁨만</button>"); // E1·E2 토글(방 설정을 따름)
    const r = await t.ctl.toggleEventTitle("E1", true);
    expect(r).toEqual({ status: "preview" });
    expect(t.ctl.getState().sharePreview.mode).toBe("toggle");
    expect(html(t.ctl)).toContain("이 일정의 제목을 공개할까요?");
    expect(html(t.ctl)).toContain(`14:00–15:00 ${SECRET}`);
    expect(html(t.ctl)).not.toContain("스터디");
    expect(t.docs.has(`rooms/${roomId}/titles/${ME.uid}`)).toBe(false); // 확인 전에는 쓰지 않는다
    await t.ctl.confirmShare();
    expect(t.docs.get(`rooms/${roomId}/titles/${ME.uid}`).items.map((i) => i.title)).toEqual([SECRET]);
    expect(t.local.events.find((e) => e.id === "E1").share.titleByRoom[roomId]).toBe(true);
    expect(t.all()).not.toContain("스터디");
    const h = html(t.ctl);
    expect(h).toContain("직접 바꿈");
    expect(h).toContain("방 설정으로 되돌리기");
  });

  it("끄기(좁힘)는 확인 없이 바로 서버의 제목을 지우고, 되돌리기로 방 설정을 따른다", async () => {
    const t = await boot();
    const roomId = await sharing(t);
    await t.ctl.toggleEventTitle("E1", true); await t.ctl.confirmShare();
    const r = await t.ctl.toggleEventTitle("E1", false);
    expect(r.status).toBe("done");
    expect(t.docs.has(`rooms/${roomId}/titles/${ME.uid}`)).toBe(false); // 남은 공개 항목이 없으면 문서 삭제
    expect(t.ctl.getState().screen).toBe("detail");
    // 방 설정(바쁨만)으로 되돌리기: 보이는 모습이 같아서 서버에 쓰지 않는다
    const batches = t.writes().filter((w) => w[0] === "batch").length;
    expect(await t.ctl.toggleEventTitle("E1", null)).toEqual({ status: "noop" });
    expect(t.writes().filter((w) => w[0] === "batch").length).toBe(batches);
    expect(t.local.events.find((e) => e.id === "E1").share).toBeUndefined();
  });

  it("공개 범위를 바쁨→제목으로 넓히면 미리보기를 거치고, 제목→바쁨으로 좁히면 즉시 적용된다", async () => {
    const t = await boot();
    const roomId = await sharing(t);
    expect(await t.ctl.changeVisibility("title")).toEqual({ status: "preview" });
    expect(t.ctl.getState().sharePreview.mode).toBe("widen");
    expect(html(t.ctl)).toContain(`14:00–15:00 ${SECRET}`);
    expect(t.docs.get(`rooms/${roomId}/members/${ME.uid}`).sharing.visibility).toBe("busy"); // 확인 전
    await t.ctl.confirmShare();
    expect(t.docs.get(`rooms/${roomId}/members/${ME.uid}`).sharing.visibility).toBe("title");
    expect(t.docs.get(`rooms/${roomId}/titles/${ME.uid}`).items).toHaveLength(2);
    const r = await t.ctl.changeVisibility("busy");
    expect(r.status).toBe("done");
    expect(t.ctl.getState().screen).toBe("detail");
    expect(t.docs.get(`rooms/${roomId}/members/${ME.uid}`).sharing.visibility).toBe("busy");
    expect(t.docs.has(`rooms/${roomId}/titles/${ME.uid}`)).toBe(false);
  });

  it("방장이 방 기본값을 바꿔도 이미 공유 중인 내 공개 범위와 titles는 그대로다", async () => {
    const t = await boot();
    const roomId = await sharing(t);
    t.docs.get(`rooms/${roomId}`).defaultVisibility = "title"; // 서버 쪽 변경 흉내
    await t.ctl.openRoom(roomId);
    expect(t.ctl.myVisibility()).toBe("busy");
    expect(t.docs.has(`rooms/${roomId}/titles/${ME.uid}`)).toBe(false);
  });
});

describe("보내지 못한 작업·내보내짐 알림(SYNC-3·11.5)", () => {
  it("5회 실패한 작업은 알림 줄과 '다시 보내기' 버튼으로 보이고, 누르면 올라간다", async () => {
    const t = await boot();
    await inRoom(t);
    t.ctl.openSharePreview(); await t.ctl.confirmShare();
    t.local.events = [ev({ id: "E9", date: "2026-11-26", start: "10:00", end: "11:00" })];
    t.engine.eventsChanged();
    for (let i = 0; i < 5; i++) { t.backends.failNext("batch", Object.assign(new Error("x"), { code: "unavailable" })); await t.engine.flush({ all: true }); }
    expect(html(t.ctl)).toContain("보내지 못한 작업: 공유 올리기");
    const id = t.ctl.getState().share.failed[0].id;
    await t.ctl.retryFailed(id);
    expect(t.ctl.getState().share.failed).toHaveLength(0);
    expect(html(t.ctl)).not.toContain("보내지 못한 작업");
  });
});
