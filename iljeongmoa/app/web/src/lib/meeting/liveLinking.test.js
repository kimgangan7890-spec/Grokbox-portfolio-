import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { createMockMeetingServer } from './mockServer.js';
import { createMeetingClient } from './meetingClient.js';
import { calculateMeetingPlan } from './planning.js';
import { acceptMeeting, observeMeeting, stopMeetingAlarms, unlinkMeeting } from './linking.js';
import { createPhoneShare, meetingSharePreview } from './sharing.js';
import { LIVE_POLICY } from './liveContract.js';
import { calculateDepartures, minuteTimestamp } from '../depart.js';
import { createSnapshot } from '../snapshot.js';
import { createAlarmPlan } from '../departurePlan.js';
import { widgetModel } from '../departureWidget.js';
import { calendarDepartures } from '../calendarDay.js';
import { travelInputError } from '../travel.js';
import MeetingLivePanel from '../../components/MeetingLivePanel.jsx';
import DepartureBanner from '../../components/DepartureBanner.jsx';

const tz = 'Asia/Seoul', date = '2027-03-04';
const kst = (time, d = date) => new Date(`${d}T${time}+09:00`);
const settings = { buffer: 10, departure: { prepFrom: 'never' }, wallpaper: { privacy: 'title', hiddenEventIds: [] } };
const meeting = (extra = {}) => ({ meetingId: 'm1', title: '팀 모임', status: 'active', version: 1, destinationVersion: 1,
  timezone: tz, startAt: +kst('18:00'), endAt: +kst('19:00'), destination: { name: '강남역' }, ...extra });
const empty = () => ({ events: [], settings, meetingLinks: [], todos: [], pending: [], deleted: [] });
const accept = (s, m = meeting(), travel = { travelMin: 35, travelQuality: 'manual' }, now = +kst('09:00')) =>
  acceptMeeting(s, m, 'A', { confirmed: true, tz, now, travel });

describe('MEET-6 같은 출발 시각', () => {
  it('18:00 시작·이동 35분·여유 10분 → 17:15, 기존 DEP 계산·알림 예약과 동일', () => {
    const now = +kst('09:00');
    const plan = calculateMeetingPlan({ meeting: meeting(), settings, tz, travelMin: 35, mode: 'transit', now });
    expect(plan.departAt).toBe(+kst('17:15'));
    expect(plan.etaAt).toBe(+kst('17:50'));
    const s = accept(empty());
    const direct = calculateDepartures(s.events, date, settings, tz)[0];
    expect(minuteTimestamp(date, direct.leaveAt, tz)).toBe(plan.departAt);
    const snap = createSnapshot(s, { now: new Date(now), tz });
    const alarm = createAlarmPlan(s, snap, { now, tz });
    // 승인 전(acceptedVersion=version) 확인이 끝났으므로 go 알림이 같은 시각에 예약된다.
    expect(alarm.items.find((i) => i.kind === 'go').fireAt).toBe(new Date(plan.departAt).toISOString());
  });
});

describe('MEET-7 시간표 연결', () => {
  it('승인 2회 → 연결 일정·링크 1개, 개인 T9(준비물·메모) 보존, 모임 원본 필드만 갱신', () => {
    let s = accept(empty());
    s = accept(s);
    expect(s.events).toHaveLength(1); expect(s.meetingLinks).toHaveLength(1);
    const id = s.events[0].id;
    s = { ...s, events: s.events.map((e) => ({ ...e, bring: ['우산'], bringDone: ['우산'], memo: '개인 메모', travelMin: 40 })) };
    const changed = meeting({ version: 2, startAt: +kst('18:30'), endAt: +kst('19:30') });
    s = observeMeeting(s, changed, 'A', +kst('10:00'));
    expect(s.meetingLinks[0].syncState).toBe('needs-confirmation'); // 확인 전 옛 알림 보류
    s = accept(s, changed, { travelMin: 99, travelQuality: 'manual' });
    expect(s.events).toHaveLength(1); expect(s.meetingLinks).toHaveLength(1);
    expect(s.events[0]).toMatchObject({ id, start: '18:30', bring: ['우산'], bringDone: ['우산'], memo: '개인 메모', travelMin: 40 });
  });

  it('연결 일정을 지운 뒤 승인·동기화를 해도 다시 만들지 않는다', () => {
    let s = accept(empty());
    s = { ...s, events: [] };
    s = observeMeeting(s, meeting({ version: 2 }), 'A', +kst('10:00'));
    expect(s.events).toEqual([]);
    expect(accept(s, meeting({ version: 3 })).events).toEqual([]);
    expect(observeMeeting(s, meeting({ version: 3 }), 'A').events).toEqual([]);
    expect(s.meetingLinks).toHaveLength(1);
    s = unlinkMeeting(accept(empty()), 'm1', 'A', { deleteEvent: true });
    expect(accept(s).events).toEqual([]);
  });

  it('승인 대기(옛 버전) 동안 소리 알림 0', () => {
    let s = accept(empty());
    s = observeMeeting(s, meeting({ version: 2 }), 'A', +kst('10:00'));
    const now = +kst('09:00'), alarm = createAlarmPlan(s, createSnapshot(s, { now: new Date(now), tz }), { now, tz });
    expect(alarm.items.filter((i) => ['go', 'over'].includes(i.kind))).toEqual([]);
  });
});

