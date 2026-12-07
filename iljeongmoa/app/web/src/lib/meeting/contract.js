/*
 * 축2 P0-A 모임 서버 계약(PRD_v2 4.1 MEET-11 규칙 1~8·E1~E8, MEET-1~3).
 * 화면·클라이언트·모의 서버가 모두 이 파일의 상수·검증을 쓴다.
 * 실제 서버를 만들 때도 같은 검증을 서버에서 다시 해야 한다(클라이언트 검증은 보조).
 *
 * P0-B 위치·종료·상태 신호 계약은 liveContract/liveServer에서 확장한다.
 */

/** 규칙 2: 모임 상태. 위치 상태(off/sharing/...)는 개인별 별도 관리이며 P0-B다. */
export const MEETING_STATUS = ["draft", "active", "ended", "cancelled", "deletionPending", "deleted"];
export const OPEN_STATUS = new Set(["draft", "active"]);
export const LOCATION_STATUS = ["off", "sharing", "paused", "stale", "arrived", "expired"]; // P0-B 참조용
export const MEMBER_ROLE = ["owner", "member"];
export const MEMBER_STATUS = ["active", "left", "removed"];

/**
 * 정책 기본값. 사용자 결정 전 값이므로 출시 설정값으로 확정한 것이 아니다.
 */
export const POLICY = {
  // TODO(DQ-23): 시간 필수/초안 허용 미정. PRD 화면의 "나중에 정하기"에 맞춰 시각 없는 초안을 허용하고,
  //   초안에서는 공유·출발 계산을 실행하지 않는다(제안). 목적지는 나중에 정할 수 있다.
  allowDraftWithoutStart: true,
  // TODO(DQ-23): 종료 시각 필수/기본 기간 미정. 종료는 선택, 있으면 시작 뒤·최대 24시간.
  maxDurationMs: 24 * 3600e3,
  // TODO(DQ-23): 얼마나 먼 미래까지 허용할지 미정. 임시 366일.
  maxAheadMs: 366 * 24 * 3600e3,
  // TODO(DQ-24): 정원 후보 5/10/20명 중 미정(원문 추천 없음). 임시로 가운데 값 10명.
  capacity: 10,
  // TODO(DQ-24·DQ-3): 주최자별 최대 활성 방 수 미정. 임시 10개.
  maxActiveOwned: 10,
  // TODO(DQ-25): 초대 수명 24시간/모임 시작까지 미정. 임시 24시간(모임 시작이 더 빠르면 시작까지).
  inviteTtlMs: 24 * 3600e3,
  // TODO(DQ-25): 재사용/1회 미정. 임시로 재사용(정원이 상한). null = 횟수 제한 없음.
  inviteMaxUses: null,
  // TODO(DQ-25): 주최 승인 여부 미정. 임시로 링크만으로 참여.
  requireApproval: false,
  // TODO(DQ-26): 주최자만/모든 멤버 미정. PRD 제안값 주최자 편집.
  editors: "owner",
  // TODO(DQ-25·DQ-24): 초대 발급 주체 미정. 임시 주최자만.
  inviters: "owner",
  // TODO(DQ-25): 강퇴된 사람이 같은 링크로 다시 들어올지 미정. 임시로 막는다.
  removedCanRejoin: false,
  titleMax: 40, // 미정(PRD에 수치 없음)
  nicknameMax: 20, // 미정(PRD에 수치 없음)
  textMax: 120, // 목적지 이름·주소·만날 지점 메모 길이. 미정
  defaultTimezone: "Asia/Seoul",
};

/**
 * 규칙 8: 보관 코드(4.14.2). 기간은 DQ-36·DQ-37·DQ-42에서 정한다. 모의 서버는 정리 작업을 돌리지 않는다.
 * TODO(DQ-37): R1·R2 물리 삭제 기한과 서버 백업 잔존 정책.
 */
export const RETENTION = { meetings: "R1", members: "R1", meetingInvites: "R2", requestReceipts: "R7", draftInput: "R0" };

/**
 * 서버가 돌려주는 오류 코드 → 4.1 실패 화면 E코드.
 * E1·E2·E4·E6·E7은 위치·경로·알림 기능의 코드라 P0-A 서버는 내지 않는다(문구만 계약으로 둔다).
 */
