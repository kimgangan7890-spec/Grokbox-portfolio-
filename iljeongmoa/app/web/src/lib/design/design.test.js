import { describe, expect, it } from 'vitest';
import { readDesign, serializeDesign, importDesign, validateBundleEntries, LIMITS } from './document.js';
import { checkClock } from './clockCheck.js';
import { createRenderPlan, textItem } from './renderPlan.js';
import { sampleDesign, dotDesign, sampleSnapshot } from './samples.js';
import { calculateDay, selectNextAppointment } from '../depart.js';
import { createSnapshot } from '../snapshot.js';
import { polar } from '../ring.js';
import { coveredArea } from './geometry.js';
import { verifyAsset, reencodeImage } from './assets.js';
import { renderCanvas } from './canvasRenderer.js';
const copy = v => structuredClone(v);
const screen = { width: 1000, height: 2000 };
const now = new Date('2027-03-04T11:40:00+09:00'), tz = 'Asia/Seoul';
const clockDesign = () => ({ ...copy(sampleDesign), layers: [copy(sampleDesign.layers[1])] });
const plan = (extras = {}) => createRenderPlan({ design: sampleDesign, snapshot: sampleSnapshot(), now, tz, ...screen, ...extras });
const clock = (change = {}) => { const d = clockDesign(); Object.assign(d.layers[0], change); return checkClock(d, screen); };
const messages = p => p.commands.flatMap(l => l.items).filter(c => c.op === 'text').map(c => c.text).join('\n');

describe('WP-5 allowlist and security', () => {
  it('round trips choices and normalizes unknown fields without mutating input', () => {
    for (const d of [sampleDesign, dotDesign]) {
      const input = copy(d); const result = readDesign(serializeDesign(d));
      expect(result.status).toBe('ok'); expect(result.design.layers.find(l => l.type === 'ring24').currentTimeStyle).toBe(d.layers[2].currentTimeStyle);
      expect(result.design.layers[2].nextCountdownPlacement).toBe(d.layers[2].nextCountdownPlacement); expect(d).toEqual(input);
    }
  });
  it('S1/S2/S5/S6/S9: 100 private schedules and nested caches cannot leak', () => {
    const d = copy(sampleDesign); const events = Array.from({ length: 100 }, (_, i) => ({ title: `PRIVATE_TITLE_${i}`, place: `PRIVATE_PLACE_${i}` }));
    Object.assign(d, { events, snapshot: { upcoming: events }, accountId: 'PRIVATE_ACCOUNT', selection: events, author: { nick: '별명', email: 'PRIVATE_EMAIL' } });
    for (const l of d.layers) Object.assign(l, { currentValue: events, nextRemainingMin: 88, style: { ...l.style, cache: events, account: 'PRIVATE_ACCOUNT' } });
    const exported = serializeDesign(d);
    for (const e of events) { expect(exported).not.toContain(e.title); expect(exported).not.toContain(e.place); }
    expect(exported).not.toContain('PRIVATE_'); expect(exported).not.toContain('nextRemainingMin'); expect(JSON.parse(exported).author).toEqual({ nick: '별명' });
  });
  it('S8 preserves deliberately authored static text', () => {
    const d = clockDesign(); d.layers.push({ id: 'txt', type: 'text', text: '직접 적은 글자' });
    expect(serializeDesign(d)).toContain('직접 적은 글자');
  });
  it('skips unknown kinds/binds but keeps supported future fields and warns', () => {
    const d = copy(sampleDesign); d.version = 7; d.minRenderer = 9;
    d.layers.push({ type: 'future.thing' }, { type: 'bind.text', bind: 'account.email' });
    const r = readDesign(d); expect(r.warnings).toEqual(['UPDATE_RENDERER', 'SKIPPED_LAYERS']); expect(r.design.layers).toHaveLength(5);
    expect(importDesign(d, 'new_local').design.id).toBe('new_local');
  });
  it.each(['schema', 'version', 'canvas', 'layers'])('rejects missing required %s', key => { const d = copy(sampleDesign); delete d[key]; expect(readDesign(d).status).toBe('broken'); });
  it.each([NaN, Infinity, '8', null])('rejects hostile coordinates %s', value => { const d = clockDesign(); d.layers[0].x = value; expect(readDesign(d).status).toBe('broken'); });
  it('rejects limits, bad colors, duplicate IDs and unsupported canvas', () => {
    const variants = [d => d.layers = Array(61).fill(d.layers[0]), d => d.canvas.frameW = 1080,
      d => d.layers[0].style.color = 'url(https://secret)', d => d.layers.push(copy(d.layers[0])), d => d.name = 'x'.repeat(31), d => d.assets = Array(13).fill({})];
    for (const mutate of variants) { const d = clockDesign(); mutate(d); expect(readDesign(d).status).toBe('broken'); }
  });
  it.each(['../x', '/design.json', 'assets/../a.webp', 'assets/a.png', 'assets/a-b.webp', 'assets/a.webp/evil', 'C:\\x'])('rejects archive path %s before extraction', path => {
    expect(() => validateBundleEntries([{ path: 'design.json', bytes: 2 }, { path, bytes: 10 }], 12)).toThrow();
  });
  it('rejects zip bombs, links, duplicate paths and oversized archives', () => {
    expect(() => validateBundleEntries([{ path: 'design.json', bytes: LIMITS.unpacked + 1 }], 1)).toThrow();
    expect(() => validateBundleEntries([{ path: 'design.json', bytes: 2, symlink: true }], 2)).toThrow();
    expect(() => validateBundleEntries([{ path: 'design.json', bytes: 2 }, { path: 'design.json', bytes: 2 }], 4)).toThrow();
    expect(() => validateBundleEntries([{ path: 'design.json', bytes: 2 }], LIMITS.packed + 1)).toThrow();
    expect(validateBundleEntries([{ path: 'design.json', bytes: 2 }, { path: 'assets/a1.webp', bytes: 12 }], 14)).toBe(true);
  });
  it('re-encodes fresh pixels, scales to 2048 and closes source', async () => {
    let closed = false, drawn = false;
    const source = { width: 4096, height: 2048, close: () => closed = true };
    const c = { getContext: () => ({ drawImage: () => drawn = true }), toBlob: cb => cb(new Blob(['fresh pixels'], { type: 'image/webp' })) };
    const result = await reencodeImage(new Blob(['original EXIF GPS'], { type: 'image/jpeg' }), { decode: async () => source, makeCanvas: () => c });
    expect(result.w).toBe(2048); expect(result.h).toBe(1024); expect(closed && drawn).toBe(true); expect(new TextDecoder().decode(result.bytes)).not.toContain('GPS');
  });
  it('asset checking distinguishes corruption and unavailable decode', async () => {
    const bytes = new TextEncoder().encode('RIFF0000WEBP0000'), a = { bytes: bytes.length, sha256: '00'.repeat(32), w: 10, h: 10 };
    const digest = async () => new Uint8Array(32);
    expect((await verifyAsset(a, bytes, { digest, decode: async () => ({ width: 10, height: 10 }) })).status).toBe('pass');
    expect((await verifyAsset(a, bytes, { digest, decode: async () => { throw Error(); } })).status).toBe('unavailable');
    expect((await verifyAsset(a, bytes, { digest, decode: async () => ({ width: 11, height: 10 }) })).status).toBe('fail');
    expect((await verifyAsset({ ...a, sha256: 'ff'.repeat(32) }, bytes, { digest })).status).toBe('fail');
  });
});

