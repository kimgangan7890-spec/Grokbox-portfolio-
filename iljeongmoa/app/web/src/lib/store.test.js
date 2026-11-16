import { describe, it, expect } from "vitest";
import { createLocalStore, normalizeState, emptyState, KEY } from "./store.js";
import { arc, polar } from "./ring.js";

const fakeStorage = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), _m: m };
};

describe("store (localStorage, 키 ilmoa.v2)", () => {
  it("비어 있으면 기본 상태", async () => {
    const s = createLocalStore(fakeStorage());
    const st = await s.get();
    expect(st.events).toEqual([]);
    expect(st.pending).toEqual([]);
    expect(st.settings.buffer).toBe(20);
  });
  it("save 후 get 으로 같은 값, 키는 ilmoa.v2", async () => {
    const stg = fakeStorage();
    const s = createLocalStore(stg);
    const st = await s.get();
    st.events.push({ id: "a", title: "t", date: "2026-11-05", bring: ["노트북"] });
    st.todos.push({ id: "t1", text: "x", done: false });
    st.settings.home = "서울";
    expect(await s.save(st)).toBe(true);
    expect(stg._m.has(KEY)).toBe(true);
    const again = await createLocalStore(stg).get();
    expect(again.events[0].bring).toEqual(["노트북"]); // bring 데이터 유지
    expect(again.todos).toHaveLength(1); // todos 데이터 유지
    expect(again.settings.home).toBe("서울");
  });
  it("깨진 JSON·잘못된 모양은 기본값으로 복구", async () => {
    expect((await createLocalStore(fakeStorage({ [KEY]: "{oops" })).get()).events).toEqual([]);
    const n = normalizeState({ events: "no", settings: { buffer: 5 } });
    expect(n.events).toEqual([]);
    expect(n.settings.buffer).toBe(5);
    expect(n.settings.home).toBe("");
  });
  it("저장소를 못 쓰면 save 가 false", async () => {
    const bad = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
    expect(await createLocalStore(bad).save({})).toBe(false);
  });
  it("보기 설정 저장·읽기", async () => {
    const s = createLocalStore(fakeStorage());
    expect(await s.getPrefs()).toEqual({ mode: "vert", ring: "24", view: "month", departureRecords: [], departureNoticeDismissed: false });
    await s.savePref("mode", "ring");
    await s.savePref("ring", "12");
    expect((await s.getPrefs()).mode).toBe("ring");
    expect((await s.getPrefs()).ring).toBe("12");
  });
});

describe("STO-1 구 데이터 마이그레이션", () => {
  it("기존 일정·T9 체크·설정을 보존하고 새 기본값만 채운다", async () => {
    const legacy = { events: [{ id: "e", bring: ["책"], bringDone: ["책"], prepMin: 0 }],
      todos: [{ id: "t", done: true }], settings: { home: "집", buffer: 35, etaTravel: "40" },
      mailSeen: ["m"], lastMail: "last", gcalTrash: ["g"] };
    const migrated = await createLocalStore(fakeStorage({ [KEY]: JSON.stringify(legacy) })).get();
    expect(migrated).toMatchObject({ ...legacy, schemaRev: 3, designIndex: [], activeDesignId: null,
      prevDesignId: null, meetingLinks: [], deleted: [] });
    expect(migrated.settings.departure).toEqual({ prepMin: 20, prepFrom: "home", prepGapMin: null, persistent: true, mode: null });
    expect(migrated.settings.dial).toEqual({ currentTimeStyle: "hand", showSecondHand: false });
    expect(migrated.settings.wallpaper).toEqual({ privacy: "title", hiddenEventIds: [] });
  });
  it("중첩 선택·미래 필드·미래 schemaRev를 왕복 보존한다", async () => {
    const raw = { ...emptyState(), schemaRev: 8, future: { value: 1 },
      settings: { dial: { currentTimeStyle: "dot", showSecondHand: true, future: 2 },
        departure: { prepMin: 0, prepFrom: "never", prepGapMin: 180, persistent: false, notifyOver: false },
        wallpaper: { privacy: "color", hiddenEventIds: ["e"], future: 3 }, other: { custom: 4 } },
      events: [{ id: "e", source: "meeting", travelQuality: "manual", travelUpdatedAt: 123, custom: 5 }],
      meetingLinks: [{ acceptedMeetingVersion: 1, acceptedVersion: 2, updatedAt: 123 }], deleted: [{ id: "gone" }] };
    const migrated = normalizeState(raw);
    const storage = createLocalStore(fakeStorage());
    await storage.save(migrated);
    expect(await storage.get()).toEqual(migrated);
    expect(migrated).toMatchObject(raw);
    expect(raw.settings.departure.mode).toBeUndefined();
  });
  it("옛 빌드의 normalizeState를 거쳐 저장해도 새 필드가 남는다", () => {
    const newState = normalizeState({ settings: { dial: { currentTimeStyle: "dot" } },
      designIndex: [{ id: "d1" }], activeDesignId: "d1", prevDesignId: "d0", custom: true });
    // 변경 전 알고리즘을 그대로 실행해 구버전의 모르는 필드 보존을 검증한다.
    const oldBase = { events: [], pending: [], todos: [], mailSeen: [], lastMail: null,
      settings: { home: "", buffer: 20, etaTravel: "" }, gcalTrash: [] };
    const raw = JSON.parse(JSON.stringify(newState)), s = { ...raw };
    for (const k of ["events", "pending", "todos", "mailSeen", "gcalTrash"]) s[k] = Array.isArray(raw[k]) ? raw[k] : [];
    s.lastMail = raw.lastMail || null;
    s.settings = Object.assign(oldBase.settings, raw.settings || {});
    expect(normalizeState(JSON.parse(JSON.stringify(Object.assign(oldBase, s))))).toEqual(newState);
  });
  it("각 기본 상태는 독립적이고 깨진 중첩 객체는 복구한다", () => {
    const a = emptyState();
    a.settings.wallpaper.hiddenEventIds.push("x");
    expect(emptyState().settings.wallpaper.hiddenEventIds).toEqual([]);
    expect(normalizeState({ settings: { departure: null, dial: [] }, designIndex: "bad" }).settings.departure.prepMin).toBe(20);
    expect(normalizeState([])).toEqual(emptyState());
  });
});

describe("ring 기하", () => {
  it("0분은 12시 방향(위), 6시간은 3시 방향(오른쪽)", () => {
    const [x0, y0] = polar(170, 100, 0);
    expect(x0).toBeCloseTo(170);
    expect(y0).toBeCloseTo(70);
    const [x1, y1] = polar(170, 100, 360);
    expect(x1).toBeCloseTo(270);
    expect(y1).toBeCloseTo(170);
  });
  it("구간 밖이면 null, 12시간 구간은 잘라서 그린다", () => {
    expect(arc(170, 100, 800, 900, 0, 720)).toBeNull();
    const a = arc(170, 100, 600, 900, 0, 720);
    expect(a.d.startsWith("M")).toBe(true);
    expect(a.len).toBeGreaterThan(0);
  });
  it("반바퀴 초과면 large-arc 플래그 1", () => {
    expect(arc(170, 100, 0, 800).d).toMatch(/ 0 1 1 /);
    expect(arc(170, 100, 0, 400).d).toMatch(/ 0 0 1 /);
  });
});
