import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RoomsView } from "./RoomsTab.jsx";
import { readFileSync } from "node:fs";
import { createRoomsController, restorableTargets } from "../lib/rooms/roomsController.js";
import { createShareEngine } from "../lib/share/shareEngine.js";
import { createMemoryStorage } from "../lib/share/outbox.js";
import { coverageOf, serializeBlocks } from "../lib/share/projection.js";
import { createMockServer } from "../lib/server/mock.js";

// 공통 빈 시간 화면(P0-4 3/4, PRD 4.9·FREE-1~4·13.3). DOM 도구가 없어서 컨트롤러 동작 → RoomsView HTML을 본다(RoomsTab.test.js와 같은 방식).
// 시각은 모두 기기 시간대 벽시계. 기준 시각: 2026-11-23(월) 07:00. 이번 주 = 월~일(11-23~11-29).
const mn = (mo, d, h = 0, mi = 0) => Math.floor(new Date(2026, mo - 1, d, h, mi).getTime() / 60000);
const NOW0 = new Date(2026, 10, 23, 7, 0).getTime();
const DAY_MS = 86400000;
const ME = { uid: "u-me", displayName: "나" };
const ev = (o) => ({ id: Math.random().toString(36).slice(2), title: "x", source: "manual", ...o });
const html = (ctl, extra = {}) => renderToStaticMarkup(createElement(RoomsView, { state: ctl.getState(), actions: ctl, ...extra }));
const tick = () => new Promise((r) => setTimeout(r, 0));
const sharing = (on = true) => ({ state: on ? "on" : "off", visibility: "busy", generation: on ? 1 : 0, publishedAt: null });

/** blocks: [[s,e]] epoch 분. coverage 기본: 오늘부터 4주. */
function fbDoc(uid, blocks, { cf, ct, publishedAt = NOW0, blocksText } = {}) {
  const c = coverageOf(new Date(NOW0), 4);
  return { uid, generation: 1, coverageFrom: cf ?? c.coverageFrom, coverageTo: ct ?? c.coverageTo, blocks: blocksText ?? serializeBlocks(blocks), coarsened: false, publishedAt, hash: "abcdef12" };
}

async function boot({ events, freeStorage = createMemoryStorage(), members = ["민지", "현우"], notSharing = ["현우"], me = true } = {}) {
  const m = createMockServer({ user: ME, rooms: true });
  m.backends.docs.set(`users/${ME.uid}`, { displayName: "나" });
  const local = { events: events ?? [ev({ id: "E1", date: "2026-11-24", start: "14:00", end: "15:00", title: "내 일정" })] };
  const clock = { t: NOW0 };
  const engine = createShareEngine({ server: m.server, getEvents: () => local.events, storage: createMemoryStorage(), now: () => clock.t, online: () => true, schedule: () => () => {} });
  const ctl = createRoomsController({ server: m.server, share: engine, getEvents: () => local.events, freeStorage });
  ctl.start(); await tick(); await tick();
  await ctl.createRoom({ name: "독서모임" });
  const roomId = ctl.getState().detail.roomId;
  const base = `rooms/${roomId}/members/`;
  if (me) m.backends.docs.set(base + ME.uid, { ...m.backends.docs.get(base + ME.uid), sharing: sharing(true) });
  members.forEach((name, i) => m.backends.docs.set(base + `u-${i}`, { uid: `u-${i}`, role: "member", displayName: name, sharing: sharing(!notSharing.includes(name)) }));
  await ctl.openRoom(roomId);
  return { ...m, ctl, roomId, local, clock, freeStorage, uidOf: (name) => `u-${members.indexOf(name)}` };
}

const allRow = (grid, dayKey) => grid.days.find((d) => d.dayKey === dayKey).rows[0];
const freeStarts = (grid, dayKey) => allRow(grid, dayKey).cells.filter((c) => c.state === "free" || c.state === "freeSoft").map((c) => c.start);
const slotCellStarts = (slots, dayKey) => slots.filter((s) => s.dayKey === dayKey).flatMap((s) => { const out = []; for (let t = s.start; t < s.end; t += 30) out.push(t); return out; });

