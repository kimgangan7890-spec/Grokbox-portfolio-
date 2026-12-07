import { Capacitor, registerPlugin } from '@capacitor/core';
import { formatInZone } from './meetingClient.js';
const nativeShare = registerPlugin('Share');

/** TODO(DQ-66·DQ-71): minimal preview candidate. No other person's ETA, coordinates, names or invite tokens. */
export function meetingSharePreview(meeting) {
  return { text: `${meeting.title}\n약속: ${formatInZone(meeting.startAt, meeting.timezone)}\n목적지: ${meeting.destination?.name ?? '미정'}` };
}
export function createPhoneShare({ web = globalThis.navigator, native = nativeShare, isNative = () => Capacitor.isNativePlatform() } = {}) {
  return { async share(preview, confirmed) {
    if (!confirmed) return { state: 'preview', message: '공유 미리보기를 취소했어요.' };
    try {
      // TODO(DQ-67·DQ-71): @capacitor/share installation/device validation remains; no install in this task.
      if (isNative() && Capacitor.isPluginAvailable('Share')) await native.share({ text: preview.text, dialogTitle: '모임 공유하기' });
      else if (typeof web?.share === 'function') await web.share({ text: preview.text });
      else return { state: 'failed', message: '공유 화면을 열 수 없어요. 이 기기의 공유 지원을 확인해 주세요.' };
      return { state: 'returned', message: '앱으로 돌아왔어요 · 전달 여부는 외부 앱에서 확인해 주세요.' };
    } catch (e) {
      if (e?.name === 'AbortError' || e?.code === 'USER_CANCELLED') return { state: 'cancelled', message: '공유를 취소했어요.' };
      return { state: 'failed', message: '공유 화면을 열지 못했어요. 다시 시도해 주세요.' };
    }
  } };
}