describe('WP-4 current check is pass/fail/unavailable', () => {
  it('normal clock passes and fixed text/ring do not satisfy C1', () => {
    expect(clock().status).toBe('pass'); const d = copy(sampleDesign); d.layers = d.layers.filter(l => l.id !== 'clock');
    expect(checkClock(d, screen).failed).toContain('C1');
  });
  it.each([[{ visible: false }, 'C2'], [{ opacity: .4 }, 'C3'], [{ x: -300 }, 'C4'], [{ style: { size: 55 } }, 'C5']])('rejects %j', (change, code) => expect(clock(change).failed).toContain(code));
  it('accepts exact 0.5 opacity, 56 size and 95% inside boundaries', () => {
    expect(clock({ opacity: .5, style: { size: 56 } }).ok).toBe(true);
    expect(clock({ x: 360 }).ok).toBe(true); // 800 wide, 40 outside = 95%
    expect(clock({ x: 359 }).failed).toContain('C4');
  });
  it('C6 treats image covers conservatively and unions overlapping boxes', () => {
    const d = clockDesign(); d.layers.push({ id: 'cover', type: 'image', asset: 'a1', x: 500, y: 280, w: 400, h: 180 });
    expect(checkClock(d, screen).failed).toContain('C6');
    d.layers[1].w = 200; expect(checkClock(d, screen).ok).toBe(true);
    d.layers.push({ ...d.layers[1], id: 'overlap' }); expect(checkClock(d, screen).ok).toBe(true);
    expect(coveredArea({ x: 0, y: 0, w: 100, h: 100 }, [{ x: 0, y: 0, w: 50, h: 50 }, { x: 0, y: 0, w: 50, h: 50 }])).toBe(2500);
  });
  it('C6 exception or invalid screen is unavailable, never cached pass', () => {
    const d = clockDesign(); d.clockOk = true;
    expect(checkClock(d, screen, { coverage: () => { throw Error('private data'); } })).toEqual({ status: 'unavailable', ok: false, failed: ['C6'], clockId: 'clock' });
    expect(checkClock(d, { width: 0, height: 5 }).status).toBe('unavailable');
  });
  it('missing image hands and unverified readability never pass', () => {
    const d = clockDesign(); d.layers[0] = { id: 'a', type: 'clock.analog', x: 500, y: 700, w: 400, h: 400, hourAsset: 'missing' };
    expect(checkClock(d, screen).ok).toBe(false); expect(checkClock(d, screen).failed).toContain('ASSET');
  });
  it('one current passing clock is sufficient and rotation/actual aspect are rechecked', () => {
    const d = clockDesign(); d.layers[0].visible = false; d.layers.push({ ...copy(sampleDesign.layers[1]), id: 'second', rot: 30 });
    expect(checkClock(d, screen).clockId).toBe('second');
    expect(checkClock(d, { width: 2000, height: 600 }).ok).toBe(false);
  });
});

