import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import { nextWallpaperNotice, WALLPAPER_NOT_APPLIED } from "./wallpaperNotice.js";
import { createAppPersistence, snapshotReason } from "./appPersistence.js";
import { createLocalStore, emptyState } from "./store.js";
import { createAtomicFileStore, createMemoryFileAdapter } from "./largeDataStore.js";
import { SNAPSHOT_PATH } from "./snapshot.js";
import WallpaperNotice from "../components/WallpaperNotice.jsx";

const event = { id: "e", date: "2026-11-16", start: "13:00", end: "14:00", title: "병원 예약", travelMin: 35 };

function setup() {
  const values = new Map();
  const store = createLocalStore({ getItem: (k) => values.get(k), setItem: (k, v) => values.set(k, v) });
  const real = createAtomicFileStore(createMemoryFileAdapter());
  const ctl = { fail: false, writes: 0 };
  const files = new Proxy(real, { get(target, key) {
    if (key === "writeAtomic") return async (...args) => { ctl.writes += 1; if (ctl.fail) throw new Error("disk full"); return target.writeAtomic(...args); };
    const v = target[key]; return typeof v === "function" ? v.bind(target) : v;
  } });
  const seen = [];
  const app = createAppPersistence({ store, files, platform: "android", now: () => new Date("2026-11-16T09:00:00+09:00"),
    tz: () => "Asia/Seoul", onResult: (r) => seen.push(r.status) });
  return { app, store, real, ctl, seen };
}

describe("WP-10 실패 안내 상태(nextWallpaperNotice)", () => {
  it("스냅샷 쓰기 실패면 안내와 다시 시도 이유를 만든다", () => {
    const n = nextWallpaperNotice(null, { status: "failed", reason: "snapshot-write-failed", message: WALLPAPER_NOT_APPLIED }, "event-saved");
    expect(n).toEqual({ message: "배경화면에 아직 반영되지 않았어요", reason: "event-saved", privacy: false });
  });
  it("더 가리는 쪽 재시도 실패는 privacy로 표시하고, 다시 시도가 또 실패해도 유지한다", () => {
    const first = nextWallpaperNotice(null, { status: "failed", reason: "snapshot-write-timeout", privacyRetryFailed: true }, "settings-changed");
    expect(first).toMatchObject({ privacy: true, reason: "settings-changed" });
    expect(nextWallpaperNotice(first, { status: "failed", reason: "snapshot-write-failed" }, "settings-changed")).toMatchObject({ privacy: true });
  });
  it("성공 작성이면 지우고, 원본 저장 실패·skipped·결과 없음은 그대로 둔다", () => {
    const cur = { message: WALLPAPER_NOT_APPLIED, reason: "event-saved", privacy: false };
    expect(nextWallpaperNotice(cur, { status: "written" })).toBeNull();
    expect(nextWallpaperNotice(cur, { status: "written", departure: "failed" })).toBeNull(); // 출발 실패 배너는 별도
    expect(nextWallpaperNotice(null, { status: "failed", reason: "state-save-failed" })).toBeNull();
    expect(nextWallpaperNotice(cur, { status: "skipped", reason: "web" })).toBe(cur);
    expect(nextWallpaperNotice(cur, undefined)).toBe(cur);
  });
});

describe("WP-10 App 흐름: save 결과 → 안내 → 다시 시도 → 성공 시 해제", () => {
  it("'색만'으로 바꿨는데 쓰기가 두 번 실패하면 안내가 뜨고, 다시 시도 성공 뒤 제목이 스냅샷에 없다", async () => {
    const { app, store, real, ctl, seen } = setup();
    const previous = { ...emptyState(), events: [event], settings: { ...emptyState().settings, wallpaper: { privacy: "title", hiddenEventIds: [] } } };
    await store.save(previous);
    await app.writer.trigger("app-foreground");
    expect(await real.read(SNAPSHOT_PATH)).toContain("병원 예약");

    const next = { ...previous, settings: { ...previous.settings, wallpaper: { privacy: "color", hiddenEventIds: [] } } };
    const reason = snapshotReason(previous, next);
    ctl.fail = true; ctl.writes = 0;
    const result = await app.save(previous, next);
    expect(ctl.writes).toBe(2); // 자동 1회 재시도 후 실패
    expect(result).toMatchObject({ status: "failed", privacyRetryFailed: true });
    let notice = nextWallpaperNotice(null, result, reason);
    expect(notice).toMatchObject({ message: WALLPAPER_NOT_APPLIED, privacy: true, reason: "settings-changed" });
    // 아직 이전 제목이 배경화면 스냅샷에 남아 있다 → 그래서 안내가 반드시 보여야 한다.
    expect(await real.read(SNAPSHOT_PATH)).toContain("병원 예약");
    const html = renderToStaticMarkup(createElement(WallpaperNotice, { notice }));
    expect(html).toContain("배경화면에 아직 반영되지 않았어요");
    expect(html).toContain("다시 시도");

    // 다시 시도: 같은 이유로 같은 쓰기를 다시 부른다.
    ctl.fail = false;
    const retried = await app.writer.trigger(notice.reason);
    notice = nextWallpaperNotice(notice, retried, notice.reason);
    expect(retried.status).toBe("written");
    expect(notice).toBeNull();
    expect(seen.at(-1)).toBe("written"); // App의 onResult도 성공 때 안내를 지운다
    expect(await real.read(SNAPSHOT_PATH)).not.toContain("병원 예약");
    expect(renderToStaticMarkup(createElement(WallpaperNotice, { notice }))).toBe("");
  });

  it("덜 가리는 쪽·일반 저장 실패도 안내는 뜨지만 자동 재시도는 하지 않는다", async () => {
    const { app, store, ctl } = setup();
    const previous = { ...emptyState(), events: [event] };
    await store.save(previous);
    const next = { ...previous, events: [{ ...event, title: "치과" }] };
    ctl.fail = true; ctl.writes = 0;
    const result = await app.save(previous, next);
    expect(ctl.writes).toBe(1);
    expect(nextWallpaperNotice(null, result, snapshotReason(previous, next))).toMatchObject({ privacy: false, reason: "event-updated" });
  });
});

describe("WallpaperNotice 표시", () => {
  it("다시 쓰는 중에는 버튼을 막는다", () => {
    const html = renderToStaticMarkup(createElement(WallpaperNotice, { notice: { message: WALLPAPER_NOT_APPLIED, reason: "x", privacy: false }, busy: true }));
    expect(html).toContain("disabled");
    expect(html).toContain("다시 쓰는 중");
  });
});
