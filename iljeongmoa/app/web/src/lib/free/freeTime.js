/*
 * 공통 빈 시간 계산(PRD_v3 FREE-1~3, 4.9). 전부 순수 함수이고 서버·store·Firestore를 모른다. 화면(3/4)은 이 결과를 그대로 쓴다.
 *
 * 시간 가정은 share/projection.js와 같다: 모든 시각은 epoch 분(절대값), 일·시간대 경계는 기기 시간대 벽시계(Date 로컬 생성자)로 만든다.
 * 그래서 DST가 있는 시간대에서도 "그날 08:00~23:00"이 벽시계 기준으로 유지된다. 방 시간대(rooms.timezone)는 계산에 쓰지 않는다.
 *
 * 알고리즘(FREE-1 규칙 3): 조회 기간 × 요일 필터 × 일별 조회 시간대 구간에서
 *   (대상 멤버의 바쁨 합집합) + (대상 멤버 중 누구라도 정보 범위 밖인 구간)을 뺀다. 남은 구간 중 최소 길이 이상만 slots.
 * 정보 범위 밖은 "모름"이지 "바쁨"이 아니다: slots에는 절대 들어가지 않고 unknownRanges(빗금용)에 따로 나온다.
 *
 * 멤버 입력(members[i]): { uid, displayName?, sharing: { state: "on"|... } 또는 문자열, freeBusy: 7.7 문서 | null }.
 * 읽을 수 없는 멤버(문서 없음·blocks 형식 오류·범위 이상)는 계산에서 빼고 status로 알린다(SHARE-4 규칙 10). 앱은 죽지 않는다.
 */
import { parseBlocks, mergeIntervals, coverageOf, MAX_WEEKS } from "../share/projection.js";
import { addDays, day0, pad } from "../time.js";

export const DEFAULT_STALE_DAYS = 7;                                  // DQ-14 제안
export const DEFAULT_MIN_LENGTH = 60;
export const MIN_LENGTH_UNIT = 15;
export const MIN_LENGTH_RANGE = Object.freeze([15, 480]);             // FREE-3: 15분 단위, 15~480분
export const DEFAULT_DAY_WINDOW = Object.freeze({ startMin: 480, endMin: 1380 }); // 08:00~23:00 (DQ-32)
export const CELL_MINUTES = 30;
export const QUICK_WINDOWS = Object.freeze({                          // FREE-3 빠른 선택
  morning: { startMin: 420, endMin: 600 },
  day: { startMin: 600, endMin: 1080 },
  evening: { startMin: 1080, endMin: 1380 },
});
export const MEMBER_STATUS = Object.freeze({
  INCLUDED: "included",          // 계산에 들어감
  NOT_SHARING: "notSharing",     // sharing.state가 on이 아님: 대상이 될 수 없다
  EXCLUDED: "excluded",          // 사용자가 대상에서 뺌
  STALE_EXCLUDED: "staleExcluded", // 오래된 정보라서 끔(excludeStale)
  UNREADABLE: "unreadable",      // blocks·범위가 잘못됨
  NO_DATA: "noData",             // 공유 중인데 freeBusy 문서가 아직 없음
});

const MS_DAY = 86400000;
const MAX_DAYS = MAX_WEEKS * 7 + 7;   // 조회 기간 상한(루프 방어)
const FAR = 1e9;                      // epoch 분 상한보다 큰 값(99,999,999 < FAR)
const toMin = (date) => Math.floor(date.getTime() / 60000);
const isMin = (n) => Number.isInteger(n) && n >= 0 && n <= 99999999;
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/* ---------- 입력 정리 ---------- */

