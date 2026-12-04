/* 설치형 앱용 서비스 워커: 화면(HTML)은 항상 네트워크 우선이라 새 버전이 바로 받아지고, 해시가 붙은 파일은 캐시에서 바로 연다 */
const CACHE = 'voxelyage-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const isPage = req.mode === 'navigate' || req.destination === 'document';
  e.respondWith(
    isPage
      ? fetch(req).then((res) => {
          const copy = res.clone();
          void caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        }).catch(() => caches.match(req).then((r) => r ?? caches.match('./')))
      : caches.match(req).then((hit) => hit ?? fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })),
  );
});
