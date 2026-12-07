import { describe, expect, it } from 'vitest';
import { inflateRawSync, deflateRawSync } from 'node:zlib';
import { createMemoryFileAdapter, createAtomicFileStore, createDesignStore } from '../largeDataStore.js';
import { createDesignLibrary, ACTIVE_PATH, ingestImage } from './library.js';
import { buildSharePackage, readSharePackage, shareReview, privateTextWarnings, shareFileName } from './bundle.js';
import { writeZip, readZip, listZip, crc32 } from './zip.js';
import { blankDesign, createEditorState, editorReducer } from './editor.js';
import { readDesign } from './document.js';
import { createSnapshot } from '../snapshot.js';
import { fakeWebp, fakeVerify, assetEntry, sha256 } from './testKit.js';
import { setPrivacy, setEventHidden, pruneHiddenIds, isStricter, writeWithPrivacyRetry } from '../wallpaperPrivacy.js';
import { emptyState } from '../store.js';

const inflateRaw = async (data, limit) => { const out = new Uint8Array(inflateRawSync(data)); if (out.length > limit) throw new TypeError('BUNDLE_SIZE'); return out; };
const enc = new TextEncoder();
const screen = { width: 1080, height: 2400 };

function setup() {
  const adapter = createMemoryFileAdapter();
  const files = createAtomicFileStore(adapter), store = createDesignStore(files);
  let state = emptyState(); let n = 0;
  const lib = createDesignLibrary({ files, store, getState: () => state, commit: fn => { state = fn(state); },
    now: () => new Date('2027-02-10T12:00:00Z'), newId: () => `d_${++n}`, verify: fakeVerify });
  return { adapter, files, store, lib, get state() { return state; } };
}
const clockLayer = { id: 'L1', type: 'clock.digital', x: 500, y: 400, w: 600, h: 200, style: { size: 160 } };
function collage() {
  const a1 = fakeWebp(400, 300, 1), a2 = fakeWebp(200, 200, 2);
  const design = { ...blankDesign('d_src', '콜라주'), assets: [assetEntry('a1', a1, 400, 300), assetEntry('a2', a2, 200, 200, 'licensed')],
    layers: [{ id: 'bg', type: 'bg', fill: { kind: 'image', asset: 'a1', mode: 'cover' } }, clockLayer,
      { id: 'img', type: 'image', asset: 'a2', x: 500, y: 1400, w: 400, h: 400 },
      { id: 't', type: 'text', text: '오늘도 천천히', x: 500, y: 1800, w: 600, h: 80 },
      { id: 'n', type: 'bind.text', bind: 'next.title', empty: '비었음', x: 500, y: 700, w: 800, h: 80 },
      { id: 'p', type: 'path', x: 500, y: 1000, w: 100, h: 100, strokes: [{ color: '#FFD166', width: 6, points: [0, 0, 50, 50] }] }] };
  return { design, bytes: new Map([['a1', a1], ['a2', a2]]) };
}
const shareOk = (extra = {}) => { const { design, bytes } = collage(); return buildSharePackage({ design, assetBytes: bytes, rightsConfirmed: true, rulesAcknowledged: true, verify: fakeVerify, ...extra }); };