/** 필터 정리(FREE-3). 잘못된 값은 기본값으로 되돌린다. */
export function normalizeFilters(f = {}) {
  const raw = Number(f?.minLength);
  let minLength = Math.round(raw / MIN_LENGTH_UNIT) * MIN_LENGTH_UNIT; // 15분 단위로 맞춘다(FREE-3)
  if (!Number.isFinite(minLength)) minLength = DEFAULT_MIN_LENGTH;
  minLength = Math.min(MIN_LENGTH_RANGE[1], Math.max(MIN_LENGTH_RANGE[0], minLength));
  const w = f?.dayWindow;
  const okW = w && Number.isInteger(w.startMin) && Number.isInteger(w.endMin) && w.startMin >= 0 && w.endMin <= 1440
    && w.startMin < w.endMin && w.startMin % 30 === 0 && w.endMin % 30 === 0; // 30분 단위, 자정 넘김 없음
  const dayWindow = okW ? { startMin: w.startMin, endMin: w.endMin } : { ...DEFAULT_DAY_WINDOW };
  const days = f?.days === "weekdays" || f?.days === "weekend" ? f.days : "all";
  return { minLength, dayWindow, days };
}

/**
 * 조회 기간(FREE-3): kind "thisWeek"(오늘~일요일) | "nextWeek"(다음 월~일) | "custom"({ fromDate, toDate } "YYYY-MM-DD", 끝날 포함).
 * 공유 기간 상한(MAX_WEEKS주)으로 자른다. 출력 { from, to, clamped } (epoch 분, [from,to)).
 */
export function periodRange({ kind = "thisWeek", now = new Date(), fromDate, toDate } = {}) {
  const today = day0(now);
  const untilMonday = (8 - today.getDay()) % 7 || 7;
  let a, b;
  if (kind === "nextWeek") { a = addDays(today, untilMonday); b = addDays(a, 7); }
  else if (kind === "custom") {
    const p = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, m - 1, d); };
    a = p(fromDate); b = addDays(p(toDate), 1);
    if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || !(a < b)) { a = today; b = addDays(today, untilMonday); }
  } else { a = today; b = addDays(today, untilMonday); }
  const cap = coverageOf(now, MAX_WEEKS).coverageTo;
  let from = toMin(a), to = toMin(b), clamped = false;
  if (to > cap) { to = cap; clamped = true; }
  if (from >= to) { from = Math.min(from, cap); to = from; clamped = true; }
  return { from, to, clamped };
}

/** publishedAt → epoch 밀리초. Timestamp(toMillis/seconds)·Date·숫자 허용. 아직 서버 시각이 안 찬 값은 null. */
export function toMillis(v) {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v instanceof Date) { const t = v.getTime(); return Number.isFinite(t) ? t : null; }
  if (typeof v === "object") {
    if (typeof v.toMillis === "function") { try { const t = v.toMillis(); return Number.isFinite(t) ? t : null; } catch { return null; } }
    if (typeof v.seconds === "number") return v.seconds * 1000 + Math.floor((Number(v.nanoseconds) || 0) / 1e6);
  }
  return null;
}

const sharingState = (m) => (typeof m?.sharing === "string" ? m.sharing : m?.sharing?.state);

/** freeBusy 문서 하나 해석. 실패는 { ok:false, reason } — 예외를 던지지 않는다. */
export function readFreeBusyDoc(doc) {
  try {
    if (!doc || typeof doc !== "object") return { ok: false, reason: MEMBER_STATUS.NO_DATA };
    const { coverageFrom: cf, coverageTo: ct } = doc;
    if (!isMin(cf) || !isMin(ct) || !(cf < ct)) return { ok: false, reason: MEMBER_STATUS.UNREADABLE };
    const p = parseBlocks(doc.blocks, { coverageFrom: cf, coverageTo: ct });
    if (!p.ok) return { ok: false, reason: MEMBER_STATUS.UNREADABLE };
    return { ok: true, blocks: p.blocks, cf, ct };
  } catch {
    return { ok: false, reason: MEMBER_STATUS.UNREADABLE };
  }
}

/** 나의 로컬 최신 계산({ blocks:[[s,e]], coverageFrom, coverageTo } = projectShare 결과) 정리. 잘못되면 null. */
function readLocal(me) {
  if (!me || typeof me !== "object" || !Array.isArray(me.blocks)) return null;
  const { coverageFrom: cf, coverageTo: ct } = me;
  if (!isMin(cf) || !isMin(ct) || !(cf < ct)) return null;
  const raw = [];
  for (const b of me.blocks) {
    if (!Array.isArray(b) || !Number.isFinite(b[0]) || !Number.isFinite(b[1])) return null;
    raw.push([Math.max(b[0], cf), Math.min(b[1], ct)]);
  }
  return { ok: true, blocks: mergeIntervals(raw), cf, ct };
}

