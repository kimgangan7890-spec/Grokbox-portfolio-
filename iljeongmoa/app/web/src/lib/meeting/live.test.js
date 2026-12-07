import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockMeetingServer } from './mockServer.js';
import { createMeetingClient } from './meetingClient.js';
import { createLocationController, createMockLocationSource } from './locationController.js';
import { LIVE_POLICY, visibleParticipants } from './liveContract.js';

const T0 = Date.parse('2026-11-17T17:00:00+09:00');
// Test-only audience/retention injection; TODO(DQ-70·DQ-65) stays undecided in the app.
const signalPolicy = { signalRecipients: () => ['B'], signalTtlMs: 60000 };
async function room(policy = {}) {
  const clock = { t: T0 }, server = createMockMeetingServer({ now: () => clock.t, policy });
  const client = (uid) => createMeetingClient({ backend: server.asUser(uid) });
  const a = client('A'), b = client('B'), c = client('C');
  const { meeting } = await a.createMeeting({ title: '모임', startAt: T0 + 3600000, endAt: T0 + 7200000 });
  const mid = meeting.meetingId;
  const invite = await a.createInvite({ meetingId: mid });
  await b.joinByInvite({ code: invite.token, nickname: '비' });
  const input = async (recipientUids = ['B']) => ({ meetingId: mid, consent: true, consentVersion: 1,
    audienceVersion: (await a.getMeeting(mid)).meeting.audienceVersion, recipientUids,
    precision: 'precise', shareUntil: T0 + 5400000 });
  const start = async (recipients) => (await a.startSharing(await input(recipients))).session;
  const fix = () => ({ lat: 37.5, lng: 127, accuracyM: 20, observedAt: clock.t });
  const upload = (s, sequence = 1) => a.uploadLocation({ ...fix(), meetingId: mid, sessionId: s.sessionId, sequence });
  const signal = async (extra = {}) => ({ meetingId: mid, signal: 'departed', clientRequestId: 'signal-request-1',
    expectedStatusVersion: 0, audienceVersion: (await a.getMeeting(mid)).meeting.audienceVersion, ...extra });
  return { clock, server, client, a, b, c, mid, invite, input, start, fix, upload, signal };
}
const controllers = [];
afterEach(async () => { for (const controller of controllers.splice(0)) await controller.dispose(); });
function controllerFor(env, client = env.a) {
  const source = createMockLocationSource(), updates = [];
  const controller = createLocationController({ client, source, now: () => env.clock.t,
    setTimer: vi.fn(), clearTimer: vi.fn(), onChange: (s) => updates.push(s) });
  controllers.push(controller);
  return { controller, source, updates };
}

