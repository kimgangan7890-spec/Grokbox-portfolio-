// MIG-1 / S-04 (4.1 "기존 일정모아 사용자"): ilmoa.v2 → ilmoa.v3 변환 결과 안내.
// TODO(DQ-2): 첫 줄의 앱 이름은 4.1 문구 그대로 "틈(가칭)"이다. 이름 확정 뒤 바꾼다.
// TODO(PRD확인·18.1): 디자인에 leave.countdown이 있으면 그 디자인 이름 목록을 함께 보이는 부분은 아직 없다.
// TODO(LOCAL-3·P1): 변환 실패 시 "백업 파일로 내보내기" 버튼은 백업 기능과 함께 붙인다.
export const MIGRATION_TEXT = Object.freeze({
  title: "이름이 틈(가칭)으로 바뀌었어요",
  lines: ["출발 알림·출발 위젯이 없어졌어요.", "기존 일정·할 일·디자인은 그대로예요.", "방 기능은 로그인 후 쓸 수 있어요."],
  failed: "이전 데이터를 새 형식으로 옮기지 못했어요. 원본은 그대로 두었고 앱을 다시 열면 다시 시도해요. 그때까지는 보기만 할 수 있어요.",
});

export function migrationNoticeKind(migration, legacy) {
  if (migration?.status === "failed") return "failed";
  if (legacy?.fromKey === "ilmoa.v2" && !legacy.noticeDismissedAt) return "migrated";
  return null;
}

export default function MigrationNotice({ migration, legacy, onDismiss }) {
  const kind = migrationNoticeKind(migration, legacy);
  if (kind === "failed") return <p className="banner warn" role="alert">{MIGRATION_TEXT.failed}</p>;
  if (kind !== "migrated") return null;
  return (
    <div className="banner" role="status">
      <b>{MIGRATION_TEXT.title}</b>
      <ul>{MIGRATION_TEXT.lines.map((l) => <li key={l}>{l}</li>)}</ul>
      <button className="small" onClick={onDismiss}>확인</button>
    </div>
  );
}
