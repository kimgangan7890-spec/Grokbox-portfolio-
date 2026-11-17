import { useCallback, useEffect, useRef, useState } from "react";
import { devMeetingClient, devAuth, DEV_USERS } from "../lib/meeting/devBackend.js";
import { describeMeetingError, newerMeeting, routeReady, POLICY } from "../lib/meeting/contract.js";
import { zonedToUtc, utcToZoned, formatInZone, draftFromEvent, inviteShareText } from "../lib/meeting/meetingClient.js";
import { newRequestId } from "../lib/functionsClient.js";
import MeetingLivePanel from "./MeetingLivePanel.jsx";

/*
 * P0-A 방 관리와 P0-B 위치·출발·시간표 패널. 생성·참여만으로 개인 일정을 추가하지 않는다.
 * 개인 일정 반영은 패널의 명시 확인을 거친다. 위치는 개발용 모의 어댑터만 사용한다.
 */
const STATUS_TEXT = { draft: "초안(시각 미정)", active: "진행 예정", ended: "끝남", cancelled: "취소됨", deletionPending: "삭제 중", deleted: "삭제됨" };
const ZONES = ["Asia/Seoul"]; // TODO(DQ-23): 시간대 선택 범위 미정. 기기 시간대가 다르면 함께 보인다.
const deviceZone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return null; } })();
const zoneOptions = [...new Set([...ZONES, deviceZone].filter(Boolean))];

const FIELD_LABEL = { title: "모임 이름", startAt: "약속 시각", endAt: "끝", timezone: "시간대", name: "목적지", address: "주소",
  meetingPoint: "만날 지점", lat: "좌표", nickname: "닉네임", patch: "변경", transferTo: "넘길 사람" };

function ErrorNote({ error }) {
  if (!error) return null;
  const d = describeMeetingError(error);
  const field = d.field ? FIELD_LABEL[d.field.split(".").pop()] ?? null : null;
  return <p className="note err" role="alert">{d.e ? `[${d.e}] ` : ""}{field ? `${field}: ` : ""}{d.message}</p>;
}

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = useCallback(async (fn) => {
    setBusy(true); setError(null);
    try { return await fn(); } catch (e) { setError(e); return null; } finally { setBusy(false); }
  }, []);
  return { busy, error, setError, run };
}

/** 같은 입력이면 같은 요청 ID를 유지해 재시도가 중복 생성이 되지 않게 한다. 입력이 바뀌면 새 ID. */
function useRequestId(deps) {
  const ref = useRef(newRequestId());
  const key = JSON.stringify(deps);
  const last = useRef(key);
  if (last.current !== key) { last.current = key; ref.current = newRequestId(); }
  return ref;
}

function Destination({ d }) {
  if (!d) return <span>목적지 미정</span>;
  return <span>{d.name}{d.address ? ` · ${d.address}` : ""}{d.meetingPoint ? ` · 만날 곳: ${d.meetingPoint}` : ""}</span>;
}

