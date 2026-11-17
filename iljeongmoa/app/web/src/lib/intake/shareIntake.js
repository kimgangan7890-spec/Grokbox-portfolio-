/*
 * IN-8 방법 1(공유하기) 입력 세션: 수신 → 미리보기/기준일 → 추출/확인함 → 임시 원문 정리 (PRD_v2.md 2.7).
 * TODO(DQ-69): PRD 제안값 "방법 1 공유하기만"을 따른다. 방법 2(떠 있는 버튼+캡처)·방법 3(접근성)은 만들지 않는다.
 * 알림 읽기(DQ-62)와 동의·권한·보관을 공유하지 않는다(C52).
 *
 * 원문 규칙(PRV-2·C53):
 * - 원문은 이 모듈의 메모리에만 있다. localStorage·서버·로그에 쓰지 않는다.
 * - journal(기기 저장)에는 세션 ID·상태·시각만 쓴다(원문·URI 없음). 다음 시작 때 남아 있으면 중단으로 보고 정리한다.
 * - 완료·취소·만료·거절·새 공유로 교체될 때 원문을 지우고 네이티브 보관분(onDiscard)도 지운다.
 * - 확인함에는 후보만 넣는다. 일정·알림은 만들지 않는다(IN-7).
 */
import { LIMITS, describeError } from "../functionsClient.js";
import { normDate, normTime, normMin, addDays, parseYmd, ymd } from "../time.js";
import { findDateExpr, findTime, resolveDateExpr } from "./relativeDate.js";

export const INTAKE_LIMITS = {
  // TODO(DQ-74): 복수 텍스트 개수 상한은 PRD 수치 없음. 임시값 5. 승인 전에는 복수 경로 출시 불가(2.7 미리보기 행).
  maxTextItems: 5,
  // IN-6 상속: 텍스트 4,000자(합계), 넘으면 잘림 안내.
  maxTextChars: LIMITS.maxTextChars,
  // TODO(DQ-74): 이미지 공유는 기존 계약(전처리·혼합 한도)이 없어 받지 않는다. 0 = 거절.
  maxImages: 0,
  // TODO(DQ-74): 오류·오프라인 뒤 메모리 재시도 유지 시간. PRD 수치 없음. 임시값 10분, 지나면 원문 폐기·재선택 안내.
  retryWindowMs: 10 * 60e3,
};
export const JOURNAL_KEY = "ilmoa.intakeJournal";
export const TIMEZONE = "Asia/Seoul";
const TERMINAL = new Set(["done", "cancelled", "expired", "rejected", "interrupted"]);

