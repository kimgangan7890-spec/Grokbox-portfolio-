/*
 * 공유 투영·직렬화(PRD_v3 SHARE-4·SHARE-2, 7.7·7.8). 전부 순수 함수다: 공유 미리보기와 실제 올림이 같은 함수를 쓴다(SHARE-4 규칙 10).
 * 내 일정(로컬 store의 events) → { freeBusy 문서, titles 문서 }. 서버에 올라가는 값은 숫자(epoch 분)와 숫자 문자열, 공개를 고른 일정의 제목뿐이다.
 *
 * 시각 해석: 일정의 날짜·시각은 기기 시간대 벽시계 값이다(SHARE-4 규칙 1). epoch 분은 절대값이라 방 시간대(rooms.timezone)는 계산에 쓰지 않는다
 * (방 시간대는 화면 표시용, DQ-30).
 * 종일 일정(start 없음): 기본은 바쁨 아님(DQ-12). 일정에 `share.allDayBusy === true`가 있으면 그날 00:00~다음날 00:00을 바쁨으로 본다.
 * (`allDayBusy` 필드 이름은 PRD가 "종일 바쁨 표시"라고만 해서 정한 가정이다.)
 */
import { addDays, day0, occursOn, pad } from "../time.js";

export const MAX_BLOCKS = 500;          // 7.7·8.2: 500구간 = 8,999자
export const MAX_TITLE_ITEMS = 200;     // 7.8·8.2
export const TITLE_MAX_CHARS = 40;      // 7.8 [제안]
export const MAX_WEEKS = 8;             // 규칙의 정보 범위 상한 90,720분(9주)보다 DST 여유를 두고 8주까지
export const DEFAULT_WEEKS = 4;         // DQ-6 제안
export const COARSEN_GAP_MIN = 15;      // SHARE-4 규칙 7
export const BLOCKS_RE = /^([0-9]{8}-[0-9]{8}(,[0-9]{8}-[0-9]{8})*)?$/; // 8.2와 같은 정규식
export const HASH_RE = /^[0-9a-f]{8,64}$/;
export const FREEBUSY_KEYS = Object.freeze(["uid", "generation", "coverageFrom", "coverageTo", "blocks", "coarsened", "publishedAt", "hash"]);
const MAX_EPOCH_MIN = 99999999;

const toMin = (date) => Math.floor(date.getTime() / 60000);

/** 정보 범위: 오늘 00:00(기기 시간대) ~ 오늘 + N주 00:00. epoch 분. */
export function coverageOf(now = new Date(), weeks = DEFAULT_WEEKS) {
  const w = Math.min(MAX_WEEKS, Math.max(1, Math.floor(Number(weeks)) || DEFAULT_WEEKS));
  const from = day0(now);
  return { coverageFrom: toMin(from), coverageTo: toMin(addDays(from, w * 7)) };
}

const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 일정 하나가 범위 안에서 만드는 회차 [{ s, e, ev }] (epoch 분, 범위로 잘림). 종일은 allDayBusy일 때만. */
function occurrences(ev, coverageFrom, coverageTo, now, weeks) {
  const out = [];
  if (!ev || typeof ev !== "object") return out;
  const w = Math.min(MAX_WEEKS, Math.max(1, Math.floor(Number(weeks)) || DEFAULT_WEEKS));
  const start = day0(now);
  for (let i = 0; i < w * 7; i++) {
    const day = addDays(start, i);
    const key = keyOf(day);
    let hit = false;
    try { hit = occursOn(ev, key); } catch { hit = false; }
    if (!hit) continue;
    let s, e;
    if (ev.start) {
      const [sh, sm] = String(ev.start).split(":").map(Number);
      if (!(sh >= 0 && sh < 24 && sm >= 0 && sm < 60)) continue;
      const a = new Date(day.getFullYear(), day.getMonth(), day.getDate(), sh, sm);
      let b;
      if (ev.end && /^\d{1,2}:\d{2}$/.test(String(ev.end))) {
        const [eh, em] = String(ev.end).split(":").map(Number);
        b = new Date(day.getFullYear(), day.getMonth(), day.getDate(), eh, em);
      }
      if (!b || !(b > a)) b = new Date(a.getTime() + 3600000); // time.js span()과 같게: 끝이 없거나 시작 이하면 60분
      const endOfDay = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
      if (b > endOfDay) b = endOfDay;
      s = toMin(a); e = toMin(b);
    } else if (ev.share && ev.share.allDayBusy === true) {
      s = toMin(day); e = toMin(addDays(day, 1));
    } else continue;
    s = Math.max(s, coverageFrom); e = Math.min(e, coverageTo);
    if (s < e) out.push({ s, e, ev });
  }
  return out;
}

