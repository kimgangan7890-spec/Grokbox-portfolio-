import { useEffect, useRef } from "react";
import { authorLabel, DESC_MAX, PLACE_MAX, TITLE_MAX } from "../lib/meetups/meetupModel.js";
import { inputToMin, minToInput } from "../lib/meetups/meetupText.js";

/*
 * S-15 약속 확정 시트(PRD 4.10 1~3단계, 5.13). 상태·동작은 roomsController(meetupSheet)가 갖고 여기서는 그리기만 한다.
 * 후보 여러 개로 투표하는 버튼은 없다(MEETUP-5는 P2, 5.13). 확정 전에는 서버에 아무것도 쓰지 않는다.
 */
export const MEETUP_SHEET_NOTICE = "확정하면 방 멤버 모두에게 보이고 각자 배경화면에도 떠요. 자기 일정에도 추가할 수 있어요.";

export default function MeetupSheet({ s, a }) {
  const sheet = s.meetupSheet;
  const d = s.detail;
  const first = useRef(null);
  useEffect(() => { first.current?.focus(); }, []);
  if (!sheet || !d) return null;
  const { input, warnings: w, needConfirm, pending, error } = sheet;
  const nameOf = (uid) => (uid === d.me?.uid ? "나" : authorLabel(uid, d.members));
  const onTime = (key) => (e) => { const min = inputToMin(e.target.value); if (min != null) a.updateMeetupSheet({ [key]: min }); };
  return (
    <div className="sheet-bg" data-testid="meetup-sheet-bg" onClick={(e) => e.target === e.currentTarget && !pending && a.closeMeetupSheet()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="meetupSheetTitle" data-testid="meetup-sheet">
        <h3 id="meetupSheetTitle">약속 정하기</h3>
        <label>약속 이름<input ref={first} value={input.title} maxLength={TITLE_MAX + 10} placeholder="예: 정기모임" onChange={(e) => a.updateMeetupSheet({ title: e.target.value })} /></label>
        <div className="row">
          <label>시작<input type="datetime-local" value={minToInput(input.startMin)} onChange={onTime("startMin")} /></label>
          <label>끝<input type="datetime-local" value={minToInput(input.endMin)} onChange={onTime("endMin")} /></label>
        </div>
        <label>장소 이름 (선택)<input value={input.placeName} maxLength={PLACE_MAX + 10} onChange={(e) => a.updateMeetupSheet({ placeName: e.target.value })} /></label>
        <label>한 줄 설명 (선택)<input value={input.description} maxLength={DESC_MAX + 10} onChange={(e) => a.updateMeetupSheet({ description: e.target.value })} /></label>
        <p className="note" data-testid="meetup-targets">
          대상: {sheet.targetUids.length ? sheet.targetUids.map(nameOf).join(", ") : "없음"} · 공유 중 {sheet.basis.sharedCount}/{sheet.basis.memberCount}명 기준
        </p>
        {w.busyCount > 0 && <p className="banner warn" role="status" data-testid="meetup-busy-warning">{w.busyCount}명이 이 시간에 바빠요</p>}
        {w.sameTime && <p className="banner warn" role="status" data-testid="meetup-same-warning">같은 시간에 '{w.sameTime.title}' 약속이 있어요</p>}
        {needConfirm && <p className="note" data-testid="meetup-need-confirm">그래도 이 시간으로 확정할까요?</p>}
        {error && <p className="note err" role="alert" data-testid="meetup-sheet-error">{error}</p>}
        <p className="note" data-testid="meetup-sheet-notice">{MEETUP_SHEET_NOTICE}</p>
        <div className="actions">
          <button className="primary" disabled={pending} onClick={() => a.confirmMeetup()}>{needConfirm ? "그래도 확정" : "확정"}</button>
          <button disabled={pending} onClick={() => a.closeMeetupSheet()}>취소</button>
        </div>
      </div>
    </div>
  );
}
