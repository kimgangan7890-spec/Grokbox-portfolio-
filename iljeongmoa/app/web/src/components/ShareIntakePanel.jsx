import { useState } from "react";
import { fmtDay } from "../lib/time.js";
import { INTAKE_LIMITS } from "../lib/intake/shareIntake.js";

/*
 * IN-8 방법 1 화면: 받은 글 미리보기 → 기준일 확인 → 일정 뽑기 → 확인함. 자동 저장하지 않는다.
 * 사용자가 "이 기준일로 일정 뽑기"를 누르기 전에는 아무것도 보내지 않는다.
 */
export default function ShareIntakePanel({ session, intake, devPaste }) {
  if (!session) return devPaste ? <DevPaste intake={intake} /> : null;
  const s = session;
  const busy = s.state === "extracting";
  return (
    <div className="panel" aria-live="polite">
      {s.state === "rejected" && <>
        <p className="note err">{s.rejectMessage}</p>
        <div className="actions"><button onClick={() => intake.dismiss()}>닫기</button></div>
      </>}
      {(s.state === "preview" || s.state === "extracting" || s.state === "failed") && <>
        <p className="note">받은 글이에요. 다른 사람 이름·연락처가 섞여 있을 수 있어요. 필요 없는 부분은 지운 뒤 뽑아 주세요.</p>
        <textarea aria-label="받은 글" value={s.text} disabled={busy} rows={6} onChange={(e) => intake.setText(e.target.value)} />
        {s.truncated && <p className="note err">글이 길어 앞 {INTAKE_LIMITS.maxTextChars.toLocaleString()}자만 읽어요.</p>}
        <label>기준일(“내일”, “다음 주 화” 같은 말의 기준)
          <input type="date" value={s.referenceDate} disabled={busy} onChange={(e) => intake.setReference(e.target.value)} />
        </label>
        <p className="note">{s.referenceSource === "receipt" ? "받은 날이 기본이에요. 글이 쓰인 날이 다르면 바꿔 주세요." : "직접 고른 기준일이에요."}</p>
        {s.dates.length > 0 && <ul className="note">
          {s.dates.map((d, i) => <li key={i}>“{d.expr}” → {d.date ? fmtDay(d.date) : "날짜 모름"}{d.unsure ? " · 애매" : ""}</li>)}
        </ul>}
        {s.state === "failed" && <p className="note err">{s.error?.message}</p>}
        <div className="actions">
          {s.state === "failed"
            ? <button className="primary" onClick={() => intake.retry()}>다시 시도</button>
            : <button className="primary" disabled={busy || !s.text.trim()} onClick={() => intake.confirm()}>{busy ? "뽑는 중…" : "이 기준일로 일정 뽑기"}</button>}
          <button onClick={() => intake.cancel()}>취소</button>
        </div>
      </>}
      {s.state === "done" && <>
        <p className="note">{s.result?.added ? `일정 ${s.result.added}건을 확인 대기에 올렸어요. 고치고 ‘등록’을 눌러야 달력에 들어가요.`
          : s.result?.skipped ? "이미 확인 대기에 있는 일정이에요." : "찾은 일정이 없어요."} 받은 글은 지웠어요.</p>
        {s.cleanup === "failed" && <p className="note err">임시 내용 정리에 실패했어요. 앱을 다시 열면 다시 정리해요.</p>}
        <div className="actions"><button onClick={() => intake.dismiss()}>닫기</button></div>
      </>}
      {(s.state === "cancelled" || s.state === "expired") && <>
        <p className="note">{s.state === "expired" ? "시간이 지나 받은 글을 지웠어요. 다시 공유해 주세요." : "취소했어요. 받은 글은 지웠어요."}</p>
        <div className="actions"><button onClick={() => intake.dismiss()}>닫기</button></div>
      </>}
    </div>
  );
}

/** 웹(개발용) 입구: 공유 시트 대신 붙여넣기로 같은 세션 흐름을 시험한다. */
function DevPaste({ intake }) {
  const [text, setText] = useState("");
  return (
    <div className="panel">
      <p className="note">개발용: 공유 받은 글 대신 붙여넣어 시험해요. 폰에서는 다른 앱의 ‘공유’에서 일정모아를 고르면 열려요.</p>
      <textarea aria-label="붙여넣기" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="actions"><button disabled={!text.trim()} onClick={() => { void intake.open({ origin: "paste", items: [{ type: "text", text }] }); setText(""); }}>미리보기</button></div>
    </div>
  );
}
