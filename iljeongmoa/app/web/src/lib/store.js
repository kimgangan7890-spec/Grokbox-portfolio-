/*
 * 저장소 추상화. 화면 코드는 이 파일의 get/save 만 쓴다.
 * v3(PRD_v3 7.13): localStorage 키 ilmoa.v3, schemaRev 4. 인터페이스가 비동기라 나중에 저장 방식을 바꿔도 호출부는 그대로다.
 *
 * state = {schemaRev, events, pending, todos, designIndex, activeDesignId, prevDesignId, deleted,
 *          settings:{dial, wallpaper, room}, legacy?}
 * 출발 설정·모임 연결·메일 흔적은 변환 때 legacy.kept로만 옮기고 v3 코드는 읽지 않는다(MIG-1).
 */

export const KEY = "ilmoa.v3";
export const LEGACY_KEY = "ilmoa.v2";
export const SCHEMA_REV = 4;
export const PREF_KEYS = { mode: "ilmoa.mode", ring: "ilmoa.ring", view: "ilmoa.view" };
// 7.13 변환 규칙 5: 읽지 않고, 변환 성공 확인 후 지운다.
export const LEGACY_CLEANUP_KEYS = Object.freeze(["ilmoa.departureRecords", "ilmoa.departureNoticeDismissed", "ilmoa.intakeJournal"]);
// 7.13 변환 규칙 6 [제안]: ilmoa.v2는 변환 후 첫 정상 저장 7일 뒤 지운다. TODO(DQ-31): 정리 시점 확정 전 제안값.
export const LEGACY_V2_KEEP_MS = 7 * 86400000;
// 7.13 변환 규칙 4: legacy.kept로 옮기는 값. TODO(DQ-31): 집 주소(settings.home)를 변환 즉시 지울지(팀 제안 (가))는
// 결정 전이라 규칙 4 본문대로 legacy.kept에 보관만 한다. v3 코드는 이 값을 읽거나 내보내지 않는다.
const KEPT_TOP = ["meetingLinks", "mailSeen", "lastMail", "gcalTrash"];
const KEPT_SETTINGS = ["home", "buffer", "etaTravel", "departure"];
const MOVED_TOP = ["events", "pending", "todos", "designIndex", "activeDesignId", "prevDesignId", "deleted", "settings", "schemaRev"];
const LISTS = ["events", "pending", "todos", "designIndex", "deleted"];

const object = (v) => v && typeof v === "object" && !Array.isArray(v) ? v : {};

export const emptyState = () => ({
  schemaRev: SCHEMA_REV,
  events: [],
  pending: [],
  todos: [],
  designIndex: [],
  activeDesignId: null,
  prevDesignId: null,
  deleted: [],
  settings: {
    // TODO(DQ-79): 기본값 제안이 없어 기존 바늘·분 단위 동작을 보존한다.
    dial: { currentTimeStyle: "hand", showSecondHand: false },
    // TODO(DQ-6): 제목 표시 기본 제안을 사용한다.
    wallpaper: { privacy: "title", hiddenEventIds: [] },
    // TODO(DQ-32): FREE-3 조회 시간대·길이 기본값은 7.13 예시값(60분, 08:00~23:00). 방 화면(P0-4) 전까지 읽는 곳이 없다.
    room: { defaultFilter: { minMin: 60, fromMin: 480, toMin: 1380 } },
  },
});

/** 저장된 v3 값을 안전하게 정리. 모르는 필드는 버리지 않는다(legacy 포함). */
export function normalizeState(raw) {
  const base = emptyState();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const s = { ...raw };
  for (const k of LISTS) s[k] = Array.isArray(raw[k]) ? raw[k] : [];
  s.settings = { ...base.settings, ...object(raw.settings) };
  for (const k of ["dial", "wallpaper", "room"]) s.settings[k] = { ...base.settings[k], ...object(raw.settings?.[k]) };
  s.schemaRev = Number.isInteger(raw.schemaRev) ? Math.max(SCHEMA_REV, raw.schemaRev) : SCHEMA_REV;
  for (const k of ["activeDesignId", "prevDesignId"]) s[k] = typeof raw[k] === "string" ? raw[k] : null;
  if (raw.legacy !== undefined) s.legacy = object(raw.legacy);
  return Object.assign(base, s);
}

/** MIG-1 순수 변환: ilmoa.v2 상태 → ilmoa.v3 상태(7.13 변환 규칙 2~4).
 * 일정 객체의 출발 필드(travelMin 등)는 되돌림 대비로 그대로 두되 v3 코드는 읽지 않는다(규칙 3). */
export function migrateV2(raw, { now = Date.now() } = {}) {
  const v2 = object(raw), settings = object(v2.settings), base = emptyState();
  const state = { ...base };
  for (const k of LISTS) state[k] = Array.isArray(v2[k]) ? v2[k] : [];
  for (const k of ["activeDesignId", "prevDesignId"]) state[k] = typeof v2[k] === "string" ? v2[k] : null;
  state.settings = { ...base.settings,
    dial: { ...base.settings.dial, ...object(settings.dial) },
    wallpaper: { ...base.settings.wallpaper, ...object(settings.wallpaper) } };
  const kept = {};
  for (const k of KEPT_TOP) kept[k] = v2[k] ?? (k === "lastMail" ? null : []);
  for (const k of KEPT_SETTINGS) if (settings[k] !== undefined) kept[k] = settings[k];
  // 규칙에 없는 필드는 v3 상태로 끌어오지 않고 legacy.kept에 그대로 보관한다(버리지도, 새 코드가 읽지도 않음).
  // TODO(PRD확인): 7.13은 모르는 필드 처리를 정하지 않았다.
  const unknownTop = Object.fromEntries(Object.entries(v2).filter(([k]) => !MOVED_TOP.includes(k) && !KEPT_TOP.includes(k)));
  const unknownSettings = Object.fromEntries(Object.entries(settings).filter(([k]) => !["dial", "wallpaper", ...KEPT_SETTINGS].includes(k)));
  if (Object.keys(unknownTop).length) kept.unknown = unknownTop;
  if (Object.keys(unknownSettings).length) kept.unknownSettings = unknownSettings;
  state.legacy = { fromKey: LEGACY_KEY, fromSchemaRev: Number.isInteger(v2.schemaRev) ? v2.schemaRev : null,
    migratedAt: +now, kept };
  return state;
}

