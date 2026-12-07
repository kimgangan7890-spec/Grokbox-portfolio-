import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { handleDeleteAccount } from "./account";
import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https";
import { ApiError, handleExtractFromImage, handleExtractFromText, handleGetUsage, Deps } from "./handlers";
import { SERVER_ERROR_STATUS, ServerError } from "./errors";
import { handleRenameDisplayName } from "./rename";
import { createRenameStore } from "./renameStore";
import { handleCloseRoom, handleLeaveRoom, handleListInvites, handleRemoveMember, handleRenameRoom, handleRevokeInvite, handleTransferOwnership } from "./roomAdmin";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { handleMemberWritten } from "./sharingCount";
import { handleMeetupWritten } from "./meetupSummary";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { handlePurgeClosedRooms, handlePurgeExpiredInvites } from "./purge";
import { handleCreateInvite, handleCreateRoom, handleJoinRoom, handlePreviewInvite, type CallContext, type RoomDeps } from "./rooms";

export { createRenameStore };

/**
 * 호출형 함수 연결부. 본체는 handlers.ts·rename.ts(테스트됨). 여기서는 인증 정보와 오류 형식만 Firebase에 맞춘다.
 * users/{uid}는 첫 로그인 때 클라이언트가 만든다(AUTH-1 규칙 4, 8.2)이므로 Auth onCreate 함수는 두지 않는다.
 */
if (!getApps().length) initializeApp();
const deps = (): Deps => ({ db: getFirestore() });

const STATUS = { UNAUTHENTICATED: "unauthenticated", INVALID_ARGUMENT: "invalid-argument", LIMIT_EXCEEDED: "resource-exhausted", EXTRACTION_FAILED: "internal", ALREADY_IN_PROGRESS: "aborted" } as const;

async function wrap<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) {
    if (e instanceof ApiError) throw new HttpsError(STATUS[e.code], e.message, { code: e.code, ...e.details });
    throw new HttpsError("internal", "서버 오류", { code: "EXTRACTION_FAILED" });
  }
}

// timeout은 멈춘 요청 판정(usage.ts STALE_MS, 5분)보다 짧아야 한다
const opts = { region: "asia-northeast3", maxInstances: 10, timeoutSeconds: 240 };
export const extractFromText = onCall(opts, (req) => wrap(() => handleExtractFromText(deps(), req.auth?.uid, req.data)));
export const extractFromImage = onCall({ ...opts, memory: "512MiB" }, (req) => wrap(() => handleExtractFromImage(deps(), req.auth?.uid, req.data)));
export const getUsage = onCall(opts, (req) => wrap(() => handleGetUsage(deps(), req.auth?.uid, req.data)));

/** ServerError를 HttpsError로 바꾼다. 그 밖의 오류는 그대로 던져 internal로 나가게 한다. */
function toHttpsError(e: unknown): unknown {
  if (e instanceof ServerError) return new HttpsError(SERVER_ERROR_STATUS[e.code], e.message, e.details);
  return e;
}

// TODO(DQ-35): 리전·배포는 Blaze 전환 뒤 확정.
export const renameDisplayName = onCall(opts, async (req) => {
  try {
    return await handleRenameDisplayName(createRenameStore(getFirestore()), req.auth?.uid, req.data);
  } catch (e) {
    throw toHttpsError(e);
  }
});

// ---------- 방·초대 (P0-2, ROOM-1·2) ----------
// 에뮬레이터에는 App Check 토큰이 없으므로 개발 중에만 강제를 끈다. 배포 환경(FUNCTIONS_EMULATOR 없음)에서는 항상 강제.
const inEmulator = process.env.FUNCTIONS_EMULATOR === "true";
const appCheckOpts = { ...opts, enforceAppCheck: !inEmulator };
const roomDeps = (): RoomDeps => ({ db: getFirestore(), requireAppCheck: !inEmulator });

function ctxOf(req: CallableRequest<unknown>): CallContext {
  // IP는 호출 요청의 원본 요청에서 읽는다(ROOM-2 규칙 5). 핸들러는 값만 받는다.
  const raw = req.rawRequest as { ip?: string } | undefined;
  const authTime = req.auth?.token?.auth_time;
  return { uid: req.auth?.uid, app: req.app ? { appId: req.app.appId } : null, ip: raw?.ip ?? null, authTime: typeof authTime === "number" ? authTime : null };
}

async function roomCall<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) { throw toHttpsError(e); }
}