/** 민지(u-0)는 화 10~12 바쁨, 나는 화 14~15 바쁨(로컬 일정). 현우는 미공유. */
async function standard(extra = {}) {
  const t = await boot(extra);
  t.ctl.setFreeBusyDocs([fbDoc("u-0", [[mn(11, 24, 10), mn(11, 24, 12)]])], { atMs: NOW0 });
  return t;
}

describe("격자와 목록이 같은 계산 결과를 쓴다(FREE-4)", () => {
  it("모두 줄의 빈 칸 = 목록 구간을 30분으로 나눈 칸", async () => {
    const t = await standard();
    const v = t.ctl.freeView();
    expect(v.result.ok).toBe(true);
    expect(v.list.map((i) => i.text).filter((x) => x.includes("11월 24일"))).toEqual([
      "11월 24일 (화) 08:00~10:00 · 2시간", "11월 24일 (화) 12:00~14:00 · 2시간", "11월 24일 (화) 15:00~23:00 · 8시간",
    ]);
    for (const day of v.grid.days) expect(freeStarts(v.grid, day.dayKey)).toEqual(slotCellStarts(v.result.slots, day.dayKey));
    expect(v.grid.days.map((d) => d.dayKey)[0]).toBe("2026-11-23");
    expect(v.grid.days).toHaveLength(7);
  });

  it("칸 접근성 라벨: '목요일 오후 3시, 모두 비어 있음, n명 기준' / 'n명 바쁨'", async () => {
    const t = await standard({ notSharing: [] }); // 전원 공유 → 전원 확인
    t.ctl.setFreeBusyDocs([fbDoc("u-0", [[mn(11, 24, 10), mn(11, 24, 12)]]), fbDoc("u-1", [[mn(11, 24, 11), mn(11, 24, 13)]])], { atMs: NOW0 });
    const h = html(t.ctl);
    expect(h).toContain('aria-label="화요일 오전 8시, 모두 비어 있음, 3명 기준"');
    expect(h).toContain('aria-label="화요일 오전 10시, 1명 바쁨"');
    expect(h).toContain('aria-label="화요일 오전 11시, 2명 바쁨"');
    expect(h).toContain('aria-label="화요일 오후 2시, 1명 바쁨"'); // 나(로컬 일정)
    expect(h).toContain('aria-label="화요일 오후 3시 30분, 모두 비어 있음, 3명 기준"');
    expect(h).toContain("전원 3명 기준");
    expect(h).not.toContain('data-testid="free-not-all"'); // (범례 문구에는 '전원 확인 아님'이 항상 있다)
    expect(h).not.toContain("모두 비어 있음, 3명 기준, 전원 확인 아님");
  });

  it("색·패턴·글자 세 가지: 칸마다 상태 클래스(색·패턴)와 글자(빔·바·?·짧)가 함께 있고 범례가 있다", async () => {
    const t = await standard();
    // 민지 정보가 수요일 0시까지 → 수요일 이후는 '?'(빗금), 화요일 11시 30분만 비어 있고 30분짜리라 '짧'
    t.ctl.setFreeBusyDocs([fbDoc("u-0", [[mn(11, 24, 10), mn(11, 24, 11, 30)], [mn(11, 24, 12), mn(11, 24, 12, 30)]], { ct: mn(11, 25) })], { atMs: NOW0 });
    const h = html(t.ctl);
    expect(h).toMatch(/class="free-cell freeSoft"[^>]*data-state="freeSoft"[^>]*aria-label="[^"]*"><span aria-hidden="true">빔<\/span>/);
    expect(h).toMatch(/class="free-cell busy"[^>]*><span aria-hidden="true">바<\/span>/);
    expect(h).toMatch(/class="free-cell unknown"[^>]*><span aria-hidden="true">\?<\/span>/);
    expect(h).toMatch(/class="free-cell short"[^>]*><span aria-hidden="true">짧<\/span>/);
    expect(h).toContain('aria-label="칸 설명"'); // 범례
    expect(h).toContain("전원 확인 아님 (옅은 점무늬)");
  });

  it("화면 읽기용 목록이 격자보다 앞에 있고, 목록 보기에서는 눌러서 고르는 목록이 보인다", async () => {
    const t = await standard();
    let h = html(t.ctl);
    expect(h.indexOf('data-testid="free-list-sr"')).toBeGreaterThan(-1);
    expect(h.indexOf('data-testid="free-list-sr"')).toBeLessThan(h.indexOf('data-testid="free-grid"'));
    expect(h).not.toContain('data-testid="free-list"');
    t.ctl.setFreeView("list");
    h = html(t.ctl);
    expect(h).toContain('data-testid="free-list"');
    expect(h).not.toContain('data-testid="free-grid"');
    expect(h).toContain("11월 24일 (화) 08:00~10:00 · 2시간");
    expect(h).toContain("2명 기준");
    expect(h).toContain("전원 확인 아님");
  });

  it("화면 읽기 사용 중이면 목록이 기본 보기다(FREE-4 [제안])", async () => {
    const m = createMockServer({ user: ME, rooms: true });
    m.backends.docs.set(`users/${ME.uid}`, { displayName: "나" });
    const ctl = createRoomsController({ server: m.server, screenReader: true, freeStorage: createMemoryStorage() });
    ctl.start(); await tick(); await tick();
    await ctl.createRoom({ name: "방" });
    expect(ctl.getState().free.view).toBe("list");
  });
});

