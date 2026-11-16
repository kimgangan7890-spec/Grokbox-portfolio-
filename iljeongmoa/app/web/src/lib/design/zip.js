// WP-5/WP-7 꾸러미(zip) 경계. 외부 라이브러리 없이 필요한 만큼만 구현한다.
// 쓰기: 무압축(stored)만. 이미지는 이미 WebP라 압축 이득이 작고 형식이 단순해 검사가 쉽다.
// 읽기: stored + deflate. 압축을 풀기 전에 중앙 목록만으로 경로·크기를 검사한다(validateBundleEntries).
import { LIMITS, validateBundleEntries } from './document.js';

const fail = code => { throw new TypeError(code); };
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
const enc = new TextEncoder();
// 1980-01-01 00:00 고정: 만든 시각·기기 시간대를 꾸러미에 남기지 않는다(개인 데이터 비포함).
const DOS_TIME = 0, DOS_DATE = (0 << 9) | (1 << 5) | 1;

/** files: [{ path, bytes: Uint8Array }] (순서 유지). 반환: Uint8Array */
export function writeZip(files) {
  const locals = [], centrals = []; let offset = 0;
  for (const f of files) {
    if (!(f.bytes instanceof Uint8Array)) fail('ZIP_VALUE');
    const name = enc.encode(f.path), crc = crc32(f.bytes), size = f.bytes.length;
    const local = new Uint8Array(30 + name.length), lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, 0, true);
    lv.setUint16(10, DOS_TIME, true); lv.setUint16(12, DOS_DATE, true); lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true); lv.setUint32(22, size, true); lv.setUint16(26, name.length, true); lv.setUint16(28, 0, true);
    local.set(name, 30);
    const central = new Uint8Array(46 + name.length), cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true); cv.setUint16(12, DOS_TIME, true); cv.setUint16(14, DOS_DATE, true); cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true); cv.setUint32(24, size, true); cv.setUint16(28, name.length, true);
    cv.setUint32(38, 0, true); cv.setUint32(42, offset, true); central.set(name, 46);
    locals.push(local, f.bytes); centrals.push(central); offset += local.length + size;
  }
  const cdSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + cdSize + 22); let p = 0;
  for (const part of [...locals, ...centrals, end]) { out.set(part, p); p += part.length; }
  return out;
}

async function streamInflate(data, limit) {
  if (typeof DecompressionStream !== 'function') fail('ZIP_METHOD');
  let stream;
  try { stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')); } catch { fail('ZIP_METHOD'); }
  const reader = stream.getReader(), chunks = []; let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) { await reader.cancel().catch(() => {}); fail('BUNDLE_SIZE'); }
    chunks.push(value);
  }
  const out = new Uint8Array(total); let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}

/** 압축 풀기 전 중앙 목록을 읽어 항목 정보를 돌려준다. 경로·크기·링크·디렉터리 검사는 validateBundleEntries. */
export function listZip(bytes) {
  if (!(bytes instanceof Uint8Array)) fail('BUNDLE_SIZE');
  if (bytes.length > LIMITS.packed) fail('BUNDLE_SIZE');
  if (bytes.length < 22) fail('ZIP_FORMAT');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xFFFF); i--) {
    if (v.getUint32(i, true) === 0x06054b50 && i + 22 + v.getUint16(i + 20, true) === bytes.length) { eocd = i; break; }
  }
  if (eocd < 0) fail('ZIP_FORMAT');
  const count = v.getUint16(eocd + 10, true), cdSize = v.getUint32(eocd + 12, true), cdOffset = v.getUint32(eocd + 16, true);
  if (v.getUint16(eocd + 4, true) || v.getUint16(eocd + 6, true) || v.getUint16(eocd + 8, true) !== count
    || count === 0xFFFF || cdOffset === 0xFFFFFFFF || cdOffset + cdSize !== eocd || count > LIMITS.images + 2) fail('ZIP_FORMAT');
  const dec = new TextDecoder('utf-8', { fatal: true }), entries = []; let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > eocd || v.getUint32(p, true) !== 0x02014b50) fail('ZIP_FORMAT');
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), crc = v.getUint32(p + 16, true);
    const packed = v.getUint32(p + 20, true), size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const external = v.getUint32(p + 38, true), offset = v.getUint32(p + 42, true);
    if (p + 46 + nameLen + extraLen + commentLen > eocd) fail('ZIP_FORMAT');
    let path; try { path = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen)); } catch { fail('BUNDLE_PATH'); }
    if (flags & 0x41) fail('ZIP_ENCRYPTED'); // 암호화·강한 암호화
    if (method !== 0 && method !== 8) fail('ZIP_METHOD');
    if ([packed, size, offset].includes(0xFFFFFFFF)) fail('ZIP_FORMAT');
    const unixMode = external >>> 16;
    entries.push({ path, bytes: size, packed, method, crc, offset,
      symlink: (unixMode & 0xF000) === 0xA000, directory: path.endsWith('/') || (unixMode & 0xF000) === 0x4000 || (external & 0x10) !== 0 });
    p += 46 + nameLen + extraLen + commentLen;
  }
  if (p !== eocd) fail('ZIP_FORMAT');
  return { entries, cdOffset };
}

/** 검증된 항목만 Map(path → bytes)로 푼다. 디스크에 쓰지 않는다(경로 공격이 파일을 만들 수 없음). */
export async function readZip(bytes, { inflateRaw = streamInflate } = {}) {
  const { entries, cdOffset } = listZip(bytes);
  validateBundleEntries(entries, bytes.length); // 압축 해제 전: 경로·중복·링크·폭탄(선언 크기) 검사
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), enc8 = new TextEncoder();
  const ranges = [], out = new Map();
  for (const e of entries) {
    const o = e.offset;
    if (o + 30 > cdOffset || v.getUint32(o, true) !== 0x04034b50) fail('ZIP_FORMAT');
    const nameLen = v.getUint16(o + 26, true), extraLen = v.getUint16(o + 28, true);
    const name = bytes.subarray(o + 30, o + 30 + nameLen), expected = enc8.encode(e.path);
    if (name.length !== expected.length || name.some((b, i) => b !== expected[i])) fail('BUNDLE_PATH'); // 로컬/중앙 이름 바꿔치기
    if (v.getUint16(o + 8, true) !== e.method) fail('ZIP_FORMAT');
    const start = o + 30 + nameLen + extraLen, stop = start + e.packed;
    if (stop > cdOffset) fail('ZIP_FORMAT');
    ranges.push([o, stop]);
    const data = bytes.subarray(start, stop);
    let body;
    if (e.method === 0) { if (e.packed !== e.bytes) fail('ZIP_FORMAT'); body = data.slice(); }
    else body = await inflateRaw(data, e.bytes);
    if (body.length !== e.bytes || crc32(body) !== e.crc) fail('ZIP_CRC');
    out.set(e.path, body);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ranges.length; i++) if (ranges[i][0] < ranges[i - 1][1]) fail('ZIP_FORMAT'); // 겹친 항목
  return out;
}
