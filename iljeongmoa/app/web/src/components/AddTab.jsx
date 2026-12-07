import { useState } from "react";
import { DOW, SRC, ymd, day0, normTime, normDate, uid, inputSource } from "../lib/time.js";
import { rebaseCandidate } from "../lib/intake/shareIntake.js";

// L-1(18.3): 공유 받기 패널(ShareIntakePanel)·이동 시간 칸·비활성 자동 가져오기 버튼(에브리타임·메일)을 화면에서 뺐다
// (REMOVE-1·3·4). TODO(P0-6): 비서 입력창·마이크 버튼·확인 카드(S-07·S-08)를 이 탭 위쪽에 붙인다.
export default function AddTab({ data, ctx, commit, selKey, openSheet }) {
  const tKey = ymd(day0(ctx.now));
  const n = data.pending.length;
  return (
    <section>
      <h2>직접 입력</h2>
      <div className="panel">
        <p className="note">제목·날짜·시간을 적어 바로 달력에 등록해요.</p>
        <div className="actions"><button className="primary" onClick={() => openSheet(null, selKey)}>일정 직접 입력</button></div>
      </div>

      <h2>확인 대기 {n ? `${n}건` : ""}</h2>
      <div className="pending">
        {n === 0 && <p className="empty">추출된 일정이 여기 올라와요. 고치고 ‘등록’을 눌러야 달력에 들어가요.</p>}
        {data.pending.map((p) => <PendingCard key={p.id} p={p} tKey={tKey} commit={commit} />)}
      </div>
    </section>
  );
}

function PendingCard({ p, tKey, commit }) {
  const [err, setErr] = useState("");
  const patch = (o) => commit((s) => ({ ...s, pending: s.pending.map((x) => (x.id === p.id ? { ...x, ...o } : x)) }));
  const drop = () => commit((s) => ({ ...s, pending: s.pending.filter((x) => x.id !== p.id) }));
  const register = () => {
    const title = (p.title || "").trim();
    if (!title) return setErr("제목을 입력하세요.");
    if (!p.recur && !p.date) return setErr("날짜를 고르세요.");
    if (p.timeUnsure && !p.start) return setErr("시작 시각을 골라 주세요.");
    const ev = {
      id: uid(), title, detail: (p.detail || "").trim() || null, start: p.start || null, end: p.end || null,
      location: (p.location || "").trim() || null, note: p.note || null, source: inputSource(p.source),
      bring: p.bring || [], bringDone: [],
    };
    if (p.recur) ev.recur = { dow: p.recur.dow, from: p.recur.from, until: p.recur.until, skip: [] };
    else ev.date = p.date;
    commit((s) => ({ ...s, events: [...s.events, ev], pending: s.pending.filter((x) => x.id !== p.id) }));
  };
  return (
    <div className={`pcard${p.unsure ? " unsure" : ""}`}>
      <div className="meta">
        <span className={`chip src-${p.source || "other"}`}>{SRC[p.source] || "기타"}</span>
        {p.received && !p.dateExpr && <span>받은 날 {p.received}</span>}
        {p.unsure && <span className="chip warn">해석 애매 · 확인 필요</span>}
        {p.timeUnsure && <span className="chip warn">오전·오후를 포함해 시작 시각을 골라 주세요</span>}
        {p.date && p.date < tKey && <span className="chip warn">이미 지난 날짜</span>}
      </div>
      {p.dateExpr && (
        <label>기준일(받은 날) · “{p.dateExpr}”
          <input type="date" value={p.received || ""} onChange={(e) => { const next = rebaseCandidate(p, e.target.value); if (next !== p) patch(next); }} />
        </label>
      )}
      <label>제목<input value={p.title || ""} onChange={(e) => patch({ title: e.target.value })} /></label>
      {p.recur ? (
        <div className="row">
          <label>요일
            <select value={p.recur.dow} onChange={(e) => patch({ recur: { ...p.recur, dow: +e.target.value } })}>
              {[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{DOW[d]}</option>)}
            </select>
          </label>
          <p className="note">매주 · {p.recur.from} ~ {p.recur.until}</p>
        </div>
      ) : (
        <label>날짜<input type="date" value={p.date || ""} onChange={(e) => patch({ date: normDate(e.target.value) })} /></label>
      )}
      <div className="row">
        <label>시작<input type="time" value={p.start || ""} onChange={(e) => patch({ start: normTime(e.target.value), timeUnsure: !e.target.value && p.timeUnsure })} /></label>
        <label>끝<input type="time" value={p.end || ""} onChange={(e) => patch({ end: normTime(e.target.value) })} /></label>
      </div>
      <label>무슨 일정인지<textarea value={p.detail || ""} onChange={(e) => patch({ detail: e.target.value })} /></label>
      <label>장소·주소<input value={p.location || ""} onChange={(e) => patch({ location: e.target.value })} /></label>
      {p.note && <div className="why">근거: {p.note}</div>}
      <p className="note err">{err}</p>
      <div className="actions"><button className="primary" onClick={register}>등록</button><button onClick={drop}>버리기</button></div>
    </div>
  );
}
