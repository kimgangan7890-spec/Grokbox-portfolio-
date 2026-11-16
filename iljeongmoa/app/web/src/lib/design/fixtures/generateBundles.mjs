// 꾸러미 사전 검사 교차 고정본. 웹 zip.js로 만든 바이트를 Kotlin DesignPackageRules가 같은 판정을 내는지 본다.
// 기대값을 바꿀 때만: WRITE_FIXTURES=1 npx vitest run src/lib/design/bundles.fixture.test.js (결과 diff를 사람이 확인)
import { writeZip } from '../zip.js';
import { buildSharePackage } from '../bundle.js';
import { fakeWebp, fakeVerify, assetEntry } from '../testKit.js';

export async function buildBundleCases() {
  const enc = new TextEncoder();
  const clock = { id: 'L1', type: 'clock.digital', x: 500, y: 400, w: 600, h: 200, style: { size: 160 } };
  const a1 = fakeWebp(40, 30, 1);
  const design = { schema: 'ilmoa.design', version: 1, minRenderer: 1, id: 'd_src', name: '교차 고정본',
    createdAt: '2027-02-10T12:00:00.000Z', updatedAt: '2027-02-10T12:00:00.000Z',
    canvas: { frameW: 1000, frameH: 2000, fit: 'contain', bleed: '#101418' }, assets: [assetEntry('a1', a1, 40, 30)],
    layers: [clock, { id: 'img', type: 'image', asset: 'a1', x: 500, y: 1400, w: 400, h: 300 },
      { id: 'p', type: 'path', x: 500, y: 1000, w: 100, h: 100, strokes: [{ color: '#FFD166', width: 6, points: [0, 0, 50, 50] }] }] };
  const pkg = await buildSharePackage({ design, assetBytes: new Map([['a1', a1]]), rightsConfirmed: true, rulesAcknowledged: true, verify: fakeVerify, exportId: () => 'xfixture' });
  if (pkg.status !== 'ok') throw new Error(pkg.reason);
  const dj = { path: 'design.json', bytes: enc.encode('{}') };
  const patch = (zip, fn) => { const z = zip.slice(); const v = new DataView(z.buffer); fn(v, v.getUint32(z.length - 6, true)); return z; };
  const plain = writeZip([dj]);
  const b64 = b => Buffer.from(b).toString('base64');
  return { version: 1, cases: [
    { name: 'valid-share', base64: b64(pkg.bytes), expect: null },
    { name: 'traversal', base64: b64(writeZip([dj, { path: '../evil.xml', bytes: enc.encode('x') }])), expect: 'BUNDLE_PATH' },
    { name: 'nested-asset-path', base64: b64(writeZip([dj, { path: 'assets/a/b.webp', bytes: enc.encode('x') }])), expect: 'BUNDLE_PATH' },
    { name: 'duplicate', base64: b64(writeZip([dj, dj])), expect: 'BUNDLE_PATH' },
    { name: 'no-design', base64: b64(writeZip([{ path: 'thumb.webp', bytes: fakeWebp(1, 1) }])), expect: 'BUNDLE_CONTENTS' },
    { name: 'declared-bomb', base64: b64(patch(plain, (v, cd) => v.setUint32(cd + 24, 40 * 1024 * 1024, true))), expect: 'BUNDLE_SIZE' },
    { name: 'encrypted', base64: b64(patch(plain, (v, cd) => v.setUint16(cd + 8, 1, true))), expect: 'ZIP_ENCRYPTED' },
    { name: 'symlink', base64: b64(patch(plain, (v, cd) => v.setUint32(cd + 38, (0xA1FF << 16) >>> 0, true))), expect: 'BUNDLE_PATH' },
    { name: 'truncated', base64: b64(pkg.bytes.slice(0, pkg.bytes.length - 5)), expect: 'ZIP_FORMAT' },
    { name: 'not-zip', base64: b64(enc.encode('{"schema":"ilmoa.backup"}')), expect: 'NOT_DESIGN' },
  ] };
}