describe('MEET-4/5/11 위치 동의·철회·접근 수명', () => {
  it('방 열람·동의만으로 센서 수집과 업로드 0, 동의 없는 시작도 거절', async () => {
    const e = await room(), upload = vi.spyOn(e.a, 'uploadLocation');
    const { controller, source } = controllerFor(e);
    await e.a.getMeeting(e.mid); await e.a.getParticipants(e.mid);
    const consent = await e.input(); // checking consent is separate from calling start
    await source.emit(e.fix());
    expect(consent.consent).toBe(true);
    expect(source.active).toBe(false); expect(source.collected).toBe(0);
    expect(upload).not.toHaveBeenCalled();
    await expect(controller.start({ ...consent, consent: false })).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
    await expect(e.a.startSharing({ ...consent, consent: false })).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
    await expect(e.a.uploadLocation({ ...e.fix(), meetingId: e.mid, sessionId: 'not-started', sequence: 1 }))
      .rejects.toMatchObject({ code: 'SHARING_EXPIRED' });
    expect(e.server.inspect().shareSessions).toEqual([]);
    expect(e.server.inspect().liveLocations).toEqual([]);
  });

  it('온라인 중지는 좌표·요약을 지우며 옛 세션 업로드를 거절하고 늦은 stop은 새 세션을 유지', async () => {
    const e = await room(), old = await e.start();
    await e.upload(old);
    await e.a.stopSharing({ meetingId: e.mid, sessionId: old.sessionId });
    await expect(e.upload(old, 2)).rejects.toMatchObject({ code: 'SHARING_EXPIRED' });
    expect(e.server.inspect().liveLocations).toEqual([]);
    const next = await e.start();
    expect(next.sessionId).not.toBe(old.sessionId);
    await e.a.stopSharing({ meetingId: e.mid, sessionId: old.sessionId });
    await e.upload(next);
    expect((await e.b.getLocation(e.mid, 'A')).location.sessionId).toBe(next.sessionId);
  });

  it('오프라인 중지는 즉시 센서를 끄고 좌표 없는 stop만 대기·재시도한다', async () => {
    const e = await room(), stop = vi.spyOn(e.a, 'stopSharing'), upload = vi.spyOn(e.a, 'uploadLocation');
    const { controller, source, updates } = controllerFor(e);
    await controller.start(await e.input()); await source.emit(e.fix());
    const collected = source.collected, uploaded = upload.mock.calls.length;
    stop.mockRejectedValue({ code: 'NETWORK' });
    const stopping = controller.stop();
    expect(source.active).toBe(false);
    await source.emit(e.fix()); await stopping;
    expect(source.collected).toBe(collected); expect(upload).toHaveBeenCalledTimes(uploaded);
    expect(controller.state).toMatchObject({ state: 'paused', session: null, pendingStops: 1 });
    expect(updates.at(-1).pendingStops).toBe(1);
    for (const [body] of stop.mock.calls) expect(Object.keys(body).sort()).toEqual(['meetingId', 'sessionId']);
    e.clock.t += LIVE_POLICY.accessMs;
    await expect(e.b.getLocation(e.mid, 'A')).rejects.toMatchObject({ code: 'LOCATION_UNAVAILABLE' });
    stop.mockRestore();
    await controller.retryStop();
    expect(controller.state.pendingStops).toBe(0);
    expect(e.server.inspect().liveLocations).toEqual([]);
    expect(upload).toHaveBeenCalledTimes(uploaded); // no buffered coordinate replay
  });

  it('업로드 중 네트워크 실패도 수집을 중지하고 재연결 후 좌표를 재전송하지 않는다', async () => {
    const e = await room(), upload = vi.spyOn(e.a, 'uploadLocation').mockRejectedValue({ code: 'NETWORK' });
    const { controller, source } = controllerFor(e);
    await controller.start(await e.input()); await source.emit(e.fix());
    await source.emit(e.fix()); await controller.retryStop();
    expect(source.active).toBe(false); expect(source.collected).toBe(1);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(controller.state.state).toBe('stale');
  });

  it('TTL 문서 잔존에도 조회 거절·열린 화면의 위치와 ETA 제거', async () => {
    const e = await room(), s = await e.start(); await e.upload(s);
    await e.a.publishSummary({ meetingId: e.mid, sessionId: s.sessionId, meetingVersion: 1,
      etaAt: T0 + 1200000, quality: 'route', calculatedAt: T0, validUntil: T0 + LIVE_POLICY.accessMs });
    const cached = (await e.b.getParticipants(e.mid)).participants;
    expect(cached[0].location).not.toBeNull(); expect(cached[0].summary).not.toBeNull();
    e.clock.t = cached[0].location.accessUntil;
    expect(e.server.inspect().liveLocations).toHaveLength(1);
    await expect(e.b.getLocation(e.mid, 'A')).rejects.toMatchObject({ code: 'LOCATION_UNAVAILABLE' });
    expect(visibleParticipants(cached, e.clock.t)[0]).toMatchObject({ location: null, summary: null, state: 'stale' });
    expect((await e.b.getParticipants(e.mid)).participants[0]).toMatchObject({ location: null, summary: null });
  });

  it('새 멤버는 재동의 전 좌표 0, 대상 확대를 확인한 새 세션만 접근 허용', async () => {
    const e = await room(), s = await e.start(); await e.upload(s);
    await e.c.joinByInvite({ code: e.invite.token, nickname: '씨' });
    await expect(e.c.getLocation(e.mid, 'A')).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    expect((await e.c.getParticipants(e.mid)).participants[0].location).toBeNull();
    const fresh = await e.start(['B', 'C']); await e.upload(fresh);
    expect((await e.c.getLocation(e.mid, 'A')).location.sessionId).toBe(fresh.sessionId);
    await expect(e.upload(s, 2)).rejects.toMatchObject({ code: 'SHARING_EXPIRED' });
  });

  it.each(['leave', 'remove'])('%s 후 조회 거절, 초대 토큰만 가진 비회원도 조회 거절', async (action) => {
    const e = await room(), s = await e.start(); await e.upload(s);
    await expect(e.c.getLocation(e.mid, 'A')).rejects.toMatchObject({ code: 'NOT_MEMBER' });
    if (action === 'leave') await e.b.leaveMeeting({ meetingId: e.mid });
    else await e.a.removeMember({ meetingId: e.mid, uid: 'B' });
    await expect(e.b.getLocation(e.mid, 'A')).rejects.toMatchObject({ code: 'NOT_MEMBER' });
    await expect(e.b.getParticipants(e.mid)).rejects.toMatchObject({ code: 'NOT_MEMBER' });
  });

  it('탈퇴 후 같은 UID 재가입에도 옛 수신 권한은 부활하지 않는다', async () => {
    const e = await room(), s = await e.start(); await e.upload(s);
    await e.b.leaveMeeting({ meetingId: e.mid }); e.clock.t++;
    await e.b.joinByInvite({ code: e.invite.token, nickname: '다시 비' });
    await expect(e.b.getLocation(e.mid, 'A')).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    expect((await e.b.getParticipants(e.mid)).participants[0].location).toBeNull();
  });

  it('GPS 없이 수동 도착 가능, 공유 세션 무효화·도착 취소 후에도 off 유지', async () => {
    const e = await room(), s = await e.start(); await e.upload(s);
    await e.a.setArrival({ meetingId: e.mid, arrived: true });
    expect(e.server.inspect().liveLocations).toEqual([]);
    await expect(e.upload(s, 2)).rejects.toMatchObject({ code: 'SHARING_EXPIRED' });
    await e.a.setArrival({ meetingId: e.mid, arrived: false });
    expect(e.server.inspect().shareSessions[0].state).toBe('off');
    await expect(e.upload(s, 2)).rejects.toMatchObject({ code: 'SHARING_EXPIRED' });
    expect((await e.b.setArrival({ meetingId: e.mid, arrived: true })).arrivalState).toBe('arrived');
  });
});

