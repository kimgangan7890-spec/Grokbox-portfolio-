import { useState } from "react";
import { authorLabel, DESC_MAX, NOTE_MAX, PLACE_MAX, TITLE_MAX } from "../lib/meetups/meetupModel.js";
import { agoText, inputToMin, minToInput, whenText } from "../lib/meetups/meetupText.js";

/*
 * S-16 약속 상세 · S-17 도착 메모(PRD 4.11, 4.14, 5.14). 상태·동작은 roomsController가 갖고 여기서는 그리기만 한다.
 * 이름은 문서에서 복사하지 않고 members로 그린다(M3). 메모 줄에는 작성자·메모·경과 시간(과 도착 시각 보조 칸)만 둔다. 위치·이동 수단 표시는 없다(4.14).
 * 빠른 문구 칩(NOTE-3)은 P1이라 없다.
 */
export const statusText = (m) => (m.status === "cancelled" ? "취소" : m.version > 1 ? `확정 · 변경됨 v${m.version}` : "확정");

/** 연결된 내 일정 표시(내 일정에 있음/취소된 약속/추가). 방 상세 카드와 상세가 같이 쓴다. */
export function LinkState({ m, a }) {
  const linked = a.linkedEvent(m.meetupId);
  if (linked) {
    return (
      <>
        <span className="chip" data-testid="meetup-linked">내 일정에 있음</span>
        {m.status === "cancelled" && <span className="chip warn" data-testid="meetup-linked-cancelled">취소된 약속</span>}
        {linked.meetupLink?.localEdited && <span className="chip" data-testid="meetup-local-edited">내가 바꾼 일정</span>}
      </>
    );
  }
  if (m.status === "cancelled") return null;
  const clash = a.clashCount(m);
  return (
    <>
      <button className="small" data-testid="meetup-add-event" onClick={() => a.addMeetupToMyEvents(m)}>내 일정에 추가</button>
      {clash > 0 && <span className="chip warn" data-testid="meetup-clash">겹치는 일정이 있어요</span>}
    </>
  );
}

