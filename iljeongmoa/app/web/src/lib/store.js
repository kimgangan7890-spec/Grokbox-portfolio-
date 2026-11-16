/*
 * 저장소 추상화. 화면 코드는 이 파일의 get/save 만 쓴다.
 * 지금은 localStorage(키 ilmoa.v2, 아티팩트와 같은 필드). 인터페이스가 비동기라
 * 나중에 Firestore 구현으로 바꿔도 호출부는 그대로다.
 *
 * state = {events, pending, todos, mailSeen, lastMail, settings:{home, buffer, etaTravel}, gcalTrash}
 * mailSeen·lastMail·gcalTrash 는 값만 보존한다.
 */

export const KEY = "ilmoa.v2";
export const PREF_KEYS = { mode: "ilmoa.mode", ring: "ilmoa.ring", view: "ilmoa.view",
  departureRecords: "ilmoa.departureRecords", departureNoticeDismissed: "ilmoa.departureNoticeDismissed" };

export const departureDefaults = () => ({
  // TODO(DQ-48): 제안값 20분·home. 간격은 미정(null)이므로 첫 출발에만 적용한다.
  prepMin: 20, prepFrom: "home", prepGapMin: null,
  // TODO(DQ-52): 기본값 결정 전에는 PRD STO-1 예시 true를 사용한다.
  persistent: true,
  // TODO(DQ-4): 기본 이동수단은 답이 없어 미설정으로 보존한다.
  mode: null,
});

export const emptyState = () => ({
  schemaRev: 3,
  designIndex: [],
  activeDesignId: null,
  prevDesignId: null,
  meetingLinks: [],
  deleted: [],
  events: [],
  pending: [],
  todos: [],
  mailSeen: [],
  lastMail: null,
  settings: {
    home: "", buffer: 20, etaTravel: "",
    // TODO(DQ-79): 기본값 제안이 없어 기존 바늘·분 단위 동작을 보존한다.
    dial: { currentTimeStyle: "hand", showSecondHand: false },
    // TODO(DQ-6): 제목 표시 기본 제안을 사용한다.
    wallpaper: { privacy: "title", hiddenEventIds: [] },
    departure: departureDefaults(),
  },
  gcalTrash: [],
});

/** 저장된 값을 안전하게 정리. 모르는 필드는 버리지 않는다 */
export function normalizeState(raw) {
  const base = emptyState();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const s = { ...raw };
  for (const k of ["events", "pending", "todos", "mailSeen", "gcalTrash", "designIndex", "meetingLinks", "deleted"]) s[k] = Array.isArray(raw[k]) ? raw[k] : [];
  s.lastMail = raw.lastMail || null;
  const object = (v) => v && typeof v === "object" && !Array.isArray(v) ? v : {};
  s.settings = { ...base.settings, ...object(raw.settings) };
  for (const k of ["dial", "wallpaper", "departure"]) {
    // TODO(DQ-52·J: 기존 기기 false 처리 사용자 확인 필요) 저장된 persistent:false는 기본 true보다 우선하며 그대로 보존한다.
    s.settings[k] = { ...base.settings[k], ...object(raw.settings?.[k]) };
  }
  s.schemaRev = Number.isInteger(raw.schemaRev) ? Math.max(3, raw.schemaRev) : 3;
  for (const k of ["activeDesignId", "prevDesignId"]) s[k] = typeof raw[k] === "string" ? raw[k] : null;
  return Object.assign(base, s);
}

export function createLocalStore(storage = globalThis.localStorage) {
  let ok = true;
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
    } catch (e) {
      ok = false;
    }
  };
  return {
    /** 전체 상태 읽기 */
    async get() {
      let raw = null;
      try {
        const t = read(KEY);
        raw = t ? JSON.parse(t) : null;
      } catch (e) {
        ok = false;
      }
      return normalizeState(raw);
    },
    /** 전체 상태 저장 */
    async save(state) {
      write(KEY, JSON.stringify(state));
      return ok;
    },
    /** 보기 설정(세로/원형, 24/12시간, 달력 보기) */
    async getPrefs() {
      let departureRecords = [];
      try {
        const records = JSON.parse(read(PREF_KEYS.departureRecords) || "[]");
        if (Array.isArray(records)) departureRecords = records.filter((r) => r && typeof r.eventId === "string"
          && typeof r.date === "string" && typeof r.occurrenceId === "string" && Number.isFinite(Date.parse(r.departedAt)));
      } catch { /* 깨진 보조 기록은 무시하고 원본 일정은 그대로 읽는다. */ }
      return {
        mode: read(PREF_KEYS.mode) || "vert",
        ring: read(PREF_KEYS.ring) || "24",
        view: read(PREF_KEYS.view) || "month",
        departureRecords,
        departureNoticeDismissed: read(PREF_KEYS.departureNoticeDismissed) === "true",
      };
    },
    async savePref(name, value) {
      // TODO(DQ-75): 출발 기록 정리 기한은 미정. 하루 경과/재계산으로 지우지 않는다.
      // TODO(DQ-16): 앱용 보조 기록만 저장한다. 네이티브 공유 파일 계약/연결은 후속 범위다.
      write(PREF_KEYS[name], name === "departureRecords" ? JSON.stringify(value) : String(value));
    },
    isOk: () => ok,
  };
}

export const store = createLocalStore();
