import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RoomsView, MeetupSection } from "./RoomsTab.jsx";
import { createRoomsController } from "../lib/rooms/roomsController.js";
import { createShareEngine } from "../lib/share/shareEngine.js";
import { createMemoryStorage } from "../lib/share/outbox.js";
import { coverageOf, serializeBlocks } from "../lib/share/projection.js";
import { createMockServer } from "../lib/server/mock.js";

// 약속 카드·확정 시트·약속 상세·도착 메모 화면(P0-5 4/5, PRD 5.10·5.13·5.14). DOM 도구가 없어 컨트롤러 → RoomsView HTML을 본다(RoomsFree.test.js와 같은 방식).
const ME = { uid: "u-me", displayName: "나" };
const NOW0 = new Date(2026, 10, 23, 7, 0).getTime();
const mn = (mo, d, h = 0, mi = 0) => Math.floor(new Date(2026, mo - 1, d, h, mi).getTime() / 60000);
const tick = () => new Promise((r) => setTimeout(r, 0));
const on = { state: "on", visibility: "busy", generation: 1, publishedAt: null };
const ts = (ms) => ({ seconds: Math.floor(ms / 1000), nanoseconds: 0, toMillis: () => ms });
const fakeVis = () => ({ visible: () => true, subscribe: () => () => {} });
const html = (ctl) => renderToStaticMarkup(createElement(RoomsView, { state: ctl.getState(), actions: ctl }));
const count = (h, s) => h.split(s).length - 1;

function fbDoc() {
  const c = coverageOf(new Date(NOW0), 4);
  return { uid: "u-0", generation: 1, coverageFrom: c.coverageFrom, coverageTo: c.coverageTo, blocks: serializeBlocks([[mn(11, 26, 8), mn(11, 26, 15)], [mn(11, 26, 17), mn(11, 26, 23)]]), coarsened: false, publishedAt: NOW0, hash: "abcdef12" };
}
async function boot({ events = [] } = {}) {
  const m = createMockServer({ user: ME, rooms: true });
  m.backends.docs.set(`users/${ME.uid}`, { displayName: "나" });
  const local = { events };
  const engine = createShareEngine({ server: m.server, getEvents: () => local.events, storage: createMemoryStorage(), now: () => NOW0, online: () => true, schedule: () => () => {} });
  const ctl = createRoomsController({ server: m.server, share: engine, getEvents: () => local.events, freeStorage: createMemoryStorage(), visibility: fakeVis(), addMeetupEvent: () => ({ added: true }), setMeetupHidden: () => {}, isMeetupHidden: () => false });
  ctl.start(); await tick(); await tick();
  await ctl.createRoom({ name: "독서모임" });
  const roomId = ctl.getState().detail.roomId;
  const base = `rooms/${roomId}/members/`;
  m.backends.docs.set(base + ME.uid, { ...m.backends.docs.get(base + ME.uid), sharing: on });
  m.backends.docs.set(base + "u-0", { uid: "u-0", role: "member", displayName: "민지", sharing: on });
  m.backends.docs.set(`rooms/${roomId}/freeBusy/u-0`, fbDoc());
  await ctl.openRoom(roomId);
  const put = (path, data) => m.backends.firestoreBackend.setDoc(path, data);
  return { ...m, ctl, roomId, docs: m.backends.docs, put, local };
}
const meetupDoc = (over = {}) => ({
  title: "독서모임", startAt: ts(mn(11, 27, 10) * 60000), endAt: ts(mn(11, 27, 11) * 60000), status: "confirmed", version: 1,
  basis: { sharedCount: 1, memberCount: 2 }, targetUids: [], createdBy: ME.uid, createdAt: ts(NOW0), updatedAt: ts(NOW0), updatedBy: ME.uid,
  cancelledAt: null, expiresAt: ts(mn(11, 27, 11) * 60000 + 90 * 86400000), ...over,
});
const at = (d, h) => ({ startAt: ts(mn(11, d, h) * 60000), endAt: ts(mn(11, d, h + 1) * 60000) });

describe("카드의 도착 메모 수(x2)", () => {
  it("약속 상세를 열지 않아도 방에 들어오면 카드에 수가 보인다(만료 메모 제외)", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    await t.put(`rooms/${t.roomId}/meetups/m1/notes/u-0`, { uid: "u-0", text: "늦어요", updatedAt: ts(NOW0), expiresAt: ts(NOW0 + 3600000) });
    await t.put(`rooms/${t.roomId}/meetups/m1/notes/u-me`, { uid: "u-me", text: "지난", updatedAt: ts(NOW0 - 1000), expiresAt: ts(NOW0 - 1) });
    await t.ctl.openRoom(t.roomId); await tick(); await tick();
    expect(t.ctl.getState().meetupDetail).toBe(null);
    expect(html(t.ctl)).toMatch(/data-testid="meetup-card-notes">도착 메모 (<!-- -->)?1</);
  });
});