/** 변환 뒤 다시 읽은 값이 원본과 같은 개수인지(18.1 순서 1 "다시 읽어 개수 대조"). */
export function sameCounts(v2, v3) {
  const a = object(v2), b = object(v3);
  const len = (o, k) => (Array.isArray(o[k]) ? o[k].length : 0);
  return LISTS.every((k) => len(a, k) === len(b, k))
    && len(a, "meetingLinks") === len(object(object(b.legacy).kept), "meetingLinks");
}

/** migration: null(변환 없음) | {status:"migrated"} | {status:"failed", reason}. 실패면 이 실행 동안 저장하지 않는다(읽기 전용). */
export function createLocalStore(storage = globalThis.localStorage, { now = () => Date.now() } = {}) {
  let ok = true;
  let migration = null;
  let failedState = null;
  let firstSavedAt = null;
  const read = (k) => {
    try {
      return storage.getItem(k);
    } catch (e) {
      ok = false;
      return null;
    }
  };
  const write = (k, v) => {
    try {
      storage.setItem(k, v);
      ok = true;
      return true;
    } catch (e) {
      ok = false;
      return false;
    }
  };
  const remove = (k) => { try { storage.removeItem(k); return true; } catch { return false; } };
  const parse = (t) => { try { return { value: t ? JSON.parse(t) : null }; } catch { return { error: true }; } };

  function migrate(text) {
    const parsed = parse(text);
    // 7.13: 변환 실패면 원본 ilmoa.v2를 지우지 않고 다음 실행 때 다시 시도한다. 깨진 원본도 실패로 본다.
    if (parsed.error || !parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
      migration = { status: "failed", reason: "v2-unreadable" };
      return normalizeState(null);
    }
    const v3 = migrateV2(parsed.value, { now: now() });
    const fail = (reason) => { remove(KEY); migration = { status: "failed", reason }; return normalizeState(v3); };
    if (!write(KEY, JSON.stringify(v3))) return fail("v3-write-failed");
    const back = parse(read(KEY));
    if (back.error || !sameCounts(parsed.value, back.value)) return fail("v3-verify-failed");
    for (const k of LEGACY_CLEANUP_KEYS) remove(k);
    migration = { status: "migrated" };
    return normalizeState(back.value);
  }

  return {
    /** 전체 상태 읽기. ilmoa.v3가 없고 ilmoa.v2가 있으면 먼저 변환한다(MIG-1 규칙 1). */
    async get() {
      // 변환 실패는 이 실행 동안 유지한다(스냅샷 쓰기도 get을 부른다). 재시도는 다음 실행 때(7.13 수용 기준).
      // TODO(P1-내보내기): 읽기 전용에 갇힌 사용자가 일정·할 일을 꺼낼 길이 없다. 이 상태(migration failed)에서도 쓸 수 있는
      // 내보내기(백업 파일 저장)를 P1에서 만든다. 지금은 원본 ilmoa.v2를 보존만 한다.
      if (migration?.status === "failed") return failedState;
      const t3 = read(KEY);
      if (t3) {
        const parsed = parse(t3);
        if (parsed.error) { ok = false; return normalizeState(null); }
        const state = normalizeState(parsed.value);
        firstSavedAt = Number.isFinite(state.legacy?.firstSavedAt) ? state.legacy.firstSavedAt : null;
        // 규칙 6: 첫 정상 저장 7일 뒤 원본 v2를 지운다. 그 전에 이전 버전으로 되돌리면 v2가 그대로 읽힌다.
        if (firstSavedAt !== null && now() - firstSavedAt >= LEGACY_V2_KEEP_MS && read(LEGACY_KEY) !== null) remove(LEGACY_KEY);
        return state;
      }
      const t2 = read(LEGACY_KEY);
      if (t2) {
        const state = migrate(t2);
        firstSavedAt = null;
        if (migration?.status === "failed") failedState = state;
        return state;
      }
      return normalizeState(null);
    },
    /** 전체 상태 저장. 변환 실패 상태면 쓰지 않는다(다음 실행의 재변환을 막지 않도록). */
    async save(state) {
      if (migration?.status === "failed") return false;
      let value = state;
      if (state?.legacy?.fromKey === LEGACY_KEY) {
        firstSavedAt ??= Number.isFinite(state.legacy.firstSavedAt) ? state.legacy.firstSavedAt : now();
        value = { ...state, legacy: { ...state.legacy, firstSavedAt } };
      }
      write(KEY, JSON.stringify(value));
      return ok;
    },
    /** 마지막 get()의 변환 결과. App이 전환 안내(S-04)·복구 안내를 고른다. */
    migration: () => migration,
    /** 보기 설정(세로/원형, 24/12시간, 달력 보기) */
    async getPrefs() {
      return {
        mode: read(PREF_KEYS.mode) || "vert",
        ring: read(PREF_KEYS.ring) || "24",
        view: read(PREF_KEYS.view) || "month",
      };
    },
    async savePref(name, value) {
      if (!PREF_KEYS[name]) return;
      write(PREF_KEYS[name], String(value));
    },
    isOk: () => ok,
  };
}

export const store = createLocalStore();