// createRoom은 App Check 강제 대상이 아니다(PRD ROOM-2 규칙 7은 createInvite·previewInvite·joinRoom).
export const createRoom = onCall(opts, (req) => roomCall(() => handleCreateRoom(roomDeps(), ctxOf(req), req.data)));
export const createInvite = onCall(appCheckOpts, (req) => roomCall(() => handleCreateInvite(roomDeps(), ctxOf(req), req.data)));
export const previewInvite = onCall(appCheckOpts, (req) => roomCall(() => handlePreviewInvite(roomDeps(), ctxOf(req), req.data)));
export const joinRoom = onCall(appCheckOpts, (req) => roomCall(() => handleJoinRoom(roomDeps(), ctxOf(req), req.data)));

// ---------- 나가기·내보내기·소유권 이전·방 닫기·초대 철회 (P0-2 2/4, ROOM-4·5·6) ----------
// App Check 강제는 ROOM-2 규칙 7의 세 함수(createInvite·previewInvite·joinRoom)만이라 여기서는 공통 opts를 쓴다. 역할 검사는 함수 안에서 한다.
export const leaveRoom = onCall(opts, (req) => roomCall(() => handleLeaveRoom(roomDeps(), ctxOf(req), req.data)));
export const removeMember = onCall(opts, (req) => roomCall(() => handleRemoveMember(roomDeps(), ctxOf(req), req.data)));
export const transferOwnership = onCall(opts, (req) => roomCall(() => handleTransferOwnership(roomDeps(), ctxOf(req), req.data)));
export const closeRoom = onCall(opts, (req) => roomCall(() => handleCloseRoom(roomDeps(), ctxOf(req), req.data)));
export const revokeInvite = onCall(opts, (req) => roomCall(() => handleRevokeInvite(roomDeps(), ctxOf(req), req.data)));

// ---------- 방장 초대 목록·방 이름 변경 (P0-2 후속) ----------
export const listInvites = onCall(opts, (req) => roomCall(() => handleListInvites(roomDeps(), ctxOf(req), req.data)));
// ---------- 공유 요약 트리거 (P0-3 3/4) ----------
// 공유 중 여부(sharing.state)가 바뀐 멤버 쓰기만 방 문서를 다시 센다. 다시 세기는 멱등이라 retry를 켜도 안전하다.
export const onMemberWritten = onDocumentWritten({ document: "rooms/{roomId}/members/{uid}", region: opts.region, retry: true }, (event) =>
  handleMemberWritten(getFirestore(), event.params.roomId, event.data?.before.data(), event.data?.after.data()).then(() => undefined),
);
// ---------- 약속 요약 트리거 (P0-5 1/5) ----------
// 약속 쓰기마다 방의 upcomingMeetupCount·nextMeetup을 다시 세고, endAt이 바뀌면 메모 expiresAt을 새 endAt + 12시간으로 쓴다. 다시 세기는 멱등이라 retry를 켜도 안전하다.
export const onMeetupWritten = onDocumentWritten({ document: "rooms/{roomId}/meetups/{meetupId}", region: opts.region, retry: true }, (event) =>
  handleMeetupWritten(getFirestore(), event.params.roomId, event.params.meetupId, event.data?.before.data(), event.data?.after.data()).then(() => undefined),
);

// ---------- 닫힌 방 정리 (P0-7, 9.6 방 닫기 행) ----------
// 하루에 한 번. 본체 handlePurgeClosedRooms는 멱등이라 재시도해도 안전하다. TODO(DQ-35): 배포·리전 확정 뒤 스케줄 확인.
export const purgeClosedRooms = onSchedule({ schedule: "every 24 hours", region: opts.region, timeoutSeconds: 540 }, async () => {
  await handlePurgeClosedRooms(getFirestore(), new Date());
});

// ---------- 만료 초대 정리 (P0-7 y1, 9.7 초대 만료 + 7일) ----------
// TODO(DQ-35): 예약 함수는 Blaze 요금제가 있어야 돈다.
export const purgeExpiredInvites = onSchedule({ schedule: "every 24 hours", region: opts.region, timeoutSeconds: 540 }, async () => {
  await handlePurgeExpiredInvites(getFirestore(), new Date());
});

// ---------- 계정 삭제 (P0-7, AUTH-3). 서버가 모두 처리한다. 실패하면 Auth가 남아 있어 사용자가 다시 부를 수 있다(재인증 포함). ----------
export const deleteAccount = onCall({ ...opts, timeoutSeconds: 540 }, (req) =>
  roomCall(() => handleDeleteAccount({ db: getFirestore(), auth: getAuth() }, ctxOf(req), req.data)),
);

export const renameRoom =onCall(opts, (req) => roomCall(() => handleRenameRoom(roomDeps(), ctxOf(req), req.data)));