describe("필터 반영(FREE-3)", () => {
  it("최소 길이: 1시간 정확히는 포함, 늘리면 짧은 틈이 목록·격자에서 같이 빠진다", async () => {
    const t = await standard();
    const day = (v) => v.list.filter((i) => i.dayKey === "2026-11-24").map((i) => `${i.start}`);
    expect(day(t.ctl.freeView())).toHaveLength(3);
    t.ctl.setFreeFilters({ minLength: 150 });
    let v = t.ctl.freeView();
    expect(v.list.filter((i) => i.dayKey === "2026-11-24").map((i) => i.text)).toEqual(["11월 24일 (화) 15:00~23:00 · 8시간"]);
    expect(freeStarts(v.grid, "2026-11-24")).toEqual(slotCellStarts(v.result.slots, "2026-11-24"));
    // 30분짜리 틈만 있을 때는 강조되지 않는다(4.9 수용 기준)
    t.ctl.setFreeBusyDocs([fbDoc("u-0", [[mn(11, 24, 8), mn(11, 24, 9)], [mn(11, 24, 9, 30), mn(11, 24, 23)]])], { atMs: NOW0 });
    t.ctl.setFreeFilters({ minLength: 60 });
    v = t.ctl.freeView();
    expect(v.list.some((i) => i.dayKey === "2026-11-24" && i.start === mn(11, 24, 9))).toBe(false);
    expect(allRow(v.grid, "2026-11-24").cells.find((c) => c.start === mn(11, 24, 9)).state).toBe("short");
  });

  it("평일만 → 토·일 결과 0, 주말만 → 토·일만", async () => {
    const t = await standard();
    t.ctl.setFreeFilters({ days: "weekdays" });
    let v = t.ctl.freeView();
    expect(v.list.some((i) => i.dayKey === "2026-11-28" || i.dayKey === "2026-11-29")).toBe(false);
    expect(v.grid.days.map((d) => d.dayKey)).not.toContain("2026-11-28");
    t.ctl.setFreeFilters({ days: "weekend" });
    v = t.ctl.freeView();
    expect([...new Set(v.list.map((i) => i.dayKey))]).toEqual(["2026-11-28", "2026-11-29"]);
  });

  it("시간대 빠른 선택(아침 07~10)과 직접 시간대가 격자 열과 목록에 반영된다", async () => {
    const t = await standard();
    t.ctl.quickWindow("morning");
    let v = t.ctl.freeView();
    expect(v.grid.days[0].columns.map((c) => c.label)).toEqual(["07:00", "07:30", "08:00", "08:30", "09:00", "09:30"]);
    expect(v.list.filter((i) => i.dayKey === "2026-11-24").map((i) => i.text)).toEqual(["11월 24일 (화) 07:00~10:00 · 3시간"]);
    t.ctl.setFreeFilters({ dayWindow: { startMin: 1080, endMin: 1200 } });
    v = t.ctl.freeView();
    expect(v.list.filter((i) => i.dayKey === "2026-11-24").map((i) => i.text)).toEqual(["11월 24일 (화) 18:00~20:00 · 2시간"]);
    expect(html(t.ctl)).toContain('aria-pressed="false"'); // 빠른 선택 버튼이 눌림 상태를 가진다
  });

  it("기간: 다음 주와 직접 고르기, 날짜가 공유 기간(최대 8주) 밖이면 줄여서 알린다", async () => {
    const t = await standard();
    t.ctl.setFreePeriod({ kind: "nextWeek" });
    let v = t.ctl.freeView();
    expect(v.grid.days[0].dayKey).toBe("2026-11-30");
    t.ctl.setFreePeriod({ kind: "custom", fromDate: "2026-11-25", toDate: "2026-11-26" });
    v = t.ctl.freeView();
    expect(v.grid.days.map((d) => d.dayKey)).toEqual(["2026-11-25", "2026-11-26"]);
    t.ctl.setFreePeriod({ kind: "custom", fromDate: "2026-11-25", toDate: "2027-06-30" });
    expect(t.ctl.freeView().clamped).toBe(true);
    expect(html(t.ctl)).toContain("공유 기간 안으로 조회 기간을 줄였어요.");
  });

  it("필터는 방별로 로컬에 저장되고 새 컨트롤러(앱 재시작)에서 이어지며 다른 방에는 없다. 서버에는 쓰지 않는다", async () => {
    const t = await standard();
    const writesBefore = t.backends.log.firestore.filter((l) => ["batch", "set", "update"].includes(l[0])).length;
    t.ctl.setFreeFilters({ minLength: 90, days: "weekdays" });
    t.ctl.quickWindow("evening");
    t.ctl.setFreePeriod({ kind: "nextWeek" });
    t.ctl.setFreeView("list");
    expect(t.backends.log.firestore.filter((l) => ["batch", "set", "update"].includes(l[0])).length).toBe(writesBefore);
    const again = createRoomsController({ server: t.server, freeStorage: t.freeStorage });
    again.start(); await tick(); await tick();
    await again.openRoom(t.roomId);
    expect(again.getState().free).toMatchObject({ filters: { minLength: 90, days: "weekdays", dayWindow: { startMin: 1080, endMin: 1380 } }, period: { kind: "nextWeek" }, view: "list" });
    await again.createRoom({ name: "다른 방" });
    expect(again.getState().free.filters.minLength).toBe(60);
    expect(again.getState().free.period.kind).toBe("thisWeek");
  });

  it("깨진 저장 값은 기본 필터로 돌아간다", async () => {
    const st = createMemoryStorage();
    const t = await boot({ freeStorage: st });
    st.setItem(`ilmoa.v3.roomFilter.${t.roomId}`, "{깨짐");
    await t.ctl.openRoom(t.roomId);
    expect(t.ctl.getState().free.filters).toEqual({ minLength: 60, dayWindow: { startMin: 480, endMin: 1380 }, days: "all" });
  });
});

