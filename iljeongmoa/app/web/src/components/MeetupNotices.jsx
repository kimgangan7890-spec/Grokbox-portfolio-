// 4.11: 약속이 바뀌었을 때 안내. "updated"는 자동 갱신 안내, "needs-confirm"은 내가 바꾼 일정이라 덮어쓰지 않고 묻는다. 취소는 일정에 "취소된 약속"으로 표시한다(여기서는 알리지 않는다).
export default function MeetupNotices({ notices, onAccept, onDismiss }) {
  const list = (notices ?? []).filter((n) => n.kind === "updated" || n.kind === "needs-confirm");
  if (!list.length) return null;
  return (
    <div data-testid="meetup-notices">
      {list.map((n) => (
        <div key={`${n.kind}:${n.eventId}`} className="banner" role="status" data-testid={`meetup-notice-${n.kind}`}>
          {n.kind === "updated"
            ? <span>약속 시간이 바뀌었어요 · {n.title}</span>
            : <span>약속이 바뀌었어요. 내 일정도 바꿀까요? · {n.title}</span>}{" "}
          {n.kind === "needs-confirm" && <button className="small" onClick={() => onAccept(n.eventId)}>내 일정도 바꾸기</button>}{" "}
          <button className="small" onClick={() => onDismiss(n)}>{n.kind === "needs-confirm" ? "그대로 두기" : "확인"}</button>
        </div>
      ))}
    </div>
  );
}