describe('zip 경계', () => {
  it('쓰고 읽으면 같은 바이트, CRC가 맞다', async () => {
    const files = [{ path: 'design.json', bytes: enc.encode('{"a":1}') }, { path: 'assets/a1.webp', bytes: fakeWebp(1, 1) }];
    const out = await readZip(writeZip(files));
    expect([...out.keys()]).toEqual(['design.json', 'assets/a1.webp']);
    expect(out.get('assets/a1.webp')).toEqual(files[1].bytes);
    expect(crc32(enc.encode('123456789'))).toBe(0xCBF43926);
  });
  it.each(['../evil.json', 'assets/../../x.webp', '/abs.webp', 'assets/a.png', 'other.txt', 'assets/sub/a.webp'])('경로 공격 %s 거절(풀기 전)', async path => {
    const zip = writeZip([{ path: 'design.json', bytes: enc.encode('{}') }, { path, bytes: new Uint8Array(4) }]);
    await expect(readZip(zip)).rejects.toThrow('BUNDLE_PATH');
  });
  it('압축 폭탄: 선언 크기 초과는 풀기 전에, 실제 크기 초과는 푸는 중에 멈춘다', async () => {
    const zip = writeZip([{ path: 'design.json', bytes: enc.encode('{}') }]);
    const v = new DataView(zip.buffer); const cd = v.getUint32(zip.length - 6, true);
    const lied = zip.slice(); new DataView(lied.buffer).setUint32(cd + 24, 40 * 1024 * 1024, true);
    await expect(readZip(lied)).rejects.toThrow('BUNDLE_SIZE');
    // deflate: 중앙 목록은 작게 거짓말, 실제로는 큼
    const body = new Uint8Array(1_000_000); const packed = new Uint8Array(deflateRawSync(body));
    const z = writeZip([{ path: 'design.json', bytes: packed }]);
    const zv = new DataView(z.buffer); const zcd = zv.getUint32(z.length - 6, true);
    zv.setUint16(8, 8, true); zv.setUint16(zcd + 10, 8, true); zv.setUint32(zcd + 24, 10, true);
    await expect(readZip(z, { inflateRaw })).rejects.toThrow();
  });
  it('암호화·로컬 이름 바꿔치기·잘린 파일·심볼릭 링크 거절', async () => {
    const base = writeZip([{ path: 'design.json', bytes: enc.encode('{}') }]);
    const cd = new DataView(base.buffer).getUint32(base.length - 6, true);
    const encd = base.slice(); new DataView(encd.buffer).setUint16(cd + 8, 1, true);
    expect(() => listZip(encd)).toThrow('ZIP_ENCRYPTED');
    const swapped = base.slice(); swapped[30] = 'D'.charCodeAt(0);
    await expect(readZip(swapped)).rejects.toThrow('BUNDLE_PATH');
    expect(() => listZip(base.slice(0, base.length - 3))).toThrow();
    const link = base.slice(); new DataView(link.buffer).setUint32(cd + 38, (0xA1FF << 16) >>> 0, true);
    await expect(readZip(link)).rejects.toThrow('BUNDLE_PATH');
  });
  it('deflate 항목도 읽는다', async () => {
    const raw = enc.encode('{"hello":"world"}'.repeat(10)), packed = new Uint8Array(deflateRawSync(raw));
    const z = writeZip([{ path: 'design.json', bytes: packed }]);
    const v = new DataView(z.buffer), cd = v.getUint32(z.length - 6, true);
    v.setUint16(8, 8, true); v.setUint32(14, crc32(raw), true); v.setUint32(22, raw.length, true);
    v.setUint16(cd + 10, 8, true); v.setUint32(cd + 16, crc32(raw), true); v.setUint32(cd + 24, raw.length, true);
    expect((await readZip(z, { inflateRaw })).get('design.json')).toEqual(raw);
  });
});