function CreateForm({ events, onDone, onCancel }) {
  const [f, setF] = useState({ title: "", date: "", time: "", endTime: "", timezone: zoneOptions[0], name: "", address: "", meetingPoint: "", nickname: "" });
  const [from, setFrom] = useState({ id: "", title: true, time: true, place: false });
  const { busy, error, setError, run } = useAction();
  const req = useRequestId(f);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const candidates = events.filter((e) => e.date && !e.recur).slice(-30);
  const pull = () => {
    const ev = events.find((e) => e.id === from.id);
    const d = draftFromEvent(ev, from); // 고른 필드만 화면 입력으로 복사(서버로 바로 보내지 않음)
    setF((x) => ({ ...x, ...(d.title ? { title: d.title } : {}), ...(d.date ? { date: d.date, time: d.time } : {}),
      ...(d.destination ? { name: d.destination.name } : {}) }));
  };
  const submit = () => run(async () => {
    const startAt = zonedToUtc(f.date, f.time, f.timezone);
    const endAt = f.endTime && f.date ? zonedToUtc(f.date, f.endTime, f.timezone) : null;
    if (Number.isNaN(startAt) || Number.isNaN(endAt) || (f.date && !f.time) || (!f.date && f.time)) {
      setError({ code: "INVALID_ARGUMENT", details: { field: "startAt", reason: "required" } }); return;
    }
    const destination = f.name.trim() ? { provider: "manual", name: f.name, address: f.address, meetingPoint: f.meetingPoint || null } : null;
    const r = await devMeetingClient.createMeeting({ title: f.title, startAt, endAt, timezone: f.timezone, destination,
      nickname: f.nickname || undefined, requestId: req.current });
    onDone(r.meeting.meetingId);
  });
  return (
    <div className="panel">
      <h2>모임 만들기</h2>
      {candidates.length > 0 && (
        <div className="row">
          <label>기존 일정에서 가져오기<select value={from.id} onChange={(e) => setFrom((x) => ({ ...x, id: e.target.value }))}>
            <option value="">선택 안 함</option>
            {candidates.map((e) => <option key={e.id} value={e.id}>{e.date} {e.start || ""} {e.title}</option>)}
          </select></label>
          {["title", "time", "place"].map((k) => (
            <label key={k} style={{ flexDirection: "row", alignItems: "center", flex: "0 0 auto" }}>
              <input type="checkbox" checked={from[k]} onChange={(e) => setFrom((x) => ({ ...x, [k]: e.target.checked }))} />
              {{ title: "제목", time: "시각", place: "장소" }[k]}
            </label>
          ))}
          <button className="small" disabled={!from.id} onClick={pull}>입력칸에 넣기</button>
        </div>
      )}
      <p className="note">고른 항목만 입력칸에 복사해요. 메모·준비물은 보내지 않아요.</p>
      <label>모임 이름<input value={f.title} maxLength={POLICY.titleMax} onChange={set("title")} placeholder="예: 팀플 회의" /></label>
      <div className="row">
        <label>날짜<input type="date" value={f.date} onChange={set("date")} /></label>
        <label>약속 시각<input type="time" value={f.time} onChange={set("time")} /></label>
        <label>끝(선택)<input type="time" value={f.endTime} onChange={set("endTime")} /></label>
      </div>
      <label>시간대<select value={f.timezone} onChange={set("timezone")}>{zoneOptions.map((z) => <option key={z}>{z}</option>)}</select></label>
      {/* TODO(DQ-23): 날짜·시각을 비우면 초안으로 만든다(PRD 제안). 초안은 공유·출발 계산을 하지 않는다. */}
      <p className="note">날짜·시각을 비우면 초안으로 만들어요. 나중에 정할 수 있어요.</p>
      {/* TODO(DQ-22·DQ-40): 장소 검색·지도 핀은 제공자 결정 뒤. 지금은 직접 입력(좌표 없음 → 경로 계산 준비 안 됨). */}
      <label>목적지(비우면 나중에 정하기)<input value={f.name} maxLength={POLICY.textMax} onChange={set("name")} placeholder="예: 중앙도서관" /></label>
      {f.name && <div className="row">
        <label>주소<input value={f.address} maxLength={POLICY.textMax} onChange={set("address")} /></label>
        <label>만날 지점 메모<input value={f.meetingPoint} maxLength={POLICY.textMax} onChange={set("meetingPoint")} placeholder="예: 1층 정문" /></label>
      </div>}
      <label>내 닉네임(다른 참여자에게 보여요)<input value={f.nickname} maxLength={POLICY.nicknameMax} onChange={set("nickname")} placeholder="주최자" /></label>
      <p className="note">만들기만으로 위치를 공유하거나 내 시간표에 추가하지 않아요.</p>
      <ErrorNote error={error} />
      <div className="row">
        <button className="primary" disabled={busy || !f.title.trim()} onClick={submit}>{busy ? "만드는 중…" : error ? "다시 시도" : "만들기"}</button>
        <button onClick={onCancel}>취소</button>
      </div>
    </div>
  );
}

function JoinForm({ initialCode, onDone, onCancel }) {
  const [code, setCode] = useState(initialCode || "");
  const [nickname, setNickname] = useState("");
  const { busy, error, run } = useAction();
  const req = useRequestId([code, nickname]);
  const submit = () => run(async () => {
    const r = await devMeetingClient.joinByInvite({ code, nickname, requestId: req.current });
    onDone(r.meeting.meetingId);
  });
  return (
    <div className="panel">
      <h2>모임 참여하기</h2>
      <label>초대 코드 또는 링크<input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} /></label>
      <label>내 닉네임(다른 참여자에게 보여요)<input value={nickname} maxLength={POLICY.nicknameMax} onChange={(e) => setNickname(e.target.value)} /></label>
      <p className="note">참여만으로 위치가 공유되거나 내 시간표에 추가되지 않아요. 참여 전에는 모임 내용을 볼 수 없어요.</p>
      <ErrorNote error={error} />
      <div className="row">
        <button className="primary" disabled={busy || !code.trim() || !nickname.trim()} onClick={submit}>{busy ? "참여 중…" : "참여"}</button>
        <button onClick={onCancel}>취소</button>
      </div>
    </div>
  );
}

