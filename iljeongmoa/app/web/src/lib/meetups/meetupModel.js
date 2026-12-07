/*
 * 약속·도착 메모 순수 모델(PRD_v3 4.10·4.11·4.14, 6.5 MEETUP, 6.7 NOTE, 7.9). 서버·store를 모른다.
 *  - 만드는 쪽: 규칙(firebase/firestore.rules meetups·notes)과 같은 기준으로 검사하고 문서를 만든다.
 *    Timestamp는 호출한 쪽이 주는 ts(ms)로만 만들고(backend.timestamp), 서버 시각은 serverTime 값으로 받는다.
 *    expiresAt은 규칙이 endAt + 90일(메모는 endAt + 12시간)과 밀리초까지 같을 때만 받으므로 같은 ms 값에서 만든다.
 *  - 받는 쪽: 모양이 다른 문서는 버리고, 이름은 문서에서 복사하지 않고 members로만 그린다(M3).
 * 시각 단위: 약속 입력(startMin·endMin)·경고 범위는 free/의 epoch 분, 문서·파싱 결과(startAt·endAt)는 ms.
 */
import { toMillis } from "../free/freeTime.js";
import { zonedParts, deviceTimeZone } from "../dayTime.js";
import { hhmm, uid as newUid } from "../time.js";

export const MEETUP_RETENTION_DAYS = 90;      // 규칙 retention()과 같은 값(DQ-10)
export const NOTE_RETENTION_HOURS = 12;       // 약속 끝 + 12시간(7.9)
export const TITLE_MAX = 40;
export const PLACE_MAX = 40;
export const DESC_MAX = 100;
export const NOTE_MAX = 60;
export const MAX_DURATION_MIN = 24 * 60;
export const MEETUP_KEYS = Object.freeze(["title", "startAt", "endAt", "placeName", "description", "status", "version", "basis",
  "targetUids", "createdBy", "createdAt", "updatedAt", "updatedBy", "cancelledAt", "expiresAt"]);
export const NOTE_KEYS = Object.freeze(["uid", "text", "etaText", "updatedAt", "expiresAt"]);
export const MEETUP_CONFLICT_MESSAGE = "다른 사람이 먼저 바꿨어요";

const MIN = 60000;
const HOUR = 3600000;
const DAY = 86400000;
const ETA_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const len = (s) => Array.from(s).length;
const bad = (field, problem) => ({ ok: false, field, problem });

/** 같은 요청은 같은 ID가 되게 한다(requestId 기반, 규칙 4·11.6). 경로 한 칸으로 안전한 문자만 쓴다. */
export function meetupIdFor(uid, requestId) {
  const clean = (v) => String(v ?? "").replace(/[^A-Za-z0-9_-]/g, "");
  return `m_${clean(uid)}_${clean(requestId)}`.slice(0, 64);
}
export const newRequestId = () => newUid();

/** 시트 입력(4.10)을 검사한다. input: {title, placeName, description, startMin, endMin}. 통과하면 정리한 값을 돌려준다. */
export function checkMeetupInput(input) {
  const title = String(input?.title ?? "").trim();
  if (len(title) < 1) return bad("title", "약속 이름을 입력해 주세요");
  if (len(title) > TITLE_MAX) return bad("title", `약속 이름은 ${TITLE_MAX}자까지예요`);
  const placeName = String(input?.placeName ?? "").trim();
  if (len(placeName) > PLACE_MAX) return bad("placeName", `장소 이름은 ${PLACE_MAX}자까지예요`);
  const description = String(input?.description ?? "").trim();
  if (len(description) > DESC_MAX) return bad("description", `설명은 ${DESC_MAX}자까지예요`);
  const { startMin, endMin } = input ?? {};
  if (!Number.isInteger(startMin) || !Number.isInteger(endMin)) return bad("time", "시간을 골라 주세요");
  if (!(endMin > startMin)) return bad("time", "끝나는 시간은 시작보다 늦어야 해요");
  if (endMin - startMin > MAX_DURATION_MIN) return bad("time", "약속은 24시간을 넘을 수 없어요");
  return { ok: true, value: { title, placeName, description, startMin, endMin } };
}

