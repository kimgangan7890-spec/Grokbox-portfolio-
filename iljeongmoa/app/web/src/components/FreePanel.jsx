import { staleLabel, MEMBER_STATUS, QUICK_WINDOWS, MIN_LENGTH_RANGE, MIN_LENGTH_UNIT } from "../lib/free/freeTime.js";
import { dayLabel, durationLabel, LEGEND } from "../lib/free/freeView.js";

/*
 * 방 상세의 "함께 비는 시간"(PRD 4.9, FREE-1~4, 13.3). 상태·계산은 roomsController(freeView())가 갖고, 이 컴포넌트는 그리기만 한다.
 * 격자와 목록은 같은 계산 결과에서 나온다. 칸은 색·패턴·글자(빔/바/?/짧) 세 가지로 구별하고, 화면 읽기에는 목록이 격자보다 먼저 읽힌다(FREE-4).
 * 칸·목록 행을 누르면 고른 시간이 기억되고, "이 시간으로 약속 정하기"가 4.10 약속 확정 시트(MeetupSheet)를 연다(5.12·5.13).
 * 데이터: roomsController가 방 상세가 보일 때만 freeBusy·members 리스너를 붙여 setFreeBusyDocs로 넣는다(SYNC-2, 11.2). 이 컴포넌트는 구독하지 않는다.
 */

const LENGTHS = [30, 60, 90, 120];
const PERIODS = [["thisWeek", "이번 주"], ["nextWeek", "다음 주"], ["custom", "직접 고르기"]];
const DAYS = [["all", "매일"], ["weekdays", "평일만"], ["weekend", "주말만"]];
const QUICK = [["morning", "아침"], ["day", "낮"], ["evening", "저녁"]];
const HALF_HOURS = Array.from({ length: 49 }, (_, i) => i * 30);
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const sameWindow = (w, q) => w.startMin === q.startMin && w.endMin === q.endMin;

export function requestText(roomName) {
  return `'${roomName}' 방에서 내 시간표를 공유했어요. 공유해 주면 함께 비는 시간을 찾을 수 있어요.`;
}

