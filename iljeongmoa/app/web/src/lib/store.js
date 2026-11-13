/*
 * 저장소 추상화. 화면 코드는 이 파일의 get/save 만 쓴다.
 * 지금은 localStorage(키 ilmoa.v2, 아티팩트와 같은 필드). 인터페이스가 비동기라
 * 나중에 Firestore 구현으로 바꿔도 호출부는 그대로다.
 *
 * state = {events, pending, todos, mailSeen, lastMail, settings:{home, buffer, etaTravel}, gcalTrash}
 * todos·bring 은 데이터로만 유지하고 화면은 없다. mailSeen·lastMail·gcalTrash 도 값만 보존한다.
 */

export const KEY = "ilmoa.v2";
export const PREF_KEYS = { mode: "ilmoa.mode", ring: "ilmoa.ring", view: "ilmoa.view" };

export const emptyState = () => ({
  events: [],
  pending: [],
  todos: [],
  mailSeen: [],
  lastMail: null,
  settings: { home: "", buffer: 20, etaTravel: "" },
  gcalTrash: [],
});

/** 저장된 값을 안전하게 정리. 모르는 필드는 버리지 않는다 */
export function normalizeState(raw) {
  const base = emptyState();
  if (!raw || typeof raw !== "object") return base;
  const s = { ...raw };
  for (const k of ["events", "pending", "todos", "mailSeen", "gcalTrash"]) s[k] = Array.isArray(raw[k]) ? raw[k] : [];
  s.lastMail = raw.lastMail || null;
  s.settings = Object.assign(base.settings, raw.settings || {});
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
      return {
        mode: read(PREF_KEYS.mode) || "vert",
        ring: read(PREF_KEYS.ring) || "24",
        view: read(PREF_KEYS.view) || "month",
      };
    },
    async savePref(name, value) {
      write(PREF_KEYS[name], value);
    },
    isOk: () => ok,
  };
}

export const store = createLocalStore();