describe('MEET-9 종료·삭제 재시도', () => {
  it.each(['ended', 'cancelled'])('%s 후 위치 읽기·쓰기·초대·상태 신호 거절', async (status) => {
    const e = await room(signalPolicy), s = await e.start(); await e.upload(s);
    const request = await e.signal(); await e.a.sendSignal(request);
    await e.a.closeMeeting({ meetingId: e.mid, status });
    await expect(e.b.getLocation(e.mid, 'A')).rejects.toMatchObject({ code: 'MEETING_CLOSED' });
    await expect(e.upload(s, 2)).rejects.toMatchObject({ code: 'MEETING_CLOSED' });
    await expect(e.a.sendSignal(request)).rejects.toMatchObject({ code: 'MEETING_CLOSED' });
    await expect(e.c.joinByInvite({ code: e.invite.token, nickname: '씨' })).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
    expect((await e.b.getParticipants(e.mid)).participants.every((p) => !p.location && !p.summary && !p.signal)).toBe(true);
  });

  it('삭제 중단 후 재실행은 하위 컬렉션을 비우고 민감하지 않은 묘비만 남긴다', async () => {
    const e = await room(signalPolicy), s = await e.start(); await e.upload(s);
    await e.a.sendSignal(await e.signal());
    await e.a.closeMeeting({ meetingId: e.mid }); await e.a.requestDeletion(e.mid);
    expect(e.server.runDeletion(e.mid, { failAfter: 1 })).toMatchObject({ state: 'pending', attempts: 1, alert: '삭제 재시도 필요' });
    await expect(e.b.getParticipants(e.mid)).rejects.toMatchObject({ code: 'NOT_MEMBER' });
    const done = e.server.runDeletion(e.mid);
    expect(done).toMatchObject({ state: 'complete', attempts: 2 });
    expect(e.server.runDeletion(e.mid)).toEqual(done);
    expect((await e.a.deletionStatus(e.mid)).job).toEqual(done);
    const db = e.server.inspect();
    for (const name of ['shareSessions', 'liveLocations', 'arrivalSummaries', 'statusSignals', 'statusReceipts', 'members', 'invites', 'receipts'])
      expect(db[name], name).toEqual([]);
    expect(db.meetings).toEqual([{ meetingId: e.mid, ownerUid: 'A', status: 'deleted', deletedAt: e.clock.t }]);
  });
});

