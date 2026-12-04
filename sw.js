/* 離線快取：改了任何檔案就把 VERSION 加一。
 * 做法：整個版本的檔案一次快取好才換手，執行中只讀這個版本的快取，不在背景零碎覆寫，
 * 所以不會出現新版 HTML 配舊版 JS。快取名稱有專案前綴，只清自己的舊版本。 */
var PREFIX = "label-stars-";
var VERSION = PREFIX + "v19";
var FILES = [
  "./", "index.html", "style.css", "app.js", "score.js", "config.js", "go-out.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png",
  "img/fox-lie-body.png", "img/fox-lie-blink.png", "img/fox-lie-tail.png", "img/fox-search.png"
];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) {
    // cache: "reload" 繞過瀏覽器 HTTP 快取，確保拿到的是同一版
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: "reload" }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) {
      return (k.indexOf(PREFIX) === 0 && k !== VERSION) || k === "ls-v1";   // ls-v1＝本專案第一版的舊名稱
    }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// 同網域的 GET：用這個版本的快取；快取沒有的才上網抓（不寫回快取）
self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(VERSION).then(function (cache) {
    return cache.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      if (req.mode === "navigate") return cache.match("index.html").then(function (idx) { return idx || fetch(req); });
      return fetch(req);
    });
  }));
});