describe('render plan data and fallback', () => {
  it('matches calculateDay/next/polar at the same minute without rebuilding segments', () => {
    const events = [{ id: 'e1', title: 'confirmed', source: 'manual', date: '2027-03-04', start: '13:00', end: '14:00', travelMin: 20, travelQuality: 'manual' }];
    const settings = { buffer: 10, wallpaper: { privacy: 'title' } };
    const day = calculateDay({ events, settings, date: '2027-03-04', now, tz });
    const p = plan({ snapshot: createSnapshot({ events, settings }, { now, tz }) });
    expect(p.next).toEqual(selectNextAppointment(day.occurrences, now, tz, true));
    expect(p.next.nextRemainingMin).toBe(80); expect(messages(p)).toContain('다음 약속까지 1시간 20분');
    const marker = p.commands.find(l => l.id === 'ring').items.find(i => i.op === 'line');
    const [x, y] = polar(0, 356, 700); expect(marker.x2).toBeCloseTo(x, 5); expect(marker.y2).toBeCloseTo(y, 5);
  });
  it('hand/dot geometry and choice stay separate from app settings', () => {
    const p = plan({ design: dotDesign }); expect(p.commands.find(l => l.id === 'ring').items.some(i => i.op === 'ellipse')).toBe(true);
    expect(p.next.nextRemainingMin).toBe(80);
  });
  it.each([[null, 'missing'], ['{broken', 'broken'], [{ ...sampleSnapshot(), schema: 'other' }, 'broken'], [{ ...sampleSnapshot(), validUntil: now.toISOString() }, 'expired'], [{ ...sampleSnapshot(), tz: 'UTC' }, 'expired']])('hides schedules for %s', (snapshot, status) => {
    const p = plan({ snapshot }); expect(p.snapshotStatus).toBe(status); expect(messages(p)).not.toContain('샘플 약속');
    expect(messages(p)).not.toContain('다음 약속까지'); expect(messages(p)).toContain(status === 'missing' ? '일정모아를 열어' : '앱을 열어 주세요');
    expect(p.commands.find(l => l.id === 'ring').items.some(i => i.op === 'line')).toBe(true);
    expect(p.commands.find(l => l.id === 'ring').items.filter(i => i.op === 'arc')).toHaveLength(1);
  });
  it('start boundary reselects, ignores all-day and tie uses stable ID', () => {
    const s = sampleSnapshot(); s.upcoming.push({ ...s.upcoming[0], eventId: 'a' }, { ...s.upcoming[0], eventId: 'all', allDay: true, leaveAt: null });
    expect(plan({ snapshot: s }).next.simultaneousCount).toBe(2); expect(plan({ snapshot: s }).next.nextEventId).toBe('a');
    // v3 샘플: 13:00 이후 다음 일정은 내일의 방 약속(eventId null → rowKey 'meetup:<id>', 12.3)
    expect(plan({ snapshot: s, now: new Date('2027-03-04T13:00:00+09:00') }).next.nextEventId).toBe('meetup:m_sample');
  });
  it('color-only snapshots do not mislabel a hidden title as no appointments', () => {
    const s = sampleSnapshot(); s.privacy = 'color'; delete s.upcoming[0].title; delete s.upcoming[0].place;
    for (const day of s.days) for (const seg of day.segments) delete seg.title;
    const p = plan({ snapshot: s });
    expect(p.commands.find(l => l.id === 'title').items).toEqual([]);
    expect(p.next.nextEventId).toBe('sample1'); expect(messages(p)).not.toContain('샘플 약속');
  });
  it('keeps dates/full days for cross-midnight >24h arcs', () => {
    const s = sampleSnapshot(); s.upcoming[0].date = '2027-03-05'; const p = plan({ snapshot: s });
    expect(p.next.arcMinutes).toBe(1440); expect(p.next.wholeDays).toBe(1); expect(messages(p)).toContain('2027-03-05'); expect(messages(p)).toContain('1일');
  });
  it('minute quantization has no seconds and 11:41 decreases together', () => {
    expect(plan({ now: new Date('2027-03-04T11:40:59+09:00') })).toEqual(plan());
    expect(plan({ now: new Date('2027-03-04T11:41:00+09:00') }).next.nextRemainingMin).toBe(79);
  });
  it('hand-edited design and check exceptions get a last, opaque safe clock', () => {
    for (const p of [plan({ design: { ...sampleDesign, layers: [] } }), plan({ clockOptions: { coverage: () => { throw Error(); } } }), plan({ design: '{}' })]) {
      expect(p.commands.at(-1).id).toBe('$safeClock'); expect(p.commands.at(-1).opacity).toBe(1); expect(p.commands.at(-1).items[0].fill).toBe('#000000'); expect(messages(p)).toContain('11:40');
    }
  });
  it('contain preserves scale and bg covers wide/tall screen', () => {
    for (const [width, height] of [[1080, 2400], [1080, 1920], [2000, 600]]) {
      const p = plan({ width, height }); expect(p.viewport.scale).toBe(Math.min(width / 1000, height / 2000));
      const bg = p.commands.find(l => l.id === 'bg').items[0]; expect([bg.w, bg.h]).toEqual([width, height]);
    }
  });
  it('clips arbitrary paths and accounts for the ring below-caption in C6', () => {
    const d = clockDesign(); d.layers.push({ id: 'path', type: 'path', x: 500, y: 1000, w: 100, h: 100,
      strokes: [{ color: '#FFFFFF', width: 100, points: [0, -800, 100, -800] }] });
    const p = plan({ design: d });
    expect(p.clockCheck.ok).toBe(true);
    expect(p.commands.find(l => l.id === 'path').clip).toEqual({ x: -50, y: -50, w: 100, h: 100 });
    d.layers = [d.layers[0], { id: 'r', type: 'ring24', x: 500, y: 100, w: 800, h: 100, nextCountdownPlacement: 'below' }];
    expect(checkClock(d, screen).failed).toContain('C6');
  });
  it('puts the fallback clock inside supplied system/cutout insets', () => {
    const p = plan({ design: { ...sampleDesign, layers: [] }, safeInset: 180 });
    const fallback = p.commands.at(-1), plate = fallback.items[0];
    expect(fallback.y + plate.y).toBeGreaterThanOrEqual(180);
    expect(fallback.x + plate.x).toBeGreaterThanOrEqual(180);
  });
  it('text wrapping is deterministic and clips excess with ellipsis', () => {
    const item = textItem('abcdefghijk', { w: 40, h: 30, style: { size: 10, maxLines: 1, align: 'center', font: 'builtin:sans', color: '#FFFFFF' } });
    expect(item.glyphs.at(-1).text).toBe('…'); expect(item.glyphs).toHaveLength(5);
  });
  it('digital clock never ellipsizes time at its fitted width', () => {
    const d = clockDesign(); d.layers[0].w = 350; d.layers[0].style = { size: 120, format: 'a h:mm' };
    const p = plan({ design: d });
    expect(p.commands.find(l => l.id === 'clock').items[0].glyphs.map(g => g.text).join('')).toBe('오전 11:40');
  });
  it('Canvas executor executes all commands and restores context after an exception', () => {
    const calls = []; const ctx = new Proxy({}, { get: (_, key) => (...args) => { calls.push([key, ...args]); if (key === 'createLinearGradient') return { addColorStop() {} }; }, set: () => true });
    renderCanvas(ctx, plan()); expect(calls.filter(c => c[0] === 'save').length).toBe(calls.filter(c => c[0] === 'restore').length);
    const throwing = new Proxy({}, { get: (_, key) => () => { calls.push([key]); if (key === 'fillText') throw Error(); }, set: () => true });
    expect(() => renderCanvas(throwing, plan({ design: clockDesign() }))).toThrow(); expect(calls.at(-1)[0]).toBe('restore');
  });
});