describe("위 구역 카드(5.10)", () => {
  it("빈 상태 문구", async () => {
    const t = await boot();
    expect(html(t.ctl)).toContain("아직 정한 약속이 없어요. 비는 시간을 눌러 정해 보세요");
  });

  it("다가오는 확정 약속은 3개까지, 지난·취소 약속은 접혀 있다", async () => {
    const t = await boot();
    for (let i = 0; i < 4; i++) await t.put(`rooms/${t.roomId}/meetups/c${i}`, meetupDoc({ title: `확정${i}`, ...at(24 + i, 10) }));
    await t.put(`rooms/${t.roomId}/meetups/x1`, meetupDoc({ title: "취소된것", status: "cancelled", version: 2, ...at(28, 10) }));
    const h = html(t.ctl);
    expect(count(h, 'data-testid="meetup-card"')).toBe(3);
    expect(h).toContain("다가오는 약속 더 보기 (1개)");
    expect(h).not.toContain("취소된것"); // 지난 약속 보기 안에 접힘
    expect(t.ctl.meetupView().cancelled.map((m) => m.title)).toEqual(["취소된것"]);
  });

  it("다가오는 확정 5개: 처음엔 3개, '더 보기'를 펴면 5개 모두, 지난·취소 목록과는 따로다", async () => {
    const t = await boot();
    for (let i = 0; i < 5; i++) await t.put(`rooms/${t.roomId}/meetups/c${i}`, meetupDoc({ title: `확정${i}`, ...at(24 + i, 10) }));
    await t.put(`rooms/${t.roomId}/meetups/x1`, meetupDoc({ title: "취소된것", status: "cancelled", version: 2, ...at(29, 10) }));
    const render = (extra) => renderToStaticMarkup(createElement(MeetupSection, { s: t.ctl.getState(), a: t.ctl, closed: false, ...extra }));
    const folded = render();
    expect(count(folded, 'data-testid="meetup-card"')).toBe(3);
    expect(folded).toContain("확정0");
    expect(folded).toContain("확정2");
    expect(folded).not.toContain("확정3");
    expect(folded).not.toContain("확정4");
    expect(folded).toContain('data-testid="meetups-more"');
    expect(folded).toContain("다가오는 약속 더 보기 (2개)");
    const open = render({ defaultShowAllUpcoming: true });
    expect(count(open, 'data-testid="meetup-card"')).toBe(5);
    for (let i = 0; i < 5; i++) expect(open).toContain(`확정${i}`);
    expect(open).toContain("다가오는 약속 접기");
    expect(open).not.toContain("취소된것");
    const v = t.ctl.meetupView();
    expect(v.upcoming.map((m) => m.title)).toEqual(["확정0", "확정1", "확정2", "확정3", "확정4"]);
    const foldedTitles = [...v.cancelled, ...v.past].map((m) => m.title);
    expect(foldedTitles).toEqual(["취소된것"]);
  });

  it("다가오는 확정이 3개 이하면 '더 보기'가 없다", async () => {
    const t = await boot();
    for (let i = 0; i < 3; i++) await t.put(`rooms/${t.roomId}/meetups/c${i}`, meetupDoc({ title: `확정${i}`, ...at(24 + i, 10) }));
    expect(html(t.ctl)).not.toContain('data-testid="meetups-more"');
  });

  it("취소 약속은 상세에서 취소 상태·메모 불가 안내로 그린다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/x1`, meetupDoc({ title: "취소된것", status: "cancelled", version: 2 }));
    t.ctl.openMeetup("x1");
    const h = html(t.ctl);
    expect(h).toContain('data-status="cancelled"');
    expect(h).toContain("다시 하려면 새 약속을 만들어 주세요");
    expect(h).not.toContain('data-testid="note-form"');
  });

  it("placeName이 URL이어도 링크(<a>)로 만들지 않는다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ placeName: "https://evil.example/x" }));
    t.ctl.openMeetup("m1");
    const h = html(t.ctl);
    expect(h).toContain("https://evil.example/x");
    expect(h).not.toContain("<a ");
    expect(h).not.toContain("href=");
  });

  it("내 일정에 있으면 '내 일정에 있음', 없으면 '내 일정에 추가' 버튼", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    expect(html(t.ctl)).toContain('data-testid="meetup-add-event"');
    t.local.events = [{ id: "e1", title: "x", date: "2026-11-27", start: "10:00", end: "11:00", meetupLink: { meetupId: "m1", roomId: t.roomId, version: 1, localEdited: false } }];
    const h = html(t.ctl);
    expect(h).toContain("내 일정에 있음");
    expect(h).not.toContain('data-testid="meetup-add-event"');
  });

  it("겹치는 내 일정이 있으면 '겹치는 일정이 있어요'를 보이되 추가 버튼은 남는다", async () => {
    const t = await boot({ events: [{ id: "e2", title: "수업", date: "2026-11-27", start: "10:30", end: "11:30", source: "manual" }] });
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    const h = html(t.ctl);
    expect(h).toContain("겹치는 일정이 있어요");
    expect(h).toContain('data-testid="meetup-add-event"');
  });
});