/* ---------- 후보 구간(기간 × 요일 × 시간대) ---------- */

function buildWindows(from, to, { dayWindow, days }, notBefore) {
  const out = [];
  const first = day0(new Date(from * 60000));
  for (let i = 0; i < MAX_DAYS; i++) {
    const day = addDays(first, i);
    if (toMin(day) >= to) break;
    const dow = day.getDay();
    if (days === "weekdays" && (dow === 0 || dow === 6)) continue;
    if (days === "weekend" && dow !== 0 && dow !== 6) continue;
    const y = day.getFullYear(), m = day.getMonth(), d = day.getDate();
    const s = Math.max(toMin(new Date(y, m, d, 0, dayWindow.startMin)), from, notBefore);
    const e = Math.min(toMin(new Date(y, m, d, 0, dayWindow.endMin)), to);
    if (s < e) out.push({ s, e, dayKey: keyOf(day), dow });
  }
  return out;
}

/* ---------- 본 계산 ---------- */

/**
 * 입력: {
 *   members, me?: { uid, blocks, coverageFrom, coverageTo }(로컬 최신 계산, 있으면 내 서버 문서 대신 쓴다 — FREE-1 규칙 5),
 *   range: { from, to }(epoch 분, [from,to)), filters?: { minLength, dayWindow:{startMin,endMin}, days:"all"|"weekdays"|"weekend" },
 *   targetUids?: 계산 대상으로 고른 uid 배열(없으면 공유 중인 전원), excludeStale?: 오래된 정보 멤버 끄기,
 *   staleDays?: 7, nowMs?: Date.now(), now?: Date(주면 지금 이전 시간은 후보에서 뺀다), withCells?: 30분 칸 목록도 만든다(기본 false)
 * }
 * 출력: { ok, reason, range, filters, slots, unknownRanges, cells, members, summary }
 *   slots[]: { start, end, minutes, dayKey, dow, targetCount, availableCount, unknownCount(항상 0), availableUids, staleUids } — 시작 시각 오름차순
 *   unknownRanges[]: { start, end, dayKey, unknownUids, unknownCount } — 후보 구간 안에서 정보 범위 밖인 멤버가 있는 구간(빗금)
 *   cells[]: { start, end, dayKey, busyCount, unknownCount, freeCount, busyUids, unknownUids, allFree, inSlot } — withCells일 때만
 *   members[]: { uid, name, status, stale, ageDays, coverageFrom, coverageTo, isMe }
 *   summary: { memberCount, targetCount, sharingCount, othersTargetCount, notSharing[{uid,name}], excluded[], unreadable[], stale[], hasUnknown, allConfirmed }
 */
