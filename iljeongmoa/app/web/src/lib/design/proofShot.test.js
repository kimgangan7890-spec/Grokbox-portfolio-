// WP-11 인증샷 수용 기준(3.12)과 실패 화면. PNG 픽셀 대신 그림을 만드는 렌더 계획(그릴 항목 목록)을 검사한다.
import { describe, expect, it, vi } from 'vitest';
import { proofShotPlan, proofShotGate, makeProofShot, proofNeedsRulesNotice, WATERMARK_DEFAULT, WATERMARK_TEXT, PROOF_TEXT } from './proofShot.js';
import { createProofPlatform, APPLY_TEXT } from './platform.js';
import { shareRulesSeen, markShareRulesSeen } from './bundle.js';
import { sampleDesign } from './samples.js';
import { emptyState } from '../store.js';

const tz = 'Asia/Seoul', now = new Date('2027-03-04T09:00:00+09:00'), screen = { width: 1080, height: 2400 };
const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function appState(privacy = 'title', hiddenEventIds = []) {
  const s = emptyState();
  s.events = Array.from({ length: 100 }, (_, i) => ({ id: `e${i}`, date: '2027-03-04', title: `비밀일정${String(i).padStart(3, '0')}`, start: hhmm(600 + i * 5), end: hhmm(630 + i * 5) }));
  s.settings = { ...s.settings, wallpaper: { privacy, hiddenEventIds } };
  return s;
}
const titles = Array.from({ length: 100 }, (_, i) => `비밀일정${String(i).padStart(3, '0')}`);
const opts = extra => ({ design: sampleDesign, now, tz, ...screen, ...extra });
const text = r => JSON.stringify(r.plan);
const noTitles = r => titles.every(t => !text(r).includes(t));

describe('WP-11 수용 기준', () => {
  it('일정 100개가 있어도 기본 설정 인증샷에는 내 일정 제목이 없다(샘플만)', () => {
    const r = proofShotPlan(opts({ appState: appState() }));
    expect(r.status).toBe('ok'); expect(r.source).toBe('sample');
    expect(noTitles(r)).toBe(true);
    expect(text(r)).toContain('샘플 약속');
  });
  it('(대조) "내 일정"+제목 표시 단계면 다음 일정 제목이 실제로 그려진다 — 위 검사가 헛돌지 않는다', () => {
    const r = proofShotPlan(opts({ appState: appState('title'), source: 'mine', mineConfirmed: true }));
    expect(r.status).toBe('ok'); expect(text(r)).toContain('비밀일정000');
    expect(text(r)).not.toContain('샘플 약속');
  });
  it('워터마크를 끄면 워터마크가 없다', () => {
    const r = proofShotPlan(opts({ watermark: false }));
    expect(r.plan.commands.some(c => c.id === '$watermark')).toBe(false);
    expect(text(r)).not.toContain(WATERMARK_TEXT);
  });
  it('워터마크 기본값은 DQ-9 첫 선택지(작게 기본 켬, 임시) — 켜면 마지막 레이어에 작은 글자', () => {
    expect(WATERMARK_DEFAULT).toBe(true);
    const last = proofShotPlan(opts()).plan.commands.at(-1);
    expect(last.id).toBe('$watermark'); expect(last.items[0].text).toBe(WATERMARK_TEXT);
    expect(last.items[0].size).toBeLessThan(60);
  });
  it('"내 일정"이고 단계가 "색만"이면 그림에 제목이 없다(WP-10 가리기 재사용)', () => {
    const r = proofShotPlan(opts({ appState: appState('color'), source: 'mine', mineConfirmed: true }));
    expect(r.status).toBe('ok'); expect(noTitles(r)).toBe(true);
  });
  it('"약어" 단계면 첫 글자만, "배경화면에서 가리기" 일정은 어느 단계에서도 제목 없음', () => {
    const short = proofShotPlan(opts({ appState: appState('short'), source: 'mine', mineConfirmed: true }));
    expect(noTitles(short)).toBe(true);
    const hidden = proofShotPlan(opts({ appState: appState('title', ['e0']), source: 'mine', mineConfirmed: true }));
    expect(text(hidden)).not.toContain('비밀일정000');
  });
  it('"내 일정"은 확인을 한 번 받기 전에는 만들지 않는다', () => {
    expect(proofShotPlan(opts({ appState: appState(), source: 'mine' }))).toMatchObject({ status: 'blocked', reason: 'mineConfirm', message: PROOF_TEXT.mineConfirm });
  });
  it('시계는 찍는 순간의 분 시각으로 멈춘다', () => {
    const r = proofShotPlan(opts({ now: new Date('2027-03-04T09:07:42+09:00') }));
    expect(r.plan.commands.find(c => c.id === 'clock').items[0].text).toBe('09:07');
  });
});

