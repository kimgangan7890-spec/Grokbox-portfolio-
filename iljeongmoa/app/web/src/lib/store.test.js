import { describe, it, expect } from "vitest";
import { createLocalStore, normalizeState, emptyState, migrateV2, sameCounts, KEY, LEGACY_KEY, LEGACY_CLEANUP_KEYS,
  LEGACY_V2_KEEP_MS, PREF_KEYS } from "./store.js";
import { arc, polar } from "./ring.js";

const fakeStorage = (init = {}, { failWrite = () => false, corruptRead = () => false } = {}) => {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? (corruptRead(k) ? "{broken" : m.get(k)) : null),
    setItem: (k, v) => { if (failWrite(k)) throw new Error("quota"); m.set(k, String(v)); },
    removeItem: (k) => void m.delete(k), _m: m,
  };
};

// 7.13 수용 기준 예시: 일정 30·할 일 5·디자인 2·meetingLinks 2
const v2State = () => ({
  schemaRev: 3,
  events: Array.from({ length: 30 }, (_, i) => ({ id: `e${i}`, title: `일정${i}`, date: "2026-11-20", start: "09:00",
    travelMin: 20, travelMode: "walk", travelQuality: "manual", bring: ["책"], bringDone: [] })),
  pending: [{ id: "p1", title: "확인 대기" }],
  todos: Array.from({ length: 5 }, (_, i) => ({ id: `t${i}`, text: `할 일${i}`, done: i % 2 === 0 })),
  designIndex: [{ id: "d1", name: "디자인1" }, { id: "d2", name: "디자인2" }],
  activeDesignId: "d1", prevDesignId: "d2", deleted: [{ id: "gone" }],
  meetingLinks: [{ meetingId: "m1" }, { meetingId: "m2" }], mailSeen: ["mail1"], lastMail: "last", gcalTrash: ["g"],
  settings: { home: "대전 서구 비밀로 1", buffer: 35, etaTravel: 40,
    dial: { currentTimeStyle: "dot", showSecondHand: true },
    wallpaper: { privacy: "short", hiddenEventIds: ["e3"] },
    departure: { prepMin: 10, prepFrom: "always", prepGapMin: null, persistent: false, mode: "car" } },
});
const DAY = 86400000;

describe("store v3 (localStorage, 키 ilmoa.v3)", () => {
  it("키는 ilmoa.v3, schemaRev 4, 출발 설정 없음", async () => {
    expect(KEY).toBe("ilmoa.v3");
    const st = await createLocalStore(fakeStorage()).get();
    expect(st).toEqual(emptyState());
    expect(st.schemaRev).toBe(4);
    for (const k of ["home", "buffer", "etaTravel", "departure"]) expect(st.settings).not.toHaveProperty(k);
    for (const k of ["meetingLinks", "mailSeen", "lastMail", "gcalTrash"]) expect(st).not.toHaveProperty(k);
    expect(st.settings.room.defaultFilter).toEqual({ minMin: 60, fromMin: 480, toMin: 1380 });
  });
  it("save 후 get 으로 같은 값", async () => {
    const stg = fakeStorage();
    const s = createLocalStore(stg);
    const st = await s.get();
    st.events.push({ id: "a", title: "t", date: "2026-11-05", bring: ["노트북"], share: { titleByRoom: { r: true } } });
    st.todos.push({ id: "t1", text: "x", done: false });
    expect(await s.save(st)).toBe(true);
    expect(stg._m.has(KEY)).toBe(true);
    expect(stg._m.has(LEGACY_KEY)).toBe(false);
    expect(await createLocalStore(stg).get()).toEqual(st);
  });
  it("깨진 JSON·잘못된 모양은 기본값으로 복구", async () => {
    expect((await createLocalStore(fakeStorage({ [KEY]: "{oops" })).get()).events).toEqual([]);
    const n = normalizeState({ events: "no", settings: { wallpaper: null, dial: [] }, designIndex: "bad" });
    expect(n.events).toEqual([]);
    expect(n.designIndex).toEqual([]);
    expect(n.settings.wallpaper).toEqual({ privacy: "title", hiddenEventIds: [] });
    expect(normalizeState([])).toEqual(emptyState());
  });
  it("저장소를 못 쓰면 save 가 false", async () => {
    const bad = { getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem() {} };
    expect(await createLocalStore(bad).save({})).toBe(false);
  });
  it("보기 설정 저장·읽기(출발 기록 보조 키는 없음)", async () => {
    const stg = fakeStorage();
    const s = createLocalStore(stg);
    expect(await s.getPrefs()).toEqual({ mode: "vert", ring: "24", view: "month" });
    await s.savePref("mode", "ring");
    await s.savePref("ring", "12");
    await s.savePref("departureRecords", [1]);
    expect((await s.getPrefs()).mode).toBe("ring");
    expect((await s.getPrefs()).ring).toBe("12");
    expect([...stg._m.keys()].sort()).toEqual([PREF_KEYS.mode, PREF_KEYS.ring].sort());
  });
  it("중첩 선택·미래 필드·미래 schemaRev·legacy를 왕복 보존한다", async () => {
    const raw = { ...emptyState(), schemaRev: 8, future: { value: 1 }, legacy: { fromKey: "x", kept: { a: 1 } },
      settings: { dial: { currentTimeStyle: "dot", showSecondHand: true, future: 2 },
        wallpaper: { privacy: "color", hiddenEventIds: ["e"], future: 3 }, room: { defaultFilter: { minMin: 30 } }, other: { custom: 4 } },
      events: [{ id: "e", source: "meetup", meetupLink: { roomId: "r", meetupId: "m" }, custom: 5 }] };
    const n = normalizeState(raw);
    const storage = createLocalStore(fakeStorage());
    await storage.save(n);
    expect(await storage.get()).toEqual(n);
    expect(n).toMatchObject(raw);
  });
  it("각 기본 상태는 독립적이다", () => {
    const a = emptyState();
    a.settings.wallpaper.hiddenEventIds.push("x");
    expect(emptyState().settings.wallpaper.hiddenEventIds).toEqual([]);
  });
});