describe('WP-7 공유 꾸러미 생성·검증', () => {
  it('파일은 design.json·thumb.webp·assets/*뿐, 허용 필드만, 보낸 사람 id·권리 메모 없음', async () => {
    const thumb = fakeWebp(50, 100, 9);
    const r = await shareOk({ thumb, authorNick: ' 모아 ' });
    expect(r.status).toBe('ok');
    expect(r.fileName).toBe('콜라주.ilmoa-design');
    const entries = await readZip(r.bytes);
    expect([...entries.keys()].sort()).toEqual(['assets/a1.webp', 'assets/a2.webp', 'design.json', 'thumb.webp']);
    const json = JSON.parse(new TextDecoder().decode(entries.get('design.json')));
    expect(json.id).not.toBe('d_src');
    expect(json.author).toEqual({ nick: '모아' });
    expect(Object.keys(json).sort()).toEqual(['assets', 'author', 'canvas', 'createdAt', 'id', 'layers', 'minRenderer', 'name', 'schema', 'updatedAt', 'version']);
    expect(json.assets.every(a => a.rights.note === '')).toBe(true);
  });
  it('S9: 일정 100개가 저장된 상태에서 꾸러미 어디에도 일정 제목·장소·계정 문자열이 없다', async () => {
    const state = { ...emptyState(), events: Array.from({ length: 100 }, (_, i) => ({ id: `e${i}`, title: `PRIVATE_TITLE_${i}`, placeName: `PRIVATE_PLACE_${i}`, date: '2027-03-04', start: '10:00', end: '11:00' })) };
    const snapshot = createSnapshot(state, { now: new Date('2027-03-04T00:00:00+09:00'), tz: 'Asia/Seoul' });
    const { design, bytes } = collage();
    // 메모리 객체에 일정·캐시·계정이 섞여 있어도 나가지 않는다.
    Object.assign(design, { snapshot, events: state.events, accountId: 'PRIVATE_ACCOUNT', email: 'PRIVATE@x' });
    design.layers.forEach(l => Object.assign(l, { currentValue: snapshot.upcoming, cache: 'PRIVATE_CACHE' }));
    const r = await buildSharePackage({ design, assetBytes: bytes, rightsConfirmed: true, rulesAcknowledged: true, verify: fakeVerify });
    const text = new TextDecoder('latin1').decode(r.bytes);
    expect(text).not.toContain('PRIVATE');
    expect(new TextDecoder().decode(r.bytes)).not.toMatch(/PRIVATE|eventId|upcoming|segments"\s*:\s*\[/);
  });
  it('공유 전 확인 목록: 고정 글자·비었을 때 글자·이미지·손그림을 그대로 보여 준다(S8)', () => {
    const review = shareReview(collage().design);
    expect(review.texts.map(t => t.value)).toEqual(expect.arrayContaining(['콜라주', '오늘도 천천히', '비었음']));
    expect(review).toMatchObject({ hasDrawing: true, needsRightsConfirm: true, unknownRights: [] });
    expect(review.images).toHaveLength(2);
    const warn = privateTextWarnings(review, [{ title: '천천히' }, { title: 'x' }]);
    expect(warn.map(w => w.value)).toEqual(['오늘도 천천히']);
  });
  it('시계 검사 실패·검사 불가·초안·권리 미확인·권리 모름·규칙 안내 미확인은 공유 불가', async () => {
    const { design, bytes } = collage();
    const noClock = { ...design, layers: design.layers.filter(l => l.id !== 'L1') };
    expect((await buildSharePackage({ design: noClock, assetBytes: bytes, rightsConfirmed: true, rulesAcknowledged: true, verify: fakeVerify })).reason).toBe('clock');
    const covered = { ...design, layers: [...design.layers, { id: 'cover', type: 'shape', x: 500, y: 400, w: 700, h: 300 }] };
    expect((await buildSharePackage({ design: covered, assetBytes: bytes, rightsConfirmed: true, rulesAcknowledged: true, verify: fakeVerify })).reason).toBe('clock');
    expect((await shareOk({ isDraft: true })).reason).toBe('draft');
    expect((await shareOk({ rightsConfirmed: false })).reason).toBe('rights');
    expect((await shareOk({ rulesAcknowledged: false })).reason).toBe('rulesNotice');
    const unknown = collage(); unknown.design.assets[0].rights.claim = 'unknown';
    expect((await buildSharePackage({ design: unknown.design, assetBytes: unknown.bytes, rightsConfirmed: true, rulesAcknowledged: true, verify: fakeVerify })).reason).toBe('rightsUnknown');
    const broken = collage(); broken.bytes.set('a2', fakeWebp(200, 200, 3));
    expect((await buildSharePackage({ design: broken.design, assetBytes: broken.bytes, rightsConfirmed: true, rulesAcknowledged: true, verify: fakeVerify })).reason).toBe('asset');
  });
  it('이미지 없는 디자인은 권리 확인 없이 보낼 수 있다', async () => {
    const d = { ...blankDesign('d_x', '시계만'), layers: [clockLayer] };
    expect((await buildSharePackage({ design: d })).status).toBe('ok');
  });
  it('파일 이름에서 경로 문자를 뺀다', () => {
    expect(shareFileName('../../etc/passwd')).toBe('etcpasswd.ilmoa-design');
    expect(shareFileName('')).toBe('design.ilmoa-design');
  });
});

describe('WP-7 가져오기: 손상·악성 파일 거절', () => {
  it('정상 꾸러미는 새 id로 열리고 시계 검사 통과', async () => {
    const r = await readSharePackage((await shareOk()).bytes, { newId: 'd_new', verify: fakeVerify });
    expect(r).toMatchObject({ status: 'ok', missingAssets: 0, check: { ok: true } });
    expect(r.design.id).toBe('d_new');
    expect(r.assets.size).toBe(2);
  });
  it('백업 JSON을 고르면 "디자인 파일이 아니에요"', async () => {
    expect(await readSharePackage(enc.encode(JSON.stringify(emptyState())))).toMatchObject({ reason: 'NOT_DESIGN', message: '일정모아 디자인 파일이 아니에요' });
    const wrongSchema = writeZip([{ path: 'design.json', bytes: enc.encode('{"schema":"ilmoa.backup"}') }]);
    expect((await readSharePackage(wrongSchema)).reason).toBe('NOT_DESIGN');
  });
  it('크기 초과·경로 공격·깨진 JSON·잘린 꾸러미는 거절', async () => {
    expect((await readSharePackage(new Uint8Array(8 * 1024 * 1024 + 1))).reason).toBe('TOO_LARGE');
    const evil = writeZip([{ path: 'design.json', bytes: enc.encode('{}') }, { path: '../../shared_prefs/x.xml', bytes: enc.encode('x') }]);
    expect((await readSharePackage(evil)).status).toBe('rejected');
    expect((await readSharePackage(writeZip([{ path: 'design.json', bytes: enc.encode('{nope') }]))).reason).toBe('BROKEN');
    const ok = (await shareOk()).bytes;
    expect((await readSharePackage(ok.slice(0, ok.length - 10))).status).toBe('rejected');
    const flipped = ok.slice(); flipped[60] ^= 0xFF; // 첫 항목 내용 변조 → CRC
    expect((await readSharePackage(flipped)).status).toBe('rejected');
  });
  it('레이어 61개는 너무 큼', async () => {
    const d = { ...blankDesign('d', 'x'), layers: Array.from({ length: 61 }, (_, i) => ({ ...clockLayer, id: `L${i}` })) };
    expect((await readSharePackage(writeZip([{ path: 'design.json', bytes: enc.encode(JSON.stringify(d)) }]))).reason).toBe('TOO_LARGE');
  });
  it('이미지 일부 손상(해시 다름)은 그 이미지만 빼고 연다', async () => {
    const { design, bytes } = collage();
    const files = [{ path: 'design.json', bytes: enc.encode(JSON.stringify(design)) },
      { path: 'assets/a1.webp', bytes: bytes.get('a1') }, { path: 'assets/a2.webp', bytes: fakeWebp(200, 200, 5) }];
    const r = await readSharePackage(writeZip(files), { newId: 'd_n', verify: fakeVerify });
    expect(r).toMatchObject({ status: 'ok', missingAssets: 1, warnings: ['MISSING_ASSETS'] });
    expect(r.design.layers.some(l => l.id === 'img')).toBe(false);
    expect(r.design.assets.map(a => a.id)).toEqual(['a1']);
  });
  it('모르는 요소 종류·허용 목록 밖 연결은 그 요소만 빼고 연다', async () => {
    const d = { ...blankDesign('d', 'x'), layers: [clockLayer, { id: 'f', type: 'future.thing' }, { id: 'b', type: 'bind.text', bind: 'account.email' }] };
    const r = await readSharePackage(writeZip([{ path: 'design.json', bytes: enc.encode(JSON.stringify(d)) }]));
    expect(r.status).toBe('ok'); expect(r.design.layers).toHaveLength(1); expect(r.warnings).toContain('SKIPPED_LAYERS');
  });
  it('시계 없는 파일도 보관함에는 담기되 적용은 막힌다', async () => {
    const d = { ...blankDesign('d', 'x'), layers: [{ id: 't', type: 'text', text: '12:00' }] };
    const env = setup();
    const r = await readSharePackage(writeZip([{ path: 'design.json', bytes: enc.encode(JSON.stringify(d)) }]), { newId: 'd_in' });
    expect(r.check.ok).toBe(false);
    const added = await env.lib.addImported(r);
    expect(env.lib.entry(added.id)).toMatchObject({ origin: 'imported', clockOk: false });
    expect((await env.lib.apply(added.id, screen)).status).toBe('blocked');
    expect(await env.adapter.exists(ACTIVE_PATH)).toBe(false);
  });
});

describe('WP-1/6/7 보관함·저장·적용', () => {
  it('저장 형식 왕복: 편집기 → 저장 → 다시 열기가 같은 문서', async () => {
    const env = setup();
    let s = createEditorState(env.lib.create('내 책상').design);
    for (const a of [{ type: 'add', kind: 'bg' }, { type: 'add', kind: 'clock.digital' }, { type: 'add', kind: 'ring24' },
      { type: 'add', kind: 'bind.text', options: { bind: 'next.countdown' } }, { type: 'stroke', points: [10, 1900, 200, 1950] }]) s = editorReducer(s, a);
    s = editorReducer(s, { type: 'set', id: 'L3', props: { currentTimeStyle: 'dot', nextCountdownPlacement: 'below' } });
    s = editorReducer(s, { type: 'move', id: 'L3', x: 500, y: 1200, snap: false });
    const saved = await env.lib.save(s.design);
    expect(saved.status).toBe('saved');
    const opened = await env.lib.open(s.design.id);
    expect(opened.saved.layers).toEqual(readDesign(s.design).design.layers);
    expect(opened.saved.layers.find(l => l.type === 'ring24')).toMatchObject({ currentTimeStyle: 'dot', nextCountdownPlacement: 'below' });
    expect(env.lib.entry(s.design.id)).toMatchObject({ clockOk: true, draft: false, origin: 'mine', name: '내 책상' });
  });
  it('시계 검사 실패 시 정식 저장 0건, 초안은 남는다(DQ-12 제안값)', async () => {
    const env = setup();
    const d = { ...blankDesign('d_a', 'x'), layers: [{ id: 't', type: 'text', text: '09:00' }] };
    const r = await env.lib.save(d);
    expect(r).toMatchObject({ status: 'blocked', check: { failed: ['C1'] } });
    expect(await env.adapter.exists('designs/d_a/design.json')).toBe(false);
    expect((await env.lib.saveDraft(d)).status).toBe('draft');
    expect(env.lib.entry('d_a')).toMatchObject({ draft: true, clockOk: false });
    expect((await env.lib.apply('d_a', screen)).reason).toBe('not-saved');
  });
  it('C6 검사 예외(unavailable)도 저장·적용 불가', async () => {
    const env = setup();
    const d = { ...blankDesign('d_b', 'x'), layers: [{ ...clockLayer, type: 'clock.analog', w: 400, h: 400, hourAsset: 'a9', minuteAsset: 'a9' }],
      assets: [assetEntry('a9', fakeWebp(10, 10), 10, 10)] };
    await env.store.putAsset('d_b', 'a9', fakeWebp(10, 10));
    expect((await env.lib.save(d)).check.status).toBe('unavailable');
  });
  it('적용 중인 디자인을 고치다 시계를 지운 초안은 통과한 판을 덮지 않는다(WP-6 수용 기준)', async () => {
    const env = setup();
    const d = { ...blankDesign('d_c', 'x'), layers: [clockLayer] };
    await env.lib.save(d);
    expect((await env.lib.apply('d_c', screen)).status).toBe('applied');
    const before = await env.adapter.read('designs/d_c/design.json');
    await env.lib.saveDraft({ ...d, layers: [] });
    expect(await env.adapter.read('designs/d_c/design.json')).toBe(before);
    expect(JSON.parse(await env.adapter.read(ACTIVE_PATH))).toEqual({ schema: 'ilmoa.wallpaper.active', version: 1, designId: 'd_c' });
    const opened = await env.lib.open('d_c');
    expect(opened.draft.layers).toEqual([]); expect(opened.saved.layers).toHaveLength(1);
  });
  it('이미지 넣기 → 저장 → 공유 → 다른 기기에서 가져와 바로 적용 → 이전으로 되돌리기', async () => {
    const a = setup();
    let s = createEditorState(a.lib.create('콜라주').design);
    const encoded = { bytes: fakeWebp(300, 200, 4), w: 300, h: 200 };
    const asset = await ingestImage(a.store, s.design.id, 'a1', encoded);
    expect(asset.sha256).toBe(sha256(encoded.bytes));
    s = [{ type: 'addAsset', asset: { ...asset, claim: 'self' } }, { type: 'add', kind: 'clock.digital' }].reduce(editorReducer, s);
    expect((await a.lib.save(s.design)).status).toBe('saved');
    const pkg = await buildSharePackage({ design: s.design, assetBytes: new Map([['a1', await a.store.getAsset(s.design.id, 'a1')]]), rightsConfirmed: true, rulesAcknowledged: true, verify: fakeVerify });
    expect(pkg.status).toBe('ok');

    const b = setup();
    const mine = { ...blankDesign('d_mine', '원래 것'), layers: [clockLayer] };
    await b.lib.save(mine); await b.lib.apply('d_mine', screen);
    const imported = await readSharePackage(pkg.bytes, { newId: 'd_in', verify: fakeVerify, screen });
    const added = await b.lib.addImported(imported);
    expect(b.lib.entry('d_in')).toMatchObject({ origin: 'imported', clockOk: true });
    expect(await b.store.getAsset('d_in', 'a1')).toEqual(encoded.bytes);
    expect((await b.lib.apply(added.id, screen)).status).toBe('applied');
    expect(b.state).toMatchObject({ activeDesignId: 'd_in', prevDesignId: 'd_mine' });
    expect(JSON.parse(await b.adapter.read(ACTIVE_PATH)).designId).toBe('d_in');
    expect((await b.lib.revert(screen)).status).toBe('applied');
    expect(b.state.activeDesignId).toBe('d_mine');
    // 가져온 원본은 편집하지 않고 복제본에서 고친다.
    expect((await b.lib.open('d_in')).status).toBe('imported');
    expect((await b.lib.save({ ...imported.design })).reason).toBe('imported');
    const dup = await b.lib.duplicate('d_in');
    expect(b.lib.entry(dup.id)).toMatchObject({ origin: 'mine', name: '콜라주 복사' });
    expect((await b.lib.open(dup.id)).status).toBe('ok');
  });
  it('좁은 기기에서는 이 기기 크기로 다시 검사한다', async () => {
    const env = setup();
    // 1:2보다 넓은 화면은 C5가 기준 폭으로 환산되어 더 엄격하다(64 → 약 44).
    const edge = { ...clockLayer, w: 900, h: 100, style: { size: 64 } };
    await env.lib.save({ ...blankDesign('d_e', 'x'), layers: [edge] });
    expect((await env.lib.apply('d_e', { width: 1000, height: 2000 })).status).toBe('applied');
    expect((await env.lib.apply('d_e', { width: 1080, height: 1500 })).status).toBe('blocked');
  });
  it('삭제: 적용 중이면 기본 화면, 되돌리기로 색인 복구, 이름 규칙', async () => {
    const env = setup();
    await env.lib.save({ ...blankDesign('d_f', 'x'), layers: [clockLayer] });
    await env.lib.apply('d_f', screen);
    const r = await env.lib.remove('d_f');
    expect(env.state.activeDesignId).toBeNull();
    expect(JSON.parse(await env.adapter.read(ACTIVE_PATH)).designId).toBeNull();
    await env.lib.restore(r.undo);
    expect(env.lib.entry('d_f')).not.toBeNull();
    expect(env.lib.rename('d_f', '   ').name).toBe('이름 없는 디자인 1');
    expect(env.lib.rename('d_f', 'x'.repeat(31)).status).toBe('invalid');
  });
  it('파일 없음·깨짐 카드 상태', async () => {
    const env = setup();
    env.lib.rename; // noop
    await env.lib.save({ ...blankDesign('d_g', 'x'), layers: [clockLayer] });
    await env.files.writeAtomic('designs/d_g/design.json', '{broken');
    expect((await env.lib.status('d_g')).status).toBe('broken');
    expect((await env.lib.apply('d_g', screen)).status).toBe('broken');
  });
  it('쓰기 실패는 안내 문구, 색인 변경 없음', async () => {
    const env = setup();
    const failing = { ...env.files, writeAtomic: async () => { throw new Error('ENOSPC'); } };
    const lib = createDesignLibrary({ files: failing, store: createDesignStore(failing), getState: () => env.state, commit: () => { throw new Error('no'); }, verify: fakeVerify });
    expect(await lib.save({ ...blankDesign('d_h', 'x'), layers: [clockLayer] })).toMatchObject({ status: 'failed', message: '저장하지 못했어요. 기기 저장 공간을 확인해 주세요' });
  });
});

describe('WP-10 가리기 설정', () => {
  it('단계·일정별 가리기·지워진 일정 정리', () => {
    let s = { ...emptyState(), events: [{ id: 'e1' }, { id: 'e2' }] };
    s = setPrivacy(s, 'color'); expect(s.settings.wallpaper.privacy).toBe('color');
    expect(setPrivacy(s, 'nope')).toBe(s);
    s = setEventHidden(setEventHidden(s, 'e1', true), 'gone', true);
    s = pruneHiddenIds(s); expect(s.settings.wallpaper.hiddenEventIds).toEqual(['e1']);
    expect(pruneHiddenIds(s)).toBe(s);
  });
  it('더 가리는 쪽 실패는 한 번 재시도, 덜 가리는 쪽은 재시도 안 함', async () => {
    expect(isStricter({ privacy: 'title' }, { privacy: 'short' })).toBe(true);
    expect(isStricter({ privacy: 'color' }, { privacy: 'title' })).toBe(false);
    expect(isStricter({ privacy: 'title', hiddenEventIds: [] }, { privacy: 'title', hiddenEventIds: ['e1'] })).toBe(true);
    let calls = 0; const fail = async () => { calls++; return { status: 'failed' }; };
    const r = await writeWithPrivacyRetry(fail, { privacy: 'title' }, { privacy: 'color' });
    expect(calls).toBe(2); expect(r).toMatchObject({ privacyRetryFailed: true, message: '배경화면에 아직 반영되지 않았어요' });
    calls = 0; await writeWithPrivacyRetry(fail, { privacy: 'color' }, { privacy: 'title' }); expect(calls).toBe(1);
  });
  it('가져온 디자인에 next.title이 있어도 "색만"이면 스냅샷에 제목이 없다', () => {
    const state = setPrivacy({ ...emptyState(), events: [{ id: 'e1', title: '병원 예약', date: '2027-03-04', start: '15:00', end: '16:00' }] }, 'color');
    const snap = createSnapshot(state, { now: new Date('2027-03-04T09:00:00+09:00'), tz: 'Asia/Seoul' });
    expect(JSON.stringify(snap)).not.toContain('병원');
  });
});
