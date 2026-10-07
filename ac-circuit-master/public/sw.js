/**
 * 설치형 웹앱(PWA) 서비스 워커.
 * - 화면(HTML): 인터넷 먼저 → 안 되면 저장해 둔 것 (그래서 새 버전이 올라가면 다음에 열 때 바로 반영)
 * - 빌드 파일(assets/ 의 이름에 해시가 붙은 js·css)·아이콘: 저장해 둔 것 먼저 (이름이 바뀌면 새로 받음)
 * - Gemini 등 다른 사이트로 가는 요청은 건드리지 않는다.
 * 오프라인에서도 한 번 열어 본 앱은 그대로 열린다.
 */
const CACHE = 'acm-v1';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './manifest.webmanifest', './icons/icon-192.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./', copy));
          return res;
        })
        .catch(() => caches.match('./')),
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && (url.pathname.includes('/assets/') || url.pathname.includes('/icons/'))) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
