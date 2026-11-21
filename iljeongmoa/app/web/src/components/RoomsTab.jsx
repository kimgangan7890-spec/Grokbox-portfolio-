import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createRoomsController } from "../lib/rooms/roomsController.js";
import { checkRoomName, INVITE_TTL_DAYS, ROOM_NAME_MAX } from "../lib/server/rooms.js";
import { checkDisplayName } from "../lib/server/users.js";

/*
 * 방 탭(P0-2 뼈대): S-10 목록, S-11 만들기, S-12 상세, S-18 초대, S-19 참여 확인, S-20·S-21 설정·멤버 관리.
 * 빈 시간·약속·공유 시작은 이후 단계(P0-3~)라 "준비 중" 자리만 둔다. 상태·동작은 roomsController가 갖는다.
 */

const VIS = { busy: "바쁨만", title: "제목 공개" };
const fmtDate = (iso) => { const t = Date.parse(iso); if (Number.isNaN(t)) return ""; const d = new Date(t + 9 * 3600e3); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`; };

/** server를 안 주면 앱이 방 탭을 처음 열 때 진짜 서버 연결(sdk)을 만든다. */
export default function RoomsTab({ server = null, initialJoinCode = "", copy = null }) {
  const [srv, setSrv] = useState(server);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    if (srv) return undefined;
    let alive = true;
    import("../lib/server/index.js").then((m) => m.createFirebaseServer()).then((s) => { if (alive) setSrv(s); }, () => { if (alive) setLoadError(true); });
    return () => { alive = false; };
  }, [srv]);
  if (loadError) return <section><p className="banner warn" role="alert">서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.</p></section>;
  if (!srv) return <section><p className="empty">불러오는 중…</p></section>;
  return <RoomsController server={srv} initialJoinCode={initialJoinCode} copy={copy} />;
}

function RoomsController({ server, initialJoinCode, copy }) {
  const ctl = useMemo(() => createRoomsController({ server, initialJoinCode }), [server, initialJoinCode]);
  useEffect(() => ctl.start(), [ctl]);
  const state = useSyncExternalStore(ctl.subscribe, ctl.getState);
  return <RoomsView state={state} actions={ctl} copy={copy ?? defaultCopy} />;
}

const defaultCopy = (text) => globalThis.navigator?.clipboard?.writeText?.(text);

const ErrorLine = ({ error }) => (error ? <p className="note err" role="alert">{error.message}</p> : null);
const Back = ({ a, label = "← 뒤로" }) => <button className="link" onClick={() => a.back()}>{label}</button>;

/** 순수 화면. state는 컨트롤러 상태, actions는 컨트롤러. 테스트는 이 컴포넌트를 상태별로 그린다. */
export function RoomsView({ state: s, actions: a, copy }) {
  if (s.phase === "loading") return <section><p className="empty">불러오는 중…</p></section>;
  if (s.phase === "signedOut") return <SignedOut s={s} a={a} />;
  if (s.phase === "needName") return <NameForm s={s} a={a} />;
  switch (s.screen) {
    case "create": return <CreateRoom s={s} a={a} />;
    case "join": return <JoinRoom s={s} a={a} />;
    case "detail": return <RoomDetail s={s} a={a} />;
    case "invite": return <Invite s={s} a={a} copy={copy} />;
    case "settings": return <Settings s={s} a={a} />;
    default: return <RoomList s={s} a={a} />;
  }
}

// ---- 로그인 전(5.9)
function SignedOut({ s, a }) {
  return (
    <section>
      <h2>방</h2>
      <div className="panel">
        <p>친구와 시간표를 모아 함께 비는 시간을 찾아요. 방을 쓰려면 로그인이 필요해요.</p>
        <p className="note">방을 쓰지 않으면 일정은 이 기기에만 저장돼요.</p>
        <ErrorLine error={s.error} />
        <button className="primary" disabled={s.busy} onClick={() => a.signIn()}>Google로 로그인</button>
      </div>
    </section>
  );
}

// 첫 로그인 표시 이름 확인(AUTH-1 규칙 4·5). 최소 형태.
function NameForm({ s, a }) {
  const [name, setName] = useState(s.user?.displayName ?? "");
  const ok = checkDisplayName(name).ok;
  return (
    <section>
      <h2>표시 이름</h2>
      <form className="panel" onSubmit={(e) => { e.preventDefault(); if (ok) void a.submitName(name); }}>
        <label>방에서 보일 이름<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></label>
        <p className="note">1~20자. 나중에 설정에서 바꿀 수 있어요.</p>
        <ErrorLine error={s.error} />
        <button className="primary" type="submit" disabled={!ok || s.busy}>확인</button>
      </form>
    </section>
  );
}

// ---- S-10 방 목록
function RoomList({ s, a }) {
  return (
    <section>
      <h2>방</h2>
      {s.listError && <p className="banner warn" role="status">{s.listError}</p>}
      <div className="actions">
        <button className="primary" onClick={() => a.go("create")}>방 만들기</button>
        <button onClick={() => a.go("join")}>코드로 참여</button>
        <button onClick={() => a.refresh()}>새로고침</button>
      </div>
      {!s.rooms.length && <p className="empty">아직 방이 없어요. 방을 만들거나 받은 초대 링크를 열어 보세요.</p>}
      <ul className="task-list">
        {s.rooms.map((r) => (
          <li key={r.roomId} className="task-item">
            <button className="link" onClick={() => a.openRoom(r.roomId)}>{r.name}</button>
            {r.role === "owner" && <span className="chip">방장</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- S-11 방 만들기
function CreateRoom({ s, a }) {
  const [name, setName] = useState("");
  const [vis, setVis] = useState("busy");
  const check = checkRoomName(name);
  const len = [...name.normalize("NFC").trim()].length;
  return (
    <section>
      <Back a={a} />
      <h2>방 만들기</h2>
      <form className="panel" onSubmit={(e) => { e.preventDefault(); if (check.ok) void a.createRoom({ name: check.value, defaultVisibility: vis }); }}>
        <label>방 이름<input value={name} onChange={(e) => setName(e.target.value)} maxLength={ROOM_NAME_MAX + 10} placeholder="예: 독서모임" /></label>
        <p className="note">{len}/{ROOM_NAME_MAX}</p>
        <div className="seg" role="group" aria-label="방 기본 공개 범위">
          {Object.entries(VIS).map(([k, label]) => <button type="button" key={k} aria-pressed={vis === k} onClick={() => setVis(k)}>{label}</button>)}
        </div>
        <p className="note">{vis === "busy" ? "친구에게는 '바쁨' 칸만 회색으로 보여요." : "친구에게 일정 제목이 칸 안에 보여요."} 방을 만들어도 내 시간표는 바로 공유되지 않아요.</p>
        <ErrorLine error={s.error} />
        <button className="primary" type="submit" disabled={!check.ok || s.busy}>만들기</button>
      </form>
    </section>
  );
}

// ---- S-19 참여 확인
function JoinRoom({ s, a }) {
  const p = s.join.preview;
  return (
    <section>
      <Back a={a} />
      <h2>코드로 참여</h2>
      {!p && (
        <form className="panel" onSubmit={(e) => { e.preventDefault(); void a.preview(); }}>
          <label>초대 코드<input value={s.join.code} autoComplete="off" autoCapitalize="characters" onChange={(e) => a.setJoinCode(e.target.value)} placeholder="ABCDE-FGHJK" /></label>
          <ErrorLine error={s.error} />
          <button className="primary" type="submit" disabled={s.busy || !s.join.code.trim()}>확인</button>
        </form>
      )}
      {p && (
        <div className="panel">
          <h3>{p.roomName}</h3>
          <p>방장 {p.ownerName || "알 수 없음"} · 인원 {p.memberCount}/{p.maxMembers}명 · 기본 공개 범위 {VIS[p.defaultVisibility] ?? ""}</p>
          <p className="note">참여해도 내 시간표는 바로 공유되지 않아요.</p>
          <ErrorLine error={s.error} />
          <div className="actions">
            <button className="primary" disabled={s.busy} onClick={() => a.join()}>참여</button>
            <button disabled={s.busy} onClick={() => a.cancelJoin()}>취소</button>
          </div>
        </div>
      )}
    </section>
  );
}

// ---- S-12 방 상세
function RoomDetail({ s, a }) {
  const d = s.detail;
  if (!d) return <section><Back a={a} label="← 방 목록" />{s.error ? <ErrorLine error={s.error} /> : <p className="empty">불러오는 중…</p>}</section>;
  const { room, members, me } = d;
  const closed = room.status === "closed";
  const isOwner = me?.role === "owner";
  return (
    <section>
      <Back a={a} label="← 방 목록" />
      <div className="top"><h3>{room.name}</h3><span className="muted">{room.memberCount}명</span></div>
      {closed && <p className="banner warn" role="status">이 방은 닫혔어요</p>}
      <ErrorLine error={s.error} />
      {!closed && me?.sharing?.state !== "on" && (
        <p className="banner" data-testid="share-off">내 시간표는 아직 공유되지 않았어요 <button className="small" disabled title="준비 중">공유 시작 (준비 중)</button></p>
      )}
      <h2>다음 약속</h2>
      <p className="empty" data-testid="placeholder-meetups">준비 중이에요.</p>
      <h2>함께 비는 시간</h2>
      <p className="empty" data-testid="placeholder-free">준비 중이에요.</p>
      <h2>멤버</h2>
      <ul className="task-list">
        {members.map((m) => (
          <li key={m.uid} className="task-item">
            <span>{m.displayName || "이름 없음"}{m.uid === me?.uid ? " (나)" : ""}</span>
            {m.role === "owner" && <span className="chip">방장</span>}
            <span className="chip">{m.sharing?.state === "on" ? "공유 중" : "미공유"}</span>
            <span className="muted">{VIS[m.sharing?.visibility] ?? ""}</span>
          </li>
        ))}
      </ul>
      <div className="actions">
        {isOwner && !closed && <button className="primary" onClick={() => a.go("invite")}>초대</button>}
        <button onClick={() => a.go("settings")}>방 설정</button>
      </div>
    </section>
  );
}

// ---- S-18 초대
function Invite({ s, a, copy }) {
  const [ttl, setTtl] = useState(7);
  const [copied, setCopied] = useState(null);
  const doCopy = async (i) => { try { await copy?.(i.code); setCopied(i.inviteId); } catch { setCopied(null); } };
  return (
    <section>
      <Back a={a} label="← 방으로" />
      <h2>친구 초대</h2>
      <div className="panel">
        <div className="seg" role="group" aria-label="만료 기간">
          {INVITE_TTL_DAYS.map((d) => <button key={d} aria-pressed={ttl === d} onClick={() => setTtl(d)}>{d}일</button>)}
        </div>
        <ErrorLine error={s.error} />
        <button className="primary" disabled={s.busy} onClick={() => a.makeInvite(ttl)}>코드 만들기</button>
        {/* TODO(DQ-25): 초대 링크·폰 공유 시트(lib/meeting/sharing.js 재사용)는 링크 도메인 확정 뒤. 지금은 코드 복사만. */}
        <p className="note">초대 코드는 만든 직후에만 볼 수 있어요. 나갔다 와도 아래 목록에서 초대를 철회할 수 있어요.</p>
      </div>
      <ul className="task-list">
        {s.invites.map((i) => (
          <li key={i.inviteId} className="task-item" data-revoked={i.revoked ? "1" : undefined}>
            {i.codeDisplay
              ? <strong data-testid="invite-code">{i.codeDisplay}</strong>
              : <span className="muted" data-testid="invite-nocode">코드는 만든 직후에만 볼 수 있어요</span>}
            <span className="muted">{fmtDate(i.expiresAt)}까지</span>
            {i.revoked ? <span className="chip">철회됨</span> : (
              <>
                {i.code && <button className="small" onClick={() => doCopy(i)}>{copied === i.inviteId ? "복사했어요" : "복사"}</button>}
                <button className="small danger" disabled={s.busy} onClick={() => a.revokeInvite(i.inviteId)}>초대 철회</button>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- S-20 방 설정 · S-21 멤버 관리 (최소 메뉴)
function Settings({ s, a }) {
  const d = s.detail;
  const [closeText, setCloseText] = useState("");
  if (!d) return null;
  const { room, members, me } = d;
  const closed = room.status === "closed";
  const isOwner = me?.role === "owner";
  const others = members.filter((m) => m.uid !== me?.uid);
  const c = s.confirm;
  const target = c?.uid ? members.find((m) => m.uid === c.uid) : null;
  return (
    <section>
      <Back a={a} label="← 방으로" />
      <h2>방 설정</h2>
      <ErrorLine error={s.error} />
      {!c && (
        <div className="panel">
          <div className="actions">
            <button onClick={() => a.ask({ kind: "leave" })}>{closed ? "목록에서 지우기" : "방 나가기"}</button>
            {isOwner && !closed && <button className="danger" onClick={() => a.ask({ kind: "close" })}>방 닫기</button>}
          </div>
        </div>
      )}
      {isOwner && !closed && !c && (
        <>
          <h2>멤버 관리</h2>
          {!others.length && <p className="empty">다른 멤버가 없어요.</p>}
          <ul className="task-list">
            {others.map((m) => (
              <li key={m.uid} className="task-item">
                <span>{m.displayName || "이름 없음"}</span>
                <button className="small" onClick={() => a.ask({ kind: "transfer", uid: m.uid })}>방장 넘기기</button>
                <button className="small danger" onClick={() => a.ask({ kind: "kick", uid: m.uid })}>내보내기</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {c && (
        <div className="panel" role="alertdialog" aria-label="확인">
          {c.kind === "leave" && <p>방에서 나갈까요? 내 공유 시간·공개 제목·도착 메모가 지워져요.</p>}
          {c.kind === "kick" && <p>{target?.displayName || "이 멤버"}님을 내보낼까요? 그 멤버의 공유 시간과 메모가 지워지고, 다시 참여하려면 방장에게 문의해야 해요.</p>}
          {c.kind === "transfer" && <p>{target?.displayName || "이 멤버"}님에게 방장을 넘길까요? 나는 일반 멤버가 돼요.</p>}
          {c.kind === "close" && (
            <>
              <p>방을 닫으면 모든 초대가 철회되고 공유된 시간표·제목·메모가 바로 지워져요. 계속하려면 방 이름 “{room.name}”을 입력해 주세요.</p>
              <input aria-label="방 이름 확인" value={closeText} onChange={(e) => setCloseText(e.target.value)} />
            </>
          )}
          <div className="actions">
            <button className="primary danger" disabled={s.busy || (c.kind === "close" && !closeText.trim())} onClick={() => a.confirmAction(closeText)}>확인</button>
            <button disabled={s.busy} onClick={() => a.cancelConfirm()}>취소</button>
          </div>
        </div>
      )}
    </section>
  );
}
