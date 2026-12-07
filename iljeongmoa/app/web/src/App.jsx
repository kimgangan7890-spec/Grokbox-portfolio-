import { useCallback, useEffect, useRef, useState } from "react";
import { store } from "./lib/store.js";
import { createAppPersistence, connectSnapshotLifecycle, snapshotReason } from "./lib/appPersistence.js";
import { nextWallpaperNotice } from "./lib/wallpaperNotice.js";
import { scheduleWidgetBridge, calendarTargetFor } from "./lib/scheduleWidgetBridge.js";
import { connectVisibleMinuteClock } from "./lib/visibleMinuteClock.js";
import { DOW, ymd, day0, parseYmd } from "./lib/time.js";
import CalendarTab from "./components/CalendarTab.jsx";
import AddTab from "./components/AddTab.jsx";
import SettingsTab from "./components/SettingsTab.jsx";
import RoomsTab from "./components/RoomsTab.jsx";
import TasksTab from "./components/TasksTab.jsx";
import EventSheet from "./components/EventSheet.jsx";
import { stripInviteFromUrl } from "./lib/meeting/meetingClient.js";
import WallpaperNotice from "./components/WallpaperNotice.jsx";
import MigrationNotice from "./components/MigrationNotice.jsx";
import { getAppShare, setAppEvents } from "./lib/share/appShare.js";
import { withTitleShare } from "./lib/share/preview.js";
import { addLinkedEvent, acceptRemoteMeetup } from "./lib/meetups/meetupModel.js";
import { createRoomCache } from "./lib/meetups/roomCache.js";
import { createMeetupSync, foregroundSequence } from "./lib/meetups/meetupRefresh.js";
import { getSharedServer } from "./lib/server/shared.js";
import { createAccountController } from "./lib/account/accountController.js";
import MeetupNotices from "./components/MeetupNotices.jsx";
import { isEventHidden, setEventHidden } from "./lib/wallpaperPrivacy.js";

// P0-0 L-1(18.3): 출발 브리지(departureBridge)·공유 받기(shareBridge·확인 컨트롤러)·개발용 모임 탭(MeetingTab·
// MeetingLivePanel)을 앱 진입점에서 뺐다(REMOVE-1·2·3). scripts/staticCheck.mjs가 번들 그래프를 검사한다.