export function computeFreeTime({
  members = [], me = null, range, filters, targetUids = null, excludeStale = false,
  staleDays = DEFAULT_STALE_DAYS, nowMs = Date.now(), now = null, withCells = false,
} = {}) {
  const f = normalizeFilters(filters);
  const list = Array.isArray(members) ? members.filter((m) => m && typeof m === "object" && typeof m.uid === "string") : [];
  const from = range?.from, to = range?.to;
  const validRange = isMin(from) && isMin(to) && from < to;
  const picked = Array.isArray(targetUids) ? new Set(targetUids) : null;
  const local = me ? readLocal(me) : null;

  const infos = [];
  const targets = [];
  for (const m of list) {
    const name = String(m.displayName ?? m.name ?? "");
    const info = { uid: m.uid, name, status: MEMBER_STATUS.INCLUDED, stale: false, ageDays: null, coverageFrom: null, coverageTo: null, isMe: !!me && me.uid === m.uid };
    infos.push(info);
    if (sharingState(m) !== "on") { info.status = MEMBER_STATUS.NOT_SHARING; continue; }
    let data;
    if (info.isMe && local) data = local;
    else {
      data = readFreeBusyDoc(m.freeBusy);
      if (!data.ok) { info.status = data.reason; continue; }
      const pub = toMillis(m.freeBusy.publishedAt);
      if (pub != null) {
        const age = Math.max(0, nowMs - pub);
        info.ageDays = Math.floor(age / MS_DAY);
        info.stale = age > staleDays * MS_DAY;
      }
    }
    info.coverageFrom = data.cf; info.coverageTo = data.ct;
    if (picked && !picked.has(m.uid)) { info.status = MEMBER_STATUS.EXCLUDED; continue; }
    if (excludeStale && info.stale) { info.status = MEMBER_STATUS.STALE_EXCLUDED; continue; }
    targets.push({ uid: m.uid, blocks: data.blocks, cf: data.cf, ct: data.ct, stale: info.stale });
  }

  const empty = (reason) => ({
    ok: reason == null, reason, range: validRange ? { from, to } : null, filters: f, slots: [], unknownRanges: [], cells: [], members: infos,
    summary: summarize(infos, list.length, targets.length, false, me?.uid),
  });
  if (!validRange) return empty("invalidRange");
  if (!targets.length) return empty("noTargets");

  const windows = buildWindows(from, to, f, now instanceof Date ? toMin(now) : 0);

  // 막힌 구간 = 대상 전원의 바쁨 + 정보 범위 밖(모름). 합집합을 한 번에 정렬·병합한다.
  const blockedRaw = [];
  for (const t of targets) {
    for (const b of t.blocks) blockedRaw.push(b);
    if (t.cf > 0) blockedRaw.push([0, t.cf]);
    blockedRaw.push([t.ct, FAR]);
  }
  const blocked = mergeIntervals(blockedRaw);

  const slots = [];
  const availableUids = targets.map((t) => t.uid);
  const staleUids = targets.filter((t) => t.stale).map((t) => t.uid);
  let bi = 0;
  for (const w of windows) {
    while (bi < blocked.length && blocked[bi][1] <= w.s) bi++;
    let j = bi, cur = w.s;
    while (cur < w.e) {
      while (j < blocked.length && blocked[j][1] <= cur) j++;
      const nextStart = j < blocked.length ? blocked[j][0] : Infinity;
      if (nextStart > cur) {
        const end = Math.min(nextStart, w.e);
        if (end - cur >= f.minLength) {
          slots.push({ start: cur, end, minutes: end - cur, dayKey: w.dayKey, dow: w.dow, targetCount: targets.length, availableCount: targets.length, unknownCount: 0, availableUids, staleUids });
        }
        cur = end;
      } else cur = blocked[j][1];
    }
  }

  // 빗금용: 후보 구간 안에서 정보 범위 밖인 멤버가 있는 구간
  const partial = targets.filter((t) => t.cf > from || t.ct < to);
  const unknownRanges = [];
  for (const w of windows) {
    const items = [];
    for (const t of partial) {
      for (const o of [[0, t.cf], [t.ct, FAR]]) {
        const s = Math.max(o[0], w.s), e = Math.min(o[1], w.e);
        if (s < e) items.push({ s, e, uid: t.uid });
      }
    }
    if (!items.length) continue;
    const pts = [...new Set(items.flatMap((i) => [i.s, i.e]))].sort((a, b) => a - b);
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k], b = pts[k + 1];
      const uids = items.filter((i) => i.s <= a && i.e >= b).map((i) => i.uid).sort();
      if (!uids.length) continue;
      const prev = unknownRanges[unknownRanges.length - 1];
      if (prev && prev.dayKey === w.dayKey && prev.end === a && prev.unknownUids.join() === uids.join()) prev.end = b;
      else unknownRanges.push({ start: a, end: b, dayKey: w.dayKey, unknownUids: uids, unknownCount: uids.length });
    }
  }

  const cells = withCells ? buildCells(windows, targets, slots) : [];
  const hasUnknown = unknownRanges.length > 0;
  return {
    ok: true, reason: null, range: { from, to }, filters: f, slots, unknownRanges, cells, members: infos,
    summary: summarize(infos, list.length, targets.length, hasUnknown, me?.uid),
  };
}

