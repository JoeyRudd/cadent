// Cadent's service worker does one thing: when opening a page fails (the phone can't reach the
// server), show a small offline page instead of the browser's error. It caches no pages or data,
// so it can never show an old run.

const CACHE = "cadent-offline-v1";
const OFFLINE = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(OFFLINE)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  // Cloudflare Access's own sign-in and sign-out steps are the browser's to follow.
  if (new URL(event.request.url).pathname.startsWith("/cdn-cgi/")) return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE)));
});