/** 겹치거나 맞닿은 구간을 합친다. 입력 [[s,e]], 출력 오름차순·서로 겹치지 않는 목록. */
export function mergeIntervals(list) {
  const sorted = list.filter(([s, e]) => s < e).map(([s, e]) => [s, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

/** 블록이 상한을 넘으면 가장 짧은 간격부터 합쳐 상한 안으로 줄인다(15분 미만 간격 우선은 "가장 짧은 것부터"에 포함됨). 원래 바쁨은 모두 포함된다. */
export function coarsen(blocks, max = MAX_BLOCKS) {
  if (blocks.length <= max) return { blocks, coarsened: false };
  const gaps = [];
  for (let i = 0; i + 1 < blocks.length; i++) gaps.push({ i, gap: blocks[i + 1][0] - blocks[i][1] });
  gaps.sort((a, b) => a.gap - b.gap || a.i - b.i);
  const mergeAt = new Set(gaps.slice(0, blocks.length - max).map((g) => g.i));
  const out = [];
  for (let i = 0; i < blocks.length; i++) {
    const cur = [blocks[i][0], blocks[i][1]];
    while (mergeAt.has(i)) { i++; cur[1] = blocks[i][1]; }
    out.push(cur);
  }
  return { blocks: out, coarsened: true };
}

const cleanTitle = (t) => Array.from(String(t ?? "").replace(/\s+/g, " ").trim()).slice(0, TITLE_MAX_CHARS).join("");

/** 이 일정의 제목을 이 방에 공개할지(SHARE-2). 일정별 덮어쓰기가 있으면 그것, 없으면 멤버의 공개 범위(방 기본값에서 시작)를 따른다. */
export function titleShared(ev, roomId, visibility) {
  const v = ev?.share?.titleByRoom?.[roomId];
  if (v === true) return true;
  if (v === false) return false;
  return visibility === "title";
}

/**
 * 투영. 입력: { events, roomId, visibility("busy"|"title"), now, weeks }
 * 출력: { coverageFrom, coverageTo, blocks: [[s,e]], coarsened, titleItems: [{s,e,title}] }
 * titleItems 구간은 항상 blocks 안에 든다(7.8). blocks가 합쳐져도 원래 구간은 그 안이므로 성립한다.
 */
export function projectShare({ events = [], roomId, visibility = "busy", now = new Date(), weeks = DEFAULT_WEEKS } = {}) {
  const { coverageFrom, coverageTo } = coverageOf(now, weeks);
  const raw = [];
  const items = [];
  for (const ev of Array.isArray(events) ? events : []) {
    const occ = occurrences(ev, coverageFrom, coverageTo, now, weeks);
    const shared = occ.length > 0 && titleShared(ev, roomId, visibility);
    const title = shared ? cleanTitle(ev.title) : "";
    for (const o of occ) {
      raw.push([o.s, o.e]);
      if (title) items.push({ s: o.s, e: o.e, title });
    }
  }
  const { blocks, coarsened } = coarsen(mergeIntervals(raw));
  items.sort((a, b) => a.s - b.s || a.e - b.e);
  return { coverageFrom, coverageTo, blocks, coarsened, titleItems: items.slice(0, MAX_TITLE_ITEMS) };
}

const num8 = (n) => {
  if (!Number.isInteger(n) || n < 0 || n > MAX_EPOCH_MIN) throw new RangeError("epoch minute out of 8-digit range");
  return String(n).padStart(8, "0");
};

/** [[s,e]] → "ssssssss-eeeeeeee,..." */
export function serializeBlocks(blocks) {
  return blocks.map(([s, e]) => `${num8(s)}-${num8(e)}`).join(",");
}

/** 블록 문자열의 FNV-1a 32비트 해시(16진 8자). 블록 내용만의 값이라 원본 일정 추정에 못 쓴다(7.7). */
export function hashBlocks(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** freeBusy 문서(7.7). publishedAt은 호출하는 쪽이 서버 시각 값(serverTimestamp())을 넣는다. 키는 8개 허용 목록 안에서만 만든다. */
export function toFreeBusyDoc(projection, { uid, generation, publishedAt }) {
  const blocks = serializeBlocks(projection.blocks);
  const doc = {
    uid,
    generation,
    coverageFrom: projection.coverageFrom,
    coverageTo: projection.coverageTo,
    blocks,
    coarsened: projection.coarsened === true,
    publishedAt,
    hash: hashBlocks(blocks),
  };
  return doc;
}

/** titles 문서(7.8). 공개 항목이 없으면 null(= 문서를 지운다). */
export function toTitlesDoc(projection, { uid, generation, publishedAt }) {
  if (!projection.titleItems.length) return null;
  return {
    uid,
    generation,
    items: projection.titleItems.map(({ s, e, title }) => ({ s, e, title })),
    publishedAt,
  };
}

/* ---------- 읽는 쪽 ---------- */

/**
 * blocks 문자열 해석(SHARE-4 규칙 10). 형식이 어긋나거나 s>=e, 범위 밖, 순서가 틀린(겹침 포함) 구간이 있으면 { ok:false } — 호출자는 그 멤버를 "정보 오류"로 보고 계산에서 뺀다.
 * range = { coverageFrom, coverageTo }를 주면 범위 밖 검사를 한다.
 */
export function parseBlocks(str, range) {
  if (typeof str !== "string" || str.length > MAX_BLOCKS * 18 || !BLOCKS_RE.test(str)) return { ok: false, blocks: [] };
  if (str === "") return { ok: true, blocks: [] };
  const blocks = [];
  let prevEnd = -Infinity;
  for (const part of str.split(",")) {
    const [a, b] = part.split("-");
    const s = Number(a), e = Number(b);
    if (!(s < e) || s < prevEnd) return { ok: false, blocks: [] };
    if (range && (s < range.coverageFrom || e > range.coverageTo)) return { ok: false, blocks: [] };
    blocks.push([s, e]);
    prevEnd = e;
  }
  return { ok: true, blocks };
}

const isInt = (n) => Number.isInteger(n) && n >= 0 && n <= MAX_EPOCH_MIN;

/** titles.items 해석: 40자 초과·모양이 다른 항목은 버린다. blocks(구간 목록)를 주면 그 안에 들지 않는 항목도 버린다(7.8). */
export function parseTitleItems(items, blocks) {
  if (!Array.isArray(items)) return [];
  const out = [];
  for (const it of items.slice(0, MAX_TITLE_ITEMS)) {
    if (!it || typeof it !== "object" || Array.isArray(it)) continue;
    const keys = Object.keys(it);
    if (keys.length !== 3 || !["s", "e", "title"].every((k) => keys.includes(k))) continue;
    if (!isInt(it.s) || !isInt(it.e) || !(it.s < it.e)) continue;
    if (typeof it.title !== "string" || it.title.length === 0 || Array.from(it.title).length > TITLE_MAX_CHARS) continue;
    if (blocks && !blocks.some(([bs, be]) => bs <= it.s && it.e <= be)) continue;
    out.push({ s: it.s, e: it.e, title: it.title });
  }
  return out;
}
