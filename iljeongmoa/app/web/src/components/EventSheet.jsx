import { useEffect, useRef, useState } from "react";
import { DOW, SRC, fmtDay, hhmm, normDate, uid } from "../lib/time.js";
import { calendarDay } from "../lib/calendarDay.js";
import { eventDraft, eventEditFields } from "../lib/eventEdit.js";
import { isEventHidden, setEventHidden, pruneHiddenIds } from "../lib/wallpaperPrivacy.js";
import { MISSING_TRAVEL, TRAVEL_MODES, travelQuality, travelQualityLabel } from "../lib/travel.js";

/**
 * 일정 시트. ev 가 있으면 수정, 없으면 직접 입력(새 일정).
 * 화면에 없는 필드(bring, bringDone 등)는 수정해도 그대로 보존한다.
 */
export default function EventSheet({ ev, dateKey, data, ctx, commit, onClose }) {
  const isNew = !ev;
  const [f, setF] = useState(() => eventDraft(ev, dateKey));
  const dirty = useRef(new Set());
  const [err, setErr] = useState("");
  const [armed, setArmed] = useState(false);
  const first = useRef(null);
  const set = (k) => (e) => {
    dirty.current.add(k);
    setF((p) => ({ ...p, [k]: e.target.value }));
  };

  useEffect(() => {
    first.current?.focus();
    const esc = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const previewKey = ev?.recur ? dateKey : normDate(f.date) || dateKey;
  let preview = null;
  try { preview = { ...(ev || { id: "draft" }), ...eventEditFields(ev, f, dirty.current, ctx.now) }; }
  catch { /* 입력 중 잘못된 숫자는 저장할 때 안내한다. */ }
  const previewEvents = ev ? data.events.map((e) => e.id === ev.id ? preview : e).filter(Boolean)
    : [...data.events, ...(preview ? [preview] : [])];
  const row = preview && calendarDay(previewKey, { ...ctx, settings: data.settings, events: previewEvents }).occurrences
    .find((r) => r.date === previewKey && r.eventId === preview.id);
  const dm = row?.leaveAt;

  const save = () => {
    const title = f.title.trim();
    const date = ev?.recur ? null : normDate(f.date);
    if (!title) return setErr("제목을 입력하세요.");
    if (!ev?.recur && !date) return setErr("날짜를 고르세요.");
    let fields;
    try { fields = eventEditFields(ev, f, dirty.current, Date.now()); }
    catch (error) { return setErr(error.message); }
    if (isNew) {
      commit((s) => ({ ...s, events: [...s.events, { id: uid(), source: "manual", bring: [], bringDone: [], ...fields, date }] }));
    } else {
      commit((s) => ({ ...s, events: s.events.map((x) => (x.id === ev.id ? { ...x, ...fields } : x)) }));
    }
    onClose();
  };
  const skipDay = () => {
    commit((s) => ({ ...s, events: s.events.map((x) => (x.id === ev.id ? { ...x, recur: { ...x.recur, skip: [...(x.recur.skip || []), dateKey] } } : x)) }));
    onClose();
  };
  const del = () => {
    if (!armed) return setArmed(true);
    // WP-10: 지워진 일정의 id는 가리기 목록에서도 뺀다.
    commit((s) => pruneHiddenIds({ ...s, events: s.events.filter((x) => x.id !== ev.id) }));
    onClose();
  };

  return (
    <div className="sheet-bg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheetTitle">
        <h3 id="sheetTitle">{isNew ? "일정 직접 입력" : "일정 수정"}</h3>
        <label>제목<input ref={first} value={f.title} onChange={set("title")} placeholder="예: 팀플 회의" /></label>
        {ev?.recur ? (
          <p className="note">매주 {DOW[ev.recur.dow]}요일 · {ev.recur.from} ~ {ev.recur.until} (수정하면 모든 반복에 적용돼요)</p>
        ) : (
          <label>날짜<input type="date" value={f.date} onChange={set("date")} /></label>
        )}
        <div className="row">
          <label>시작<input type="time" value={f.start} onChange={set("start")} /></label>
          <label>끝<input type="time" value={f.end} onChange={set("end")} /></label>
        </div>
        <p className="note">시간을 비우면 종일 일정이에요.</p>
        <label>장소·주소<input value={f.location} onChange={set("location")} /></label>
        <label>이동 시간(분)<input type="number" min="0" max="600" step="1" value={f.travel} onChange={set("travel")} placeholder="비우면 출발 계산 안 함" /></label>
        <label>이동 수단<select value={f.travelMode} onChange={set("travelMode")}>
          <option value="">{TRAVEL_MODES.find(([key]) => key === data.settings.departure?.mode)?.[1] || "기본 수단 미설정"}</option>
          {TRAVEL_MODES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        {preview && <p className="note">{travelQuality(preview) === "none" ? MISSING_TRAVEL : travelQualityLabel(preview, ctx.now)}</p>}
        {dm != null && <p className="note">출발 {hhmm(dm)} (이동 {row.travelMin}분 + 여유 {row.bufferMin}분)</p>}
        <label>무슨 일정인지<textarea value={f.detail} onChange={set("detail")} placeholder="누구와, 무엇을, 왜 하는지" /></label>
        <label>메모<input value={f.note} onChange={set("note")} /></label>
        {!isNew && <p className="note">출처: {SRC[ev.source] || "기타"}</p>}
        {/* WP-10: 일정 단위(반복 전체)로 배경화면에서 가린다. 바꾸는 즉시 스냅샷을 다시 쓴다. 새 일정은 등록 후 설정. */}
        {!isNew && <label><input type="checkbox" checked={isEventHidden(data, ev.id)}
          onChange={(e) => commit((s) => setEventHidden(s, ev.id, e.target.checked))} /> 배경화면에서 가리기</label>}
        <p className="note err">{err}</p>
        <div className="actions">
          <button className="primary" onClick={save}>{isNew ? "등록" : "저장"}</button>
          {ev?.recur && <button onClick={skipDay}>{fmtDay(dateKey)}만 빼기</button>}
          {!isNew && <button className="danger" onClick={del}>{armed ? "한 번 더 누르면 삭제" : ev.recur ? "반복 전체 삭제" : "삭제"}</button>}
          <button onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
}