export default function FreePanel({ s, a, copy = null }) {
  const v = a.freeView();
  const d = s.detail;
  if (!v || !d) return null;
  const f = s.free;
  const { result, grid } = v;
  const sum = result.summary;
  const me = d.me;
  const roomName = d.room.name;

  return (
    <div className="free" data-testid="free-panel">
      {!f.connected && (
        <p className="banner warn" role="status" data-testid="free-offline">
          연결 끊김 · 마지막 갱신 {v.lastUpdateMin == null ? "알 수 없음" : v.lastUpdateMin < 1 ? "방금" : `${v.lastUpdateMin}분 전`}
        </p>
      )}
      {v.othersSharing === 0 ? <AloneNotice roomName={roomName} copy={copy} /> : (
        <>
          <div data-testid="free-basis">
            <p><strong>{v.basis}</strong>{sum.targetCount > 0 && !sum.allConfirmed && <> <span className="chip warn" data-testid="free-not-all">전원 확인 아님</span></>}</p>
          </div>
          <Filters f={f} a={a} v={v} />
          <Targets d={d} f={f} a={a} result={result} />
          {f.picked && (
            <p className="banner" role="status" data-testid="free-picked">
              {f.picked.text} 선택했어요. <button className="small primary" data-testid="free-open-meetup" onClick={() => a.openMeetupSheet()}>이 시간으로 약속 정하기</button> <button className="small" onClick={() => a.clearFreeSlot()}>선택 해제</button>
            </p>
          )}
          {result.reason === "noTargets" && <p className="empty" data-testid="free-no-targets">계산할 멤버를 한 명 이상 골라 주세요.</p>}
          {v.empty && <EmptyNotice a={a} f={f} />}
          {result.ok && (
            <>
              <div className="seg seg-sm" role="group" aria-label="보기 방식">
                <button type="button" aria-pressed={f.view === "grid"} onClick={() => a.setFreeView("grid")}>격자로 보기</button>
                <button type="button" aria-pressed={f.view === "list"} onClick={() => a.setFreeView("list")}>목록으로 보기</button>
              </div>
              {v.clamped && <p className="note" data-testid="free-clamped">공유 기간 안으로 조회 기간을 줄였어요.</p>}
              {/* FREE-4: 화면 읽기는 목록을 먼저 읽는다. 격자가 보이는 동안에는 화면에서만 숨긴 같은 목록을 앞에 둔다. */}
              {f.view === "grid" && <FreeList v={v} a={a} srOnly />}
              {f.view === "grid" ? <Grid grid={grid} a={a} /> : <FreeList v={v} a={a} />}
              {!!v.unknown.length && (
                <div data-testid="free-unknown">
                  <h3>정보 없음</h3>
                  <p className="note">공유 기간 밖이라 빈 시간으로 세지 않았어요.</p>
                  <ul className="free-list">{v.unknown.map((u) => <li key={u.key}><span className="free-cell unknown" aria-hidden="true">?</span><span>{u.text}</span></li>)}</ul>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

function AloneNotice({ roomName, copy }) {
  return (
    <div data-testid="free-alone">
      <p className="empty">다른 멤버가 공유를 시작하면 함께 비는 시간이 보여요.</p>
      {copy && <button onClick={() => copy(requestText(roomName))}>공유 요청 문구 복사</button>}
    </div>
  );
}

function EmptyNotice({ a, f }) {
  return (
    <div className="panel" data-testid="free-empty">
      <p><strong>조건에 맞는 시간이 없어요.</strong></p>
      <div className="actions">
        <button disabled={f.filters.minLength <= MIN_LENGTH_RANGE[0]} onClick={() => a.relaxFree("shorter")}>최소 길이 줄이기</button>
        <button disabled={f.filters.dayWindow.startMin === 0 && f.filters.dayWindow.endMin === 1440} onClick={() => a.relaxFree("wider")}>시간대 넓히기</button>
        <button onClick={() => a.relaxFree("targets")}>대상 빼기</button>
      </div>
    </div>
  );
}

function Filters({ f, a, v }) {
  const w = f.filters.dayWindow;
  const range = v.range;
  const onStart = (e) => { const startMin = Number(e.target.value); a.setFreeFilters({ dayWindow: { startMin, endMin: Math.max(w.endMin, startMin + 30) } }); };
  const onEnd = (e) => { const endMin = Number(e.target.value); a.setFreeFilters({ dayWindow: { startMin: Math.min(w.startMin, endMin - 30), endMin } }); };
  const onLen = (e) => { const n = Number(e.target.value); if (Number.isFinite(n)) a.setFreeFilters({ minLength: n }); };
  return (
    <div className="free-filters panel" data-testid="free-filters">
      <div className="row" role="group" aria-label="기간">
        {PERIODS.map(([k, label]) => <button type="button" key={k} aria-pressed={f.period.kind === k} onClick={() => a.setFreePeriod({ kind: k })}>{label}</button>)}
      </div>
      {f.period.kind === "custom" && (
        <div className="row">
          <label>시작일<input type="date" value={f.period.fromDate} onChange={(e) => a.setFreePeriod({ kind: "custom", fromDate: e.target.value })} /></label>
          <label>끝일<input type="date" value={f.period.toDate} onChange={(e) => a.setFreePeriod({ kind: "custom", toDate: e.target.value })} /></label>
        </div>
      )}
      <p className="note" data-testid="free-range">{range.to > range.from ? `${dayLabel(dayKeyOf(range.from))} ~ ${dayLabel(dayKeyOf(range.to - 1))}` : "조회할 기간이 없어요"}</p>
      <div className="row" role="group" aria-label="최소 길이">
        {LENGTHS.map((m) => <button type="button" key={m} aria-pressed={f.filters.minLength === m} onClick={() => a.setFreeFilters({ minLength: m })}>{durationLabel(m)}</button>)}
        <label>직접(분)
          <input key={f.filters.minLength} type="number" inputMode="numeric" min={MIN_LENGTH_RANGE[0]} max={MIN_LENGTH_RANGE[1]} step={MIN_LENGTH_UNIT} defaultValue={f.filters.minLength} onBlur={onLen} />
        </label>
      </div>
      <div className="row" role="group" aria-label="시간대">
        {QUICK.map(([k, label]) => <button type="button" key={k} aria-pressed={sameWindow(w, QUICK_WINDOWS[k])} onClick={() => a.quickWindow(k)}>{label} {hhmm(QUICK_WINDOWS[k].startMin).slice(0, 2)}~{hhmm(QUICK_WINDOWS[k].endMin).slice(0, 2)}</button>)}
        <label>시작<select value={w.startMin} onChange={onStart}>{HALF_HOURS.slice(0, 48).map((m) => <option key={m} value={m}>{hhmm(m)}</option>)}</select></label>
        <label>끝<select value={w.endMin} onChange={onEnd}>{HALF_HOURS.slice(1).map((m) => <option key={m} value={m}>{hhmm(m)}</option>)}</select></label>
      </div>
      <div className="row" role="group" aria-label="요일">
        {DAYS.map(([k, label]) => <button type="button" key={k} aria-pressed={f.filters.days === k} onClick={() => a.setFreeFilters({ days: k })}>{label}</button>)}
      </div>
    </div>
  );
}

function dayKeyOf(min) {
  const d = new Date(min * 60000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 대상 멤버(FREE-2): 체크박스. 미공유는 비활성 + "공유 안 함", 오래된 정보는 "n일 전 정보"와 끄기 버튼. */
function Targets({ d, f, a, result }) {
  const byUid = new Map(result.members.map((m) => [m.uid, m]));
  const hasStale = result.members.some((m) => m.stale && (m.status === MEMBER_STATUS.INCLUDED || m.status === MEMBER_STATUS.STALE_EXCLUDED));
  return (
    <div data-testid="free-targets">
      <button type="button" aria-expanded={f.targetsOpen} onClick={() => a.toggleFreeTargets()}>
        대상 멤버 {result.summary.targetCount}/{result.summary.memberCount}명 {f.targetsOpen ? "접기" : "고르기"}
      </button>
      {f.targetsOpen && (
        <div className="panel">
          <ul className="task-list">
            {d.members.map((m) => {
              const info = byUid.get(m.uid);
              const st = info?.status;
              const off = st === MEMBER_STATUS.NOT_SHARING;
              const checked = st === MEMBER_STATUS.INCLUDED;
              return (
                <li key={m.uid} className="task-item" data-status={st}>
                  <label className="free-check">
                    <input type="checkbox" checked={checked} disabled={off} onChange={() => a.toggleFreeTarget(m.uid)} />
                    <span>{m.displayName || "이름 없음"}{m.uid === d.me?.uid ? " (나)" : ""}</span>
                  </label>
                  {off && <span className="chip">공유 안 함</span>}
                  {info?.stale && <span className="chip warn">{staleLabel(info.ageDays) || "오래된 정보"}</span>}
                  {st === MEMBER_STATUS.UNREADABLE && <span className="chip warn">정보 오류</span>}
                  {st === MEMBER_STATUS.NO_DATA && <span className="chip warn">정보 아직 없음</span>}
                </li>
              );
            })}
          </ul>
          {hasStale && (
            <label className="free-check">
              <input type="checkbox" checked={f.excludeStale} onChange={(e) => a.setFreeExcludeStale(e.target.checked)} />
              <span>오래된 정보는 계산에서 빼기</span>
            </label>
          )}
        </div>
      )}
    </div>
  );
}

/** 텍스트 목록(S-14). srOnly면 화면에서만 숨기고 화면 읽기에는 읽힌다(누를 수 있는 버튼 없이 같은 글). */
function FreeList({ v, a, srOnly = false }) {
  const items = v.list;
  if (srOnly) {
    return (
      <ol className="sr-only" data-testid="free-list-sr" aria-label="함께 비는 시간 목록">
        {items.map((i) => <li key={i.key}>{i.label}</li>)}
        {!items.length && <li>조건에 맞는 시간이 없어요</li>}
      </ol>
    );
  }
  return (
    <ol className="free-list" data-testid="free-list" aria-label="함께 비는 시간 목록">
      {items.map((i) => (
        <li key={i.key} data-start={i.start}>
          <button type="button" className="link" onClick={() => a.selectFreeSlot(i.start)}>{i.text}</button>
          <span className="chip">{i.targetCount}명 기준</span>
          <button type="button" className="small" data-testid="free-row-meetup" onClick={() => a.openMeetupSheet(i.start)}>이 시간으로 약속 정하기</button>
          {i.soft && <span className="chip warn">전원 확인 아님</span>}
          {!!i.stale.length && <span className="chip warn">오래된 정보 포함({i.stale.join(", ")})</span>}
        </li>
      ))}
      {!items.length && <li className="empty">조건에 맞는 시간이 없어요</li>}
    </ol>
  );
}

/** 주간 격자(4.9): 날짜별 표. 줄 = 모두 + 멤버, 칸 = 30분. */
function Grid({ grid, a }) {
  if (!grid) return <p className="empty" data-testid="free-grid-empty">보여 줄 칸이 없어요.</p>;
  return (
    <div data-testid="free-grid">
      {grid.days.map((day) => (
        <section key={day.dayKey} data-day={day.dayKey}>
          <h3>{day.label}</h3>
          <div className="free-scroll" tabIndex={0} role="region" aria-label={`${day.label} 격자`}>
            <table className="free-grid">
              <thead>
                <tr><th scope="col"><span className="sr-only">멤버</span></th>{day.columns.map((c) => <th scope="col" key={c.start} aria-hidden="true">{c.label.endsWith(":00") ? c.label.slice(0, 2) : ""}</th>)}</tr>
              </thead>
              <tbody>
                {day.rows.map((row) => (
                  <tr key={row.key} data-row={row.uid ?? "all"}>
                    <th scope="row">{row.name}{row.isMe ? " (나)" : ""}{row.stale && <> <span className="chip warn">{row.stale}</span></>}</th>
                    {row.cells.map((c, i) => (
                      <td key={c.key}>
                        {c.slotStart != null
                          ? <button type="button" className={`free-cell ${c.state}`} data-state={c.state} aria-label={c.label} onClick={() => a.selectFreeSlot(c.slotStart)}><span aria-hidden="true">{c.glyph}</span></button>
                          : <span className={`free-cell ${c.state}`} data-state={c.state} role="img" aria-label={c.label}><span aria-hidden="true">{c.glyph}</span>
                            {/* 5.10: 제목을 공개한 블록은 제목 글자(블록의 첫 칸에만). 바쁨만 공개한 블록에는 title이 없어 아무 글자도 그리지 않는다. */}
                            {c.title && row.cells[i - 1]?.title !== c.title && <span className="free-title" aria-hidden="true" style={{ fontSize: 10, whiteSpace: "nowrap" }}>{c.title}</span>}
                          </span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      <ul className="free-legend" aria-label="칸 설명">
        {LEGEND.map((l) => <li key={l.state}><span className={`free-cell ${l.state}`} aria-hidden="true">{l.glyph}</span>{l.text}</li>)}
      </ul>
    </div>
  );
}