describe('CHAT-1/2 모의 두 기기 신호', () => {
  it('미결정 기본 정책은 POLICY_PENDING, 부수 효과 0', async () => {
    const e = await room();
    await expect(e.a.sendSignal(await e.signal())).rejects.toMatchObject({ code: 'POLICY_PENDING' });
    expect(e.server.inspect().statusSignals).toEqual([]); expect(e.server.inspect().shareSessions).toEqual([]);
  });

  it('동일 요청 두 번은 한 번 반영, B는 같은 ID/버전·C는 신호 0, 역순 요청 거절', async () => {
    const e = await room(signalPolicy);
    await e.c.joinByInvite({ code: e.invite.token, nickname: '씨' });
    const request = await e.signal();
    const [first, retry] = await Promise.all([e.a.sendSignal(request), e.a.sendSignal(request)]);
    expect(retry).toEqual(first);
    expect(e.server.inspect().statusSignals).toHaveLength(1); expect(e.server.inspect().statusReceipts).toHaveLength(1);
    expect((await e.b.getParticipants(e.mid)).participants[0].signal).toMatchObject({ clientRequestId: request.clientRequestId, statusVersion: 1 });
    expect((await e.c.getParticipants(e.mid)).participants.every((p) => !p.signal)).toBe(true);
    await e.a.sendSignal({ ...request, clientRequestId: 'signal-request-2', signal: 'late10', expectedStatusVersion: 1 });
    await expect(e.a.sendSignal({ ...request, clientRequestId: 'signal-out-of-order' })).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect((await e.b.getParticipants(e.mid)).participants[0].signal).toMatchObject({ signal: 'late10', statusVersion: 2 });
    expect(e.server.inspect().shareSessions).toEqual([]); // signal never implicitly starts sharing
    expect(e.server.inspect().members.every((m) => !m.arrivedAt)).toBe(true);
    e.clock.t += signalPolicy.signalTtlMs;
    expect((await e.b.getParticipants(e.mid)).participants.every((p) => !p.signal)).toBe(true);
  });

  it('탈퇴 뒤 접수된 요청 재시도·대기 신호 모두 거절하고 반영 0', async () => {
    const e = await room(signalPolicy), request = await e.signal();
    await e.b.sendSignal(request);
    await e.b.leaveMeeting({ meetingId: e.mid });
    const before = e.server.inspect();
    await expect(e.b.sendSignal(request)).rejects.toMatchObject({ code: 'NOT_MEMBER' });
    await expect(e.b.sendSignal({ ...request, clientRequestId: 'offline-pending-request' })).rejects.toMatchObject({ code: 'NOT_MEMBER' });
    expect(e.server.inspect()).toEqual(before);
  });

  it('목록 밖 enum·자유 문장 payload는 서버에서 거절', async () => {
    const e = await room(signalPolicy), request = await e.signal();
    for (const payload of [{ ...request, signal: 'hello' }, { ...request, text: '자유 문장' }])
      await expect(e.server.asUser('A').call('sendSignal', payload)).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    expect(e.server.inspect().statusSignals).toEqual([]);
  });
});
