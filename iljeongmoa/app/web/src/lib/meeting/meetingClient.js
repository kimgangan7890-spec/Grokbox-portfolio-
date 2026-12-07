/*
 * 모임 클라이언트(축2 P0-A). 화면은 이 파일의 함수만 부른다.
 * backend = { call(name, data) } — 모의 서버(mockServer.js)의 connect()/asUser() 또는 나중의 실제 서버.
 *   TODO(DQ-20·DQ-21): 실제 서버·인증 연결 전. 예: call = (n, d) => httpsCallable(functions, n)(d).then(r => r.data)
 *   실패는 { code, details } 또는 Firebase 오류(details.code에 계약 코드)를 던지면 된다.
 * 보내는 필드는 여기서 명시적으로 만든다. 개인 일정의 메모·준비물(T9)·원문·집 주소·현재 위치는 절대 싣지 않는다.
 * 이 파일은 기기 저장소(ilmoa.v2)에 쓰지 않는다. 모임 연결(meetingLinks)은 MEET-7(P0-B)에서 사용자가 확인할 때만 만든다.
 */
import { MeetingError, ERROR_CODES, TOKEN, POLICY, checkTitle, checkNickname, checkDestination, isTimezone } from "./contract.js";
import { newRequestId } from "../functionsClient.js";

export function toMeetingError(e) {
  if (e instanceof MeetingError) return e;
  const d = e?.details && typeof e.details === "object" ? e.details : {};
  const code = ERROR_CODES[d.code] ? d.code : ERROR_CODES[e?.code] ? e.code : null;
  if (code) { const { code: _c, ...rest } = d; return new MeetingError(code, rest); }
  if (/unauthenticated/.test(String(e?.code ?? ""))) return new MeetingError("UNAUTHENTICATED");
  if (e?.name === "TypeError" || /unavailable|deadline|network|fetch/i.test(`${e?.code ?? ""} ${e?.message ?? ""}`)) return new MeetingError("NETWORK");
  return new MeetingError("UNKNOWN");
}

