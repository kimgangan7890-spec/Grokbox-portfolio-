import { useEffect, useMemo, useRef, useState } from 'react';
import { devClientFor, runDevDeletion } from '../lib/meeting/devBackend.js';
import { createLocationController, createMockLocationSource } from '../lib/meeting/locationController.js';
import { LOCATION_LABELS, SIGNALS, shareWindow, visibleParticipants } from '../lib/meeting/liveContract.js';
import { calculateMeetingPlan, createRouteAdapter, createMockRouteProvider, requestMeetingRoute } from '../lib/meeting/planning.js';
import { acceptMeeting, observeMeeting, stopMeetingAlarms, unlinkMeeting } from '../lib/meeting/linking.js';
import { createPhoneShare, meetingSharePreview } from '../lib/meeting/sharing.js';
import { describeMeetingError } from '../lib/meeting/contract.js';
import { formatInZone } from '../lib/meeting/meetingClient.js';
import { deviceTimeZone } from '../lib/depart.js';
import { newRequestId } from '../lib/functionsClient.js';
import { travelInputError } from '../lib/travel.js';

const routes = createRouteAdapter({ provider: createMockRouteProvider() });
const phone = createPhoneShare();
const fmt = (t, tz) => t == null ? '계산 불가' : formatInZone(t, tz);

export function ParticipantList({ rows, now, timezone }) {
  return <div aria-label="참여자 현황">
    <p className="note">지도 대신 목록으로 표시해요. 목적지와 위치 정확도·갱신 시각을 확인하세요.</p>
    <ul className="agenda">{visibleParticipants(rows, now).map((r) => <li key={r.uid}>
      <div><b>{r.nickname}</b> · {LOCATION_LABELS[r.state] ?? '미공유'}
        {r.location && <p>위치 {r.location.lat}, {r.location.lng} · 정확도 반경 {r.location.accuracyM}m · 마지막 갱신 {fmt(r.location.observedAt, timezone)}</p>}
        {r.summary && <p>현재 위치 기준 도착 예상 {fmt(r.summary.etaAt, timezone)} · {r.summary.quality} · 계산 {fmt(r.summary.calculatedAt, timezone)}</p>}
        {r.signal && <p>{SIGNALS[r.signal.signal]} · 서버 접수 {fmt(r.signal.acceptedAt, timezone)} · 버전 {r.signal.statusVersion}</p>}
      </div>
    </li>)}</ul>
  </div>;
}
export function MeetingPlanPreview({ plan, timezone, now, notificationStatus }) {
  return <div className="banner" role="status" aria-label="내 출발 계획">
    <p>출발 예정 {fmt(plan?.departAt, timezone)} · 계획 도착 {fmt(plan?.etaAt, timezone)}</p>
    <p>준비 시작 {fmt(plan?.prepAt, timezone)} · {plan?.quality === 'route' ? '모의 경로' : '직접 입력'} · 계획 출발지 기준</p>
    {plan?.departAt != null && now > plan.departAt && <p>출발 예정에서 {Math.floor((now - plan.departAt) / 60000)}분 지났어요.</p>}
    {notificationStatus?.notifications === false && <p>[E7] 알림이 꺼져 있어요. 앱 안에서 출발 시각을 확인하세요.</p>}
  </div>;
}