/** 약속 만들기 문서(규칙 create의 15개 허용 키만). 좌표·주소·createdByName은 만들지 않는다. 빈 placeName·description은 키를 넣지 않는다. */
export function buildMeetupCreate({ input, basis, targetUids = [], uid, ts, serverTime }) {
  const r = checkMeetupInput(input);
  if (!r.ok) return r;
  if (typeof uid !== "string" || !uid) return bad("uid", "로그인이 필요해요");
  if (typeof ts !== "function") throw new TypeError("ts(ms)가 필요하다");
  const v = r.value;
  const startMs = v.startMin * MIN, endMs = v.endMin * MIN;
  const doc = {
    title: v.title, startAt: ts(startMs), endAt: ts(endMs),
    status: "confirmed", version: 1,
    basis: { sharedCount: basis?.sharedCount ?? 0, memberCount: basis?.memberCount ?? 0 },
    targetUids: [...new Set(targetUids)].filter((u) => typeof u === "string"),
    createdBy: uid, createdAt: serverTime, updatedAt: serverTime, updatedBy: uid,
    cancelledAt: null, expiresAt: ts(endMs + MEETUP_RETENTION_DAYS * DAY),
  };
  if (v.placeName) doc.placeName = v.placeName;
  if (v.description) doc.description = v.description;
  return { ok: true, doc };
}

/**
 * 약속 변경 문서. prev는 parseMeetup 결과, patch는 {title, placeName, description, startMin, endMin}의 일부.
 * 규칙 update는 changedOnly 목록 밖의 키를 바꾸지 못하므로 바뀔 수 있는 키만 보낸다(updateDoc).
 * 시간이 바뀌면 expiresAt을 다시 계산한다.
 */
export function buildMeetupEdit(prev, patch, uid, { ts, serverTime }) {
  const p = patch ?? {};
  const r = checkMeetupInput({
    title: p.title ?? prev.title, placeName: p.placeName ?? prev.placeName ?? "", description: p.description ?? prev.description ?? "",
    startMin: p.startMin ?? Math.round(prev.startAt / MIN), endMin: p.endMin ?? Math.round(prev.endAt / MIN),
  });
  if (!r.ok) return r;
  const v = r.value;
  const doc = { title: v.title, placeName: v.placeName, description: v.description, version: prev.version + 1, updatedAt: serverTime, updatedBy: uid };
  const startMs = v.startMin * MIN, endMs = v.endMin * MIN;
  if (startMs !== prev.startAt || endMs !== prev.endAt) {
    doc.startAt = ts(startMs); doc.endAt = ts(endMs); doc.expiresAt = ts(endMs + MEETUP_RETENTION_DAYS * DAY);
  }
  return { ok: true, doc };
}

/** 취소 문서: status cancelled, cancelledAt = 서버 시각(규칙), version + 1. 취소는 되돌릴 수 없다(T-37). */
export function buildMeetupCancel(prev, uid, { serverTime }) {
  return { status: "cancelled", cancelledAt: serverTime, version: prev.version + 1, updatedAt: serverTime, updatedBy: uid };
}

/** 도착 메모 문서(키 5개, 위치·이름 없음). meetup은 parseMeetup 결과(endAt ms). */
export function buildNote({ text, etaText, uid, meetup, ts, serverTime }) {
  const t = String(text ?? "").trim();
  if (len(t) < 1) return bad("text", "메모를 입력해 주세요");
  if (len(t) > NOTE_MAX) return bad("text", `메모는 ${NOTE_MAX}자까지예요`);
  const eta = etaText == null || etaText === "" ? null : String(etaText);
  if (eta != null && !ETA_RE.test(eta)) return bad("etaText", "도착 시각은 18:10처럼 입력해 주세요");
  if (!meetup || meetup.status !== "confirmed") return bad("meetup", "취소된 약속에는 메모를 쓸 수 없어요");
  const doc = { uid, text: t, updatedAt: serverTime, expiresAt: ts(meetup.endAt + NOTE_RETENTION_HOURS * HOUR) };
  if (eta != null) doc.etaText = eta;
  return { ok: true, doc };
}

/* ---------- 받는 쪽 ---------- */

/** 서버 문서 → 화면·계산용 값. 모양이 다르면 null(버린다). 시각은 ms. */
export function parseMeetup(doc, meetupId) {
  if (!doc || typeof doc !== "object" || typeof meetupId !== "string") return null;
  const startAt = toMillis(doc.startAt), endAt = toMillis(doc.endAt);
  if (typeof doc.title !== "string" || !doc.title || startAt == null || endAt == null || !(endAt > startAt)) return null;
  if (doc.status !== "confirmed" && doc.status !== "cancelled") return null;
  if (!Number.isInteger(doc.version) || doc.version < 1 || typeof doc.createdBy !== "string") return null;
  return {
    meetupId, title: doc.title, startAt, endAt,
    placeName: typeof doc.placeName === "string" ? doc.placeName : "",
    description: typeof doc.description === "string" ? doc.description : "",
    status: doc.status, version: doc.version,
    basis: doc.basis && typeof doc.basis === "object" ? { sharedCount: doc.basis.sharedCount ?? 0, memberCount: doc.basis.memberCount ?? 0 } : { sharedCount: 0, memberCount: 0 },
    targetUids: Array.isArray(doc.targetUids) ? doc.targetUids.filter((u) => typeof u === "string") : [],
    createdBy: doc.createdBy, updatedBy: typeof doc.updatedBy === "string" ? doc.updatedBy : doc.createdBy,
    createdAt: toMillis(doc.createdAt), updatedAt: toMillis(doc.updatedAt),
    cancelledAt: toMillis(doc.cancelledAt), expiresAt: toMillis(doc.expiresAt),
  };
}
/** 어댑터가 주는 [{meetupId, ...문서}] 또는 [{id, data}] 목록을 해석한다. 모양이 다른 문서는 버린다. */
export const parseMeetups = (rows) => (Array.isArray(rows) ? rows : [])
  .map((r) => (r?.data ? parseMeetup(r.data, r.id) : parseMeetup(r, r?.meetupId))).filter(Boolean);

