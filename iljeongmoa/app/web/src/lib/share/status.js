/*
 * 방 목록·상세의 내 공유 뱃지(PRD_v3 4.4·4.5·4.8). 순수 함수.
 * 입력: 로컬 공유 기록(meta), 그 방의 대기열 항목, 지금 시각(ms).
 * 순서: 중지 대기 > 전송 대기 > 오래됨 > 공유 중 > 꺼짐.
 */
export const STALE_DAYS = 7; // DQ-14 제안(7일). 내 정보가 이만큼 올라가지 않았으면 "오래됨"

export const BADGE_LABELS = Object.freeze({ on: "공유 중", off: "꺼짐", stale: "오래됨", pending: "전송 대기", stopping: "중지 대기 중" });

export function shareBadge({ meta = null, queue = [], now = Date.now() } = {}) {
  let key;
  if (queue.some((q) => q.kind === "shareStop")) key = "stopping";
  else if (queue.length) key = "pending";
  else if (meta?.intent === "on" && meta?.state === "on") {
    key = Number.isFinite(meta.publishedAtMs) && now - meta.publishedAtMs >= STALE_DAYS * 86400000 ? "stale" : "on";
  } else key = "off";
  // 시작을 눌렀지만 아직 올라가지 않았고 대기열도 비었다면(실패 뒤 정리 등) 꺼짐으로 둔다.
  return { key, label: BADGE_LABELS[key] };
}

/** "방금 올림"·"n분 전 올림"·"n시간 전"·"n일 전" (4.5 5단계, 4.9 신선도). */
export function agoLabel(publishedAtMs, now = Date.now()) {
  if (!Number.isFinite(publishedAtMs)) return "";
  const m = Math.max(0, Math.floor((now - publishedAtMs) / 60000));
  if (m < 1) return "방금 올림";
  if (m < 60) return `${m}분 전 올림`;
  if (m < 1440) return `${Math.floor(m / 60)}시간 전 올림`;
  return `${Math.floor(m / 1440)}일 전 올림`;
}