// 시작 주소의 #add / #tasks / #settings / #edit=<id> 로 첫 화면을 고를 수 있다(화면 점검용).
const hash = () => (typeof location !== "undefined" ? location.hash.replace(/^#/, "") : "");
// #join=<코드>로 열려도 초대 코드는 주소에서 바로 지우고(기존 stripInviteFromUrl 재사용), 코드는 메모리에만 들고 방 탭의 참여 확인(S-19)으로 넘긴다(4.3).
// 새 초대 코드는 8~64자 영문·숫자(서버가 다시 검사한다). TODO(DQ-25): 링크 도메인·앱 링크가 정해지면 주소 형식을 맞춘다.
const startJoinCode = hash().match(/^join=([A-Za-z0-9_-]{8,64})$/)?.[1] ?? "";
if (hash().startsWith("join=")) stripInviteFromUrl();
let onSnapshotResult = () => {};
// 4.15·11.3: 스냅샷에 넣는 방 확정 약속은 ilmoa.v3.roomCache에서 읽는다(방 상세 리스너·앱 열 때 확인이 채운다).
const roomCache = createRoomCache();
const persistence = createAppPersistence({ store, onResult: (r) => onSnapshotResult(r), readMeetups: () => roomCache.snapshotMeetups() });

export default function App() {
  const [data, setData] = useState(null);
  const dataRef = useRef(null);
  const commitRef = useRef(null);
  const [meetupNotices, setMeetupNotices] = useState([]);
  // 11.3 ③ 방별 약속 확인: 로그인했던 적이 없으면 서버 모듈을 부르지 않는다(AUTH-1). 연결 일정 반영은 commit(로컬 저장 먼저).
  const syncRef = useRef(null);
  syncRef.current ??= createMeetupSync({
    cache: roomCache, getServer: getSharedServer, getEvents: () => dataRef.current?.events ?? [],
    commit: (fn) => commitRef.current?.(fn), trigger: (reason) => persistence.writer.trigger(reason),
    hasAccount: () => roomCache.uid() != null || getAppShare().getSnapshot().uid != null,
    onNotice: (n) => setMeetupNotices((prev) => [...prev.filter((p) => !n.some((x) => x.eventId === p.eventId)), ...n]),
  });
  // AUTH-2·S-22: 로그아웃·계정 전환 안내. 서버 모듈은 로그인했던 적이 있을 때만 부른다(AUTH-1).
  const accountRef = useRef(null);
  accountRef.current ??= createAccountController({ getServer: getSharedServer, engine: getAppShare(), meetupSync: syncRef.current, storage: globalThis.localStorage, commit: (fn) => commitRef.current?.(fn) });
  useEffect(() => {
    const a = accountRef.current;
    if (roomCache.uid() != null || getAppShare().getSnapshot().uid != null) void a.start();
    return () => a.stop();
  }, []);
  const onSignedIn = useCallback((user) => { const a = accountRef.current; a.noteLogin(user); void a.start(); }, []);
  const [prefs, setPrefs] = useState(null);
  const [now, setNow] = useState(() => new Date());
  const [tab, setTab] = useState(() => (startJoinCode ? "rooms" : ["add", "tasks", "settings", "rooms"].includes(hash().split("=")[0]) ? hash().split("=")[0] : "cal"));
  const [selKey, setSelKey] = useState(() => ymd(day0()));
  const [viewMonth, setViewMonth] = useState(() => { const t = day0(); return new Date(t.getFullYear(), t.getMonth(), 1); });
  const [sheet, setSheet] = useState(null); // {id, dateKey} (id 없으면 새 일정)
  const [storageOk, setStorageOk] = useState(true);
  // MIG-1: null | {status:"migrated"} | {status:"failed"}. 실패면 이 실행 동안 읽기 전용(원본 ilmoa.v2 보존).
  const [migration, setMigration] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([store.get(), store.getPrefs()]).then(([s, p]) => {
      if (!alive) return;
      dataRef.current = s;
      setData(s);
      setPrefs(p);
      setMigration(store.migration());
      const m = hash().match(/^edit=(.+)$/);
      if (m && s.events.some((e) => e.id === m[1])) {
        const ev = s.events.find((e) => e.id === m[1]);
        setSheet({ id: ev.id, dateKey: ev.date || ev.recur?.from || ymd(day0()) });
      }
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => connectVisibleMinuteClock(document, window, setNow), []);

  // 공유 동기화(SYNC-1·3, 4.7): 투영에 쓸 최신 일정을 알려 주고, 앱이 앞으로 올 때·네트워크가 돌아올 때 대기열을 비운다.
  // 공유 중인 방이 없고 대기열도 비어 있으면 서버 모듈을 부르지 않는다(AUTH-1).
  useEffect(() => {
    setAppEvents(() => dataRef.current?.events ?? []);
    const share = getAppShare();
    // 11.3 순서: ① 대기열 ② 공유 갱신(share.onForeground) → ③ 방별 약속 확인(10분 안이면 건너뜀)
    const foreground = () => {
      if (document.visibilityState === "hidden") return;
      void foregroundSequence(share, syncRef.current).catch(() => {});
    };
    const online = () => { void share.onOnline().catch(() => {}); };
    document.addEventListener("visibilitychange", foreground);
    window.addEventListener("online", online);
    foreground();
    return () => { document.removeEventListener("visibilitychange", foreground); window.removeEventListener("online", online); };
  }, []);

  // WP-10: 스냅샷 쓰기 실패 안내 {message, reason, privacy}. 어떤 경로든 성공 작성이면 지운다.
  const [wallpaperNotice, setWallpaperNotice] = useState(null);
  const [wallpaperRetrying, setWallpaperRetrying] = useState(false);
  useEffect(() => {
    onSnapshotResult = (r) => { if (r?.status === "written") setWallpaperNotice(null); };
    return () => { onSnapshotResult = () => {}; };
  }, []);

  // 12.5 규칙 5: 업데이트 첫 실행에도 app-foreground로 곧바로 v3 스냅샷을 다시 쓴다.
  useEffect(() => connectSnapshotLifecycle(persistence.writer, document, window), []);

  // S-29: 일정 위젯 행을 누르면 달력의 그 날짜로 간다. 시작 시 1회(처음 인텐트) + 앱이 떠 있을 때 새 인텐트.
  useEffect(() => {
    const go = (date) => {
      const t = calendarTargetFor(date);
      if (!t) return;
      setTab(t.tab); setSelKey(t.selKey); setViewMonth(t.viewMonth);
    };
    let alive = true;
    void scheduleWidgetBridge.openDate().then((d) => { if (alive && d) go(d); }, () => {});
    const off = scheduleWidgetBridge.onDateOpened(go);
    return () => { alive = false; off(); };
  }, []);

  const readOnly = migration?.status === "failed";
  const commit = useCallback((fn) => {
    // 7.13: 변환 실패 상태에서는 아무것도 쓰지 않는다(store.save도 막지만 화면 상태도 바꾸지 않는다).
    if (store.migration()?.status === "failed") return;
    const previous = dataRef.current;
    const next = fn(previous);
    dataRef.current = next;
    setData(next);
    // SYNC-1: 로컬 저장이 먼저고, 일정이 바뀌었으면 공유 갱신을 대기열에 넣는다(30초 묶음).
    if (previous?.events !== next?.events) { try { getAppShare().eventsChanged(); } catch { /* 공유 실패가 저장을 막지 않는다 */ } }
    const reason = snapshotReason(previous, next);
    // 저장·스냅샷 결과를 버리지 않는다: 실패(더 가리는 쪽 재시도 실패 포함)면 WP-10 안내를 띄운다.
    void persistence.save(previous, next, setStorageOk)
      .then((r) => setWallpaperNotice((n) => nextWallpaperNotice(n, r, reason)), () => {});
  }, []);

  commitRef.current = commit;
  const acceptMeetupChange = useCallback((eventId) => {
    commit((s) => ({ ...s, events: acceptRemoteMeetup(s.events, eventId) }));
    setMeetupNotices((prev) => prev.filter((n) => n.eventId !== eventId));
  }, [commit]);
  const dismissMeetupNotice = useCallback((n) => setMeetupNotices((prev) => prev.filter((p) => p !== n)), []);

  const retryWallpaper = useCallback(() => {
    if (!wallpaperNotice) return;
    const { reason } = wallpaperNotice;
    setWallpaperRetrying(true);
    void persistence.writer.trigger(reason)
      .then((r) => setWallpaperNotice((n) => nextWallpaperNotice(n, r, reason)), () => {})
      .finally(() => setWallpaperRetrying(false));
  }, [wallpaperNotice]);

  const getState = useCallback(() => dataRef.current, []);
  const getEvents = useCallback(() => dataRef.current?.events ?? [], []);
  // 일정별 "이 방에 제목 공개" 덮어쓰기는 로컬 일정에만 저장한다(SHARE-2 규칙 2).
  const applyTitleShare = useCallback((eventId, roomId, value) => {
    commit((s) => ({ ...s, events: s.events.map((e) => (e.id === eventId ? withTitleShare(e, roomId, value) : e)) }));
  }, [commit]);

  // MEETUP-2: "내 일정에 추가"를 누를 때만 로컬 일정이 생긴다(자동 추가 없음). 같은 약속은 한 번만(addLinkedEvent). 저장이 먼저고,
  // appPersistence가 meetupLink가 붙은 일정을 보고 `meetup-linked`로 스냅샷을 다시 쓴다.
  const addMeetupEvent = useCallback((roomId, meetup, opts = {}) => {
    let added = false;
    commit((s) => {
      const r = addLinkedEvent(s.events, meetup, { roomId, uid: opts.uid ?? null });
      added = r.added;
      return r.added ? { ...s, events: r.events } : s;
    });
    return { added };
  }, [commit]);
  // 4.15 [제안] 약속 카드의 "배경화면에서 숨기기": 기존 hiddenEventIds에 meetupId를 넣는다(snapshot.js가 meetupId로 가린다).
  const isMeetupHidden = useCallback((meetupId) => isEventHidden(dataRef.current, meetupId), []);
  const setMeetupHidden = useCallback((meetupId, hidden) => commit((s) => setEventHidden(s, meetupId, hidden)), [commit]);

  const setPref = useCallback((name, value) => {
    setPrefs((p) => ({ ...p, [name]: value }));
    store.savePref(name, value);
  }, []);

  const goKey = useCallback((key) => {
    setSelKey(key);
    const d = parseYmd(key);
    setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1));
  }, []);
  const shiftMonth = useCallback((n) => setViewMonth((v) => new Date(v.getFullYear(), v.getMonth() + n, 1)), []);
  const openSheet = useCallback((id, dateKey) => { if (!readOnly) setSheet({ id, dateKey }); }, [readOnly]);
  const closeSheet = useCallback(() => setSheet(null), []);
  const dismissMigration = useCallback(() => commit((s) => ({ ...s, legacy: { ...s.legacy, noticeDismissedAt: Date.now() } })), [commit]);

  if (!data || !prefs) return null;

  const ctx = { events: data.events, settings: data.settings, now };
  const todayLabel = `${now.getMonth() + 1}월 ${now.getDate()}일 ${DOW[now.getDay()]}요일`;
  const sheetEv = sheet?.id ? data.events.find((e) => e.id === sheet.id) : null;
  const pend = data.pending.length;

  return (
    <>
      <div className="wrap">
        <div className="top">
          {/* TODO(DQ-2): 표시 이름 "틈(가칭)" 반영은 앱 이름 확정 뒤. */}
          <h1>일정모아</h1>
          <span className="muted" style={{ fontSize: 13 }}>{todayLabel}</span>
        </div>
        <MigrationNotice migration={migration} legacy={data.legacy} onDismiss={dismissMigration} />
        <WallpaperNotice notice={wallpaperNotice} busy={wallpaperRetrying} onRetry={retryWallpaper} />
        <MeetupNotices notices={meetupNotices} onAccept={acceptMeetupChange} onDismiss={dismissMeetupNotice} />
        {tab === "cal" && (
          <CalendarTab data={data} ctx={ctx} prefs={prefs} setPref={setPref} selKey={selKey} viewMonth={viewMonth}
            goKey={goKey} shiftMonth={shiftMonth} openSheet={openSheet} goTab={setTab} storageOk={storageOk} />
        )}
        {tab === "add" && <AddTab data={data} ctx={ctx} commit={commit} selKey={selKey} openSheet={openSheet} />}
        {tab === "tasks" && <TasksTab data={data} commit={commit} storageOk={storageOk} />}
        {tab === "rooms" && <RoomsTab initialJoinCode={startJoinCode} share={getAppShare()} getEvents={getEvents} applyTitleShare={applyTitleShare}
          addMeetupEvent={addMeetupEvent} isMeetupHidden={isMeetupHidden} setMeetupHidden={setMeetupHidden} meetupSync={syncRef.current} onSignedIn={onSignedIn} />}
        {tab === "settings" && <SettingsTab data={data} commit={commit} getState={getState} account={accountRef.current} share={getAppShare()} />}
      </div>

      <nav className="tabs" role="tablist">
        <div className="in">
          <button role="tab" aria-selected={tab === "cal"} onClick={() => setTab("cal")}>달력</button>
          <button role="tab" aria-selected={tab === "add"} onClick={() => setTab("add")}>
            추가{pend > 0 && <span className="badge">{pend}</span>}
          </button>
          <button role="tab" aria-selected={tab === "tasks"} onClick={() => setTab("tasks")}>할 일</button>
          <button role="tab" aria-selected={tab === "rooms"} onClick={() => setTab("rooms")}>방</button>
          <button role="tab" aria-selected={tab === "settings"} onClick={() => setTab("settings")}>설정</button>
        </div>
      </nav>

      {sheet && (sheet.id ? sheetEv : true) && (
        <EventSheet key={sheet.id || "new"} ev={sheetEv} dateKey={sheet.dateKey} data={data} ctx={ctx} commit={commit} onClose={closeSheet} accountUid={getAppShare().getSnapshot().uid} />
      )}
    </>
  );
}