describe('WP-11 실패 화면 · WP-6 초안', () => {
  const noClock = { ...sampleDesign, layers: sampleDesign.layers.filter(l => l.id !== 'clock') };
  it('초안은 인증샷을 만들 수 없다', async () => {
    expect(proofShotGate({ design: sampleDesign, isDraft: true, screen })).toMatchObject({ ok: false, reason: 'draft' });
    const makeCanvas = vi.fn();
    expect(await makeProofShot(opts({ isDraft: true }), { makeCanvas })).toMatchObject({ status: 'blocked', reason: 'draft' });
    expect(makeCanvas).not.toHaveBeenCalled();
  });
  it('시계 검사에 실패한 디자인은 인증샷을 만들 수 없다', async () => {
    expect(proofShotPlan(opts({ design: noClock }))).toMatchObject({ status: 'blocked', reason: 'clock', message: PROOF_TEXT.clock });
    const hidden = { ...sampleDesign, layers: sampleDesign.layers.map(l => l.id === 'clock' ? { ...l, visible: false } : l) };
    expect(proofShotGate({ design: hidden, screen }).ok).toBe(false);
    expect(proofShotGate({ design: '{broken', screen }).reason).toBe('invalid');
    expect(proofShotGate({ design: { ...sampleDesign, version: 9 }, screen }).reason).toBe('update');
  });
  const fakeCanvas = fail => (w, h) => ({ width: w, height: h, getContext: () => ({}),
    toBlob: cb => cb(fail(w) ? null : new Blob([new Uint8Array([0x89, 0x50, 0x4E, 0x47])], { type: 'image/png' })) });
  it('PNG 한 장을 만든다(받은 사람이 적용할 디자인 파일이 아니다)', async () => {
    const r = await makeProofShot(opts(), { makeCanvas: fakeCanvas(() => false), render: () => {} });
    expect(r.status).toBe('ok'); expect([r.width, r.height]).toEqual([1080, 2400]);
    expect(r.fileName).toMatch(/^iljeongmoa_\d{8}_\d{4}\.png$/);
    expect(r.bytes[0]).toBe(0x89);
  });
  it('그림 만들기에 실패하면 해상도를 낮춰 한 번 더, 그래도 안 되면 "그림을 만들지 못했어요"', async () => {
    const half = await makeProofShot(opts(), { makeCanvas: fakeCanvas(w => w === 1080), render: () => {} });
    expect(half).toMatchObject({ status: 'ok', width: 540, height: 1200 });
    const render = vi.fn();
    expect(await makeProofShot(opts(), { makeCanvas: fakeCanvas(() => true), render })).toEqual({ status: 'failed', reason: 'render', message: PROOF_TEXT.failed });
    expect(render).toHaveBeenCalledTimes(2);
  });
});

describe('WP-11 규칙 4: 남의 이미지가 든 디자인은 처음 공유할 때 WP-8 공유 규칙 안내', () => {
  const withAsset = claim => ({ ...sampleDesign, assets: [{ id: 'a1', kind: 'image', file: 'assets/a1.webp', mime: 'image/webp', w: 10, h: 10, bytes: 16, sha256: '00'.repeat(32), rights: { claim, note: '' } }] });
  it('내가 만들지 않은 이미지(licensed·unknown) + 처음 → 안내. 이미 봤거나 내 이미지·이미지 없음 → 안내 없음', () => {
    expect(proofNeedsRulesNotice(withAsset('licensed'), false)).toBe(true);
    expect(proofNeedsRulesNotice(withAsset('unknown'), false)).toBe(true);
    expect(proofNeedsRulesNotice(withAsset('licensed'), true)).toBe(false);
    expect(proofNeedsRulesNotice(withAsset('self'), false)).toBe(false);
    expect(proofNeedsRulesNotice(sampleDesign, false)).toBe(false);
  });
  it('파일 공유와 같은 "봤음" 기록을 쓴다', () => {
    const mem = new Map(), storage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
    expect(shareRulesSeen(storage)).toBe(false); markShareRulesSeen(storage); expect(shareRulesSeen(storage)).toBe(true);
  });
});

describe('WP-11 저장·공유 연결', () => {
  const bytes = new Uint8Array([0x89, 0x50, 0x4E, 0x47]);
  it('Android 저장은 Capacitor 파일 저장(Documents/iljeongmoa), 실패하면 failed(화면이 "공유로 보내기" 대안)', async () => {
    const writeFile = vi.fn(async () => ({}));
    const p = createProofPlatform({ isNative: () => true, files: { writeFile } });
    expect(await p.saveImage(bytes, 'a.png')).toEqual({ status: 'saved', where: 'documents' });
    expect(writeFile.mock.calls[0][0]).toMatchObject({ path: 'iljeongmoa/a.png', directory: 'DOCUMENTS', recursive: true });
    const broken = createProofPlatform({ isNative: () => true, files: { writeFile: async () => { throw new Error('ENOSPC'); } } });
    expect(await broken.saveImage(bytes, 'a.png')).toEqual({ status: 'failed' });
  });
  it('Android 공유는 기존 DesignFiles 플러그인의 공유 시트(shareImage)로 PNG만 보낸다', async () => {
    const shareImage = vi.fn(async () => ({ status: 'shared' }));
    const p = createProofPlatform({ isNative: () => true, plugin: { shareImage } });
    expect(await p.shareImage(bytes, 'a.png')).toEqual({ status: 'shared' });
    expect(shareImage).toHaveBeenCalledWith({ data: btoa(String.fromCharCode(...bytes)), name: 'a.png' });
  });
  it('미지원 기기 적용 실패 → 인증샷 대안 안내(V32 판별 방법은 확인 전)', () => {
    expect(APPLY_TEXT.unsupported).toBe('이 기기에서는 움직이는 배경화면을 쓸 수 없어요');
    expect(APPLY_TEXT.unsupportedAlternative).toBe('인증샷으로 저장');
  });
});