describe('R1 종료·도착한 모임의 출발 카운트다운', () => {
  const now = new Date(+kst('17:10'));
  const widget = (s) => widgetModel(createSnapshot(s, { now, tz }), { now, tz });
  const bannerRows = (s) => calendarDepartures({ events: s.events, settings, now, tz });
  it('진행 중에는 카운트다운이 있고, 도착·종료 뒤에는 위젯·배너·스냅샷에서 모두 사라진다', () => {
    const live = accept(empty());
    expect(widget(live).countdownAt).not.toBeNull(); expect(bannerRows(live)).toHaveLength(1);
    for (const s of [stopMeetingAlarms(live, 'm1', 'A', { arrived: true, now: +kst('14:00') }),
      observeMeeting(live, meeting({ status: 'ended', version: 2 }), 'A', +kst('14:00'))]) {
      expect(widget(s).countdownAt).toBeNull();
      expect(bannerRows(s)).toEqual([]);
      const snap = createSnapshot(s, { now, tz });
      expect(snap.upcoming.every((r) => r.leaveAt === null)).toBe(true); // 일정 자체는 남는다
      expect(snap.upcoming).toHaveLength(1);
    }
  });
});

describe('C14 변경 확인 대기 중 카운트다운 보류', () => {
  const now = new Date(+kst('17:10'));
  const widget = (s) => widgetModel(createSnapshot(s, { now, tz }), { now, tz });
  const pending = () => observeMeeting(accept(empty()), meeting({ version: 2, startAt: +kst('18:30'), endAt: +kst('19:30') }), 'A', +kst('10:00'));
  it('대기 중에는 위젯 countdownAt 없음·"변경 확인 필요", 배너도 카운트다운 대신 확인 필요', () => {
    const s = pending();
    expect(widget(accept(empty())).countdownAt).not.toBeNull();
    expect(widget(s)).toMatchObject({ stage: 'confirm', countdownAt: null, message: '변경 확인 필요', footer: '' });
    expect(calendarDepartures({ events: s.events, settings, now, tz })).toEqual([]);
    const ctx = { events: s.events, settings, now, tz, tz2: tz }, html = renderToString(createElement(DepartureBanner, { ctx, prefs: {}, setPref: () => {}, goTab: () => {} }));
    expect(html).toContain('변경 확인 필요'); expect(html).not.toContain('출발</div>');
  });
  it('대기 중 소리 알림 0, 승인 후 새 기준(17:45) 카운트다운, 거절(옛 버전 유지)은 기존 그대로', () => {
    const s = pending(), alarm = createAlarmPlan(s, createSnapshot(s, { now, tz }), { now: +now, tz });
    expect(alarm.items.filter((i) => ['go', 'over'].includes(i.kind))).toEqual([]);
    const ok = accept(s, meeting({ version: 2, startAt: +kst('18:30'), endAt: +kst('19:30') }));
    expect(widget(ok).countdownAt).toBe(+kst('17:45'));
    const rejected = observeMeeting(s, meeting({ version: 1 }), 'A', +kst('10:05'));
    expect(rejected).toBe(s); // 옛 버전 재관찰은 상태를 바꾸지 않는다(거절 동작은 DQ-32 결정 전)
    const back = { ...s, events: s.events.map((e) => ({ ...e, version: e.acceptedVersion })) };
    expect(widget(back).countdownAt).toBe(+kst('17:15'));
  });
});