describe("대상자·미공유·오래됨(FREE-2)", () => {
  it("기준 문구: 공유 중 3명 기준 · 1명 미공유(현우), '전원 확인 아님' 표시, 문구에 '전원' 없음", async () => {
    const t = await standard();
    const v = t.ctl.freeView();
    expect(v.basis).toBe("공유 중인 2명 기준 · 1명 미공유(현우)"); // 나 + 민지
    expect(v.basis).not.toContain("전원");
    const h = html(t.ctl);
    expect(h).toContain("공유 중인 2명 기준 · 1명 미공유(현우)");
    expect(h).toContain('data-testid="free-not-all"');
  });

  it("대상 체크박스: 미공유는 비활성 + '공유 안 함', 체크 해제하면 계산에서 빠지고 다시 켜면 기본값(null)으로 돌아간다", async () => {
    const t = await standard();
    t.ctl.toggleFreeTargets();
    const h = html(t.ctl);
    expect(h).toMatch(/<input type="checkbox" disabled=""[^>]*\/><span>현우<\/span>/);
    expect(h).toContain("공유 안 함");
    t.ctl.toggleFreeTarget("u-1"); // 미공유는 넣을 수 없다
    expect(t.ctl.getState().free.targetUids).toBeNull();
    t.ctl.toggleFreeTarget("u-0");
    expect(t.ctl.getState().free.targetUids).toEqual([ME.uid]);
    expect(t.ctl.freeView().basis).toBe("공유 중인 1명 기준 · 1명 미공유(현우) · 1명 제외");
    expect(t.ctl.freeView().list.map((i) => i.text)).toContain("11월 24일 (화) 08:00~14:00 · 6시간"); // 민지 바쁨(10~12)이 빠져 한 덩어리가 됐다
    t.ctl.toggleFreeTarget("u-0");
    expect(t.ctl.getState().free.targetUids).toBeNull();
  });

  it("오래된 정보(10일 전): 그 멤버 줄·대상 목록에 '10일 전 정보', 목록 항목에도 표시, 끄면 계산에서 빠진다", async () => {
    const t = await standard();
    t.ctl.setFreeBusyDocs([fbDoc("u-0", [[mn(11, 24, 10), mn(11, 24, 12)]], { publishedAt: NOW0 - 10 * DAY_MS })], { atMs: NOW0 });
    t.ctl.toggleFreeTargets();
    let h = html(t.ctl);
    expect(h).toContain("10일 전 정보");                     // 격자의 멤버 줄·대상 목록
    expect(h).toContain("오래된 정보 포함: 민지");            // 화면 읽기용 목록
    expect(h).toContain("오래된 정보는 계산에서 빼기");
    t.ctl.setFreeView("list");
    h = html(t.ctl);
    expect(h).toContain("오래된 정보 포함(민지)");
    expect(t.ctl.freeView().list.every((i) => i.stale.includes("민지"))).toBe(true);
    t.ctl.setFreeExcludeStale(true);
    const v = t.ctl.freeView();
    expect(v.result.members.find((m) => m.uid === "u-0").status).toBe("staleExcluded");
    expect(v.basis).toContain("1명 제외");
    expect(v.list.map((i) => i.text)).toContain("11월 24일 (화) 08:00~14:00 · 6시간");
  });

  it("정보가 아직 없거나 blocks가 깨진 멤버는 앱을 죽이지 않고 '정보 아직 없음'·'정보 오류'로 알린다", async () => {
    const t = await boot({ members: ["민지", "하나"], notSharing: [] });
    t.ctl.setFreeBusyDocs([fbDoc("u-0", [], { blocksText: "abc" })], { atMs: NOW0 }); // 하나(u-1)는 문서 없음
    t.ctl.toggleFreeTargets();
    const h = html(t.ctl);
    expect(h).toContain("정보 오류"); expect(h).toContain("정보 아직 없음");
    expect(t.ctl.freeView().basis).toContain("2명 정보 오류");
  });

  it("공유 중인 멤버가 나 하나면 안내와 '공유 요청 문구 복사' 버튼만 보이고 격자는 없다", async () => {
    const t = await boot({ members: [], notSharing: [] });
    const h = html(t.ctl, { copy: () => {} });
    expect(h).toContain("다른 멤버가 공유를 시작하면 함께 비는 시간이 보여요.");
    expect(h).toContain("공유 요청 문구 복사");
    expect(h).not.toContain('data-testid="free-grid"');
    expect(h).not.toContain("placeholder-free");
  });
});