export const ERROR_CODES = {
  CONSENT_REQUIRED: { e: "E1", action: "consent" },
  LOCATION_DENIED: { e: "E1", action: "settings" },
  LOCATION_UNAVAILABLE: { e: "E2", action: "retry" },
  ROUTE_UNAVAILABLE: { e: "E4", action: "manual-travel" },
  SHARING_EXPIRED: { e: "E6", action: "restart" },
  RATE_LIMITED: { e: "E4", action: "wait" },
  POLICY_PENDING: { e: null, action: "none" },
  UNAUTHENTICATED: { e: null, action: "login" }, // 인증 만료 → 재인증 후 같은 요청 ID로 재시도
  INVALID_ARGUMENT: { e: null, action: "fix-input" }, // 입력 아래 오류, 입력 유지
  INVITE_UNAVAILABLE: { e: "E5", action: "request-new-invite" }, // 만료·철회·위조·없는 방을 구별하지 않는다
  CAPACITY_FULL: { e: "E5", action: "none" }, // 유효 초대를 가진 요청자에게만
  NOT_MEMBER: { e: "E8", action: "leave-screen" }, // 비멤버·탈퇴·강퇴·없는 방을 구별하지 않는다
  PERMISSION_DENIED: { e: "E8", action: "none" },
  MEETING_CLOSED: { e: "E8", action: "refresh" },
  VERSION_CONFLICT: { e: "E8", action: "refresh" },
  LIMIT_EXCEEDED: { e: null, action: "none" },
  NETWORK: { e: "E3", action: "retry" },
  UNKNOWN: { e: "E3", action: "retry" },
};

/** 4.1 실패 화면 공통 사전. */
export const E_CODES = {
  E1: { phase: "P0-B", message: "위치를 공유하지 않고 참여 중이에요." },
  E2: { phase: "P0-B", message: "현재 위치를 확인할 수 없어요." },
  E3: { phase: "P0-A", message: "연결이 끊겼어요. 바뀐 내용은 저장되지 않았어요. 다시 시도해 주세요." },
  E4: { phase: "P0-B", message: "도착 예상을 계산할 수 없어요." },
  E5: { phase: "P0-A", message: "사용할 수 없는 초대예요. 새 초대를 요청해 주세요." },
  E6: { phase: "P0-B", message: "미공유" },
  E7: { phase: "P0-B", message: "알림이 꺼져 있어요. 앱 안 배너로 알려 드려요." },
  E8: { phase: "P0-A", message: "모임 정보가 바뀌었어요." },
};

const MESSAGES = {
  CONSENT_REQUIRED: "수신자·기간을 확인하고 위치 공유에 동의해 주세요.",
  LOCATION_DENIED: E_CODES.E1.message,
  LOCATION_UNAVAILABLE: E_CODES.E2.message,
  ROUTE_UNAVAILABLE: E_CODES.E4.message,
  SHARING_EXPIRED: "공유 종료 · 다시 공유하려면 직접 시작해 주세요.",
  RATE_LIMITED: "갱신 한도에 도달했어요. 잠시 뒤 다시 시도해 주세요.",
  POLICY_PENDING: "상태 신호의 의미·수신 대상 정책은 아직 결정되지 않았어요.",
  UNAUTHENTICATED: "다시 로그인한 뒤 시도해 주세요.",
  INVALID_ARGUMENT: "입력을 확인해 주세요.",
  INVITE_UNAVAILABLE: E_CODES.E5.message,
  CAPACITY_FULL: "모임 정원이 다 찼어요.",
  NOT_MEMBER: "더 이상 참여 중이 아니에요.",
  PERMISSION_DENIED: "주최자만 바꿀 수 있어요.",
  MEETING_CLOSED: "끝났거나 취소된 모임이에요.",
  VERSION_CONFLICT: "모임 정보가 바뀌었어요. 최신 내용을 확인한 뒤 다시 바꿔 주세요.",
  LIMIT_EXCEEDED: "더 만들 수 있는 모임 수를 넘었어요.",
  NETWORK: E_CODES.E3.message,
  UNKNOWN: E_CODES.E3.message,
};

export class MeetingError extends Error {
  /** details에는 비식별 정보만(필드 이름, 현재 버전 등). 토큰·좌표·주소를 넣지 않는다(규칙 7, 4.14 원칙 6). */
  constructor(code, details = {}) {
    super(MESSAGES[code] ?? MESSAGES.UNKNOWN);
    this.code = ERROR_CODES[code] ? code : "UNKNOWN";
    this.details = details;
  }
}

/** 화면 안내. 서버 원문을 그대로 쓰지 않는다. */
export function describeMeetingError(err) {
  const code = ERROR_CODES[err?.code] ? err.code : "UNKNOWN";
  const field = code === "INVALID_ARGUMENT" ? err?.details?.field ?? null : null;
  const fieldMessage = field && FIELD_MESSAGES[err?.details?.reason ?? ""] ? FIELD_MESSAGES[err.details.reason] : null;
  return { code, e: ERROR_CODES[code].e, action: ERROR_CODES[code].action, field, message: fieldMessage ?? MESSAGES[code] };
}

