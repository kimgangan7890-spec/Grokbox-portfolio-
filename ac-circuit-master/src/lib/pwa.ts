/**
 * 설치형 웹앱(PWA): 서비스 워커 등록 + "앱으로 설치" 버튼용 이벤트.
 * 서비스 워커는 배포 빌드에서만 등록한다(개발 서버에서는 캐시가 수정 확인을 방해함).
 */
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();

export function initPwa(): void {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        /* 지원 안 하는 환경(미리보기 등) — 그냥 웹으로 동작 */
      });
    });
  }
  // 안드로이드 크롬·삼성 인터넷: 설치 가능해지면 이 이벤트가 온다
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPrompt;
    listeners.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach((f) => f());
  });
}

export function canInstall(): boolean {
  return deferred !== null;
}

export function onInstallChange(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

export async function promptInstall(): Promise<void> {
  if (!deferred) return;
  await deferred.prompt();
  await deferred.userChoice;
  deferred = null;
  listeners.forEach((f) => f());
}

/** 이미 설치된 앱으로 열렸는지 */
export function isInstalled(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