function EditForm({ meeting, onSaved, onCancel }) {
  const z = utcToZoned(meeting.startAt, meeting.timezone);
  const ze = utcToZoned(meeting.endAt, meeting.timezone);
  const d0 = meeting.destination;
  const [f, setF] = useState({ date: z.date, time: z.time, endTime: ze.time, name: d0?.name ?? "", address: d0?.address ?? "", meetingPoint: d0?.meetingPoint ?? "" });
  const [confirm, setConfirm] = useState(null);
  const { busy, error, setError, run } = useAction();
  const req = useRequestId([f, meeting.version]);
  const set = (k) => (e) => { setConfirm(null); setF((x) => ({ ...x, [k]: e.target.value })); };
  const build = () => {
    const startAt = zonedToUtc(f.date, f.time, meeting.timezone);
    const endAt = f.endTime && f.date ? zonedToUtc(f.date, f.endTime, meeting.timezone) : null;
    if (Number.isNaN(startAt) || Number.isNaN(endAt)) { setError({ code: "INVALID_ARGUMENT", details: { field: "startAt", reason: "required" } }); return; }
    const patch = {};
    if (startAt !== meeting.startAt || endAt !== meeting.endAt) Object.assign(patch, { startAt, endAt });
    const destination = f.name.trim() ? { provider: d0?.provider ?? "manual", placeId: d0?.placeId ?? null, name: f.name, address: f.address,
      meetingPoint: f.meetingPoint || null, lat: d0 && d0.name === f.name.trim() ? d0.lat : null, lng: d0 && d0.name === f.name.trim() ? d0.lng : null } : null;
    const same = (a, b) => (!a && !b) || (a && b && ["name", "address", "meetingPoint"].every((k) => (a[k] ?? "").trim() === (b[k] ?? "").trim()));
    if (!same(destination, d0)) patch.destination = destination;
    if (!Object.keys(patch).length) { setError({ code: "INVALID_ARGUMENT", details: { field: "patch", reason: "noChange" } }); return; }
    setError(null); setConfirm({ patch, startAt, endAt, destination });
  };
  const save = () => run(async () => {
    const r = await devMeetingClient.updateMeeting({ meetingId: meeting.meetingId, expectedVersion: meeting.version, patch: confirm.patch, requestId: req.current });
    onSaved(r.meeting);
  });
  return (
    <div className="panel">
      <h2>목적지·약속 시각 바꾸기</h2>
      <div className="row">
        <label>날짜<input type="date" value={f.date} onChange={set("date")} /></label>
        <label>약속 시각<input type="time" value={f.time} onChange={set("time")} /></label>
        <label>끝(선택)<input type="time" value={f.endTime} onChange={set("endTime")} /></label>
      </div>
      <label>목적지<input value={f.name} maxLength={POLICY.textMax} onChange={set("name")} /></label>
      <div className="row">
        <label>주소<input value={f.address} maxLength={POLICY.textMax} onChange={set("address")} /></label>
        <label>만날 지점 메모<input value={f.meetingPoint} maxLength={POLICY.textMax} onChange={set("meetingPoint")} /></label>
      </div>
      {confirm && (
        <div className="banner" role="status" aria-label="변경 전후 비교">
          <p className="note"><b>바꾸기 전</b> {formatInZone(meeting.startAt, meeting.timezone)} · <Destination d={d0} /></p>
          <p className="note"><b>바꾼 뒤</b> {formatInZone(confirm.startAt, meeting.timezone)} · <Destination d={confirm.destination} /></p>
          <p className="note">참여자에게 바뀐 사실이 보여요. 이전 도착 예상은 무효가 돼요.</p>
        </div>
      )}
      <ErrorNote error={error} />
      <div className="row">
        {!confirm ? <button className="primary" onClick={build}>확인</button>
          : <button className="primary" disabled={busy} onClick={save}>{busy ? "저장 중…" : "이대로 저장"}</button>}
        <button onClick={onCancel}>취소</button>
      </div>
    </div>
  );
}