/** Coordinates stay in R0. commit uses the existing STO → DEP → SNAP → departureBridge path. */
export default function MeetingLivePanel({ meeting, members, uid, data, commit, onReload, onSettings, notificationStatus }) {
  const client = useMemo(() => devClientFor(uid), [uid]);
  const source = useMemo(() => createMockLocationSource(), []);
  const [sharing, setSharing] = useState({ state: 'off' });
  const controller = useMemo(() => createLocationController({ client, source, onChange: setSharing }), [client, source]);
  const [rows, setRows] = useState([]), [now, setNow] = useState(Date.now());
  const [lastSeen, setLastSeen] = useState(null), [error, setError] = useState(null), [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false), [consent, setConsent] = useState(false), [precision, setPrecision] = useState('approximate');
  const [recipients, setRecipients] = useState([]), [preview, setPreview] = useState(null), [confirm, setConfirm] = useState(null);
  const [signalState, setSignalState] = useState(null), signalRequest = useRef(null);
  const [deleteJob, setDeleteJob] = useState(null);
  const link = data.meetingLinks?.find((l) => l.meetingId === meeting.meetingId && l.uid === uid);
  const local = data.events.find((e) => e.id === link?.localEventId);
  const [travel, setTravel] = useState(local?.travelMin ?? ''), [mode, setMode] = useState(local?.travelMode ?? 'transit');
  const [quality, setQuality] = useState('manual'), [origin, setOrigin] = useState({ lat: '', lng: '' });
  const originVersion = useRef(0);
  const active = meeting.status === 'active', sharingWindow = shareWindow(meeting, now);
  const tz = deviceTimeZone();
  const inputError = travelInputError(travel);
  let plan = null, planError = inputError;
  if (active && !inputError) {
    try {
      plan = calculateMeetingPlan({ meeting, events: data.events, settings: data.settings, tz,
        eventId: link?.localEventId, travelMin: travel, mode, quality, now });
    } catch {
      planError = '출발 계획을 계산할 수 없어요. 입력과 최신 모임 정보를 확인해 주세요.';
    }
  }
  const latest = useRef({ meeting, commit }); latest.current = { meeting, commit };
  const run = async (fn) => { setBusy(true); setError(null); try { return await fn(); } catch (e) { setError(e); } finally { setBusy(false); } };
  const refresh = async () => {
    try {
      const r = await client.getParticipants(meeting.meetingId);
      setRows(r.participants); setLastSeen(Date.now()); setError(null);
      const mine = r.participants.find((p) => p.uid === uid);
      if (mine?.arrivalState === 'arrived') latest.current.commit((s) => stopMeetingAlarms(s, meeting.meetingId, uid, { arrived: true, now: mine.arrivedAt }));
    } catch (e) {
      setError(e);
      if (['NOT_MEMBER', 'MEETING_CLOSED'].includes(e.code)) {
        setRows([]); void controller.stop('expired');
        latest.current.commit((s) => stopMeetingAlarms(s, meeting.meetingId, uid));
      }
    }
  };
  useEffect(() => {
    void refresh();
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(() => { void refresh(); }, 5000);
    const offline = () => { void controller.stop('paused'); setError({ code: 'NETWORK' }); };
    const hide = () => { if (document.hidden) void controller.stop('paused'); };
    globalThis.addEventListener?.('offline', offline); globalThis.document?.addEventListener('visibilitychange', hide);
    return () => { clearInterval(tick); clearInterval(poll); void controller.dispose();
      globalThis.removeEventListener?.('offline', offline); globalThis.document?.removeEventListener('visibilitychange', hide); };
  }, [client, controller, meeting.meetingId]);
  useEffect(() => { commit((s) => observeMeeting(s, meeting, uid));
    if (!active) { setRows([]); void controller.stop('expired'); }
  }, [meeting.version, meeting.status, uid, commit, controller]);
  useEffect(() => { setConsent(false); setRecipients([]); }, [meeting.audienceVersion]);
  const start = () => run(async () => {
    await controller.start({ meetingId: meeting.meetingId, consent, consentVersion: 1, audienceVersion: meeting.audienceVersion,
      recipientUids: recipients, precision, shareUntil: sharingWindow.until });
    await refresh();
  });
  const sendSignal = (signal, retry = false) => run(async () => {
    if (!retry) signalRequest.current = { meetingId: meeting.meetingId, signal, clientRequestId: newRequestId(),
      expectedStatusVersion: rows.find((r) => r.uid === uid)?.signal?.statusVersion ?? 0, audienceVersion: meeting.audienceVersion };
    setSignalState('pending');
    try { await client.sendSignal(signalRequest.current); setSignalState('accepted'); await refresh(); }
    catch (e) { setSignalState(['NETWORK', 'UNKNOWN'].includes(e.code) ? 'failed' : 'rejected'); throw e; }
  });
  const execute = () => run(async () => {
    const action = confirm; setConfirm(null);
    if (action === 'accept') {
      if (!plan || planError) return;
      const r = await client.getMeeting(meeting.meetingId);
      if (r.meeting.version !== meeting.version) { await onReload(); throw { code: 'VERSION_CONFLICT' }; }
      commit((s) => acceptMeeting(s, r.meeting, uid, { confirmed: true, tz, travel: {
        travelMin: plan.event.travelMin, travelMode: mode, travelQuality: quality, travelUpdatedAt: now,
      } })); setMessage('내 시간표에 확인한 버전을 저장했어요.');
    } else if (action === 'arrive') {
      await controller.stop('arrived'); commit((s) => stopMeetingAlarms(s, meeting.meetingId, uid, { arrived: true }));
      try { await client.setArrival({ meetingId: meeting.meetingId, arrived: true }); }
      catch (e) { setMessage('도착 전송 대기 · 다시 확인 후 재시도해 주세요.'); throw e; }
      await refresh();
    } else {
      await controller.stop('expired'); commit((s) => stopMeetingAlarms(s, meeting.meetingId, uid));
      try { await client.closeMeeting({ meetingId: meeting.meetingId, status: action }); }
      catch (e) { setMessage('방 종료 전송 대기 · 다른 참여자의 종료는 아직 확인되지 않았어요.'); throw e; }
      await onReload();
    }
  });
  const err = error ? describeMeetingError(error) : sharing.error ? describeMeetingError({ code: sharing.error }) : null;
  return <section aria-label="위치·출발·시간표">
    <h3>위치 공유</h3>
    <p>[E6] {LOCATION_LABELS[sharing.state] ?? '시작 중'}{sharing.session && ` · 남은 ${Math.max(0, Math.ceil((sharing.session.shareUntil - now) / 60000))}분`}</p>
    <p className="note">현재는 모의 위치만 사용해요. 기기 위치 권한·백그라운드 위치는 연결 전입니다.</p>
    <p className="note">목적: 모임 도착 확인. 선택한 참여자에게만 최신 위치를 제공해요. 경로 연결 시 사업자 전송 범위는 별도 확인이 필요해요. 접근은 최대 90초이며 좌표·동의 기록의 보관 정책과 미성년자 요건은 법 검토 전입니다. 이미 전달·캡처된 위치는 회수할 수 없어요.</p>
    <p>공유 가능 시간 {fmt(sharingWindow.from, meeting.timezone)} ~ {fmt(sharingWindow.until, meeting.timezone)}</p>
    <fieldset><legend>공유 대상 · 새 참여자는 다시 동의해야 해요</legend>
      {members.filter((p) => p.uid !== uid).map((p) => <label key={p.uid}><input type="checkbox" checked={recipients.includes(p.uid)}
        onChange={(e) => { setConsent(false); setRecipients((r) => e.target.checked ? [...r, p.uid] : r.filter((u) => u !== p.uid)); }} />{p.nickname}</label>)}
    </fieldset>
    <label>정확도<select value={precision} onChange={(e) => { setPrecision(e.target.value); setConsent(false); }}><option value="approximate">대략 위치</option><option value="precise">정확한 위치</option></select></label>
    <label><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />위 대상·정확도·목적·기간을 확인하고 공유에 동의해요</label>
    <div className="row">
      <button disabled={busy || !active || !consent || now < sharingWindow.from || now >= sharingWindow.until} onClick={start}>공유 시작</button>
      <button onClick={() => { void controller.stop('paused'); setRows([]); }}>공유 중지·동의 철회</button>
      {sharing.pendingStops > 0 && <button onClick={() => void controller.retryStop()}>서버 중지 재시도</button>}
      <button disabled={sharing.state !== 'sharing'} onClick={() => run(async () => {
        await source.emit({ lat: 37.5665, lng: 126.978, accuracyM: 20, observedAt: Date.now() }); await refresh();
      })}>모의 위치 1회 갱신</button>
      <button onClick={() => void source.fail('LOCATION_DENIED')}>권한 철회 시험</button>
      <button onClick={() => void source.fail()}>GPS 꺼짐 시험</button>
    </div>
    {sharing.pendingStops > 0 && <p role="status">기기 수집은 중지됐어요. 서버 중지 처리 대기 중이며 다른 기기는 접근 만료까지 표시될 수 있어요.</p>}
    {err && <p role="alert">[{err.e}] {err.message}{err.e === 'E3' && ` · 마지막 확인 ${lastSeen ? fmt(lastSeen, meeting.timezone) : '없음'}`}</p>}
    <button onClick={() => { void refresh(); void onReload(); }}>최신 상태 재시도</button>
    {['E1', 'E2'].includes(err?.e) && <p>위치 설정을 확인하거나 아래 이동시간을 직접 입력하세요. 기기 설정 열기는 실제 위치 어댑터 연결 후 제공돼요.</p>}
    <ParticipantList rows={rows} now={now} timezone={meeting.timezone} />
    {active && <>
      <h3>내 출발 계획·확인함</h3>
      <label>이동시간(분)<input type="number" min="0" max="600" step="1" value={travel}
        aria-invalid={Boolean(inputError)} aria-describedby={planError ? 'meeting-plan-error' : undefined}
        onChange={(e) => { setTravel(e.target.value); setQuality('manual'); }} /></label>
      {planError && <p id="meeting-plan-error" role="alert">{planError}</p>}
      <label>교통수단<select value={mode} onChange={(e) => { setMode(e.target.value); setQuality('manual'); originVersion.current++; }}><option value="transit">대중교통</option><option value="walk">도보</option><option value="car">자동차</option></select></label>
      <p>여유 시간은 개인 설정을 사용해요. 입력한 출발지는 기기에만 임시 보관하고 경로 요청을 누를 때 모의 경로에 전달해요.</p>
      <div className="row">{['lat', 'lng'].map((k) => <label key={k}>수동 출발지 {k === 'lat' ? '위도' : '경도'}<input type="number" value={origin[k]} onChange={(e) => { originVersion.current++; setOrigin((o) => ({ ...o, [k]: e.target.value })); }} /></label>)}</div>
      <button disabled={busy} onClick={() => run(async () => {
        const r = await requestMeetingRoute({ adapter: routes, client, meeting, uid, origin: origin.lat !== '' && origin.lng !== '' ? { lat: +origin.lat, lng: +origin.lng } : null,
          originVersion: originVersion.current, currentOriginVersion: () => originVersion.current, mode });
        setTravel(Math.ceil(r.travelSec / 60)); setQuality('route');
      })}>모의 경로 계산</button>
      <p className="note">[E4] 경로를 계산할 수 없으면 이동시간을 직접 입력하세요. 지도 제공자·외부 길찾기는 연결 전이에요.</p>
      <MeetingPlanPreview plan={plan} timezone={tz} now={now} notificationStatus={notificationStatus} />
      <button onClick={onSettings}>알림 설정</button>
      {link?.syncState === 'needs-confirmation' && <p role="status">모임 정보가 바뀌었어요. 변경 확인 전 옛 출발 알림을 보류해요.</p>}
      {link?.unlinkedAt != null ? <p>연결이 해제됐어요. 자동으로 다시 만들지 않아요.</p> : <button disabled={busy || !plan} onClick={() => setConfirm('accept')}>{link ? '최신 변경 확인' : '내 시간표에 추가'}</button>}
      {local && <p>연결된 개인 이동시간은 {local.travelMin ?? '미입력'}분이에요. 저장된 준비물·메모·개인 이동시간은 유지하며 개인 일정 편집에서 바꿀 수 있어요.</p>}
      <button disabled={busy} onClick={() => setConfirm('arrive')}>도착했어요 · 자기보고</button>
      <button disabled={busy} onClick={() => run(async () => { await client.setArrival({ meetingId: meeting.meetingId, arrived: false }); await refresh(); setMessage('도착을 취소했어요. 공유는 꺼진 상태예요.'); })}>도착 취소</button>
      <h3>상태 버튼</h3>
      <p>상태 신호의 의미·수신 대상·보관 기간은 결정 전이에요. 위치 공유·계산·도착 처리를 자동 실행하지 않아요.</p>
      <div className="row">{Object.entries(SIGNALS).map(([s, label]) => <button key={s} disabled={busy} onClick={() => sendSignal(s)}>{label}</button>)}</div>
      {signalState && <p role="status">전송 상태: {({ pending: '접수 대기', accepted: '서버 접수 · 수신 확인 아님', failed: '실패', rejected: '거절 · 최신 상태를 확인하세요' })[signalState]}</p>}
      {signalState === 'failed' && <button onClick={() => sendSignal(null, true)}>같은 신호 재시도</button>}
    </>}
    {link && link.unlinkedAt == null && <div className="row">
      <button onClick={() => commit((s) => unlinkMeeting(s, meeting.meetingId, uid))}>연결 해제·개인 일정 보존</button>
      <button onClick={() => commit((s) => unlinkMeeting(s, meeting.meetingId, uid, { deleteEvent: true }))}>연결 해제·개인 일정 삭제</button>
    </div>}
    <button onClick={() => setPreview(meetingSharePreview(meeting))}>폰 기본 공유 미리보기</button>
    {preview && <div className="banner" aria-label="공유 미리보기"><pre>{preview.text}</pre><p>외부 공유는 회수할 수 없어요. 전달 여부는 외부 앱에서 확인해 주세요.</p>
      <button onClick={async () => { const r = await phone.share(preview, true); setMessage(r.message); if (r.state !== 'failed') setPreview(null); }}>확인하고 공유 화면 열기</button>
      <button onClick={() => setPreview(null)}>공유 취소</button></div>}
    {meeting.myRole === 'owner' && <div className="row">
      {active ? <><button onClick={() => setConfirm('ended')}>모임 종료</button><button onClick={() => setConfirm('cancelled')}>모임 취소</button></>
        : <button onClick={() => run(async () => { await client.requestDeletion(meeting.meetingId); setDeleteJob(runDevDeletion(meeting.meetingId)); })}>서버 데이터 삭제·재시도</button>}
    </div>}
    {deleteJob && <p role="status">{deleteJob.state === 'complete' ? '모의 활성 데이터 삭제 완료' : '삭제 처리 중 · 재시도 필요'} · 법정 확인자료·백업 파기 정책은 별도 검토 전이에요.</p>}
    {confirm && <div className="banner" aria-label="작업 확인"><p>{confirm === 'accept' ? `${meeting.title} · ${fmt(meeting.startAt, meeting.timezone)} · ${meeting.destination?.name ?? '목적지 미정'} · 출발 ${fmt(plan?.departAt, tz)}` : '공유·위치 도착 예상·출발 알림을 중단해요. 개인 일정 보존·삭제는 별도로 선택해요.'}</p>
      <button disabled={busy || (confirm === 'accept' && !plan)} onClick={execute}>확인하고 실행</button><button onClick={() => setConfirm(null)}>취소</button></div>}
    {message && <p role="status">{message}</p>}
  </section>;
}
