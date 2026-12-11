const cacheName = "jajanpintar-offline-v4";
const offlinePage = new URL("./offline.html", self.location.href).href;
const icon = new URL("./assets/icon-192.png", self.location.href).href;
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll([offlinePage, icon])).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith("jajanpintar-offline-") && key !== cacheName).map((key) => caches.delete(key)),
  )).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  if (event.request.mode === "navigate" && event.request.method === "GET") {
    event.respondWith(fetch(event.request).catch(() => caches.match(offlinePage)));
  } else if (event.request.url === icon) {
    event.respondWith(caches.match(icon).then((hit) => hit || fetch(event.request)));
  }
});
