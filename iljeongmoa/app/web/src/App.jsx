import { useCallback, useEffect, useRef, useState } from "react";
import { departureBridge } from "./lib/departureBridge.js";
import { store } from "./lib/store.js";
import { createAppPersistence, connectSnapshotLifecycle, snapshotReason } from "./lib/appPersistence.js";
import { nextWallpaperNotice } from "./lib/wallpaperNotice.js";
import { connectVisibleMinuteClock } from "./lib/visibleMinuteClock.js";
import { DOW, ymd, day0, bufferOf, parseYmd } from "./lib/time.js";
import CalendarTab from "./components/CalendarTab.jsx";
import AddTab from "./components/AddTab.jsx";
import SettingsTab from "./components/SettingsTab.jsx";
import TasksTab from "./components/TasksTab.jsx";
import EventSheet from "./components/EventSheet.jsx";
import MeetingTab from "./components/MeetingTab.jsx";
import { parseInviteInput, stripInviteFromUrl } from "./lib/meeting/meetingClient.js";
import WallpaperNotice from "./components/WallpaperNotice.jsx";
import { createIntakeController } from "./lib/intake/shareIntake.js";
import { shareBridge } from "./lib/intake/shareBridge.js";
import { createMockExtractCall } from "./lib/intake/mockExtractor.js";
import { createFunctionsClient } from "./lib/functionsClient.js";
import { uid } from "./lib/time.js";

