import { useState, useSyncExternalStore } from "react";
import DesignPreview from "./DesignPreview.jsx";
import DesignLibrary from "./DesignLibrary.jsx";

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

export default function SettingsTab({ data, commit, getState, account = null, share = null }) {
  const [preview, setPreview] = useState(false);
  const [library, setLibrary] = useState(false);
  if (preview) return <DesignPreview onClose={() => setPreview(false)} />;
  if (library) return <DesignLibrary data={data} commit={commit} getState={getState} onClose={() => setLibrary(false)} />;
  return (
    <section>
      <AccountSection account={account} share={share} />
      <button onClick={() => setLibrary(true)}>배경화면 디자인</button>
      <button onClick={() => setPreview(true)}>배경화면 미리보기</button>
      <p className="note">설정은 바꾸는 즉시 이 기기에 저장돼요.</p>
    </section>
  );
}
