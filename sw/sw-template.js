// 申告スナップの Service Worker(ビルド時に vite.config.ts がバージョンとファイルの一覧を埋め込んで dist/sw.js を出力する)。
// アプリの画面(HTML・JS・CSS・アイコン)をキャッシュして、通信がなくても起動できるようにする。
// データは端末の localStorage にあるため、オフラインでも記帳・計算ができる。
const CACHE_PREFIX = 'shinkoku-snap-';
const CACHE = `${CACHE_PREFIX}__VERSION__`;
const FILES = __FILES__;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(['./', ...FILES]))
      .then(() => self.skipWaiting()),
  );
});

// 古いバージョンのキャッシュを消す
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // AI判定のAPIや別サイトへの通信はキャッシュしない
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    // 画面は最新版を優先し、オフラインのときだけキャッシュを使う
    event.respondWith(fetch(req).catch(() => caches.match('./', { cacheName: CACHE })));
    return;
  }
  // JS・CSS(ファイル名にハッシュが付く)やアイコンはキャッシュを優先する
  event.respondWith(caches.match(req, { cacheName: CACHE }).then((hit) => hit || fetch(req)));
});