function Detail({ meetingId, uid, data, commit, notificationStatus, onSettings, onBack, onGone }) {
  const [state, setState] = useState(null); // { meeting, members }
  const [invites, setInvites] = useState([]);
  const [issued, setIssued] = useState(null);
  const [editing, setEditing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [transferTo, setTransferTo] = useState("");
  const [msg, setMsg] = useState(null);
  const { busy, error, setError, run } = useAction();
  const m = state?.meeting;
  const owner = m?.myRole === "owner";

  const load = useCallback(() => run(async () => {
    const r = await devMeetingClient.getMeeting(meetingId);
    setState((s) => ({ meeting: newerMeeting(s?.meeting, r.meeting), members: r.members }));
    if (r.meeting.myRole === "owner") setInvites(await devMeetingClient.listInvites(meetingId));
  }), [meetingId, run]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (error?.code === "NOT_MEMBER") setState(null); }, [error]);

  const invite = () => run(async () => {
    const inv = await devMeetingClient.createInvite({ meetingId });
    setIssued(inv); setInvites(await devMeetingClient.listInvites(meetingId));
  });
  const share = async () => {
    const text = inviteShareText(issued, m);
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text); setMsg("초대 문구를 복사했어요. 직접 보내 주세요.");
    } catch { setMsg("공유하지 못했어요. 코드를 직접 알려 주세요."); }
  };
  const revoke = (inviteId) => run(async () => {
    await devMeetingClient.revokeInvite({ meetingId, inviteId });
    if (issued?.inviteId === inviteId) setIssued(null);
    setInvites(await devMeetingClient.listInvites(meetingId));
  });
  const leave = (ownerAction) => run(async () => {
    await devMeetingClient.leaveMeeting({ meetingId, ownerAction, transferTo: ownerAction === "transfer" ? transferTo : undefined });
    onGone();
  });

  if (!state) return (
    <div className="panel">
      {busy && <p className="note">불러오는 중…</p>}
      <ErrorNote error={error} />
      <button onClick={onBack}>목록으로</button>
    </div>
  );
  if (editing) return <EditForm meeting={m} onCancel={() => setEditing(false)}
    onSaved={(next) => { setEditing(false); setState((s) => ({ ...s, meeting: newerMeeting(s.meeting, next) })); setMsg("바꿨어요."); }} />;

  const others = state.members.filter((x) => x.role !== "owner");
  return (
    <div className="panel">
      <button className="link" onClick={onBack}>← 목록</button>
      <h2>{m.title}</h2>
      <p className="note"><b>상태</b> {STATUS_TEXT[m.status]} · 정보 버전 {m.version}</p>
      <p className="note"><b>약속 시각</b> {formatInZone(m.startAt, m.timezone)}{m.endAt ? ` ~ ${utcToZoned(m.endAt, m.timezone).time}` : ""}</p>
      <p className="note"><b>목적지</b> <Destination d={m.destination} />{m.destination && m.destination.lat === null ? " (경로 계산 준비 안 됨)" : ""}</p>
      {m.status === "draft" && <p className="note">초안이에요. 약속 시각을 정하기 전에는 출발 계산을 하지 않아요.</p>}
      {m.status === "active" && !routeReady(m) && <p className="note">경로 계산에 필요한 목적지 좌표가 없어요. 이동시간을 직접 입력할 수 있어요.</p>}
      <p className="note">마지막 변경: {m.changedBy === devAuth.uid() ? "나" : (state.members.find((x) => x.uid === m.changedBy)?.nickname ?? "다른 참여자")} · {formatInZone(m.updatedAt, m.timezone)}</p>

      <h3>참여자 {m.memberCount}/{m.capacity}명</h3>
      <ul className="agenda">{state.members.map((x) => <li key={x.uid}><span>{x.nickname}{x.role === "owner" ? " (주최자)" : ""}{x.uid === devAuth.uid() ? " · 나" : ""}</span></li>)}</ul>

      {owner && ["draft", "active"].includes(m.status) && (
        <>
          <div className="row">
            <button onClick={() => setEditing(true)}>목적지·시각 바꾸기</button>
            <button onClick={invite} disabled={busy}>초대 만들기</button>
          </div>
          {issued && (
            <div className="banner" role="status">
              <p className="note"><b>초대 코드</b> <code style={{ userSelect: "all", wordBreak: "break-all" }}>{issued.token}</code></p>
              <p className="note">{formatInZone(issued.expiresAt, m.timezone)}까지. 코드는 지금만 보여요. 직접 전달해 주세요.</p>
              <button className="small" onClick={share}>공유하기</button>
            </div>
          )}
          {invites.length > 0 && (
            <ul className="agenda">{invites.map((i) => (
              <li key={i.inviteId}>
                <span>초대 {formatInZone(i.createdAt, m.timezone)} · {i.usable ? `사용 가능 · ${i.usedCount}명 참여` : i.revokedAt ? "철회됨" : "만료됨"}</span>
                {i.usable && <button className="small danger" onClick={() => revoke(i.inviteId)} aria-label="이 초대 철회">철회</button>}
              </li>
            ))}</ul>
          )}
        </>
      )}
      {msg && <p className="note" role="status">{msg}</p>}
      <ErrorNote error={error} />
      {error?.code === "VERSION_CONFLICT" && <button onClick={() => { setError(null); void load(); }}>최신 내용 보기</button>}

      <MeetingLivePanel meeting={m} members={state.members} uid={uid} data={data} commit={commit}
        notificationStatus={notificationStatus} onSettings={onSettings} onReload={load} />

      {!leaving ? <button className="danger" onClick={() => setLeaving(true)}>나가기</button> : (
        <div className="banner warn">
          {!owner ? (
            <><p className="note">나가면 이 모임을 더 볼 수 없어요. 내 시간표는 그대로예요.</p>
              <div className="row"><button className="danger" disabled={busy} onClick={() => leave()}>나가기</button><button onClick={() => setLeaving(false)}>취소</button></div></>
          ) : (
            <>{/* TODO(DQ-24): 주최자 탈퇴 시 넘기기/종료 미정 → 둘 다 고를 수 있게 둔다. */}
              <p className="note">주최자는 다른 참여자에게 넘기거나 모임을 끝내고 나가요.</p>
              {others.length > 0 && <div className="row">
                <label>넘길 사람<select value={transferTo} onChange={(e) => setTransferTo(e.target.value)}>
                  <option value="">고르기</option>{others.map((x) => <option key={x.uid} value={x.uid}>{x.nickname}</option>)}
                </select></label>
                <button disabled={busy || !transferTo} onClick={() => leave("transfer")}>넘기고 나가기</button>
              </div>}
              <div className="row"><button className="danger" disabled={busy} onClick={() => leave("end")}>모임 끝내고 나가기</button><button onClick={() => setLeaving(false)}>취소</button></div></>
          )}
        </div>
      )}
    </div>
  );
}

