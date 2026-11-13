/*
 * 서버 호출 연결부(API.md 1~2장). 화면은 이 파일의 함수만 부른다.
 * Firebase SDK는 아직 붙이지 않았다. `call(이름, 데이터)`를 밖에서 주입한다.
 *   나중에: call = async (name, data) => (await httpsCallable(functions, name)(data)).data
 *   call은 실패 시 Firebase 오류처럼 { code, message, details } 를 가진 오류를 던지면 된다.
 * 보내는 필드는 여기서 명시적으로 만든다(집 주소, 학기 구간 등 다른 값은 절대 싣지 않는다).
 */

export const LIMITS = { maxTextChars: 4000, maxImageBytes: 3 * 1024 * 1024 };
const SOURCES = ["mail", "kakao", "text"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** 호출마다 새 requestId. 같은 값으로 재시도해야 이중 차감이 안 된다. */
export function newRequestId(random = globalThis.crypto) {
  if (random?.randomUUID) return random.randomUUID();
  const b = new Uint8Array(16); random.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export class ApiClientError extends Error {
  /** code: UNAUTHENTICATED | INVALID_ARGUMENT | LIMIT_EXCEEDED | EXTRACTION_FAILED | ALREADY_IN_PROGRESS | NETWORK | UNKNOWN */
  constructor(code, message, details = {}) { super(message); this.code = code; this.details = details; }
}

const KST = 9 * 3600e3;
function kstMonthDay(iso) {
  const t = Date.parse(iso); if (Number.isNaN(t)) return null;
  const d = new Date(t + KST); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
}

/** 사용자에게 보여 줄 한국어 안내와 다음 동작. 서버 오류 문구는 그대로 쓰지 않는다. */
export function describeError(err) {
  const code = err?.code ?? "UNKNOWN", d = err?.details ?? {};
  switch (code) {
    case "UNAUTHENTICATED": return { code, action: "login", message: "로그인이 필요해요." };
    case "INVALID_ARGUMENT": return { code, action: "fix-input", message: "입력을 확인해 주세요." };
    case "LIMIT_EXCEEDED": {
      const when = kstMonthDay(d.resetsAt);
      return { code, action: "wait", message: when ? `사용 한도를 다 썼어요. ${when}에 초기화돼요.` : "사용 한도를 다 썼어요.", resetsAt: d.resetsAt ?? null };
    }
    case "EXTRACTION_FAILED": return { code, action: "retry", message: "일정을 뽑지 못했어요. 차감된 횟수는 돌려놨으니 다시 시도해 주세요." };
    case "ALREADY_IN_PROGRESS": return { code, action: "wait", message: "같은 요청을 처리하고 있어요. 잠시 후 다시 시도해 주세요." };
    case "NETWORK": return { code, action: "retry", message: "네트워크 연결을 확인하고 다시 시도해 주세요." };
    default: return { code: "UNKNOWN", action: "retry", message: "문제가 생겼어요. 잠시 후 다시 시도해 주세요." };
  }
}

// Firebase 오류(code "functions/resource-exhausted" 등)와 API.md의 details.code를 우리 코드로 통일한다.
const FB = { unauthenticated: "UNAUTHENTICATED", "invalid-argument": "INVALID_ARGUMENT", "resource-exhausted": "LIMIT_EXCEEDED", internal: "EXTRACTION_FAILED", aborted: "ALREADY_IN_PROGRESS", unavailable: "NETWORK", "deadline-exceeded": "NETWORK" };
const KNOWN = new Set(["UNAUTHENTICATED", "INVALID_ARGUMENT", "LIMIT_EXCEEDED", "EXTRACTION_FAILED", "ALREADY_IN_PROGRESS"]);
export function toApiError(e) {
  if (e instanceof ApiClientError) return e;
  const d = e?.details && typeof e.details === "object" ? e.details : {};
  let code = KNOWN.has(d.code) ? d.code : FB[String(e?.code ?? "").replace(/^functions\//, "")];
  if (!code) code = e?.name === "TypeError" || /network|fetch/i.test(e?.message ?? "") ? "NETWORK" : "UNKNOWN";
  return new ApiClientError(code, describeError({ code, details: d }).message, d);
}

const fail = (m) => { throw new ApiClientError("INVALID_ARGUMENT", m); };

function usageOf(u) {
  if (!u || typeof u.used !== "number" || !("limit" in u) || typeof u.resetsAt !== "string") throw new ApiClientError("UNKNOWN", "서버 응답 형식이 올바르지 않아요.");
  return { used: u.used, limit: u.limit, remaining: u.remaining, resetsAt: u.resetsAt };
}

export function createFunctionsClient({ call, newId = newRequestId } = {}) {
  if (typeof call !== "function") throw new Error("call 함수가 필요하다");
  const invoke = async (name, data) => { try { return await call(name, data); } catch (e) { throw toApiError(e); } };
  const extractResult = (r) => {
    if (!r || !Array.isArray(r.items)) throw new ApiClientError("UNKNOWN", "서버 응답 형식이 올바르지 않아요.");
    return { items: r.items, usage: usageOf(r.usage) };
  };

  return {
    /** 반환: { items, usage }. 재시도하려면 같은 requestId를 넘긴다. 본문이 4000자를 넘으면 서버가 자르고, 여기서도 미리 자른다. */
    async extractFromText({ source, text, received, requestId = newId() }) {
      if (!SOURCES.includes(source)) fail("source가 올바르지 않아요.");
      if (typeof text !== "string" || !text.trim()) fail("내용을 입력해 주세요.");
      if (received !== undefined && !(typeof received === "string" && DATE.test(received))) fail("받은 날짜 형식이 올바르지 않아요.");
      const chars = [...text];
      const body = { requestId, source, text: chars.length > LIMITS.maxTextChars ? chars.slice(0, LIMITS.maxTextChars).join("") : text };
      if (received !== undefined) body.received = received;
      return { ...extractResult(await invoke("extractFromText", body)), requestId, truncated: chars.length > LIMITS.maxTextChars };
    },
    /** imageBase64: 순수 base64 JPEG(data: 접두사 없이). 3MB 넘으면 보내지 않는다. */
    async extractFromImage({ imageBase64, requestId = newId() }) {
      if (typeof imageBase64 !== "string" || !imageBase64) fail("이미지를 골라 주세요.");
      if (imageBase64.startsWith("data:")) fail("이미지 형식이 올바르지 않아요.");
      if (imageBase64.length % 4 !== 0 || !BASE64.test(imageBase64)) fail("이미지 형식이 올바르지 않아요.");
      const bytes = (imageBase64.length / 4) * 3 - (imageBase64.endsWith("==") ? 2 : imageBase64.endsWith("=") ? 1 : 0);
      if (bytes > LIMITS.maxImageBytes) fail("이미지가 3MB를 넘어요. 더 작게 줄여 주세요.");
      const head = atob(imageBase64.slice(0, 8));
      if (!(head.charCodeAt(0) === 0xff && head.charCodeAt(1) === 0xd8)) fail("JPEG 이미지만 쓸 수 있어요.");
      return { ...extractResult(await invoke("extractFromImage", { requestId, imageBase64 })), requestId };
    },
    /** 남은 횟수 표시용. 차감 없음. 반환: { [kind]: Usage } */
    async getUsage() {
      const r = await invoke("getUsage", {});
      if (!r?.usage || typeof r.usage !== "object") throw new ApiClientError("UNKNOWN", "서버 응답 형식이 올바르지 않아요.");
      return Object.fromEntries(Object.entries(r.usage).map(([k, v]) => [k, usageOf(v)]));
    },
  };
}
