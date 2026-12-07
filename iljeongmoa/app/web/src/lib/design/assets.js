import { LIMITS } from './document.js';

/** S4 ingestion boundary: decode and draw pixels into a fresh WebP, never copy original metadata.
 * No storage or picker. P0-B supplies user-selected bytes and a fresh alphanumeric asset ID.
 */
export async function reencodeImage(blob, { decode = b => globalThis.createImageBitmap(b), makeCanvas = () => document.createElement('canvas') } = {}) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(blob.type) || blob.size > LIMITS.packed) throw new TypeError('INVALID_IMAGE');
  const source = await decode(blob);
  try {
    if (!source.width || !source.height || source.width * source.height > 32 * 1024 * 1024) throw new TypeError('IMAGE_SIZE');
    const scale = Math.min(1, LIMITS.imageSide / Math.max(source.width, source.height));
    const canvas = makeCanvas(); canvas.width = Math.max(1, Math.round(source.width * scale)); canvas.height = Math.max(1, Math.round(source.height * scale));
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    const encoded = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .9));
    if (!encoded || encoded.type !== 'image/webp' || encoded.size > LIMITS.packed) throw new TypeError('IMAGE_ENCODE');
    return { bytes: new Uint8Array(await encoded.arrayBuffer()), w: canvas.width, h: canvas.height, mime: 'image/webp' };
  } finally { source.close?.(); }
}

/** No metadata assertion is trusted. Hash + decode + dimensions are verified before use. */
export async function verifyAsset(asset, bytes, { decode = b => globalThis.createImageBitmap(b), digest = b => crypto.subtle.digest('SHA-256', b) } = {}) {
  let bitmap;
  try {
    if (!(bytes instanceof Uint8Array) || bytes.length !== asset.bytes || bytes.length > LIMITS.packed
      || String.fromCharCode(...bytes.slice(0, 4)) !== 'RIFF' || String.fromCharCode(...bytes.slice(8, 12)) !== 'WEBP') return { status: 'fail' };
    const hash = [...new Uint8Array(await digest(bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
    if (hash !== asset.sha256) return { status: 'fail' };
    bitmap = await decode(new Blob([bytes], { type: 'image/webp' }));
    if (bitmap.width !== asset.w || bitmap.height !== asset.h || Math.max(bitmap.width, bitmap.height) > LIMITS.imageSide) { bitmap.close?.(); return { status: 'fail' }; }
    return { status: 'pass', bitmap }; // Not a custom-hand visibility/readability certificate.
  } catch { bitmap?.close?.(); return { status: 'unavailable' }; }
}
