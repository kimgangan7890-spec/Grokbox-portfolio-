/*
 * 계정 삭제 화면(S-23) 안내 문구. PRD_v3 9.6 "계정 삭제" 행 그대로(삭제되는 것 / 남는 것)와 4.17 계정 삭제 1~5.
 * 앱 밖 삭제 요청 페이지(firebase/public/delete-account)가 같은 문장을 쓴다(deletionPage.test.js가 맞는지 검사).
 */

/** 삭제되는 것(9.6 즉시 삭제 열). */
export const DELETED_ITEMS = Object.freeze([
  "내 공유 바쁨 시간(freeBusy)과 공개한 일정 제목(titles)",
  "내가 쓴 도착 메모",
  "모든 방의 내 멤버 정보와 방 목록",
  "내 계정 정보(표시 이름)와 비서 사용 횟수 기록",
  "Google 로그인 연결(계정 자체)",
]);

/** 남는 것(9.6 남는 것 열). */
export const KEPT_ITEMS = Object.freeze([
  "내가 만든 약속은 방에 남고, 만든 사람은 \"탈퇴한 멤버\"로 보여요(방장이 바꾸거나 취소할 수 있어요)",
  "시도 횟수 제한 기록(식별 정보 없음)은 1일 뒤 저절로 사라져요",
  "삭제 진행 기록(이름·방 이름 없음)은 완료 후 30일 보관돼요", // TODO(DQ-10): 보관 기간 기본값
]);

export const OWNER_ROOMS_NOTE = "방장인 방은 새 방장을 정하거나 방을 닫아야 삭제할 수 있어요. 나 혼자 있는 방은 함께 닫혀요.";
export const REAUTH_NOTE = "삭제하기 전에 Google 계정으로 본인 확인을 한 번 더 해요.";
export const DELETE_WARNING = "삭제하면 되돌릴 수 없어요.";
export const KEEP_LOCAL_QUESTION = "기기의 내 일정도 지울까요?";
export const KEEP_LOCAL_NOTE = "예를 고르면 이 기기의 일정과 할 일이 지워져요. 아니요를 고르면 기기에 그대로 남아요.";
export const DELETE_DONE = "계정을 삭제했어요.";
export const DELETE_RETRY = "삭제를 마치지 못했어요. 다시 시도하면 이어서 진행해요.";