/** 멤버 목록에 없는 uid는 무시한다(MEETUP-1 규칙 2: 나간 멤버·계정 삭제). */
export function visibleTargetUids(m, members) {
  const set = new Set((members ?? []).map((x) => x.uid));
  return (m?.targetUids ?? []).filter((u) => set.has(u));
}

/** expiresAt이 지난 메모는 숨긴다(NOTE-2). 멤버당 1개(문서 ID가 uid), 최신순. */
export function visibleNotes(notes, nowMs) {
  return (Array.isArray(notes) ? notes : [])
    .map((n) => ({ uid: n.uid, text: typeof n.text === "string" ? n.text : "", etaText: typeof n.etaText === "string" ? n.etaText : null, updatedAt: toMillis(n.updatedAt), expiresAt: toMillis(n.expiresAt) }))
    .filter((n) => n.uid && n.text && (n.expiresAt == null || n.expiresAt > nowMs))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

/** 작성자 표시(5.14). 이름은 members로만 그린다. */
export function authorLabel(uid, members) {
  if (uid === "deleted") return "탈퇴한 멤버";
  const m = (members ?? []).find((x) => x.uid === uid);
  return m ? String(m.displayName ?? "") || "이름 없음" : "나간 멤버";
}

/** 변경·취소 권한(DQ-16): 작성자 또는 방장, 활성 방, 확정 상태. room: {status, ownerUid}. */
export function canEditMeetup(m, me, room) {
  if (!m || !me || !room) return false;
  if (room.status !== "active" || m.status !== "confirmed") return false;
  return m.createdBy === me || room.ownerUid === me;
}

/* ---------- 경고(5.13) ---------- */

/**
 * "n명이 이 시간에 바빠요". range: {start, end}(epoch 분), freeResult: computeFreeTime({withCells:true}) 결과.
 * 겹치는 30분 칸의 바쁜 대상 멤버를 합집합으로 센다. 조회 시간대 밖은 칸이 없어서 세지 않는다(모름은 바쁨이 아니다).
 */
export function busyCountAt(range, freeResult) {
  const busy = new Set();
  for (const c of freeResult?.cells ?? []) if (c.start < range.end && c.end > range.start) for (const u of c.busyUids ?? []) busy.add(u);
  return { count: busy.size, uids: [...busy] };
}

/** 같은 시간에 이미 있는 확정 약속(자기 자신 제외). range: {start, end} epoch 분, meetups: parseMeetup 결과 목록. 없으면 null. */
export function sameTimeMeetup(range, meetups, excludeId = null) {
  const s = range.start * MIN, e = range.end * MIN;
  return (meetups ?? []).find((m) => m.status === "confirmed" && m.meetupId !== excludeId && m.startAt < e && m.endAt > s) ?? null;
}

/* ---------- 로컬 연결(MEETUP-2) ---------- */

/** 약속 → 로컬 일정. 눌렀을 때만 만든다(자동 추가 없음). start·end는 기기 시간대의 "HH:MM", 자정을 넘기면 끝은 시작 날짜의 23:59로 줄인다. */
export function meetupToLocalEvent(m, { roomId, uid, now = Date.now(), tz = deviceTimeZone(), id = newUid() } = {}) {
  const s = zonedParts(m.startAt, tz), e = zonedParts(m.endAt, tz);
  const endMin = e.date === s.date ? e.minute : 1439;
  return {
    id, title: m.title, detail: m.description || null, date: s.date, start: hhmm(s.minute), end: hhmm(endMin),
    location: m.placeName || null, note: null, source: "meetup", bring: [], bringDone: [],
    meetupLink: { roomId, meetupId: m.meetupId, version: m.version, uid, linkedAt: new Date(now).toISOString(), localEdited: false },
  };
}

/** 같은 meetupId가 이미 있으면 추가하지 않는다(두 번 눌러도 일정 1개). 돌려주는 값: {events, added}. */
export function addLinkedEvent(events, m, opts) {
  const list = Array.isArray(events) ? events : [];
  if (list.some((e) => e?.meetupLink?.meetupId === m.meetupId)) return { events: list, added: false };
  return { events: [...list, meetupToLocalEvent(m, opts)], added: true };
}

/* ---------- 앱 열 때·방 상세에서 받은 새 약속 반영(4.11, MEETUP-3 규칙 6) ---------- */

const remoteOf = (m) => ({ version: m.version, title: m.title, startAt: m.startAt, endAt: m.endAt, placeName: m.placeName ?? "", description: m.description ?? "" });

/**
 * 연결 일정과 서버 약속을 맞춘다. 서버에는 쓰지 않는다. meetups: [{roomId, ...parseMeetup 결과}].
 *  - 취소: 일정은 지우지 않고 meetupLink.cancelled = true("취소됨" 표시).
 *  - 서버 version > 링크 version: localEdited false면 새 값으로 갱신(안내 "updated"), true면 덮어쓰지 않고 meetupLink.remote에 새 값을 두고
 *    "needs-confirm" 카드를 위한 안내를 낸다(같은 version은 다시 알리지 않는다).
 * 돌려주는 값: {events, changed, notices:[{kind, eventId, meetupId, title}]}. 바뀐 일정이 없으면 events는 같은 배열.
 */
/** AUTH-2 규칙 5: 다른 계정으로 연결된 일정이다(지금 uid를 알고, 링크 uid가 다를 때). 이런 일정은 갱신하지 않는다. */
export const isOtherAccountLink = (e, uid) => !!uid && typeof e?.meetupLink?.uid === "string" && e.meetupLink.uid !== uid;

export function reconcileLinkedEvents(events, meetups, { tz = deviceTimeZone(), now = Date.now(), uid = null } = {}) {
  const list = Array.isArray(events) ? events : [];
  const byKey = new Map((meetups ?? []).filter(Boolean).map((m) => [`${m.roomId}/${m.meetupId}`, m]));
  const notices = [];
  const next = list.map((e) => {
    const link = e?.meetupLink;
    if (isOtherAccountLink(e, uid)) return e; // 다른 계정의 약속: 갱신하지 않고 그대로 둔다
    const m = link ? byKey.get(`${link.roomId}/${link.meetupId}`) : null;
    if (!m) return e;
    if (m.status === "cancelled" || (m.cancelledAt != null && m.cancelledAt !== undefined)) {
      if (link.cancelled === true) return e;
      notices.push({ kind: "cancelled", eventId: e.id, meetupId: m.meetupId, title: e.title });
      return { ...e, meetupLink: { ...link, cancelled: true } };
    }
    if (!(m.version > (Number.isInteger(link.version) ? link.version : 0))) return e;
    if (link.localEdited !== true) {
      const f = meetupToLocalEvent(m, { roomId: link.roomId, uid: link.uid ?? null, now, tz, id: e.id });
      const { remote: _drop, ...kept } = link;
      notices.push({ kind: "updated", eventId: e.id, meetupId: m.meetupId, title: m.title });
      return { ...e, title: f.title, detail: f.detail, date: f.date, start: f.start, end: f.end, location: f.location, meetupLink: { ...kept, version: m.version } };
    }
    if (link.remote?.version === m.version) return e;
    notices.push({ kind: "needs-confirm", eventId: e.id, meetupId: m.meetupId, title: m.title });
    return { ...e, meetupLink: { ...link, remote: remoteOf(m) } };
  });
  const changed = next.some((e, i) => e !== list[i]);
  return { events: changed ? next : list, changed, notices };
}

/** "내 일정도 바꾸기": 저장해 둔 새 값(meetupLink.remote)을 일정에 적용하고 localEdited를 푼다. 없으면 그대로. */
export function acceptRemoteMeetup(events, eventId, { tz = deviceTimeZone(), now = Date.now() } = {}) {
  return (events ?? []).map((e) => {
    const link = e?.meetupLink;
    if (e?.id !== eventId || !link?.remote) return e;
    const f = meetupToLocalEvent({ meetupId: link.meetupId, ...link.remote }, { roomId: link.roomId, uid: link.uid ?? null, now, tz, id: e.id });
    const { remote, ...kept } = link;
    return { ...e, title: f.title, detail: f.detail, date: f.date, start: f.start, end: f.end, location: f.location,
      meetupLink: { ...kept, version: remote.version, localEdited: false } };
  });
}