describe('MEET-8 공유', () => {
  const preview = meetingSharePreview(meeting());
  it('미리보기 취소는 OS 호출 0, 시트 취소는 cancelled, 성공 문구는 전달 완료가 아니다', async () => {
    const share = vi.fn().mockResolvedValue(undefined), phone = createPhoneShare({ web: { share }, isNative: () => false });
    expect((await phone.share(preview, false)).state).toBe('preview'); expect(share).not.toHaveBeenCalled();
    expect(preview.text).not.toMatch(/ETA|lat|lng|token/i);
    const ok = await phone.share(preview, true);
    expect(share).toHaveBeenCalledTimes(1); expect(ok.state).toBe('returned'); expect(ok.message).not.toMatch(/전달 완료|전송 완료/);
    share.mockRejectedValue(Object.assign(new Error('x'), { name: 'AbortError' }));
    expect((await phone.share(preview, true)).state).toBe('cancelled');
    share.mockRejectedValue(new Error('boom'));
    expect((await phone.share(preview, true)).state).toBe('failed');
  });
});

describe('B2 이동시간 입력 검증', () => {
  it.each(['1.5', '601', '-1', 'abc'])('%s → 오류 문구, 계산은 던지지 않고 패널 렌더도 예외 없음', (bad) => {
    expect(travelInputError(bad)).toMatch(/0~600/);
    expect(travelInputError('')).toBeNull(); expect(travelInputError('0')).toBeNull(); expect(travelInputError('600')).toBeNull();
    const base = accept(empty());
    const data = { ...base, events: base.events.map((e) => ({ ...e, travelMin: bad })) };
    let html;
    expect(() => { html = renderToString(createElement(MeetingLivePanel, { meeting: meeting(), members: [], uid: 'A', data,
      commit: () => {}, onReload: () => {}, onSettings: () => {}, notificationStatus: null })); }).not.toThrow();
    expect(html).toContain('이동 시간은 0~600 사이의 정수로 입력하세요.');
    expect(html).toMatch(/내 시간표에 추가|최신 변경 확인/); // 버튼은 남고 disabled
  });
});

describe('B1 연결', () => {
  it('MeetingTab 상세가 MeetingLivePanel을 렌더하고 App이 commit을 넘긴다', () => {
    const tab = readFileSync(new URL('../../components/MeetingTab.jsx', import.meta.url), 'utf8');
    expect(tab).toMatch(/import MeetingLivePanel from "\.\/MeetingLivePanel\.jsx"/);
    expect(tab).toMatch(/<MeetingLivePanel meeting=\{m\}[\s\S]*?commit=\{commit\}/);
    expect(tab).toMatch(/<Detail [^>]*commit=\{commit\}/);
    expect(readFileSync(new URL('../../App.jsx', import.meta.url), 'utf8')).toMatch(/<MeetingTab data=\{data\} commit=\{commit\}/);
  });
});

describe('R3 비수신자에게 타인의 공유 상태 비노출', () => {
  it('A가 B에게만 공유하면 C에게 A는 미공유·기한 0·좌표 0, B에게는 공유 중', async () => {
    const T0 = Date.parse('2026-11-17T17:00:00+09:00'), clock = { t: T0 };
    const server = createMockMeetingServer({ now: () => clock.t });
    const cl = (u) => createMeetingClient({ backend: server.asUser(u) }), a = cl('A'), b = cl('B'), c = cl('C');
    const { meeting: m } = await a.createMeeting({ title: '모임', startAt: T0 + 3600000, endAt: T0 + 7200000 });
    const inv = await a.createInvite({ meetingId: m.meetingId });
    await b.joinByInvite({ code: inv.token, nickname: '비' }); await c.joinByInvite({ code: inv.token, nickname: '씨' });
    const { session } = await a.startSharing({ meetingId: m.meetingId, consent: true, consentVersion: 1,
      audienceVersion: (await a.getMeeting(m.meetingId)).meeting.audienceVersion, recipientUids: ['B'], precision: 'precise', shareUntil: T0 + 5400000 });
    await a.uploadLocation({ meetingId: m.meetingId, sessionId: session.sessionId, sequence: 1, lat: 37.5, lng: 127, accuracyM: 20, observedAt: T0 });
    const rowA = async (cli) => (await cli.getParticipants(m.meetingId)).participants.find((p) => p.uid === 'A');
    expect(await rowA(c)).toMatchObject({ state: 'off', shareUntil: 0, location: null, summary: null });
    expect(await rowA(b)).toMatchObject({ state: 'sharing' });
    expect((await rowA(b)).location).not.toBeNull();
    clock.t += LIVE_POLICY.accessMs; // 수신자는 TTL 뒤 stale로 보이고 비수신자는 계속 미공유
    expect(await rowA(b)).toMatchObject({ state: 'stale', location: null });
    expect(await rowA(c)).toMatchObject({ state: 'off', location: null });
  });
});
