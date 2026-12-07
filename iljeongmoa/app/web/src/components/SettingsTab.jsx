import { useState, useSyncExternalStore } from "react";
import DesignPreview from "./DesignPreview.jsx";
import DesignLibrary from "./DesignLibrary.jsx";
import { DELETED_ITEMS, DELETE_DONE, DELETE_WARNING, KEEP_LOCAL_NOTE, KEEP_LOCAL_QUESTION, KEPT_ITEMS, OWNER_ROOMS_NOTE, REAUTH_NOTE } from "../lib/account/deletionCopy.js";

// v3(5.17): 이동 수단(TRAVEL_MODES)·집 주소·여유 시간·에타 이동 시간 설정과 개발용 모임방 입구를 뺐다(REMOVE-2·3·4, L-1).
// S-22 "계정" 구역(로그아웃·계정 전환 안내)은 4.17·AUTH-2. 계정 삭제(S-23)·공유 요약·비서 사용량(S-24·S-25)은 해당 단계에서 더한다.
// TODO(P0-1): 공유 요약·비서 사용량(S-24·S-25).

export const SWITCH_NOTICE = "다른 계정으로 로그인했어요. 이전 계정의 방 공유는 서버에 남아 있고, 이 계정의 공유는 꺼진 상태로 시작해요.";
export const LOGOUT_NOTE = "이전 계정의 방 공유는 서버에 남아요. 남기고 싶지 않으면 아래에서 모든 방 공유를 먼저 중지하세요.";

const noopSub = () => () => {};
const noopSnap = () => null;