// 시작 주소의 #add / #tasks / #settings / #edit=<id> 로 첫 화면을 고를 수 있다(화면 점검용).
const hash = () => (typeof location !== "undefined" ? location.hash.replace(/^#/, "") : "");
// 출발 알림 예약 결과를 화면 상태로 전달한다. 실패는 다음 성공 작성 때 사라진다(DEP-2).
let onDepartureResult = () => {};
// 축2 P0-A: #join=<코드>로 열면 참여 화면에 코드를 넣고 주소에서 바로 지운다(MEET-2 규칙 2). #meet는 모임방 목록.
const startJoinCode = parseInviteInput(hash().startsWith("join=") ? `#${hash()}` : "");
if (startJoinCode) stripInviteFromUrl();
const persistence = createAppPersistence({ store, onResult: (r) => onDepartureResult(r) });
// IN-8: TODO(Firebase 연결) 실제 call 주입 전까지 개발용 모의 추출만 쓴다(외부 AI 호출 없음). 확인함까지만 넣는다.
const extractClient = createFunctionsClient({ call: createMockExtractCall().call });
const safeJournal = (() => { try { return globalThis.localStorage ?? null; } catch { return null; } })();

export default function App() {
  const [data, setData] = useState(null);
  const dataRef = useRef(null);
  const [prefs, setPrefs] = useState(null);
  const [now, setNow] = useState(() => new Date());
  const [tab, setTab] = useState(() => (startJoinCode ? "meet" : ["add", "tasks", "settings", "meet"].includes(hash().split("=")[0]) ? hash().split("=")[0] : "cal"));
  const [selKey, setSelKey] = useState(() => ymd(day0()));
  const [viewMonth, setViewMonth] = useState(() => { const t = day0(); return new Date(t.getFullYear(), t.getMonth(), 1); });
  const [sheet, setSheet] = useState(null); // {id, dateKey} (id 없으면 새 일정)
  const [storageOk, setStorageOk] = useState(true);

  useEffect(() => {
    let alive = true;
    Promise.all([store.get(), store.getPrefs()]).then(([s, p]) => {
      if (!alive) return;
      dataRef.current = s;
      setData(s);
      setPrefs(p);
      const m = hash().match(/^edit=(.+)$/);
      if (m && s.events.some((e) => e.id === m[1])) {
        const ev = s.events.find((e) => e.id === m[1]);
        setSheet({ id: ev.id, dateKey: ev.date || ev.recur?.from || ymd(day0()) });
      }
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => connectVisibleMinuteClock(document, window, setNow), []);

  const [departureFailed, setDepartureFailed] = useState(false);
  const [deviceStatus, setDeviceStatus] = useState(null); // Android: {notifications, exactAlarm}
  // WP-10: 스냅샷 쓰기 실패 안내 {message, reason, privacy}. 어떤 경로든 성공 작성이면 지운다.
  const [wallpaperNotice, setWallpaperNotice] = useState(null);
  const [wallpaperRetrying, setWallpaperRetrying] = useState(false);
  useEffect(() => {
    onDepartureResult = (r) => {
      if (r?.departure === "failed") setDepartureFailed(true); else if (r?.departure === "scheduled") setDepartureFailed(false);
      if (r?.status === "written") setWallpaperNotice(null);
    };
    return () => { onDepartureResult = () => {}; };
  }, []);

  useEffect(() => connectSnapshotLifecycle(persistence.writer, document, window, () => {
    void departureBridge.status().then(setDeviceStatus).catch(() => {});
    void departureBridge.records().then((records) => {
      if (records) { setPrefs((p) => p ? { ...p, departureRecords: records } : p); store.savePref("departureRecords", records); }
    }).catch(() => {});
    void departureBridge.openDate().then((date) => {
      if (date) { setSelKey(date); const d = parseYmd(date); setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setTab("cal");
        setPrefs((p) => p ? { ...p, view: "day" } : p); store.savePref("view", "day"); }
    }).catch(() => {});
  }), []);

  const commit = useCallback((fn) => {
    const previous = dataRef.current;
    const next = fn(previous);
    dataRef.current = next;
    setData(next);
    const reason = snapshotReason(previous, next);
    // 저장·스냅샷 결과를 버리지 않는다: 실패(더 가리는 쪽 재시도 실패 포함)면 WP-10 안내를 띄운다.
    void persistence.save(previous, next, setStorageOk)
      .then((r) => setWallpaperNotice((n) => nextWallpaperNotice(n, r, reason)), () => {});
  }, []);

  const retryWallpaper = useCallback(() => {
    if (!wallpaperNotice) return;
    const { reason } = wallpaperNotice;
    setWallpaperRetrying(true);
    void persistence.writer.trigger(reason)
      .then((r) => setWallpaperNotice((n) => nextWallpaperNotice(n, r, reason)), () => {})
      .finally(() => setWallpaperRetrying(false));
  }, [wallpaperNotice]);

  const getState = useCallback(() => dataRef.current, []);

  // IN-8 방법 1(공유하기): 받은 글은 이 컨트롤러 메모리에만 있다. 기기 기록(journal)엔 세션 ID·상태만.
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const [intakeView, setIntakeView] = useState(null);
  const [intakeNotice, setIntakeNotice] = useState(null);
  const intakeRef = useRef(null);
  if (!intakeRef.current) {
    intakeRef.current = createIntakeController({
      extract: ({ text, received, requestId }) => extractClient.extractFromText({ source: "text", text, received, requestId }),
      commit: (fn) => commitRef.current(fn), journal: safeJournal, onDiscard: (id) => shareBridge.discard(id),
      onChange: setIntakeView, newId: uid,
    });
  }
  const dataReady = Boolean(data);
  useEffect(() => {
    if (!dataReady) return undefined;
    const intake = intakeRef.current;
    let interruptedId = null;
    let recovered = false;
    const takeShare = () => shareBridge.take().then((payload) => {
      if (payload?.inputSessionId && payload.inputSessionId === interruptedId) return shareBridge.discard(payload.inputSessionId);
      if (payload) { setIntakeNotice(null); setTab("add"); return intake.open(payload); }
      return null;
    }).catch(() => setIntakeNotice("내용을 읽지 못했어요. 글을 복사해 붙여넣기로 넣어 주세요."));
    // 재전송보다 잔여 정리 먼저(2.7). 그다음 이번 실행의 공유를 받는다.
    void intake.recover().then((r) => {
      interruptedId = r.inputSessionId ?? null;
      if (r.interrupted) setIntakeNotice("지난번 가져오기가 중간에 끝나 받은 글을 지웠어요. 필요하면 다시 공유해 주세요.");
    }).finally(() => { recovered = true; void takeShare(); });
    return shareBridge.listen(() => { if (recovered) void takeShare(); });
  }, [dataReady]);
  useEffect(() => {
    if (intakeView?.state !== "failed" || intakeView.retryUntil == null) return undefined;
    const t = setTimeout(() => intakeRef.current.expireIfStale(), Math.max(0, intakeView.retryUntil - Date.now()) + 1000);
    return () => clearTimeout(t);
  }, [intakeView?.state, intakeView?.retryUntil]);

  const setPref = useCallback((name, value) => {
    setPrefs((p) => ({ ...p, [name]: value }));
    store.savePref(name, value);
    if (name === "departureRecords") void departureBridge.record(value).catch(() => setStorageOk(false));
  }, []);

  const goKey = useCallback((key) => {
    setSelKey(key);
    const d = parseYmd(key);
    setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1));
  }, []);
  const shiftMonth = useCallback((n) => setViewMonth((v) => new Date(v.getFullYear(), v.getMonth() + n, 1)), []);
  const openSheet = useCallback((id, dateKey) => setSheet({ id, dateKey }), []);
  const closeSheet = useCallback(() => setSheet(null), []);

  if (!data || !prefs) return null;

  // 권한은 읽기만 한다. 요청 창/알림 발송 및 네이티브 권한 연결은 이번 범위 밖이다.
  // Android WebView는 브라우저 Notification이 없어 네이티브 상태를 우선한다.
  const notificationPermission = deviceStatus ? (deviceStatus.notifications ? "granted" : "denied")
    : (globalThis.Notification?.permission ?? "unavailable");
  const ctx = { events: data.events, settings: data.settings, buffer: bufferOf(data.settings), now, notificationPermission,
    exactAlarm: deviceStatus ? deviceStatus.exactAlarm : true, departureFailed };
  const todayLabel = `${now.getMonth() + 1}월 ${now.getDate()}일 ${DOW[now.getDay()]}요일`;
  const sheetEv = sheet?.id ? data.events.find((e) => e.id === sheet.id) : null;
  const pend = data.pending.length;

  return (
    <>
      <div className="wrap">
        <div className="top">
          <h1>일정모아</h1>
          <span className="muted" style={{ fontSize: 13 }}>{todayLabel}</span>
        </div>
        <WallpaperNotice notice={wallpaperNotice} busy={wallpaperRetrying} onRetry={retryWallpaper} />
        {tab === "cal" && (
          <CalendarTab data={data} ctx={ctx} prefs={prefs} setPref={setPref} selKey={selKey} viewMonth={viewMonth}
            goKey={goKey} shiftMonth={shiftMonth} openSheet={openSheet} goTab={setTab} storageOk={storageOk} />
        )}
        {tab === "add" && <AddTab data={data} ctx={ctx} commit={commit} selKey={selKey} openSheet={openSheet}
          intake={intakeRef.current} intakeView={intakeView} intakeNotice={intakeNotice} devPaste={!shareBridge.available()} />}
        {tab === "tasks" && <TasksTab data={data} commit={commit} storageOk={storageOk} />}
        {tab === "settings" && <SettingsTab data={data} commit={commit} getState={getState} notificationPermission={notificationPermission} android={Boolean(deviceStatus)} exactAlarm={ctx.exactAlarm} openMeetings={() => setTab("meet")} />}
        {/* 생성·참여는 일정 추가 없이, 패널의 명시 확인만 기존 저장 경로로 반영한다. */}
        {tab === "meet" && <MeetingTab data={data} commit={commit} notificationStatus={deviceStatus} onSettings={() => setTab("settings")} events={data.events} initialJoinCode={startJoinCode} onClose={() => setTab("settings")} />}
      </div>

      <nav className="tabs" role="tablist">
        <div className="in">
          <button role="tab" aria-selected={tab === "cal"} onClick={() => setTab("cal")}>달력</button>
          <button role="tab" aria-selected={tab === "add"} onClick={() => setTab("add")}>
            추가{pend > 0 && <span className="badge">{pend}</span>}
          </button>
          <button role="tab" aria-selected={tab === "tasks"} onClick={() => setTab("tasks")}>할 일</button>
          <button role="tab" aria-selected={tab === "settings"} onClick={() => setTab("settings")}>설정</button>
        </div>
      </nav>

      {sheet && (sheet.id ? sheetEv : true) && (
        <EventSheet key={sheet.id || "new"} ev={sheetEv} dateKey={sheet.dateKey} data={data} ctx={ctx} commit={commit} onClose={closeSheet} />
      )}
    </>
  );
}
