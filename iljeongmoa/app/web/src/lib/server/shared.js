/*
 * 앱 전체가 함께 쓰는 서버 연결 한 벌. 방 탭과 공유 동기화(share/appShare.js)가 같은 연결을 쓰도록 한 번만 만든다.
 * 로그인하지 않은 사용자는 이 모듈을 부르지 않는다(AUTH-1: 로그인 없이 Firestore·Functions 요청 0건).
 */
let pending = null;

export function getSharedServer() {
  if (!pending) {
    pending = import("./index.js").then((m) => m.createFirebaseServer());
    pending.catch(() => { pending = null; }); // 실패하면 다음에 다시 만든다
  }
  return pending;
}