const KST = 9 * 3600e3;
/** 받은 시각(ms) → KST 날짜. 받은 날은 기준일의 기본 후보일 뿐 원문 작성일이 아니다(2.7 날짜 기준). */
export function kstYmd(ms) {
  const d = new Date(ms + KST);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** 수신 데이터 검사. 조용히 일부만 추출하지 않는다: 받을 수 없는 항목이 섞이면 전체를 거절한다. */
export function checkPayload(payload, limits = INTAKE_LIMITS) {
  const list = Array.isArray(payload?.items) ? payload.items : [];
  const texts = list.filter((x) => x?.type === "text" && typeof x.text === "string" && x.text.trim());
  const images = list.filter((x) => x?.type === "image");
  const unknown = list.filter((x) => x?.type !== "text" && x?.type !== "image");
  if (unknown.length) return { ok: false, reason: "UNKNOWN_UNSUPPORTED" };
  if (images.length > limits.maxImages) {
    return { ok: false, reason: texts.length ? "MIXED_UNSUPPORTED" : "IMAGE_UNSUPPORTED" };
  }
  if (!texts.length) return { ok: false, reason: "EMPTY" };
  if (texts.length > limits.maxTextItems) return { ok: false, reason: "TOO_MANY" };
  const joined = texts.map((x) => x.text.trim()).join("\n");
  const chars = [...joined];
  const truncated = chars.length > limits.maxTextChars;
  return { ok: true, text: truncated ? chars.slice(0, limits.maxTextChars).join("") : joined, truncated, count: texts.length };
}

export const REJECT_MESSAGE = {
  EMPTY: "내용을 읽지 못했어요. 글을 복사해 붙여넣기로 넣어 주세요.",
  IMAGE_UNSUPPORTED: "사진 공유는 아직 받지 않아요. 글로 공유하거나 붙여넣기로 넣어 주세요.",
  MIXED_UNSUPPORTED: "글과 사진을 함께 받지 않아요. 글만 골라 다시 공유해 주세요.",
  UNKNOWN_UNSUPPORTED: "읽을 수 없는 항목이 섞여 있어요. 글만 골라 다시 공유해 주세요.",
  TOO_MANY: `한 번에 ${INTAKE_LIMITS.maxTextItems}개까지 받아요. 나눠서 다시 공유해 주세요.`,
};

/** 미리보기용: 줄마다 날짜 표현과 기준일로 계산한 날짜. 기준일을 바꾸면 다시 부르면 된다. */
export function previewDates(text, referenceDate) {
  if (!normDate(referenceDate)) return [];
  return String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    .map((line) => ({ line, hit: findDateExpr(line, referenceDate) })).filter((x) => x.hit)
    .map(({ line, hit }) => { const t = findTime(line);
      return { line: line.slice(0, 80), expr: hit.expr,
        date: hit.date && t?.dayOffset ? ymd(addDays(parseYmd(hit.date), t.dayOffset)) : hit.date,
        unsure: hit.unsure || hit.date === null || Boolean(t?.unsure) }; });
}

/** 같은 입력(내용+기준일)은 같은 requestId → 서버 중복 호출·차감 방지(LIM-2), 확인함 중복 방지 키로도 쓴다. 원문은 담지 않는다. */
export function intakeRequestId(text, referenceDate) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  const s = `${referenceDate}\u0000${text}`;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
  }
  return `in8-${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

/** 서버 Item[] → 확인함 후보. 아티팩트 cleanItem 길이 규칙(제목 80·장소 120·근거 160·상세 400). */
export function toCandidates(items, { intakeKey, referenceDate, newId }) {
  return (Array.isArray(items) ? items : []).map((raw) => {
    const date = normDate(raw?.date);
    const dateExpr = typeof raw?.dateExpr === "string" && raw.dateExpr ? raw.dateExpr.slice(0, 40) : null;
    return {
      // 보낸 앱을 알 수 없어 기존 출처 목록의 "other"를 쓴다(스냅샷 source 계약을 넓히지 않음).
      id: newId(), kind: "event", source: "other",
      title: String(raw?.title || "").trim().slice(0, 80),
      date, start: normTime(raw?.start), end: normTime(raw?.end),
      location: raw?.location ? String(raw.location).trim().slice(0, 120) : null,
      // TODO(DQ-74·V76): 근거 구절 보관 정책 미정. 기존 확인함 계약(note 160자)을 따른다.
      note: raw?.note ? String(raw.note).trim().slice(0, 160) : null,
      detail: raw?.detail ? String(raw.detail).trim().slice(0, 400) : null,
      unsure: Boolean(raw?.unsure) || (date !== null && date < referenceDate) || (dateExpr !== null && date === null),
      timeUnsure: Boolean(raw?.timeUnsure),
      travelMin: normMin(raw?.travel_min ?? raw?.travelMin),
      bring: Array.isArray(raw?.bring) ? raw.bring.map((x) => String(x).trim()).filter(Boolean).slice(0, 8) : [],
      received: referenceDate, dateExpr, timeDayOffset: raw?.timeDayOffset === 1 ? 1 : 0, intakeKey,
    };
  }).filter((x) => x.title);
}

const dupKey = (p) => `${p.intakeKey}|${p.title}|${p.date ?? ""}|${p.start ?? ""}`;
/** 같은 요청의 같은 후보는 확인함에 한 번만. 반환: { pending, added, skipped } */
export function mergeIntoPending(pending, candidates) {
  const seen = new Set(pending.filter((p) => p.intakeKey).map(dupKey));
  const fresh = [];
  for (const c of candidates) { const k = dupKey(c); if (!seen.has(k)) { seen.add(k); fresh.push(c); } }
  return { pending: [...fresh, ...pending], added: fresh.length, skipped: candidates.length - fresh.length };
}

/** 확인함에서 받은 날(기준일)을 고치면 날짜 표현을 다시 계산한다(IN-1 받은 날 수정). */
export function rebaseCandidate(p, referenceDate) {
  const ref = normDate(referenceDate);
  if (!ref) return p;
  if (!p.dateExpr) return { ...p, received: ref };
  const resolved = resolveDateExpr(p.dateExpr, ref);
  const date = resolved && p.timeDayOffset ? ymd(addDays(parseYmd(resolved), p.timeDayOffset)) : resolved;
  const bareDow = findDateExpr(p.dateExpr, ref)?.unsure === true;
  return { ...p, received: ref, date: date ?? p.date, unsure: date === null || bareDow || date < ref };
}

/**
 * 세션 제어. extract({ text, received, requestId }) → { items } (functionsClient.extractFromText 계약).
 * commit(fn) 은 App의 저장 경로. journal 은 localStorage 같은 { getItem, setItem, removeItem }.
 * onDiscard(inputSessionId) 는 그 수신 ID의 네이티브 임시 보관만 해제.
 */
export function createIntakeController({ extract, commit, journal = null, onDiscard = async () => {}, onChange = () => {}, now = () => Date.now(), newId }) {
  let s = null;
  let seq = 0;
  const writeJournal = () => {
    try {
      if (!journal) return;
      if (!s || TERMINAL.has(s.state)) journal.removeItem(JOURNAL_KEY);
      else journal.setItem(JOURNAL_KEY, JSON.stringify({ inputSessionId: s.inputSessionId, state: s.state, at: now() }));
    } catch { /* 저장 실패해도 원문은 메모리에만 있으므로 정리 대상은 없다 */ }
  };
  const emit = () => { writeJournal(); onChange(view()); };
  const wipe = (target) => { if (target) { target.text = ""; target.inputRevision += 1; } };
  async function cleanup(target) {
    wipe(target);
    try { await onDiscard(target.inputSessionId); target.cleanup = "ok"; }
    catch { target.cleanup = "failed"; }
  }
  const end = async (state, extra = {}) => {
    if (!s) return;
    const target = s;
    Object.assign(target, { state, ...extra });
    await cleanup(target);
    emit();
  };

  function view() {
    if (!s) return null;
    return { ...s, rejectMessage: s.reason ? REJECT_MESSAGE[s.reason] : null,
      dates: s.state === "preview" ? previewDates(s.text, s.referenceDate) : [] };
  }

  async function open(payload) {
    if (payload?.inputSessionId && s?.inputSessionId === payload.inputSessionId) return view();
    if (s && !TERMINAL.has(s.state)) await end("cancelled"); // 이전 원문은 새 세션에 섞이지 않는다
    const receivedAt = Number.isFinite(payload?.receivedAt) ? payload.receivedAt : now();
    const checked = checkPayload(payload);
    s = {
      inputSessionId: payload?.inputSessionId || `s${now().toString(36)}${(++seq).toString(36)}`, source: payload?.origin === "paste" ? "paste" : "share",
      receivedAt, state: checked.ok ? "preview" : "rejected", reason: checked.ok ? null : checked.reason,
      text: checked.ok ? checked.text : "", truncated: Boolean(checked.truncated), count: checked.count ?? 0,
      referenceDate: kstYmd(receivedAt), timezone: TIMEZONE, referenceSource: "receipt", referenceConfirmed: false,
      previewConfirmed: false, inputRevision: 1, requestId: null, error: null, retryUntil: null, result: null, cleanup: null, sent: 0,
    };
    if (!checked.ok) { await cleanup(s); }
    emit();
    return view();
  }

  function editable() { return s && (s.state === "preview" || s.state === "failed"); }
  /** 기준일 변경 = 새 revision. 이전 요청 ID·오류 재시도는 무효, 다시 확인해야 전송한다. */
  function setReference(date) {
    if (!editable() || !normDate(date) || date === s.referenceDate) return view();
    Object.assign(s, { referenceDate: date, referenceSource: "user", referenceConfirmed: false, previewConfirmed: false,
      inputRevision: s.inputRevision + 1, requestId: null, state: "preview", error: null, retryUntil: null });
    emit();
    return view();
  }
  function setText(text) {
    if (!editable() || typeof text !== "string" || text === s.text) return view();
    const chars = [...text];
    Object.assign(s, { text: chars.slice(0, INTAKE_LIMITS.maxTextChars).join(""), truncated: s.truncated || chars.length > INTAKE_LIMITS.maxTextChars,
      inputRevision: s.inputRevision + 1, requestId: null, previewConfirmed: false, referenceConfirmed: false, state: "preview", error: null, retryUntil: null });
    emit();
    return view();
  }

  async function run() {
    const mine = s, revision = s.inputRevision, requestId = s.requestId;
    mine.state = "extracting"; mine.error = null; mine.sent += 1;
    emit();
    let items;
    try {
      ({ items } = await extract({ text: mine.text, received: mine.referenceDate, requestId }));
    } catch (e) {
      if (s !== mine || mine.state !== "extracting" || mine.inputRevision !== revision) return view(); // 취소·교체된 요청의 늦은 실패
      Object.assign(mine, { state: "failed", error: describeError(e), retryUntil: now() + INTAKE_LIMITS.retryWindowMs });
      emit();
      return view();
    }
    // 취소·교체·내용 변경 뒤 도착한 결과는 확인함에 넣지 않는다.
    if (s !== mine || mine.state !== "extracting" || mine.inputRevision !== revision) return view();
    const candidates = toCandidates(items, { intakeKey: requestId, referenceDate: mine.referenceDate, newId });
    let r = { added: 0, skipped: 0 };
    commit((st) => { const m = mergeIntoPending(st.pending, candidates); r = m; return { ...st, pending: m.pending }; });
    await end("done", { result: { added: r.added, skipped: r.skipped, empty: candidates.length === 0 } });
    return view();
  }

  /** 사용자가 미리보기·기준일을 확인하고 누를 때만 전송한다. */
  async function confirm() {
    if (!s || s.state !== "preview" || !s.text.trim() || !normDate(s.referenceDate)) return view();
    Object.assign(s, { previewConfirmed: true, referenceConfirmed: true, requestId: intakeRequestId(s.text, s.referenceDate) });
    return run();
  }
  /** 같은 요청 ID로 재시도. 재시도 기간이 지나면 원문을 지우고 다시 공유하도록 안내한다. */
  async function retry() {
    if (!s || s.state !== "failed") return view();
    if (expireIfStale()) return view();
    return run();
  }
  function expireIfStale() {
    if (s && s.state === "failed" && s.retryUntil != null && now() > s.retryUntil) { void end("expired"); return true; }
    return false;
  }
  async function cancel() { if (s && !TERMINAL.has(s.state)) await end("cancelled"); return view(); }
  /** 닫기: 끝난 세션의 요약을 지운다. */
  function dismiss() { if (s && TERMINAL.has(s.state)) { s = null; emit(); } }

  /** 앱 시작 때: 정상 종료 기록 없이 남은 세션은 재전송하지 않고 정리한다(2.7 화면/앱 종료 행). */
  async function recover() {
    let left = null;
    try { left = journal?.getItem(JOURNAL_KEY) ?? null; } catch { left = null; }
    if (!left) return { interrupted: false };
    // 원문은 메모리에만 있었으므로 프로세스와 함께 사라졌다. 기록만 지운다.
    // 네이티브 쪽은 기록에서 다시 연 공유 인텐트를 받지 않는다(ShareIntakeRules.route). 이번 실행의 새 공유는 건드리지 않는다.
    let cleanup = "ok";
    try { journal.removeItem(JOURNAL_KEY); } catch { cleanup = "failed"; }
    let state = null, inputSessionId = null;
    try { const record = JSON.parse(left); state = record.state ?? null; inputSessionId = record.inputSessionId ?? null; }
    catch { /* 깨진 기록도 정리 대상 */ }
    return { interrupted: true, state, inputSessionId, cleanup, resent: 0 };
  }

  return { open, setReference, setText, confirm, retry, cancel, dismiss, recover, expireIfStale, view,
    /** 시험용: 메모리에 원문이 남아 있는지 */ hasResidue: () => Boolean(s && s.text) };
}