describe("모름 구간·연결 끊김·빈 결과", () => {
  it("공유 기간이 수요일까지인 멤버 → 목요일은 빗금 '정보 없음'이고 빈 시간으로 세지 않는다", async () => {
    const t = await standard();
    t.ctl.setFreeBusyDocs([fbDoc("u-0", [], { ct: mn(11, 26) })], { atMs: NOW0 }); // 수요일(11-25) 끝까지
    const v = t.ctl.freeView();
    expect(v.list.some((i) => i.dayKey >= "2026-11-26")).toBe(false);
    expect(v.list.some((i) => i.dayKey === "2026-11-25")).toBe(true);
    expect(allRow(v.grid, "2026-11-26").cells.every((c) => c.state === "unknown")).toBe(true);
    expect(v.unknown.some((u) => u.dayKey === "2026-11-26" && u.names === "민지")).toBe(true);
    const h = html(t.ctl);
    expect(h).toContain('aria-label="목요일 오후 3시, 정보 없음, 민지님의 공유 기간 밖"');
    expect(h).toContain("11월 26일 (목) 08:00~23:00 · 정보 없음(민지)");
    expect(h).toContain("공유 기간 밖이라 빈 시간으로 세지 않았어요.");
    expect(v.basis).toContain("일부 기간 정보 없음");
  });

  it("연결이 끊기면 마지막 값으로 계속 보이고 '연결 끊김 · 마지막 갱신 n분 전'이 붙는다", async () => {
    const t = await standard();
    t.clock.t = NOW0 + 5 * 60000;
    t.ctl.setFreeConnection(false);
    const h = html(t.ctl);
    expect(h).toContain("연결 끊김 · 마지막 갱신 5분 전");
    expect(h).toContain('data-testid="free-grid"'); // 마지막 값 유지
    t.ctl.setFreeConnection(true);
    expect(html(t.ctl)).not.toContain("연결 끊김");
  });

  it("공통 빈 시간이 0이면 '조건에 맞는 시간이 없어요'와 세 버튼이 보이고, 버튼이 필터를 완화한다", async () => {
    const t = await standard();
    t.ctl.setFreeFilters({ minLength: 480 });
    t.ctl.setFreeBusyDocs([fbDoc("u-0", [[mn(11, 23, 8), mn(11, 29, 23)]])], { atMs: NOW0 });
    let h = html(t.ctl);
    expect(t.ctl.freeView().list).toHaveLength(0);
    expect(h).toContain("조건에 맞는 시간이 없어요.");
    for (const b of ["최소 길이 줄이기", "시간대 넓히기", "대상 빼기"]) expect(h).toContain(b);
    t.ctl.relaxFree("shorter");
    expect(t.ctl.getState().free.filters.minLength).toBe(360);
    t.ctl.relaxFree("wider");
    expect(t.ctl.getState().free.filters.dayWindow).toEqual({ startMin: 420, endMin: 1440 });
    t.ctl.relaxFree("targets");
    expect(t.ctl.getState().free.targetsOpen).toBe(true);
  });

  it("대상을 모두 빼면 안내가 나오고, 데이터가 바뀌면 같은 필터로 다시 계산된다", async () => {
    const t = await boot({ me: false, members: ["민지"], notSharing: [] });
    expect(t.ctl.freeView().result.reason).toBe("noTargets"); // 문서가 오기 전: 민지가 '정보 아직 없음', 나는 미공유
    t.ctl.setFreeBusyDocs([fbDoc("u-0", [[mn(11, 24, 10), mn(11, 24, 12)]])], { atMs: NOW0 });
    expect(t.ctl.freeView().list.length).toBeGreaterThan(0);
    t.ctl.toggleFreeTarget("u-0");
    expect(html(t.ctl)).toContain("계산할 멤버를 한 명 이상 골라 주세요.");
  });
});