describe("변경 권한과 닫힌 방", () => {
  it("방장·작성자에게는 변경 버튼이 있고 일반 멤버에게는 없다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ createdBy: "u-0", updatedBy: "u-0" }));
    t.ctl.openMeetup("m1");
    expect(html(t.ctl)).toContain("meetup-edit-open"); // 방장
    await t.put(`rooms/${t.roomId}`, { ...t.docs.get(`rooms/${t.roomId}`), ownerUid: "u-0" });
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ createdBy: "u-9", updatedBy: "u-9" }));
    expect(html(t.ctl)).not.toContain("meetup-edit-open"); // 일반 멤버
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc({ createdBy: ME.uid }));
    expect(html(t.ctl)).toContain("meetup-edit-open"); // 작성자
  });

  it("닫힌 방이면 변경·메모 쓰기가 없고 닫힘 안내만 보인다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    await t.put(`rooms/${t.roomId}`, { ...t.docs.get(`rooms/${t.roomId}`), status: "closed" });
    t.ctl.openMeetup("m1");
    const h = html(t.ctl);
    expect(h).toContain("meetups-closed");
    expect(h).not.toContain("meetup-edit-open");
    expect(h).not.toContain('data-testid="note-form"');
  });
});

describe("확정 시트(5.13)", () => {
  it("안내 문구·경고·그래도 확정을 그리고 투표 버튼은 없다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m9`, meetupDoc({ title: "정기모임", ...at(26, 15) }));
    t.ctl.openMeetupSheet(mn(11, 26, 15));
    t.ctl.updateMeetupSheet({ title: "점심", startMin: mn(11, 26, 13), endMin: mn(11, 26, 16) });
    let h = html(t.ctl);
    expect(h).toContain("확정하면 방 멤버 모두에게 보이고 각자 배경화면에도 떠요");
    expect(h).toContain("1명이 이 시간에 바빠요");
    expect(h).toContain("같은 시간에 &#x27;정기모임&#x27; 약속이 있어요");
    expect(h).not.toContain("투표");
    await t.ctl.confirmMeetup();
    h = html(t.ctl);
    expect(h).toContain("그래도 확정");
  });

  it("확정 뒤 '내 일정에도 추가할까요?' 카드가 기본 '추가'로 보인다", async () => {
    const t = await boot();
    t.ctl.openMeetupSheet(mn(11, 26, 15));
    t.ctl.updateMeetupSheet({ title: "저녁" });
    await t.ctl.confirmMeetup();
    const h = html(t.ctl);
    expect(h).toContain("내 일정에도 추가할까요?");
    expect(h).toContain('aria-pressed="true">추가</button>');
  });
});

describe("도착 메모 목록(5.14)", () => {
  it("줄에는 작성자·메모·경과 시간만 있고 위치 정보는 그리지 않는다. 만료 메모는 숨는다", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    await t.put(`rooms/${t.roomId}/meetups/m1/notes/u-0`, { uid: "u-0", text: "10분 늦어요", updatedAt: ts(NOW0 - 5 * 60000), expiresAt: ts(NOW0 + 3600000), lat: 37.5123, lng: 127.0456 });
    await t.put(`rooms/${t.roomId}/meetups/m1/notes/u-me`, { uid: "u-me", text: "지난 메모", updatedAt: ts(NOW0 - 9e6), expiresAt: ts(NOW0 - 1) });
    t.ctl.openMeetup("m1");
    const h = html(t.ctl);
    expect(h).toContain("민지: 10분 늦어요 · 5분 전");
    expect(h).not.toContain("37.5123"); expect(h).not.toContain("127.0456");
    expect(h).not.toContain("위치"); expect(h).not.toContain("이동 수단");
    expect(h).not.toContain("지난 메모");
  });

  it("메모가 없으면 '아직 메모가 없어요'", async () => {
    const t = await boot();
    await t.put(`rooms/${t.roomId}/meetups/m1`, meetupDoc());
    t.ctl.openMeetup("m1");
    expect(html(t.ctl)).toContain("아직 메모가 없어요");
  });
});

describe("빈 시간 격자의 공개 제목(5.10)", () => {
  it("바쁨만 공개한 블록에는 글자가 없고 제목 공개 블록에만 제목 글자가 그려진다", async () => {
    const t = await boot();
    expect(html(t.ctl)).not.toContain("비밀수업");
    await t.put(`rooms/${t.roomId}/titles/u-0`, { uid: "u-0", generation: 1, items: [{ s: mn(11, 26, 8), e: mn(11, 26, 10), title: "비밀수업" }] });
    const h = html(t.ctl);
    expect(h).toContain("비밀수업");
    expect(count(h.replace(/aria-label="[^"]*"/g, ""), "비밀수업")).toBe(1); // 블록 첫 칸에만
  });
});