/** 방 목록·만들기·참여·상세. */
export default function MeetingTab({ events, data, commit, notificationStatus, onSettings, initialJoinCode = null, onClose }) {
  const [view, setView] = useState(initialJoinCode ? { name: "join" } : { name: "list" });
  const [uid, setUid] = useState(devAuth.uid());
  const [list, setList] = useState([]);
  const { busy, error, run } = useAction();
  const reload = useCallback(() => run(async () => setList(await devMeetingClient.listMyMeetings())), [run]);
  useEffect(() => { if (view.name === "list") void reload(); }, [view, uid, reload]);
  const switchUser = (next) => { devAuth.setUid(next); setUid(next); setView({ name: "list" }); };

  return (
    <section>
      <div className="banner warn" role="note">
        <b>개발용 모의 서버</b> — 실제 서버·계정에 연결되지 않았어요. 앱을 다시 열면 모임이 사라져요.
        <label style={{ marginTop: 8 }}>시험 사용자<select value={uid} onChange={(e) => switchUser(e.target.value)}>
          {DEV_USERS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
      </div>
      {view.name === "list" && (
        <div className="panel">
          <h2>모임방</h2>
          <div className="row">
            <button className="primary" onClick={() => setView({ name: "create" })}>모임 만들기</button>
            <button onClick={() => setView({ name: "join" })}>초대 코드로 참여</button>
            {onClose && <button onClick={onClose}>닫기</button>}
          </div>
          {busy && <p className="note">불러오는 중…</p>}
          <ErrorNote error={error} />
          {!busy && !error && list.length === 0 && <p className="note">참여 중인 모임이 없어요.</p>}
          <ul className="agenda">{list.map((m) => (
            <li key={m.meetingId} onClick={() => setView({ name: "detail", id: m.meetingId })}>
              <button className="link" onClick={(e) => { e.stopPropagation(); setView({ name: "detail", id: m.meetingId }); }}>{m.title}</button>
              <span className="muted">{formatInZone(m.startAt, m.timezone)} · {STATUS_TEXT[m.status]} · {m.memberCount}명{m.myRole === "owner" ? " · 주최" : ""}</span>
            </li>
          ))}</ul>
        </div>
      )}
      {view.name === "create" && <CreateForm events={events} onCancel={() => setView({ name: "list" })} onDone={(id) => setView({ name: "detail", id })} />}
      {view.name === "join" && <JoinForm initialCode={initialJoinCode} onCancel={() => setView({ name: "list" })} onDone={(id) => setView({ name: "detail", id })} />}
      {view.name === "detail" && <Detail key={`${view.id}:${uid}`} meetingId={view.id} uid={uid}
        data={data} commit={commit} notificationStatus={notificationStatus} onSettings={onSettings}
        onBack={() => setView({ name: "list" })} onGone={() => setView({ name: "list" })} />}
    </section>
  );
}