const FIELD_MESSAGES = {
  required: "꼭 입력해야 해요.",
  tooLong: "너무 길어요.",
  badTimezone: "시간대를 알 수 없어요.",
  startPast: "약속 시각이 이미 지났어요.",
  startTooFar: "너무 먼 미래예요.",
  endBeforeStart: "끝나는 시각이 약속 시각보다 빨라요.",
  tooLongDuration: "모임 시간이 너무 길어요.",
  endWithoutStart: "약속 시각을 먼저 정해 주세요.",
  badCoordinate: "좌표가 올바르지 않아요.",
  badRequestId: "요청 ID가 올바르지 않아요.",
  requestIdReused: "같은 요청 ID로 다른 내용을 보냈어요.",
  badToken: E_CODES.E5.message,
  noChange: "바뀐 내용이 없어요.",
};

const fail = (field, reason) => { throw new MeetingError("INVALID_ARGUMENT", { field, reason }); };
const REQUEST_ID = /^[A-Za-z0-9_-]{8,128}$/;
export const TOKEN = /^[A-Za-z0-9_-]{22,64}$/;

export function checkRequestId(id) { if (typeof id !== "string" || !REQUEST_ID.test(id)) fail("requestId", "badRequestId"); return id; }

export function isTimezone(tz) {
  if (typeof tz !== "string" || !tz) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

const text = (v, field, max, { required = false } = {}) => {
  if (v === null || v === undefined || (typeof v === "string" && !v.trim())) { if (required) fail(field, "required"); return null; }
  if (typeof v !== "string") fail(field, "required");
  const t = v.trim();
  if ([...t].length > max) fail(field, "tooLong");
  return t;
};

/**
 * 규칙 1: 시각은 UTC ms timestamp, 시간대는 IANA 이름. 판단 기준은 서버 시계(now)다.
 * 반환: { startAt, endAt, timezone }
 */
export function checkSchedule({ startAt = null, endAt = null, timezone }, now) {
  if (!isTimezone(timezone)) fail("timezone", "badTimezone");
  const ts = (v, field) => (v === null || v === undefined ? null : Number.isSafeInteger(v) ? v : fail(field, "required"));
  const s = ts(startAt, "startAt"), e = ts(endAt, "endAt");
  if (s === null) {
    if (!POLICY.allowDraftWithoutStart) fail("startAt", "required");
    if (e !== null) fail("endAt", "endWithoutStart");
    return { startAt: null, endAt: null, timezone };
  }
  if (s < now) fail("startAt", "startPast");
  if (s - now > POLICY.maxAheadMs) fail("startAt", "startTooFar");
  if (e !== null && e <= s) fail("endAt", "endBeforeStart");
  if (e !== null && e - s > POLICY.maxDurationMs) fail("endAt", "tooLongDuration");
  return { startAt: s, endAt: e, timezone };
}

/**
 * MEET-3 목적지. 좌표가 없으면 lat/lng를 null로 둔다(규칙 6: 빈 좌표를 0으로 바꾸지 않는다) → "경로 계산 준비 안 됨".
 * TODO(DQ-22·DQ-40): 장소 검색 제공자·결과 저장 허용 범위 미정. 지금은 직접 입력(provider "manual")만 화면에 있다.
 */
export function checkDestination(d) {
  if (d === null) return null;
  if (!d || typeof d !== "object") fail("destination", "required");
  const name = text(d.name, "destination.name", POLICY.textMax, { required: true });
  const address = text(d.address, "destination.address", POLICY.textMax) ?? "";
  const meetingPoint = text(d.meetingPoint, "destination.meetingPoint", POLICY.textMax);
  const provider = text(d.provider, "destination.provider", 20) ?? "manual";
  const placeId = text(d.placeId, "destination.placeId", 200);
  const hasLat = d.lat !== null && d.lat !== undefined, hasLng = d.lng !== null && d.lng !== undefined;
  if (hasLat !== hasLng) fail("destination.lat", "badCoordinate");
  if (hasLat && !(Number.isFinite(d.lat) && Number.isFinite(d.lng) && Math.abs(d.lat) <= 90 && Math.abs(d.lng) <= 180)) fail("destination.lat", "badCoordinate");
  return { provider, placeId, name, address, lat: hasLat ? d.lat : null, lng: hasLng ? d.lng : null, meetingPoint };
}

export const checkTitle = (t) => text(t, "title", POLICY.titleMax, { required: true });
export const checkNickname = (n) => text(n, "nickname", POLICY.nicknameMax, { required: true });

/** 목적지에 좌표가 있어 경로 계산을 준비할 수 있는가(MEET-3 화면 문구용). 초안은 계산하지 않는다(DQ-23 제안). */
export const routeReady = (m) => Boolean(m && m.status === "active" && m.startAt !== null && m.destination && m.destination.lat !== null);

/**
 * 규칙 5: 역순 응답 무시. 서버 버전이 더 높은(같으면 나중 받은) 모임만 받아들인다.
 * 기기 수정시각으로 서버 원본을 덮지 않는다(C3·C17).
 */
export function newerMeeting(prev, next) {
  if (!next) return prev ?? null;
  if (!prev || prev.meetingId !== next.meetingId) return next;
  return next.version >= prev.version ? next : prev;
}