describe("MIG-1 ilmoa.v2 → ilmoa.v3 변환 (7.13·18.1)", () => {
  it("순수 변환: 그대로 옮길 값·legacy.kept·출발 필드 보존", () => {
    const v2 = v2State(), before = JSON.stringify(v2);
    const v3 = migrateV2(v2, { now: 1000 });
    expect(JSON.stringify(v2)).toBe(before);
    for (const k of ["events", "pending", "todos", "designIndex", "deleted", "activeDesignId", "prevDesignId"]) expect(v3[k]).toEqual(v2[k]);
    expect(v3.settings.dial).toEqual(v2.settings.dial);
    expect(v3.settings.wallpaper).toEqual(v2.settings.wallpaper);
    expect(v3.schemaRev).toBe(4);
    // 규칙 3: 일정 객체의 출발 필드는 되돌림 대비로 남는다.
    expect(v3.events[0]).toMatchObject({ travelMin: 20, travelMode: "walk", travelQuality: "manual" });
    // 규칙 4
    expect(v3.legacy).toEqual({ fromKey: "ilmoa.v2", fromSchemaRev: 3, migratedAt: 1000, kept: {
      meetingLinks: v2.meetingLinks, mailSeen: ["mail1"], lastMail: "last", gcalTrash: ["g"],
      home: "대전 서구 비밀로 1", buffer: 35, etaTravel: 40, departure: v2.settings.departure } });
    for (const k of ["home", "buffer", "etaTravel", "departure"]) expect(v3.settings).not.toHaveProperty(k);
    for (const k of ["meetingLinks", "mailSeen", "lastMail", "gcalTrash"]) expect(v3).not.toHaveProperty(k);
  });
  it("규칙에 없는 필드는 v3 상태가 아니라 legacy.kept에만 보관한다", () => {
    const v3 = migrateV2({ ...v2State(), meeting: { participants: [{ nickname: "타인" }] }, settings: { ...v2State().settings, other: 1 } });
    expect(v3).not.toHaveProperty("meeting");
    expect(v3.legacy.kept.unknown).toEqual({ meeting: { participants: [{ nickname: "타인" }] } });
    expect(v3.legacy.kept.unknownSettings).toEqual({ other: 1 });
  });
  it("수용 기준: 일정 30·할 일 5·디자인 2·meetingLinks 2 → 같은 개수, legacy.kept.meetingLinks 길이 2", async () => {
    const stg = fakeStorage({ [LEGACY_KEY]: JSON.stringify(v2State()) });
    const s = createLocalStore(stg, { now: () => 5000 });
    const st = await s.get();
    expect(s.migration()).toEqual({ status: "migrated" });
    expect(st.events).toHaveLength(30);
    expect(st.todos).toHaveLength(5);
    expect(st.designIndex).toHaveLength(2);
    expect(st.legacy.kept.meetingLinks).toHaveLength(2);
    expect(stg._m.has(KEY)).toBe(true);
    // 4.1 수용 기준: 원본 키는 변환 성공 확인 뒤에도(정리 시점 전까지) 남는다.
    expect(stg._m.has(LEGACY_KEY)).toBe(true);
    expect(sameCounts(v2State(), JSON.parse(stg._m.get(KEY)))).toBe(true);
    // 다음 실행은 v3를 그대로 읽고 다시 변환하지 않는다.
    const again = createLocalStore(stg);
    expect(await again.get()).toEqual(st);
    expect(again.migration()).toBeNull();
  });
  it("규칙 5: 출발 기록·안내 닫힘·공유 받기 일지 키는 변환 성공 확인 후 지운다", async () => {
    const extra = Object.fromEntries(LEGACY_CLEANUP_KEYS.map((k) => [k, "x"]));
    expect(LEGACY_CLEANUP_KEYS).toEqual(["ilmoa.departureRecords", "ilmoa.departureNoticeDismissed", "ilmoa.intakeJournal"]);
    const stg = fakeStorage({ [LEGACY_KEY]: JSON.stringify(v2State()), ...extra, "ilmoa.mode": "ring", "ilmoa.shareRulesSeen": "1" });
    await createLocalStore(stg).get();
    for (const k of LEGACY_CLEANUP_KEYS) expect(stg._m.has(k)).toBe(false);
    expect(stg._m.get("ilmoa.mode")).toBe("ring");
    expect(stg._m.get("ilmoa.shareRulesSeen")).toBe("1");
  });
  it("수용 기준: 변환 도중 저장 실패면 ilmoa.v2는 그대로, 이 실행은 읽기 전용, 다음 실행 때 다시 시도", async () => {
    const original = JSON.stringify(v2State());
    let fail = true;
    const extra = Object.fromEntries(LEGACY_CLEANUP_KEYS.map((k) => [k, "x"]));
    const stg = fakeStorage({ [LEGACY_KEY]: original, ...extra }, { failWrite: (k) => fail && k === KEY });
    const s = createLocalStore(stg);
    const st = await s.get();
    expect(s.migration()).toEqual({ status: "failed", reason: "v3-write-failed" });
    expect(st.events).toHaveLength(30); // 읽기 전용으로는 보인다
    expect(stg._m.get(LEGACY_KEY)).toBe(original);
    expect(stg._m.has(KEY)).toBe(false);
    for (const k of LEGACY_CLEANUP_KEYS) expect(stg._m.has(k)).toBe(true); // 성공 확인 전에는 지우지 않는다
    fail = false;
    expect(await s.save({ ...st, events: [] })).toBe(false); // 같은 실행에서는 쓰지 않는다
    expect(stg._m.has(KEY)).toBe(false);
    expect(await s.get()).toBe(st); // 같은 실행에서 재시도하지 않는다
    const next = createLocalStore(stg);
    expect((await next.get()).events).toHaveLength(30);
    expect(next.migration()).toEqual({ status: "migrated" });
  });
  it("다시 읽은 값의 개수가 다르면 실패로 보고 v3 키를 지운다", async () => {
    const stg = fakeStorage({ [LEGACY_KEY]: JSON.stringify(v2State()) }, { corruptRead: (k) => k === KEY });
    const s = createLocalStore(stg);
    await s.get();
    expect(s.migration()).toEqual({ status: "failed", reason: "v3-verify-failed" });
    expect(stg._m.has(KEY)).toBe(false);
    expect(stg._m.has(LEGACY_KEY)).toBe(true);
  });
  it("깨진 ilmoa.v2는 지우지 않고 실패로 둔다", async () => {
    const stg = fakeStorage({ [LEGACY_KEY]: "{broken" });
    const s = createLocalStore(stg);
    expect((await s.get()).events).toEqual([]);
    expect(s.migration()).toEqual({ status: "failed", reason: "v2-unreadable" });
    expect(stg._m.get(LEGACY_KEY)).toBe("{broken");
  });
  it("규칙 6: ilmoa.v2는 변환 후 첫 정상 저장 7일 뒤 지운다", async () => {
    let t = 1_000_000;
    const stg = fakeStorage({ [LEGACY_KEY]: JSON.stringify(v2State()) });
    const s = createLocalStore(stg, { now: () => t });
    const st = await s.get();
    t += DAY;
    expect(await s.save(st)).toBe(true);
    const firstSavedAt = JSON.parse(stg._m.get(KEY)).legacy.firstSavedAt;
    expect(firstSavedAt).toBe(t);
    t += DAY;
    expect(await s.save({ ...st, todos: [] })).toBe(true);
    expect(JSON.parse(stg._m.get(KEY)).legacy.firstSavedAt).toBe(firstSavedAt); // 첫 저장 시각은 바뀌지 않는다
    t = firstSavedAt + LEGACY_V2_KEEP_MS - 1;
    await createLocalStore(stg, { now: () => t }).get();
    expect(stg._m.has(LEGACY_KEY)).toBe(true);
    t = firstSavedAt + LEGACY_V2_KEEP_MS;
    await createLocalStore(stg, { now: () => t }).get();
    expect(stg._m.has(LEGACY_KEY)).toBe(false);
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