/** 화면 입력의 날짜(YYYY-MM-DD)·시각(HH:MM)을 그 시간대 기준 UTC ms로. 없으면 null. */
export function zonedToUtc(date, time, timezone) {
  if (!date || !time) return null;
  const m = `${date}T${time}`.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m || !isTimezone(timezone)) return NaN;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  let t = wall;
  for (let i = 0; i < 3; i++) t = wall - offsetMs(t, timezone); // 서머타임 경계 보정
  return t;
}
function offsetMs(t, timezone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: timezone, hourCycle: "h23", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(t).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
}
/** 규칙 1: 화면에 날짜와 시간대를 같이 보인다. */
export function formatInZone(t, timezone) {
  if (t === null || t === undefined) return "시각 미정";
  const s = new Intl.DateTimeFormat("ko-KR", { timeZone: timezone, month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(t);
  return `${s} (${timezone})`;
}
/** 입력칸용: UTC ms → 그 시간대의 { date, time }. */
export function utcToZoned(t, timezone) {
  if (t === null || t === undefined) return { date: "", time: "" };
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: timezone, hourCycle: "h23", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(t).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/**
 * MEET-1 규칙 2: 기존 일정에서 사용자가 고른 필드(제목·시각·장소)만 복사한다. 메모·T9·원문·다른 일정은 가져오지 않는다.
 * picks = { title, time, place } 불리언. 반환은 만들기 화면의 입력 초기값(R0, 기기 메모리)일 뿐 서버에 바로 보내지 않는다.
 */
export function draftFromEvent(ev, picks = {}) {
  const out = {};
  if (!ev) return out;
  if (picks.title && typeof ev.title === "string") out.title = ev.title;
  if (picks.time && typeof ev.date === "string" && typeof ev.start === "string") { out.date = ev.date; out.time = ev.start; }
  if (picks.place && typeof ev.location === "string" && ev.location.trim()) out.destination = { name: ev.location.trim(), address: "" };
  return out;
}

/**
 * 초대 입력: 코드 그대로 또는 링크(…#join=코드 / ?join=코드). 반환: 코드 또는 null.
 * TODO(DQ-21·DQ-25): 공유 링크 주소(App Links 도메인)는 미정이라 코드 전달을 기본으로 둔다.
 */
export function parseInviteInput(text) {
  const s = String(text ?? "").trim();
  const m = s.match(/[#?&]join=([A-Za-z0-9_-]+)/);
  const token = m ? m[1] : s;
  return TOKEN.test(token) ? token : null;
}
export const INVITE_LINK_BASE = null; // TODO(DQ-21): 링크 도메인이 정해지면 `${base}#join=${token}`
export function inviteShareText(invite, meeting) {
  // 공유 문구에는 코드와 만료만. 목적지 주소·좌표·참여자 이름은 넣지 않는다(규칙 7). 문구는 DQ-66 참고.
  const until = formatInZone(invite.expiresAt, meeting.timezone);
  const link = INVITE_LINK_BASE ? `\n${INVITE_LINK_BASE}#join=${invite.token}` : "";
  return `일정모아 모임 초대 코드: ${invite.token}\n일정모아 앱 > 모임 > 참여하기에 입력하세요. ${until}까지 쓸 수 있어요.${link}`;
}
/** 규칙 2·7: 교환 뒤 주소에서 토큰을 지운다. */
export function stripInviteFromUrl(loc = globalThis.location, hist = globalThis.history) {
  if (!loc || !hist?.replaceState || !/join=/.test(`${loc.hash}${loc.search}`)) return false;
  hist.replaceState(null, "", loc.pathname);
  return true;
}

const pickDestination = (d) => {
  if (d === null) return null;
  const c = checkDestination(d);
  return { provider: c.provider, placeId: c.placeId, name: c.name, address: c.address, lat: c.lat, lng: c.lng, meetingPoint: c.meetingPoint };
};

export function createMeetingClient({ backend, newId = newRequestId } = {}) {
  if (typeof backend?.call !== "function") throw new Error("backend.call 함수가 필요하다");
  const invoke = async (name, data) => { try { return await backend.call(name, data); } catch (e) { throw toMeetingError(e); } };

  return {
    /** 재시도할 때는 같은 requestId를 넘긴다(방 1개만 생긴다). */
    async createMeeting({ title, startAt = null, endAt = null, timezone = POLICY.defaultTimezone, destination = null, nickname, requestId = newId() }) {
      const body = { requestId, title: checkTitle(title), startAt, endAt, timezone, destination: pickDestination(destination) };
      if (nickname !== undefined) body.nickname = checkNickname(nickname);
      return { ...(await invoke("createMeeting", body)), requestId };
    },
    async listMyMeetings() { return (await invoke("listMyMeetings", {})).meetings; },
    async getMeeting(meetingId) { return invoke("getMeeting", { meetingId }); },
    /** MEET-3. expectedVersion = 화면이 본 버전. 다르면 VERSION_CONFLICT(E8). patch에 있는 키만 보낸다. */
    async updateMeeting({ meetingId, expectedVersion, patch, requestId = newId() }) {
      const p = {};
      if ("title" in patch) p.title = checkTitle(patch.title);
      for (const k of ["startAt", "endAt", "timezone"]) if (k in patch) p[k] = patch[k];
      if ("destination" in patch) p.destination = pickDestination(patch.destination);
      return { ...(await invoke("updateMeeting", { requestId, meetingId, expectedVersion, patch: p })), requestId };
    },
    async createInvite({ meetingId, requestId = newId() }) { return (await invoke("createInvite", { requestId, meetingId })).invite; },
    async listInvites(meetingId) { return (await invoke("listInvites", { meetingId })).invites; },
    async revokeInvite({ meetingId, inviteId }) { return invoke("revokeInvite", { meetingId, inviteId }); },
    async joinByInvite({ code, nickname, requestId = newId() }) {
      const token = parseInviteInput(code);
      if (!token) throw new MeetingError("INVITE_UNAVAILABLE");
      return { ...(await invoke("joinByInvite", { requestId, token, nickname: checkNickname(nickname) })), requestId };
    },
    async leaveMeeting({ meetingId, ownerAction, transferTo, requestId = newId() }) {
      const body = { requestId, meetingId };
      if (ownerAction) body.ownerAction = ownerAction;
      if (transferTo) body.transferTo = transferTo;
      return invoke("leaveMeeting", body);
    },
    async startSharing(data) { return invoke("startSharing", { ...data, requestId: data.requestId ?? newId() }); },
    async stopSharing({ meetingId, sessionId }) { return invoke("stopSharing", { meetingId, sessionId }); },
    async uploadLocation({ meetingId, sessionId, sequence, lat, lng, accuracyM, observedAt }) {
      return invoke("uploadLocation", { meetingId, sessionId, sequence, lat, lng, accuracyM, observedAt });
    },
    async getLocation(meetingId, targetUid) { return invoke("getLocation", { meetingId, targetUid }); },
    async getParticipants(meetingId) { return invoke("getParticipants", { meetingId }); },
    async publishSummary({ meetingId, sessionId, meetingVersion, etaAt, quality, calculatedAt, validUntil }) {
      return invoke("publishSummary", { meetingId, sessionId, meetingVersion, etaAt, quality, calculatedAt, validUntil });
    },
    async setArrival({ meetingId, arrived }) { return invoke("setArrival", { meetingId, arrived }); },
    async closeMeeting({ meetingId, status = "ended" }) { return invoke("closeMeeting", { meetingId, status }); },
    async requestDeletion(meetingId) { return invoke("requestDeletion", { meetingId }); },
    async deletionStatus(meetingId) { return invoke("deletionStatus", { meetingId }); },
    async sendSignal({ meetingId, signal, clientRequestId = newId(), expectedStatusVersion, audienceVersion }) {
      return invoke("sendSignal", { meetingId, signal, clientRequestId, expectedStatusVersion, audienceVersion });
    },
    async removeMember({ meetingId, uid, requestId = newId() }) { return invoke("removeMember", { meetingId, uid, requestId }); },
  };
}