export default function MeetupDetail({ s, a }) {
  const d = s.detail;
  const m = a.currentMeetup();
  const [edit, setEdit] = useState(null);
  const [armed, setArmed] = useState(false);
  const [text, setText] = useState("");
  const [eta, setEta] = useState("");
  if (!d || !s.meetupDetail) return null;
  if (!m) {
    return (
      <div className="sheet-bg" onClick={(e) => e.target === e.currentTarget && a.closeMeetup()}>
        <div className="sheet" role="dialog" aria-modal="true" data-testid="meetup-detail">
          <p className="empty">이 약속을 찾을 수 없어요.</p>
          <div className="actions"><button onClick={() => a.closeMeetup()}>닫기</button></div>
        </div>
      </div>
    );
  }
  const now = a.nowMs?.() ?? Date.now();
  const closed = d.room.status === "closed";
  const cancelled = m.status === "cancelled";
  const canEdit = a.canEditMeetup(m);
  const notes = a.visibleNotes();
  const nameOf = (uid) => (uid === d.me?.uid ? "나" : authorLabel(uid, d.members));
  const conflict = s.meetupDetail.conflict;
  const canWrite = !closed && !cancelled;
  const startEdit = () => setEdit({ title: m.title, placeName: m.placeName, description: m.description, startMin: Math.round(m.startAt / 60000), endMin: Math.round(m.endAt / 60000) });
  const saveEdit = async () => { const r = await a.editMeetup(edit); if (r?.status === "done" || r?.status === "queued") setEdit(null); };
  const waiting = a.pendingMeetupChanges(d.roomId).filter((c) => c.meetupId === m.meetupId);
  const conflicts = a.conflictedMeetupChanges(d.roomId).filter((c) => c.meetupId === m.meetupId);
  const saveNote = async () => { const r = await a.saveNote({ text, etaText: eta }); if (r && r.status !== "invalid" && r.status !== "failed") { setText(""); setEta(""); } };
  const onTime = (key) => (e) => { const min = inputToMin(e.target.value); if (min != null) setEdit({ ...edit, [key]: min }); };

  return (
    <div className="sheet-bg" onClick={(e) => e.target === e.currentTarget && a.closeMeetup()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="meetupDetailTitle" data-testid="meetup-detail" data-status={m.status}>
        <h3 id="meetupDetailTitle" className={cancelled ? "muted" : undefined}>{m.title}</h3>
        <p data-testid="meetup-detail-when">{whenText(m.startAt, m.endAt)}</p>
        {m.placeName && <p data-testid="meetup-detail-place">{m.placeName}</p>}
        {m.description && <p className="note" data-testid="meetup-detail-desc">{m.description}</p>}
        <p className="note" data-testid="meetup-detail-author">만든 사람: {nameOf(m.createdBy)}</p>
        <p>
          <span className={cancelled ? "chip warn" : "chip"} data-testid="meetup-detail-status">{statusText(m)}</span>{" "}
          <LinkState m={m} a={a} />
        </p>
        {cancelled && <p className="note" data-testid="meetup-cancelled-note">취소된 약속은 되돌릴 수 없어요. 다시 하려면 새 약속을 만들어 주세요.</p>}
        {a.canHideMeetup() && !cancelled && (
          <label><input type="checkbox" checked={a.isMeetupHidden(m.meetupId)} onChange={(e) => a.hideMeetup(m.meetupId, e.target.checked)} /> 배경화면에서 숨기기</label>
        )}
        {conflict && (
          <p className="banner warn" role="alert" data-testid="meetup-conflict">
            {conflict.message} <button className="small" onClick={() => { a.dismissConflict(); startEdit(); }}>다시 바꾸기</button> <button className="small" onClick={() => a.dismissConflict()}>닫기</button>
          </p>
        )}
        {waiting.length > 0 && <p className="note" data-testid="meetup-change-waiting">{waiting.some((c) => c.kind === "meetupCancel") ? "취소" : "변경"} 전송 대기 · 다른 멤버에게는 아직 보이지 않아요</p>}
        {conflicts.map((c) => (
          <p key={c.id} className="banner warn" role="alert" data-testid="meetup-change-conflict">
            다른 사람이 먼저 바꿨어요. 최신 내용을 보여 드려요{c.latest ? ` (${c.latest.status === "cancelled" ? "취소됨" : c.latest.title})` : ""}. 내가 {c.kind === "meetupCancel" ? "취소하려던 것" : "바꾸려던 내용"}은 남겨 뒀어요
            {c.patch ? ` — ${Object.values(c.patch).filter((v) => typeof v === "string" && v).join(", ")}` : ""}. 다시 바꿀까요?{" "}
            <button className="small" onClick={() => a.reapplyMeetupChange(c.id)}>다시 적용</button> <button className="small" onClick={() => a.discardMeetupChange(c.id)}>버리기</button>
          </p>
        ))}
        {s.error && <p className="note err" role="alert">{s.error.message}</p>}

        {edit && (
          <div className="panel" data-testid="meetup-edit">
            <label>약속 이름<input value={edit.title} maxLength={TITLE_MAX + 10} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label>
            <div className="row">
              <label>시작<input type="datetime-local" value={minToInput(edit.startMin)} onChange={onTime("startMin")} /></label>
              <label>끝<input type="datetime-local" value={minToInput(edit.endMin)} onChange={onTime("endMin")} /></label>
            </div>
            <label>장소 이름<input value={edit.placeName} maxLength={PLACE_MAX + 10} onChange={(e) => setEdit({ ...edit, placeName: e.target.value })} /></label>
            <label>한 줄 설명<input value={edit.description} maxLength={DESC_MAX + 10} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
            <div className="actions">
              <button className="primary" disabled={s.busy} onClick={saveEdit}>변경 저장</button>
              <button disabled={s.busy} onClick={() => setEdit(null)}>취소</button>
            </div>
          </div>
        )}
        {canEdit && !edit && (
          <div className="actions">
            <button data-testid="meetup-edit-open" onClick={startEdit}>변경</button>
            <button className="danger" data-testid="meetup-cancel" disabled={s.busy} onClick={() => (armed ? a.cancelMeetup() : setArmed(true))}>{armed ? "한 번 더 누르면 약속 취소" : "약속 취소"}</button>
          </div>
        )}

        <h3>도착 메모</h3>
        {!notes.length && <p className="empty" data-testid="notes-empty">아직 메모가 없어요</p>}
        <ul className="task-list" data-testid="notes-list">
          {notes.map((n) => (
            <li key={n.uid} className="task-item" data-note-uid={n.uid}>
              <span>{nameOf(n.uid)}: {n.text}{n.etaText ? ` (${n.etaText} 도착)` : ""} · {agoText(n.updatedAt, now)}</span>
              {(n.uid === d.me?.uid || d.room.ownerUid === d.me?.uid) && !closed && <button className="small" onClick={() => a.deleteNote(n.uid)}>삭제</button>}
            </li>
          ))}
        </ul>
        {canWrite && (
          <div className="panel" data-testid="note-form">
            <label>도착 메모 쓰기<input value={text} maxLength={NOTE_MAX + 10} placeholder="예: 10분 늦어요" onChange={(e) => setText(e.target.value)} /></label>
            <label>도착 시각 (선택)<input type="time" value={eta} onChange={(e) => setEta(e.target.value)} /></label>
            <p className="note">{[...text].length}/{NOTE_MAX}</p>
            <button className="primary" disabled={s.busy || !text.trim()} onClick={saveNote}>저장</button>
          </div>
        )}
        {!canWrite && <p className="note" data-testid="notes-readonly">{closed ? "닫힌 방에서는 메모를 쓸 수 없어요." : "취소된 약속에는 메모를 쓸 수 없어요."}</p>}
        <div className="actions"><button onClick={() => a.closeMeetup()}>닫기</button></div>
      </div>
    </div>
  );
}