describe("내 바쁨은 로컬 최신 값(FREE-1 규칙 5) · 선택", () => {
  it("방금 추가한 내 일정이 서버 문서 없이도 바로 빠진다", async () => {
    const t = await standard();
    expect(t.ctl.freeView().list.some((i) => i.start === mn(11, 25, 8))).toBe(true);
    t.local.events = [...t.local.events, ev({ id: "E9", date: "2026-11-25", start: "08:00", end: "23:00", title: "종일 행사" })];
    expect(t.ctl.freeView().list.some((i) => i.dayKey === "2026-11-25")).toBe(false);
  });

  it("빈 시간 칸·목록 행을 누르면 그 빈 시간의 앞에서부터 최소 길이만큼이 선택된다", async () => {
    const t = await standard();
    t.ctl.selectFreeSlot(mn(11, 24, 15));
    expect(t.ctl.getState().free.picked).toMatchObject({ start: mn(11, 24, 15), end: mn(11, 24, 16), dayKey: "2026-11-24", text: "11월 24일 (화) 15:00~16:00" });
    expect(html(t.ctl)).toContain("11월 24일 (화) 15:00~16:00 선택했어요.");
    t.ctl.setFreeFilters({ minLength: 120 }); // 필터를 바꾸면 선택은 풀린다
    expect(t.ctl.getState().free.picked).toBeNull();
    t.ctl.selectFreeSlot(mn(11, 24, 11)); // 빈 시간이 아닌 곳
    expect(t.ctl.getState().free.picked).toBeNull();
  });

  it("방을 나가면 빈 시간 상태가 지워지고 다른 방에 이어지지 않는다", async () => {
    const t = await standard();
    t.ctl.back();
    expect(t.ctl.getState().free.docs).toEqual([]);
    expect(t.ctl.freeView()).toBeNull();
  });
});

