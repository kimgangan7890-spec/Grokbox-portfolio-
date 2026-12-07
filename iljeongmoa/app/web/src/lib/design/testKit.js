// 테스트 전용 도우미(스타터 디자인 아님). 가짜 WebP: RIFF....WEBP + 폭/높이 2바이트씩 + 채움.
import { createHash } from 'node:crypto';
import { verifyAsset } from './assets.js';

export function fakeWebp(w, h, fillByte = 7, length = 64) {
  const b = new Uint8Array(length);
  b.set([...'RIFF'].map(c => c.charCodeAt(0)), 0); b.set([...'WEBP'].map(c => c.charCodeAt(0)), 8);
  new DataView(b.buffer).setUint32(4, length - 8, true);
  b[12] = w >> 8; b[13] = w & 255; b[14] = h >> 8; b[15] = h & 255;
  b.fill(fillByte, 16);
  return b;
}
export const sha256 = b => createHash('sha256').update(b).digest('hex');
export const fakeDecode = async blob => {
  const b = new Uint8Array(await blob.arrayBuffer());
  return { width: (b[12] << 8) | b[13], height: (b[14] << 8) | b[15], close() {} };
};
export const fakeVerify = (asset, bytes) => verifyAsset(asset, bytes, { decode: fakeDecode });
export function assetEntry(id, bytes, w, h, claim = 'self') {
  return { id, kind: 'image', file: `assets/${id}.webp`, mime: 'image/webp', w, h, bytes: bytes.length, sha256: sha256(bytes), rights: { claim, note: '' } };
}
