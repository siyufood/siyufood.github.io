/*
 * 思雨食品 ERP — Service Worker
 * 目标：让 ERP 能装到手机桌面、离线可开、弱网可用。
 * 策略：页面 network-first（保证拿到最新版本）；静态资源 stale-while-revalidate；
 *      config.js / api 请求一律走网络，绝不缓存，避免账套配置或单据数据被写死。
 */
const VERSION = 'siyu-erp-3.6';
const CORE_CACHE = VERSION + '-core';
const ASSET_CACHE = VERSION + '-assets';

const CORE_ASSETS = [
  './',
  './index.html',
  './offline.html',
  './manifest.webmanifest',
  './static/icons/icon-192.png',
  './static/icons/icon-512.png',
  './static/icons/maskable-512.png',
  './static/icons/apple-touch-icon.png',
  './static/logo.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CORE_CACHE).then((cache) =>
      Promise.all(
        CORE_ASSETS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => null)
        )
      )
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CORE_CACHE && k !== ASSET_CACHE)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
  if (event.data === 'PING') {
    event.source && event.source.postMessage({ type: 'PONG', version: VERSION });
  }
});

function isAssetRequest(url) {
  return (
    /\/(js|css|img|fonts|static|media)\//.test(url.pathname) ||
    /\.(?:js|css|png|jpg|jpeg|webp|svg|gif|ico|woff2?|ttf|eot)$/.test(url.pathname)
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // 跨域（后端 API / ngrok）不接管，完全交给浏览器
  if (url.origin !== self.location.origin) return;

  // 运行时配置与后端接口：只走网络
  if (url.pathname.endsWith('/config.js') || url.pathname.includes('/api/')) {
    return;
  }

  // range 请求（视频/大文件）不缓存
  if (req.headers.get('range')) return;

  // 页面导航：先网络，失败再回缓存，避免离线白屏
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CORE_CACHE).then((c) => c.put('./index.html', copy)).catch(() => {});
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(CORE_CACHE);
          return (
            (await cache.match('./index.html')) ||
            (await cache.match('./offline.html')) ||
            (await cache.match('./')) ||
            Response.error()
          );
        })
    );
    return;
  }

  // 静态资源：先给缓存，同时后台更新
  if (isAssetRequest(url)) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        const network = fetch(req)
          .then((res) => {
            if (res && res.status === 200 && res.type === 'basic') {
              cache.put(req, res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => null);
        if (cached) {
          network.catch(() => {});
          return cached;
        }
        const res = await network;
        return res || Response.error();
      })
    );
  }
});