/** 30분 칸(FREE-1 규칙 4): 칸마다 멤버별 상태(모름 > 바쁨 > 비어 있음). 칸은 후보 구간 시작부터 CELL_MINUTES씩. */
function buildCells(windows, targets, slots) {
  const out = [];
  let si = 0;
  for (const w of windows) {
    for (let s = w.s; s < w.e; s += CELL_MINUTES) {
      const e = Math.min(s + CELL_MINUTES, w.e);
      const busyUids = [], unknownUids = [];
      for (const t of targets) {
        if (s < t.cf || e > t.ct) { unknownUids.push(t.uid); continue; }
        // 이분 탐색: e(끝)가 s보다 큰 첫 블록
        let lo = 0, hi = t.blocks.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (t.blocks[mid][1] > s) hi = mid; else lo = mid + 1; }
        if (lo < t.blocks.length && t.blocks[lo][0] < e) busyUids.push(t.uid);
      }
      while (si < slots.length && slots[si].end <= s) si++;
      const inSlot = si < slots.length && slots[si].start <= s && e <= slots[si].end;
      const freeCount = targets.length - busyUids.length - unknownUids.length;
      out.push({ start: s, end: e, dayKey: w.dayKey, busyCount: busyUids.length, unknownCount: unknownUids.length, freeCount, busyUids, unknownUids, allFree: freeCount === targets.length, inSlot });
    }
  }
  return out;
}

function summarize(infos, memberCount, targetCount, hasUnknown, meUid) {
  const pick = (status) => infos.filter((i) => i.status === status).map((i) => ({ uid: i.uid, name: i.name }));
  const included = infos.filter((i) => i.status === MEMBER_STATUS.INCLUDED);
  const excluded = [...pick(MEMBER_STATUS.EXCLUDED), ...pick(MEMBER_STATUS.STALE_EXCLUDED)];
  return {
    memberCount,
    targetCount,
    sharingCount: infos.filter((i) => i.status !== MEMBER_STATUS.NOT_SHARING).length,
    othersTargetCount: included.filter((i) => i.uid !== meUid).length,
    notSharing: pick(MEMBER_STATUS.NOT_SHARING),
    excluded,
    unreadable: [...pick(MEMBER_STATUS.UNREADABLE), ...pick(MEMBER_STATUS.NO_DATA)],
    stale: included.filter((i) => i.stale).map((i) => ({ uid: i.uid, name: i.name, ageDays: i.ageDays })),
    hasUnknown,
    // FREE-2 규칙 5: 대상 = 전체 멤버이고 모두 범위 안 정보일 때만 "전원"
    allConfirmed: targetCount > 0 && targetCount === memberCount && !hasUnknown,
  };
}

/* ---------- 문구(FREE-2) ---------- */

/** "n일 전 정보". 0일이면 "오늘 정보". 시각을 모르면(아직 서버 시각 없음) 빈 문자열. */
export function staleLabel(ageDays) {
  if (!Number.isInteger(ageDays) || ageDays < 0) return "";
  return ageDays === 0 ? "오늘 정보" : `${ageDays}일 전 정보`;
}

/**
 * 기준 문구(FREE-2 규칙 4·5, 4.9 3단계). 계산 대상 수와 전체 멤버 수를 함께 쓴다. "전원"은 allConfirmed일 때만 들어간다.
 * 강조를 옅게 하는 "전원 확인 아님" 표시는 summary.allConfirmed === false로 화면이 따로 붙인다(문구 본문에는 넣지 않는다).
 */
export function basisText(summary) {
  const s = summary || {};
  const n = s.targetCount ?? 0;
  if (s.allConfirmed) return `전원 ${n}명 기준`;
  const parts = [`공유 중인 ${n}명 기준`];
  const names = (a) => a.map((x) => x.name).filter(Boolean).join(", ");
  if (s.notSharing?.length) parts.push(`${s.notSharing.length}명 미공유${names(s.notSharing) ? `(${names(s.notSharing)})` : ""}`);
  if (s.excluded?.length) parts.push(`${s.excluded.length}명 제외`);
  if (s.unreadable?.length) parts.push(`${s.unreadable.length}명 정보 오류`);
  if (s.hasUnknown) parts.push("일부 기간 정보 없음");
  return parts.join(" · ");
}