/** S-22 계정 구역. account: accountController(App이 넘긴다), share: 공유 엔진(대기열 수·온라인 여부). */
export function AccountSection({ account, share, defaultConfirm = false }) {
  const getAcc = account?.getState ?? noopSnap;
  const acc = useSyncExternalStore(account?.subscribe ?? noopSub, getAcc, getAcc);
  const getShare = share?.getSnapshot ?? noopSnap;
  useSyncExternalStore(share?.subscribe ?? noopSub, getShare, getShare); // 대기열이 바뀌면 다시 그린다
  const [confirm, setConfirm] = useState(defaultConfirm);
  const [stopAll, setStopAll] = useState(false);
  const [unsent, setUnsent] = useState(null); // 보내지 못한 작업 수
  if (!account || !acc) return null;
  const pending = account.pendingCount();
  const online = share?.isOnline?.() ?? true;
  const close = () => { setConfirm(false); setStopAll(false); setUnsent(null); };
  const run = async (mode) => {
    const r = await account.logout({ mode, stopAll });
    if (r.status === "unsent") setUnsent(r.count); else if (r.status === "done") close();
  };
  return (
    <div data-testid="account-section">
      <h2>계정</h2>
      {acc.switchNotice && (
        <p className="banner" role="status" data-testid="switch-notice">
          {SWITCH_NOTICE} <button className="small" onClick={() => account.dismissSwitchNotice()}>확인</button>
        </p>
      )}
      {!acc.user && <p className="note" data-testid="account-signed-out">로그인하지 않았어요. 방 탭에서 로그인할 수 있어요.</p>}
      {acc.user && !confirm && (
        <>
          <p data-testid="account-signed-in">로그인 중이에요.</p>
          <button data-testid="logout-open" onClick={() => setConfirm(true)}>로그아웃</button>
        </>
      )}
      {acc.user && confirm && (
        <div role="dialog" aria-label="로그아웃 확인" data-testid="logout-confirm">
          <p>로그아웃하면 이 기기의 방 정보(방 약속·공유 기록·필터)가 지워져요. 내 일정은 남아요.</p>
          {pending > 0 && <p className="banner warn" role="alert" data-testid="logout-pending">보내지 않은 작업 {pending}개가 있어요</p>}
          {unsent != null && <p className="banner warn" role="alert" data-testid="logout-unsent">{unsent}개를 보내지 못했어요 · 버리고 로그아웃할까요?</p>}
          <label>
            <input type="checkbox" data-testid="logout-stopall" checked={stopAll} disabled={!online} onChange={(e) => setStopAll(e.target.checked)} />
            {" "}모든 방 공유 중지 후 로그아웃{!online && " (온라인일 때만)"}
          </label>
          <p className="note" data-testid="logout-note">{LOGOUT_NOTE}</p>
          {acc.error && <p className="banner warn" role="alert">{acc.error}</p>}
          {pending > 0 || unsent != null ? (
            <>
              {unsent == null && <button disabled={acc.busy} data-testid="logout-send" onClick={() => run("send")}>보내고 로그아웃</button>}
              <button disabled={acc.busy} data-testid="logout-discard" onClick={() => run("discard")}>버리고 로그아웃</button>
              <button disabled={acc.busy} data-testid="logout-cancel" onClick={close}>취소</button>
            </>
          ) : (
            <>
              <button disabled={acc.busy} data-testid="logout-go" onClick={() => run("send")}>로그아웃</button>
              <button disabled={acc.busy} data-testid="logout-cancel" onClick={close}>취소</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const SHARE_STATE = { on: "공유 중", off: "공유 안 함" };
const VISIBILITY = { busy: "바쁨만", title: "제목 공개" };

/** 삭제 화면의 방장 방 한 줄: 다른 멤버가 있으면 처리 방법 선택, 혼자면 "닫혀요". */
function OwnerRoomRow({ room, plan, onPick, disabled }) {
  if (room.alone) return <li data-testid={`owner-room-${room.roomId}`}>{room.name} — 혼자 있는 방이라 함께 닫혀요</li>;
  const value = !plan ? "" : plan.action === "close" ? "close" : `transfer:${plan.toUid}`;
  return (
    <li data-testid={`owner-room-${room.roomId}`}>
      <label>
        {room.name} ({room.memberCount}명){" "}
        <select data-testid={`plan-${room.roomId}`} value={value} disabled={disabled} onChange={(e) => onPick(room.roomId, e.target.value)}>
          <option value="">처리 방법 고르기</option>
          {room.others.map((o) => <option key={o.uid} value={`transfer:${o.uid}`}>새 방장: {o.displayName}</option>)}
          <option value="close">방 닫기</option>
        </select>
      </label>
    </li>
  );
}

/**
 * S-23 "계정·데이터": 서버에 있는 내 데이터 보기, 계정 삭제(삭제되는 것/남는 것, 방장 방 처리, 재인증 안내, 진행 중·다시 시도), 삭제 뒤 기기 일정 삭제 질문.
 * defaultOpen: 삭제 패널을 열어 둔 채 그린다(테스트용). 상태·동작은 accountController가 갖는다. 문서를 직접 지우지 않는다(AUTH-3 규칙 1).
 */
export function AccountDataSection({ account, share, defaultOpen = false }) {
  const getAcc = account?.getState ?? noopSnap;
  const acc = useSyncExternalStore(account?.subscribe ?? noopSub, getAcc, getAcc);
  const getShare = share?.getSnapshot ?? noopSnap;
  useSyncExternalStore(share?.subscribe ?? noopSub, getShare, getShare); // 온라인·대기열 변화
  const [open, setOpen] = useState(defaultOpen);
  const [summary, setSummary] = useState(null); // null: 안 봄 · "loading" · "error" · 배열
  if (!account || !acc) return null;
  if (acc.askLocal) {
    return (
      <div data-testid="account-data-section">
        <h2>계정·데이터</h2>
        <div role="dialog" aria-label="기기의 내 일정 삭제" data-testid="local-ask">
          <p data-testid="delete-done">{DELETE_DONE}</p>
          <p><strong>{KEEP_LOCAL_QUESTION}</strong></p>
          <p className="note">{KEEP_LOCAL_NOTE}</p>
          <button className="danger" data-testid="local-clear-yes" onClick={() => account.finishLocal({ clearLocal: true })}>예, 지울래요</button>
          <button data-testid="local-clear-no" onClick={() => account.finishLocal({ clearLocal: false })}>아니요, 남길래요</button>
        </div>
      </div>
    );
  }
  if (!acc.user) return null;
  const d = acc.deletion;
  const online = share?.isOnline?.() ?? true;
  const openPanel = () => { setOpen(true); void account.loadDeletionPlan(); };
  const showSummary = async () => {
    setSummary("loading");
    try { setSummary(await account.serverDataSummary()); } catch { setSummary("error"); }
  };
  const pick = (roomId, v) => account.setPlan(roomId, v === "" ? null : v === "close" ? { action: "close" } : { action: "transfer", toUid: v.slice("transfer:".length) });
  const canDelete = account.canDelete();
  const retry = d.error != null;
  return (
    <div data-testid="account-data-section">
      <h2>계정·데이터</h2>
      <button data-testid="server-data-open" onClick={showSummary} disabled={!online}>서버에 있는 내 데이터 보기</button>
      {summary === "loading" && <p className="note" data-testid="server-data-loading">불러오는 중이에요…</p>}
      {summary === "error" && <p className="banner warn" role="alert">불러오지 못했어요. 연결을 확인하고 다시 시도해 주세요.</p>}
      {Array.isArray(summary) && (
        <ul data-testid="server-data-list">
          {summary.length === 0 && <li className="empty">참여 중인 방이 없어요</li>}
          {summary.map((r) => (
            <li key={r.roomId} data-testid={`server-data-${r.roomId}`}>
              {r.name}: {SHARE_STATE[r.sharing.state] ?? r.sharing.state} · {VISIBILITY[r.sharing.visibility] ?? r.sharing.visibility} · 공개한 제목 {r.titleCount}개 · 내가 만든 다가오는 약속 {r.myUpcomingMeetups}개 · 내 도착 메모 {r.myNotes}개
            </li>
          ))}
        </ul>
      )}
      {!open && <button className="danger" data-testid="delete-open" onClick={openPanel}>계정 삭제</button>}
      {open && (
        <div role="dialog" aria-label="계정 삭제" data-testid="delete-panel">
          <p className="banner warn" role="alert">{DELETE_WARNING}</p>
          <h3>삭제되는 것</h3>
          <ul data-testid="deleted-items">{DELETED_ITEMS.map((t) => <li key={t}>{t}</li>)}</ul>
          <h3>남는 것</h3>
          <ul data-testid="kept-items">{KEPT_ITEMS.map((t) => <li key={t}>{t}</li>)}</ul>
          {d.loading && <p className="note" data-testid="delete-loading">방 정보를 불러오는 중이에요…</p>}
          {d.rooms.length > 0 && (
            <>
              <h3>방장인 방</h3>
              <p className="note">{OWNER_ROOMS_NOTE}</p>
              <ul data-testid="owner-rooms">
                {d.rooms.map((r) => <OwnerRoomRow key={r.roomId} room={r} plan={d.plans[r.roomId]} onPick={pick} disabled={d.running} />)}
              </ul>
            </>
          )}
          <p className="note" data-testid="reauth-note">{REAUTH_NOTE}</p>
          {!online && <p className="banner warn" role="status" data-testid="delete-offline">연결되면 삭제할 수 있어요.</p>}
          {d.running && <p className="note" role="status" data-testid="delete-running">삭제하는 중이에요. 잠시만 기다려 주세요…</p>}
          {d.error && <p className="banner warn" role="alert" data-testid="delete-error">{d.error}</p>}
          <button className="danger" data-testid="delete-go" disabled={!canDelete} onClick={() => account.deleteAccount()}>{retry && d.loaded ? "다시 시도" : "계정 삭제"}</button>
          <button data-testid="delete-cancel" disabled={d.running} onClick={() => setOpen(false)}>취소</button>
        </div>
      )}
    </div>
  );
}

export default function SettingsTab({ data, commit, getState, account = null, share = null }) {
  const [preview, setPreview] = useState(false);
  const [library, setLibrary] = useState(false);
  if (preview) return <DesignPreview onClose={() => setPreview(false)} />;
  if (library) return <DesignLibrary data={data} commit={commit} getState={getState} onClose={() => setLibrary(false)} />;
  return (
    <section>
      <AccountSection account={account} share={share} />
      <AccountDataSection account={account} share={share} />
      <button onClick={() => setLibrary(true)}>배경화면 디자인</button>
      <button onClick={() => setPreview(true)}>배경화면 미리보기</button>
      <p className="note">설정은 바꾸는 즉시 이 기기에 저장돼요.</p>
    </section>
  );
}
