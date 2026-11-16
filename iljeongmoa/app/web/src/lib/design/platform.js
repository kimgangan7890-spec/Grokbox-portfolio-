// 네이티브 DesignFiles 플러그인(Android) ↔ 웹 대체 동작. 판정 로직은 bundle.js/DesignPackageRules.kt에 있다.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { PACKAGE_EXT } from './bundle.js';

const DesignFiles = registerPlugin('DesignFiles');
const native = () => Capacitor.getPlatform() === 'android';
const toB64 = bytes => { const parts = []; for (let i = 0; i < bytes.length; i += 8192) parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192))); return btoa(parts.join('')); };
const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const unwrap = r => r?.status === 'ok' ? { status: 'ok', bytes: fromB64(r.data) } : r;

export const designPlatform = {
  isAndroid: native,
  /** 실제 화면 픽셀 크기(적용 검사용). */
  screen() {
    const dpr = globalThis.devicePixelRatio || 1, s = globalThis.screen ?? { width: 360, height: 800 };
    return { width: Math.round(s.width * dpr), height: Math.round(s.height * dpr) };
  },
  async share(bytes, fileName) {
    if (native()) return DesignFiles.share({ data: toB64(bytes), name: fileName.replace(PACKAGE_EXT, '') });
    // 웹: 내려받기. 앱이 받는 사람을 알거나 기록하지 않는다.
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: fileName }); a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { status: 'shared' };
  },
  async pick() {
    if (native()) return unwrap(await DesignFiles.pick());
    return new Promise(resolve => {
      const input = Object.assign(document.createElement('input'), { type: 'file', accept: `${PACKAGE_EXT},application/zip,application/octet-stream` });
      input.onchange = async () => {
        const f = input.files?.[0];
        if (!f) return resolve({ status: 'cancelled' });
        if (f.size > 8 * 1024 * 1024) return resolve({ status: 'rejected', reason: 'BUNDLE_SIZE' });
        resolve({ status: 'ok', bytes: new Uint8Array(await f.arrayBuffer()) });
      };
      input.click();
    });
  },
  async incoming() { return native() ? unwrap(await DesignFiles.incoming()) : { status: 'none' }; },
  onIncoming(fn) {
    if (!native()) return () => {};
    const handle = DesignFiles.addListener('incoming', fn);
    return () => { void Promise.resolve(handle).then(h => h.remove()); };
  },
  async openWallpaperPicker() { return native() ? DesignFiles.openWallpaperPicker() : { status: 'web' }; },
};
export const APPLY_TEXT = Object.freeze({
  picker: '폰 설정에서 "배경화면 설정"을 눌러 주세요',
  unsupported: '이 기기에서는 움직이는 배경화면을 쓸 수 없어요',
  web: '배경화면 적용은 Android 앱에서만 돼요',
  active: '배경화면을 바꿨어요',
});