describe("P0-4 후속: 필터 저장 키·대상 저장·누르는 영역·15분 단위", () => {
  it("저장 키는 PRD 이름 ilmoa.v3.roomFilter.<roomId>이고 대상 uid도 함께 저장된다", async () => {
    const t = await standard({ notSharing: [] });
    t.ctl.toggleFreeTarget("u-0");
    const saved = JSON.parse(t.freeStorage.getItem(`ilmoa.v3.roomFilter.${t.roomId}`));
    expect(saved.targetUids).toEqual([ME.uid, "u-1"]);
    expect(t.freeStorage.getItem(`ilmoa.v3.freeFilter.${t.roomId}`)).toBeNull();
  });

  it("새 컨트롤러에서 대상이 이어지고, 지금 대상이 될 수 없는 uid(나간 사람·미공유)는 버린다", async () => {
    const t = await standard({ notSharing: [] });
    t.ctl.toggleFreeTarget("u-0");
    const again = createRoomsController({ server: t.server, freeStorage: t.freeStorage });
    again.start(); await tick(); await tick();
    await again.openRoom(t.roomId);
    expect(again.getState().free.targetUids).toEqual([ME.uid, "u-1"]);

    t.freeStorage.setItem(`ilmoa.v3.roomFilter.${t.roomId}`, JSON.stringify({ targetUids: [ME.uid, "ghost", 7, "u-1"] }));
    const third = createRoomsController({ server: t.server, freeStorage: t.freeStorage });
    third.start(); await tick(); await tick();
    await third.openRoom(t.roomId);
    expect(third.getState().free.targetUids).toEqual([ME.uid, "u-1"]); // ghost·숫자는 버림
    t.freeStorage.setItem(`ilmoa.v3.roomFilter.${t.roomId}`, JSON.stringify({ targetUids: ["ghost"] }));
    await third.openRoom(t.roomId);
    expect(third.getState().free.targetUids).toBeNull(); // 남는 게 없으면 기본값
  });

  it("restorableTargets: 공유 안 하는 멤버·전원 선택은 정리된다", () => {
    const members = [{ uid: "a", sharing: { state: "on" } }, { uid: "b", sharing: { state: "off" } }, { uid: "c", sharing: { state: "on" } }];
    expect(restorableTargets(["a", "b"], members)).toEqual(["a"]);
    expect(restorableTargets(["a", "c"], members)).toBeNull();
    expect(restorableTargets("x", members)).toBeNull();
  });

  it("최소 길이 직접 입력은 15분 단위(step 15)이고 값은 15분 단위로 맞춰진다", async () => {
    const t = await standard();
    expect(html(t.ctl)).toMatch(/<input type="number"[^>]*step="15"/);
    t.ctl.setFreeFilters({ minLength: 50 });
    expect(t.ctl.getState().free.filters.minLength).toBe(45);
  });

  it("격자 칸은 보이는 크기 30px 그대로, 누르는 영역은 48px 이상(투명 확장)", () => {
    const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.free-cell \{[^}]*width: 30px; height: 30px/);
    const after = css.match(/button\.free-cell::after \{([^}]*)\}/)?.[1] ?? "";
    expect(after).toContain('content: ""');
    expect(after).toContain("position: absolute");
    const inset = Number(after.match(/inset: -(\d+)px/)?.[1]);
    expect(30 + 2 * inset).toBeGreaterThanOrEqual(48);
    expect(css).toMatch(/button\.free-cell \{[^}]*position: relative/);
  });
});
